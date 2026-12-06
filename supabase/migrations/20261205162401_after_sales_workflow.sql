ALTER TABLE public.order_return_cases
 ADD COLUMN requested_by text NOT NULL DEFAULT 'seller' CHECK(requested_by IN ('seller','buyer')),
 ADD COLUMN support_dispute_id uuid REFERENCES public.disputes(id),
 ADD COLUMN return_method text CHECK(return_method IN ('meetup','shipping')),
 ADD COLUMN return_instructions text NOT NULL DEFAULT '' CHECK(char_length(return_instructions)<=1000),
 ADD COLUMN buyer_update text NOT NULL DEFAULT '' CHECK(char_length(buyer_update)<=1000),
 ADD COLUMN return_address jsonb;

CREATE TABLE public.order_replacements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL UNIQUE REFERENCES public.order_return_cases(id),
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES public.products(id),variant_id uuid REFERENCES public.product_variants(id),
 title text NOT NULL,quantity integer NOT NULL CHECK(quantity>0),unit_cost numeric(12,2),currency text NOT NULL,
 delivery_method text NOT NULL CHECK(delivery_method IN ('meetup','shipping')),
 status text NOT NULL DEFAULT 'READY' CHECK(status IN ('READY','IN_TRANSIT','DELIVERED','CANCELLED')),
 delivery_pin text,failed_attempts integer NOT NULL DEFAULT 0,locked_until timestamptz,
 created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),delivered_at timestamptz,cancelled_at timestamptz
);
CREATE INDEX replacements_order ON public.order_replacements(seller_id,order_id);
ALTER TABLE public.order_replacements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_replacements FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.order_replacements TO service_role;

CREATE TABLE public.after_sale_shipments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 entity_type text NOT NULL CHECK(entity_type IN ('return','replacement')),entity_id uuid NOT NULL,
 service_code text NOT NULL,owner_token uuid NOT NULL,state text NOT NULL DEFAULT 'CREATING' CHECK(state IN ('CREATING','CREATED','UNKNOWN','CANCELLED')),
 result jsonb,tracking_number text,label_path text,tracking_status text,tracking_events jsonb NOT NULL DEFAULT '[]',
 tracking_checked_at timestamptz,next_tracking_at timestamptz NOT NULL DEFAULT now(),poll_owner uuid,poll_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(entity_type,entity_id)
);
CREATE INDEX after_sale_jobs_order ON public.after_sale_shipments(seller_id,order_id);
CREATE INDEX after_sale_tracking_due ON public.after_sale_shipments(next_tracking_at) WHERE state='CREATED';
ALTER TABLE public.after_sale_shipments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.after_sale_shipments FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.after_sale_shipments TO service_role;

