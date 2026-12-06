ALTER TABLE public.order_replacements ADD COLUMN reservation_client_id uuid NOT NULL DEFAULT gen_random_uuid(),ADD COLUMN revision integer NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX replacement_client_identity ON public.order_replacements(seller_id,reservation_client_id);
CREATE FUNCTION public.bump_replacement_revision() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status OR NEW.reservation_client_id IS DISTINCT FROM OLD.reservation_client_id THEN NEW.revision:=OLD.revision+1;END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bump_replacement_revision BEFORE UPDATE ON public.order_replacements FOR EACH ROW EXECUTE FUNCTION public.bump_replacement_revision();
REVOKE ALL ON FUNCTION public.bump_replacement_revision() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bump_replacement_revision() TO service_role;
CREATE OR REPLACE FUNCTION public.reserve_order_replacement(p_seller uuid,p_actor text,p_case uuid,p_product uuid,p_variant uuid,p_method text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.order_return_cases%ROWTYPE;p public.products%ROWTYPE;v public.product_variants%ROWTYPE;r public.order_replacements%ROWTYPE;order_key uuid;cost numeric;random_bytes bytea;pin text;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
 SELECT order_id INTO order_key FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case unavailable';END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO c FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller FOR UPDATE;
 IF c.kind<>'exchange' OR c.state<>'RECEIVED' THEN RAISE EXCEPTION 'Receive exchange first';END IF;
 SELECT * INTO r FROM public.order_replacements WHERE case_id=c.id FOR UPDATE;
 IF FOUND THEN
  IF r.product_id<>p_product OR r.variant_id IS DISTINCT FROM p_variant OR r.delivery_method<>p_method THEN RAISE EXCEPTION 'Replacement already exists';END IF;
  RETURN r.id;
 END IF;
 SELECT * INTO p FROM public.products WHERE id=p_product AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR NOT p.is_active OR p.stock<c.quantity OR p_method IS NULL OR p_method NOT IN('meetup','shipping') OR NOT((p_method='shipping' AND 'shipping'=ANY(p.delivery_options)) OR (p_method='meetup' AND p.delivery_options && ARRAY['meetup','local_delivery','coordinated'])) THEN RAISE EXCEPTION 'Product unavailable';END IF;
 IF p.currency<>(SELECT currency FROM public.orders WHERE id=c.order_id) THEN RAISE EXCEPTION 'Replacement currency differs';END IF;
 IF p_variant IS NOT NULL THEN
  SELECT * INTO v FROM public.product_variants WHERE id=p_variant AND product_id=p.id FOR UPDATE;
  IF NOT FOUND OR NOT v.is_active OR v.stock<c.quantity THEN RAISE EXCEPTION 'Variant unavailable';END IF;
 ELSIF EXISTS(SELECT 1 FROM public.product_variants WHERE product_id=p.id AND is_active) THEN RAISE EXCEPTION 'Select a variant';END IF;
 SELECT coalesce((SELECT unit_cost FROM public.variant_business_costs WHERE variant_id=p_variant AND seller_id=p_seller),(SELECT unit_cost FROM public.product_business_details WHERE product_id=p.id AND seller_id=p_seller)) INTO cost;
 IF p_method='meetup' THEN random_bytes:=extensions.gen_random_bytes(4);pin:=lpad((((get_byte(random_bytes,0)::bigint<<24)+(get_byte(random_bytes,1)::bigint<<16)+(get_byte(random_bytes,2)::bigint<<8)+get_byte(random_bytes,3))%1000000)::text,6,'0');END IF;
 UPDATE public.products SET stock=stock-c.quantity WHERE id=p.id;
 IF p_variant IS NOT NULL THEN UPDATE public.product_variants SET stock=stock-c.quantity WHERE id=p_variant;END IF;
 INSERT INTO public.order_replacements(case_id,order_id,seller_id,product_id,variant_id,title,quantity,unit_cost,currency,delivery_method,delivery_pin,created_by)
 VALUES(c.id,c.order_id,p_seller,p.id,p_variant,p.title||coalesce(' · '||v.label,''),c.quantity,cost,p.currency,p_method,pin,p_actor) RETURNING * INTO r;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,c.order_id,c.id,p_actor,'replacement_reserved',jsonb_build_object('replacementId',r.id,'productId',p.id,'quantity',c.quantity));
 RETURN r.id;
END $$;


