CREATE TABLE public.order_local_dispatch (
 order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 responsible text NOT NULL CHECK(char_length(responsible) BETWEEN 1 AND 120),planned_at timestamptz NOT NULL,
 note text NOT NULL CHECK(char_length(note)<=1000),out_for_delivery boolean NOT NULL DEFAULT false,revision integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_return_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,order_item_id uuid NOT NULL REFERENCES public.order_items(id),
 client_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('return','exchange')),quantity integer NOT NULL CHECK(quantity>0),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 1 AND 1000),inspection text NOT NULL DEFAULT '' CHECK(char_length(inspection)<=1000),
 state text NOT NULL DEFAULT 'REQUESTED' CHECK(state IN ('REQUESTED','APPROVED','RECEIVED','CLOSED','REJECTED')),
 restocked boolean NOT NULL DEFAULT false,revision integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(seller_id,client_id)
);
CREATE INDEX order_return_seller_order ON public.order_return_cases(seller_id,order_id);
CREATE TABLE public.order_operation_activity (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
 case_id uuid REFERENCES public.order_return_cases(id),actor text NOT NULL,action text NOT NULL,detail jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_operation_history ON public.order_operation_activity(seller_id,order_id,created_at DESC);
ALTER TABLE public.order_local_dispatch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_return_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_operation_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_local_dispatch,public.order_return_cases,public.order_operation_activity FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.order_local_dispatch,public.order_return_cases TO service_role;
GRANT SELECT,INSERT ON public.order_operation_activity TO service_role;

CREATE FUNCTION public.save_local_dispatch(p_seller uuid,p_actor text,p_order uuid,p_revision integer,p_responsible text,p_planned timestamptz,p_note text,p_out boolean) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; d public.order_local_dispatch%ROWTYPE; r integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR o.delivery_method='shipping' OR o.payment_status::text<>'SUCCEEDED' OR o.status::text NOT IN ('PAID','READY_TO_SHIP') THEN RAISE EXCEPTION 'Order not eligible'; END IF;
 IF p_responsible IS NULL OR char_length(trim(p_responsible)) NOT BETWEEN 1 AND 120 OR p_planned IS NULL OR p_note IS NULL OR char_length(p_note)>1000 OR p_out IS NULL THEN RAISE EXCEPTION 'Invalid dispatch'; END IF;
 SELECT * INTO d FROM public.order_local_dispatch WHERE order_id=p_order;
 IF FOUND THEN
  IF d.responsible=trim(p_responsible) AND d.planned_at=p_planned AND d.note=p_note AND d.out_for_delivery=p_out AND d.revision IN(p_revision,p_revision+1) THEN RETURN d.revision; END IF;
  IF d.revision<>p_revision THEN RETURN NULL; END IF;
  r:=d.revision+1;
 ELSE
  IF p_revision<>0 THEN RETURN NULL; END IF;r:=1;
 END IF;
 INSERT INTO public.order_local_dispatch(order_id,seller_id,responsible,planned_at,note,out_for_delivery,revision) VALUES(p_order,p_seller,trim(p_responsible),p_planned,p_note,p_out,r)
 ON CONFLICT(order_id) DO UPDATE SET responsible=EXCLUDED.responsible,planned_at=EXCLUDED.planned_at,note=EXCLUDED.note,out_for_delivery=EXCLUDED.out_for_delivery,revision=EXCLUDED.revision,updated_at=now();
 INSERT INTO public.order_operation_activity(seller_id,order_id,actor,action,detail) VALUES(p_seller,p_order,p_actor,'dispatch_saved',jsonb_build_object('revision',r,'responsible',trim(p_responsible),'plannedAt',p_planned,'note',p_note,'out',p_out));
 RETURN r;
END $$;

CREATE FUNCTION public.create_return_case(p_seller uuid,p_actor text,p_order uuid,p_item uuid,p_client uuid,p_kind text,p_quantity integer,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; i public.order_items%ROWTYPE;c public.order_return_cases%ROWTYPE; result uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR o.payment_status::text NOT IN ('SUCCEEDED','REFUNDED') OR o.status::text NOT IN ('SHIPPED','DELIVERED','COMPLETED','DISPUTED','REFUNDED') THEN RAISE EXCEPTION 'Order not eligible'; END IF;
 SELECT * INTO i FROM public.order_items WHERE id=p_item AND order_id=p_order;
 IF NOT FOUND OR p_client IS NULL OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>i.quantity OR p_kind IS NULL OR p_kind NOT IN('return','exchange') OR p_reason IS NULL OR char_length(trim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid return'; END IF;
 SELECT * INTO c FROM public.order_return_cases WHERE seller_id=p_seller AND client_id=p_client;
 IF FOUND THEN
  IF c.order_id<>p_order OR c.order_item_id<>p_item OR c.kind<>p_kind OR c.quantity<>p_quantity OR c.reason<>trim(p_reason) THEN RAISE EXCEPTION 'Retry changed'; END IF;
  RETURN c.id;
 END IF;
 INSERT INTO public.order_return_cases(seller_id,order_id,order_item_id,client_id,kind,quantity,reason) VALUES(p_seller,p_order,p_item,p_client,p_kind,p_quantity,trim(p_reason)) RETURNING id INTO result;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,p_order,result,p_actor,'return_requested',jsonb_build_object('quantity',p_quantity,'kind',p_kind,'reason',trim(p_reason)));
 RETURN result;
END $$;

CREATE FUNCTION public.transition_return_case(p_seller uuid,p_actor text,p_case uuid,p_revision integer,p_state text,p_inspection text,p_restock boolean) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; c public.order_return_cases%ROWTYPE;i public.order_items%ROWTYPE;order_key uuid;received integer;r integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required'; END IF;
 SELECT order_id INTO order_key FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case unavailable'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=order_key AND seller_id=p_seller FOR UPDATE;
 SELECT * INTO c FROM public.order_return_cases WHERE id=p_case AND seller_id=p_seller FOR UPDATE;
 IF p_state IS NULL OR p_inspection IS NULL OR char_length(trim(p_inspection)) NOT BETWEEN 1 AND 1000 OR p_restock IS NULL THEN RAISE EXCEPTION 'Inspection required'; END IF;
 IF c.state=p_state AND c.inspection=trim(p_inspection) AND c.restocked=p_restock AND c.revision IN(p_revision,p_revision+1) THEN RETURN c.revision; END IF;
 IF c.revision<>p_revision THEN RETURN NULL; END IF;
 IF NOT((c.state='REQUESTED' AND p_state IN('APPROVED','REJECTED')) OR(c.state='APPROVED' AND p_state IN('RECEIVED','REJECTED')) OR(c.state='RECEIVED' AND p_state='CLOSED')) THEN RAISE EXCEPTION 'Invalid transition'; END IF;
 IF p_state<>'RECEIVED' AND p_restock<>c.restocked THEN RAISE EXCEPTION 'Restock only on receipt'; END IF;
 IF p_state='RECEIVED' THEN
  SELECT * INTO i FROM public.order_items WHERE id=c.order_item_id AND order_id=c.order_id;
  SELECT coalesce(sum(quantity),0) INTO received FROM public.order_return_cases WHERE order_item_id=c.order_item_id AND state IN('RECEIVED','CLOSED');
  IF received+c.quantity>i.quantity THEN RAISE EXCEPTION 'Quantity already received'; END IF;
  IF p_restock THEN
   IF o.stock_released_at IS NOT NULL OR NOT o.stock_reservation_confirmed OR i.product_id IS NULL THEN RAISE EXCEPTION 'Stock requires manual review'; END IF;
   PERFORM 1 FROM public.products WHERE id=i.product_id AND seller_id=p_seller FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Product unavailable'; END IF;
   IF i.variant_id IS NOT NULL THEN
    PERFORM 1 FROM public.product_variants WHERE id=i.variant_id AND product_id=i.product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Variant unavailable'; END IF;
    UPDATE public.product_variants SET stock=stock+c.quantity WHERE id=i.variant_id;
   END IF;
   UPDATE public.products SET stock=stock+c.quantity WHERE id=i.product_id AND seller_id=p_seller;
  END IF;
 END IF;
 r:=c.revision+1;
 UPDATE public.order_return_cases SET state=p_state,inspection=trim(p_inspection),restocked=p_restock,revision=r,updated_at=now() WHERE id=p_case;
 INSERT INTO public.order_operation_activity(seller_id,order_id,case_id,actor,action,detail) VALUES(p_seller,c.order_id,p_case,p_actor,'return_'||lower(p_state),jsonb_build_object('revision',r,'inspection',trim(p_inspection),'restocked',p_restock,'quantity',c.quantity));
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.save_local_dispatch(uuid,text,uuid,integer,text,timestamptz,text,boolean),public.create_return_case(uuid,text,uuid,uuid,uuid,text,integer,text),public.transition_return_case(uuid,text,uuid,integer,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_local_dispatch(uuid,text,uuid,integer,text,timestamptz,text,boolean),public.create_return_case(uuid,text,uuid,uuid,uuid,text,integer,text),public.transition_return_case(uuid,text,uuid,integer,text,text,boolean) TO service_role;