CREATE FUNCTION public.request_buyer_return(p_order uuid,p_item uuid,p_client uuid,p_kind text,p_quantity integer,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE;i public.order_items%ROWTYPE;c public.order_return_cases%ROWTYPE;d uuid;result uuid;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR o.payment_status::text NOT IN('SUCCEEDED','REFUNDED') OR o.status::text NOT IN('SHIPPED','DELIVERED','COMPLETED','DISPUTED','REFUNDED') OR o.settlement_status='PROCESSING' THEN RAISE EXCEPTION 'Order not eligible';END IF;
 SELECT * INTO i FROM public.order_items WHERE id=p_item AND order_id=o.id;
 IF NOT FOUND OR p_client IS NULL OR p_kind IS NULL OR p_kind NOT IN('return','exchange') OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>i.quantity OR p_reason IS NULL OR char_length(trim(p_reason)) NOT BETWEEN 3 AND 1000 THEN RAISE EXCEPTION 'Invalid request';END IF;
 SELECT * INTO c FROM public.order_return_cases WHERE seller_id=o.seller_id AND client_id=p_client;
 IF FOUND THEN
  IF c.order_id<>o.id OR c.order_item_id<>p_item OR c.kind<>p_kind OR c.quantity<>p_quantity OR c.reason<>trim(p_reason) OR c.requested_by<>'buyer' THEN RAISE EXCEPTION 'Changed retry';END IF;
  RETURN c.id;
 END IF;
 IF (SELECT count(*) FROM public.order_return_cases WHERE order_id=o.id AND state IN('REQUESTED','APPROVED','RECEIVED'))>=10 THEN RAISE EXCEPTION 'Use existing open case';END IF;
 IF (SELECT coalesce(sum(quantity),0) FROM public.order_return_cases WHERE order_item_id=p_item AND state<>'REJECTED')+p_quantity>i.quantity THEN RAISE EXCEPTION 'Quantity already requested';END IF;
 SELECT id INTO d FROM public.disputes WHERE order_id=o.id AND status IN('OPEN','UNDER_REVIEW') ORDER BY created_at DESC LIMIT 1;
 IF d IS NULL AND o.payment_status::text='SUCCEEDED' THEN d:=public.open_order_dispute(o.id,'other',left('Solicitud de cambio o devolución: '||trim(p_reason),1000));END IF;
 INSERT INTO public.order_return_cases(seller_id,order_id,order_item_id,client_id,kind,quantity,reason,requested_by,support_dispute_id)
 VALUES(o.seller_id,o.id,p_item,p_client,p_kind,p_quantity,trim(p_reason),'buyer',d) RETURNING id INTO result;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(o.seller_id,o.id,result,'buyer','return_requested',jsonb_build_object('kind',p_kind,'quantity',p_quantity,'disputeId',d));
 RETURN result;
END $$;

CREATE FUNCTION public.update_return_instructions(p_seller uuid,p_actor text,p_case uuid,p_revision integer,p_method text,p_instructions text,p_update text) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.order_return_cases%ROWTYPE;order_key uuid;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
 SELECT order_id INTO order_key FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case unavailable';END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO c FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller FOR UPDATE;
 IF p_method IS NULL OR p_method NOT IN('meetup','shipping') OR p_instructions IS NULL OR char_length(p_instructions)>1000 OR p_update IS NULL OR char_length(p_update)>1000 THEN RAISE EXCEPTION 'Invalid instructions';END IF;
 IF c.return_method=p_method AND c.return_instructions=p_instructions AND c.buyer_update=p_update AND c.revision IN(p_revision,p_revision+1) THEN RETURN c.revision;END IF;
 IF c.revision<>p_revision THEN RETURN NULL;END IF;
 IF c.state NOT IN('REQUESTED','APPROVED','RECEIVED') THEN RAISE EXCEPTION 'Case closed';END IF;
 IF c.return_method IS DISTINCT FROM p_method AND EXISTS(SELECT 1 FROM public.after_sale_shipments WHERE entity_type='return' AND entity_id=c.id AND state<>'CANCELLED') THEN RAISE EXCEPTION 'Existing label requires review';END IF;
 UPDATE public.order_return_cases SET return_method=p_method,return_instructions=p_instructions,buyer_update=p_update,revision=revision+1,updated_at=now() WHERE id=c.id RETURNING revision INTO p_revision;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,c.order_id,c.id,p_actor,'return_instructions',jsonb_build_object('revision',p_revision,'method',p_method));
 RETURN p_revision;
END $$;

