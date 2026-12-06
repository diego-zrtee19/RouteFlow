-- Accept the existing meetup and local delivery product options.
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