CREATE OR REPLACE FUNCTION public.prepare_order_replacement(p_seller uuid,p_actor text,p_case uuid,p_product uuid,p_variant uuid,p_method text,p_client uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.order_return_cases%ROWTYPE;p public.products%ROWTYPE;v public.product_variants%ROWTYPE;r public.order_replacements%ROWTYPE;order_key uuid;cost numeric;random_bytes bytea;pin text;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
 IF p_client IS NULL THEN RAISE EXCEPTION 'Request identity required';END IF;
 SELECT * INTO r FROM public.order_replacements WHERE seller_id=p_seller AND reservation_client_id=p_client;
 IF FOUND THEN
  IF r.case_id<>p_case OR r.product_id<>p_product OR r.variant_id IS DISTINCT FROM p_variant OR r.delivery_method<>p_method THEN RAISE EXCEPTION 'Changed replacement retry';END IF;
  RETURN r.id;
 END IF;

 SELECT order_id INTO order_key FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case unavailable';END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO c FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller FOR UPDATE;
 IF c.kind<>'exchange' OR c.state<>'RECEIVED' THEN RAISE EXCEPTION 'Receive exchange first';END IF;
 SELECT * INTO r FROM public.order_replacements WHERE case_id=c.id FOR UPDATE;
 IF FOUND AND r.reservation_client_id=p_client THEN
  IF r.product_id<>p_product OR r.variant_id IS DISTINCT FROM p_variant OR r.delivery_method<>p_method THEN RAISE EXCEPTION 'Changed replacement retry';END IF;
  RETURN r.id;
 END IF;
 IF FOUND AND r.status<>'CANCELLED' THEN
  IF r.product_id<>p_product OR r.variant_id IS DISTINCT FROM p_variant OR r.delivery_method<>p_method THEN RAISE EXCEPTION 'Replacement already exists';END IF;
  RETURN r.id;
 END IF;
 IF r.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.after_sale_shipments WHERE entity_type='replacement' AND entity_id=r.id) THEN RAISE EXCEPTION 'Previous carrier job requires review';END IF;
 SELECT * INTO p FROM public.products WHERE id=p_product AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR NOT p.is_active OR p.stock<c.quantity OR p_method IS NULL OR p_method NOT IN('meetup','shipping') OR NOT((p_method='shipping' AND 'shipping'=ANY(p.delivery_options)) OR (p_method='meetup' AND p.delivery_options && ARRAY['meetup','local_delivery','coordinated'])) THEN RAISE EXCEPTION 'Product unavailable';END IF;
 IF p.currency<>(SELECT currency FROM public.orders WHERE id=c.order_id) THEN RAISE EXCEPTION 'Replacement currency differs';END IF;
 IF p_variant IS NOT NULL THEN
  SELECT * INTO v FROM public.product_variants WHERE id=p_variant AND product_id=p.id FOR UPDATE;
  IF NOT FOUND OR NOT v.is_active OR v.stock<c.quantity THEN RAISE EXCEPTION 'Variant unavailable';END IF;
 ELSIF EXISTS(SELECT 1 FROM public.product_variants WHERE product_id=p.id AND is_active) THEN RAISE EXCEPTION 'Select a variant';END IF;
 SELECT coalesce((SELECT unit_cost FROM public.variant_business_costs WHERE variant_id=p_variant AND seller_id=p_seller),(SELECT unit_cost FROM public.product_business_details WHERE product_id=p.id AND seller_id=p_seller)) INTO cost;
 IF p_method='meetup' THEN random_bytes:=extensions.gen_random_bytes(4);pin:=lpad((((get_byte(random_bytes,0)::bigint<<24)+(get_byte(random_bytes,1)::bigint<<16)+(get_byte(random_bytes,2)::bigint<<8)+get_byte(random_bytes,3))%1000000)::text,6,'0');END IF;
 UPDATE public.products SET stock=stock-c.quantity WHERE id=p.id;
 IF p_variant IS NOT NULL THEN UPDATE public.product_variants SET stock=stock-c.quantity WHERE id=p_variant;END IF;
 IF r.id IS NOT NULL THEN
  UPDATE public.order_replacements SET reservation_client_id=p_client,revision=revision+1,product_id=p.id,variant_id=p_variant,title=p.title||coalesce(' · '||v.label,''),quantity=c.quantity,unit_cost=cost,currency=p.currency,delivery_method=p_method,delivery_pin=pin,status='READY',failed_attempts=0,locked_until=NULL,cancelled_at=NULL,delivered_at=NULL,created_by=p_actor,created_at=now() WHERE id=r.id RETURNING * INTO r;
 ELSE
 INSERT INTO public.order_replacements(case_id,order_id,seller_id,product_id,variant_id,title,quantity,unit_cost,currency,delivery_method,delivery_pin,created_by,reservation_client_id)
 VALUES(c.id,c.order_id,p_seller,p.id,p_variant,p.title||coalesce(' · '||v.label,''),c.quantity,cost,p.currency,p_method,pin,p_actor,p_client) RETURNING * INTO r;
 END IF;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,c.order_id,c.id,p_actor,'replacement_reserved',jsonb_build_object('replacementId',r.id,'productId',p.id,'quantity',c.quantity));
 RETURN r.id;
END $$;


CREATE FUNCTION public.change_order_replacement(p_seller uuid,p_actor text,p_replacement uuid,p_revision integer,p_action text,p_pin text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.order_replacements%ROWTYPE;order_key uuid;
BEGIN
 IF p_action='cancel' THEN PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
 ELSIF p_action='complete' THEN PERFORM public.assert_store_actor(p_seller,p_actor,'orders.dispatch');
 ELSE RAISE EXCEPTION 'Invalid replacement action';END IF;
 SELECT order_id INTO order_key FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO r FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller FOR UPDATE;
 IF r.revision<>p_revision THEN
  IF r.revision=p_revision+1 AND ((p_action='cancel' AND r.status='CANCELLED') OR(p_action='complete' AND r.status='DELIVERED')) THEN RETURN jsonb_build_object('success',true);END IF;
  RETURN NULL;
 END IF;
 IF p_action='cancel' THEN RETURN jsonb_build_object('success',public.cancel_order_replacement(p_seller,p_actor,p_replacement));END IF;
 RETURN public.complete_order_replacement(p_seller,p_actor,p_replacement,p_pin);
END $$;
REVOKE ALL ON FUNCTION public.prepare_order_replacement(uuid,text,uuid,uuid,uuid,text,uuid),public.change_order_replacement(uuid,text,uuid,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_order_replacement(uuid,text,uuid,uuid,uuid,text,uuid),public.change_order_replacement(uuid,text,uuid,integer,text,text) TO service_role;