CREATE FUNCTION public.save_return_address(p_order uuid,p_case uuid,p_address jsonb) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.order_return_cases%ROWTYPE;k text;r integer;
BEGIN
 PERFORM 1 FROM public.orders WHERE id=p_order FOR UPDATE;
 SELECT * INTO c FROM public.order_return_cases WHERE id=p_case AND order_id=p_order FOR UPDATE;
 IF NOT FOUND OR c.state NOT IN('REQUESTED','APPROVED') OR p_address IS NULL OR jsonb_typeof(p_address)<>'object' THEN RAISE EXCEPTION 'Case unavailable';END IF;
 FOREACH k IN ARRAY ARRAY['name','phone','street','city','state','postalCode','country'] LOOP
  IF p_address->k IS NULL OR jsonb_typeof(p_address->k)<>'string' OR char_length(trim(p_address->>k)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Address incomplete';END IF;
 END LOOP;
 IF p_address->>'country'!~'^[A-Z]{2}$' THEN RAISE EXCEPTION 'Country invalid';END IF;
 IF c.return_address=p_address THEN RETURN c.revision;END IF;
 IF EXISTS(SELECT 1 FROM public.after_sale_shipments WHERE entity_type='return' AND entity_id=c.id AND state<>'CANCELLED') THEN RAISE EXCEPTION 'Existing label requires review';END IF;
 UPDATE public.order_return_cases SET return_address=p_address,revision=revision+1,updated_at=now() WHERE id=c.id RETURNING revision INTO r;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(c.seller_id,p_order,c.id,'buyer','return_address_updated','{}');
 RETURN r;
END $$;

CREATE FUNCTION public.reserve_order_replacement(p_seller uuid,p_actor text,p_case uuid,p_product uuid,p_variant uuid,p_method text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
 IF NOT FOUND OR NOT p.is_active OR p.stock<c.quantity OR p_method IS NULL OR p_method NOT IN('meetup','shipping') OR NOT((CASE WHEN p_method='meetup' THEN 'coordinated' ELSE 'shipping' END)=ANY(p.delivery_options)) THEN RAISE EXCEPTION 'Product unavailable';END IF;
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

CREATE FUNCTION public.cancel_order_replacement(p_seller uuid,p_actor text,p_replacement uuid) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.order_replacements%ROWTYPE;order_key uuid;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
 SELECT order_id INTO order_key FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO r FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller FOR UPDATE;
 IF r.status='CANCELLED' THEN RETURN true;END IF;
 IF r.status<>'READY' OR EXISTS(SELECT 1 FROM public.after_sale_shipments WHERE entity_type='replacement' AND entity_id=r.id AND state<>'CANCELLED') THEN RETURN false;END IF;
 PERFORM 1 FROM public.products WHERE id=r.product_id AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Product needs review';END IF;
 UPDATE public.products SET stock=stock+r.quantity WHERE id=r.product_id;
 IF r.variant_id IS NOT NULL THEN UPDATE public.product_variants SET stock=stock+r.quantity WHERE id=r.variant_id AND product_id=r.product_id;IF NOT FOUND THEN RAISE EXCEPTION 'Variant needs review';END IF;END IF;
 UPDATE public.order_replacements SET status='CANCELLED',cancelled_at=now(),delivery_pin=NULL WHERE id=r.id;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,r.order_id,r.case_id,p_actor,'replacement_cancelled',jsonb_build_object('replacementId',r.id));
 RETURN true;
END $$;

CREATE FUNCTION public.complete_order_replacement(p_seller uuid,p_actor text,p_replacement uuid,p_pin text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.order_replacements%ROWTYPE;order_key uuid;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'orders.dispatch');
 SELECT order_id INTO order_key FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller;
 IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'error','UNAVAILABLE');END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 SELECT * INTO r FROM public.order_replacements WHERE id=p_replacement AND seller_id=p_seller FOR UPDATE;
 IF r.status='DELIVERED' THEN RETURN jsonb_build_object('success',true,'already_completed',true);END IF;
 IF r.delivery_method<>'meetup' OR r.status NOT IN('READY','IN_TRANSIT') THEN RETURN jsonb_build_object('success',false,'error','UNAVAILABLE');END IF;
 IF r.locked_until>now() THEN RETURN jsonb_build_object('success',false,'error','PIN_LOCKED');END IF;
 IF p_pin IS NULL OR p_pin!~'^[0-9]{6}$' OR r.delivery_pin<>p_pin THEN
  UPDATE public.order_replacements SET failed_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_attempts+1 END,locked_until=CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_attempts+1 END)>=5 THEN now()+interval '15 minutes' ELSE NULL END WHERE id=r.id;
  RETURN jsonb_build_object('success',false,'error','INVALID_PIN');
 END IF;
 UPDATE public.order_replacements SET status='DELIVERED',delivered_at=now(),delivery_pin=NULL,failed_attempts=0,locked_until=NULL WHERE id=r.id;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,r.order_id,r.case_id,p_actor,'replacement_delivered',jsonb_build_object('replacementId',r.id));
 RETURN jsonb_build_object('success',true);
END $$;

CREATE FUNCTION public.claim_after_sale_shipment(p_seller uuid,p_actor text,p_type text,p_entity uuid,p_owner uuid,p_service text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE order_key uuid;job public.after_sale_shipments%ROWTYPE;
BEGIN
 IF p_type='return' THEN
  PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
  SELECT order_id INTO order_key FROM public.order_return_cases WHERE id=p_entity AND seller_id=p_seller AND state='APPROVED' AND return_method='shipping';
 ELSIF p_type='replacement' THEN
  PERFORM public.assert_store_actor(p_seller,p_actor,'orders.dispatch');
  SELECT order_id INTO order_key FROM public.order_replacements WHERE id=p_entity AND seller_id=p_seller AND status IN('READY','IN_TRANSIT') AND delivery_method='shipping';
 ELSE RAISE EXCEPTION 'Invalid shipment';END IF;
 IF order_key IS NULL OR p_owner IS NULL OR p_service IS NULL OR char_length(p_service)>100 THEN RAISE EXCEPTION 'Shipment unavailable';END IF;
 PERFORM 1 FROM public.orders WHERE id=order_key FOR UPDATE;
 -- Recheck after acquiring the parent lock: a cancellation may have won the race.
 IF p_type='return' AND NOT EXISTS(SELECT 1 FROM public.order_return_cases WHERE id=p_entity AND seller_id=p_seller AND state='APPROVED' AND return_method='shipping') THEN RAISE EXCEPTION 'Shipment unavailable';END IF;
 IF p_type='replacement' AND NOT EXISTS(SELECT 1 FROM public.order_replacements WHERE id=p_entity AND seller_id=p_seller AND status IN('READY','IN_TRANSIT') AND delivery_method='shipping') THEN RAISE EXCEPTION 'Shipment unavailable';END IF;
 SELECT * INTO job FROM public.after_sale_shipments WHERE entity_type=p_type AND entity_id=p_entity FOR UPDATE;
 IF FOUND THEN IF job.service_code<>p_service THEN RAISE EXCEPTION 'Existing service differs';END IF;RETURN to_jsonb(job);END IF;
 INSERT INTO public.after_sale_shipments(order_id,seller_id,entity_type,entity_id,service_code,owner_token) VALUES(order_key,p_seller,p_type,p_entity,p_service,p_owner) RETURNING * INTO job;
 INSERT INTO public.order_operation_activity(seller_id,order_id,actor,action,detail) VALUES(p_seller,order_key,p_actor,'after_sale_label_requested',jsonb_build_object('jobId',job.id,'type',p_type));
 RETURN to_jsonb(job);
END $$;

CREATE FUNCTION public.claim_after_sale_tracking(p_owner uuid,p_limit integer DEFAULT 3) RETURNS SETOF public.after_sale_shipments LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 UPDATE public.after_sale_shipments SET poll_owner=p_owner,poll_until=now()+interval '2 minutes' WHERE id IN(SELECT id FROM public.after_sale_shipments WHERE state='CREATED' AND tracking_number IS NOT NULL AND coalesce(tracking_status,'')<>'DELIVERED' AND next_tracking_at<=now() AND (poll_until IS NULL OR poll_until<now()) ORDER BY next_tracking_at FOR UPDATE SKIP LOCKED LIMIT least(greatest(p_limit,0),3)) RETURNING *;
$$;
CREATE FUNCTION public.finish_after_sale_tracking(p_job uuid,p_owner uuid,p_status text,p_events jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE job public.after_sale_shipments%ROWTYPE;
BEGIN
 SELECT order_id INTO job.order_id FROM public.after_sale_shipments WHERE id=p_job;
 IF NOT FOUND THEN RETURN false;END IF;
 -- All case, replacement and shipment writers acquire the parent order first.
 PERFORM 1 FROM public.orders WHERE id=job.order_id FOR UPDATE;
 SELECT * INTO job FROM public.after_sale_shipments WHERE id=p_job AND poll_owner=p_owner AND poll_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 UPDATE public.after_sale_shipments SET tracking_status=p_status,tracking_events=coalesce(p_events,'[]'),tracking_checked_at=now(),next_tracking_at=now()+interval '5 minutes',poll_owner=NULL,poll_until=NULL,updated_at=now() WHERE id=job.id;
 IF job.entity_type='replacement' AND p_status='DELIVERED' THEN
  UPDATE public.order_replacements SET status='DELIVERED',delivered_at=now(),delivery_pin=NULL WHERE id=job.entity_id AND status IN('READY','IN_TRANSIT');
  IF FOUND THEN INSERT INTO public.order_operation_activity(seller_id,order_id,actor,action,detail) VALUES(job.seller_id,job.order_id,'carrier','replacement_delivered_by_carrier',jsonb_build_object('replacementId',job.entity_id,'jobId',job.id));END IF;
 ELSIF job.entity_type='replacement' AND p_status IN('PICKED_UP','IN_TRANSIT','OUT_FOR_DELIVERY') THEN UPDATE public.order_replacements SET status='IN_TRANSIT' WHERE id=job.entity_id AND status='READY';END IF;
 RETURN true;
END $$;

CREATE FUNCTION public.guard_after_sale_closure() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.state='CLOSED' AND OLD.state IS DISTINCT FROM 'CLOSED' AND NEW.kind='exchange'
 AND NOT EXISTS(SELECT 1 FROM public.order_replacements WHERE case_id=NEW.id AND status='DELIVERED')
 AND NOT EXISTS(SELECT 1 FROM public.orders WHERE id=NEW.order_id AND payment_status::text='REFUNDED') THEN
  RAISE EXCEPTION 'Deliver replacement or complete refund before closing';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_after_sale_closure BEFORE UPDATE OF state ON public.order_return_cases FOR EACH ROW EXECUTE FUNCTION public.guard_after_sale_closure();

CREATE FUNCTION public.guard_after_sale_settlement() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NEW.settlement_status='PROCESSING' AND EXISTS(SELECT 1 FROM public.order_return_cases WHERE order_id=NEW.id AND requested_by='buyer' AND state IN('REQUESTED','APPROVED','RECEIVED')) THEN
  RAISE EXCEPTION 'Buyer return requires resolution before settlement';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_after_sale_settlement BEFORE UPDATE OF settlement_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_after_sale_settlement();
REVOKE ALL ON FUNCTION public.guard_after_sale_closure(),public.guard_after_sale_settlement() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_after_sale_closure(),public.guard_after_sale_settlement() TO service_role;

REVOKE ALL ON FUNCTION public.request_buyer_return(uuid,uuid,uuid,text,integer,text),public.update_return_instructions(uuid,text,uuid,integer,text,text,text),public.save_return_address(uuid,uuid,jsonb),public.reserve_order_replacement(uuid,text,uuid,uuid,uuid,text),public.cancel_order_replacement(uuid,text,uuid),public.complete_order_replacement(uuid,text,uuid,text),public.claim_after_sale_shipment(uuid,text,text,uuid,uuid,text),public.claim_after_sale_tracking(uuid,integer),public.finish_after_sale_tracking(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.request_buyer_return(uuid,uuid,uuid,text,integer,text),public.update_return_instructions(uuid,text,uuid,integer,text,text,text),public.save_return_address(uuid,uuid,jsonb),public.reserve_order_replacement(uuid,text,uuid,uuid,uuid,text),public.cancel_order_replacement(uuid,text,uuid),public.complete_order_replacement(uuid,text,uuid,text),public.claim_after_sale_shipment(uuid,text,text,uuid,uuid,text),public.claim_after_sale_tracking(uuid,integer),public.finish_after_sale_tracking(uuid,uuid,text,jsonb) TO service_role;
