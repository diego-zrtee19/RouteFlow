ALTER TABLE public.seller_team_members ADD COLUMN permissions text[] NOT NULL DEFAULT '{}',ADD COLUMN display_email text,ADD COLUMN access_revision integer NOT NULL DEFAULT 1;
CREATE FUNCTION public.team_access_revision() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF (NEW.permissions,NEW.role,NEW.revoked) IS DISTINCT FROM (OLD.permissions,OLD.role,OLD.revoked) THEN NEW.access_revision:=OLD.access_revision+1;END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER team_access_version BEFORE UPDATE ON public.seller_team_members FOR EACH ROW EXECUTE FUNCTION public.team_access_revision();
ALTER TABLE public.seller_team_invites ADD COLUMN permissions text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.seller_team_activity ADD COLUMN detail jsonb NOT NULL DEFAULT '{}';
ALTER TABLE public.seller_team_activity DROP CONSTRAINT seller_team_activity_action_check;
ALTER TABLE public.seller_team_activity ADD CONSTRAINT seller_team_activity_action_check CHECK(action IN ('invited','accepted','revoked','cancelled','permissions'));

CREATE FUNCTION public.valid_team_permissions(p_permissions text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(p_permissions <@ ARRAY['orders.read','orders.dispatch','returns.manage','messages.read','messages.write','sales.manage']::text[]
 AND cardinality(p_permissions)<=6 AND cardinality(p_permissions)=(SELECT count(DISTINCT p) FROM unnest(p_permissions) p)
 AND (NOT('orders.dispatch'=ANY(p_permissions)) OR 'orders.read'=ANY(p_permissions))
 AND (NOT('returns.manage'=ANY(p_permissions)) OR 'orders.read'=ANY(p_permissions))
 AND (NOT('messages.write'=ANY(p_permissions)) OR 'messages.read'=ANY(p_permissions))
 AND (NOT('sales.manage'=ANY(p_permissions)) OR 'messages.read'=ANY(p_permissions)),false);
$$;
ALTER TABLE public.seller_team_members ADD CONSTRAINT team_member_permissions_valid CHECK(public.valid_team_permissions(permissions));
ALTER TABLE public.seller_team_invites ADD CONSTRAINT team_invite_permissions_valid CHECK(public.valid_team_permissions(permissions));

CREATE FUNCTION public.assert_store_actor(p_seller uuid,p_actor text,p_permission text) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RETURN true;END IF;
 PERFORM 1 FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_actor AND NOT revoked AND p_permission=ANY(permissions) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Store permission required';END IF;
 RETURN true;
END $$;

CREATE FUNCTION public.create_team_invite(p_seller uuid,p_actor text,p_client uuid,p_email text,p_role text,p_permissions text[]) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb; invitation public.seller_team_invites%ROWTYPE; normalized text[];
BEGIN
 IF NOT public.valid_team_permissions(p_permissions) THEN RAISE EXCEPTION 'Invalid permissions';END IF;
 SELECT coalesce(array_agg(p ORDER BY p),'{}'::text[]) INTO normalized FROM unnest(p_permissions) p;
 result:=public.manage_seller_team(p_seller,p_actor,'invite',p_client,p_email,p_role,NULL);
 SELECT * INTO invitation FROM public.seller_team_invites WHERE id=(result->>'id')::uuid;
 IF (result->>'duplicate')::boolean THEN
  IF invitation.permissions IS DISTINCT FROM normalized THEN RAISE EXCEPTION 'Changed retry';END IF;
 ELSE
  UPDATE public.seller_team_invites SET permissions=normalized WHERE id=invitation.id;
  INSERT INTO public.seller_team_activity(seller_id,actor,action,subject,detail) VALUES(p_seller,p_actor,'permissions',invitation.email,jsonb_build_object('invitation',invitation.id,'permissions',normalized));
 END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.set_team_permissions(p_seller uuid,p_actor text,p_user text,p_revision integer,p_permissions text[]) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous text[];normalized text[];current_revision integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required';END IF;
 IF NOT public.valid_team_permissions(p_permissions) THEN RAISE EXCEPTION 'Invalid permissions';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_seller::text,7));
 SELECT permissions,access_revision INTO previous,current_revision FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_user AND NOT revoked FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT coalesce(array_agg(p ORDER BY p),'{}'::text[]) INTO normalized FROM unnest(p_permissions) p;
 IF previous=normalized AND current_revision IN(p_revision,p_revision+1) THEN RETURN true;END IF;
 IF p_revision IS NULL OR current_revision<>p_revision THEN RETURN false;END IF;
 UPDATE public.seller_team_members SET permissions=normalized WHERE seller_id=p_seller AND user_id=p_user;
 INSERT INTO public.seller_team_activity(seller_id,actor,action,subject,detail) VALUES(p_seller,p_actor,'permissions',p_user,jsonb_build_object('before',previous,'after',normalized));
 RETURN true;
END $$;

ALTER TABLE public.seller_instagram_replies ADD COLUMN actor_user_id text;
ALTER TABLE public.seller_whatsapp_replies ADD COLUMN actor_user_id text;
ALTER TABLE public.instagram_conversation_sales ADD COLUMN created_by text;
CREATE FUNCTION public.authorize_conversation_write() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE store_id uuid;
BEGIN
 IF TG_TABLE_NAME='instagram_conversation_sales' THEN
  IF NEW.created_by IS NOT NULL THEN PERFORM public.assert_store_actor(NEW.seller_id,NEW.created_by,'sales.manage');END IF;
 ELSIF NEW.actor_user_id IS NOT NULL THEN
  IF TG_TABLE_NAME='seller_instagram_replies' THEN SELECT seller_id INTO store_id FROM public.seller_instagram_connections WHERE id=NEW.connection_id;
  ELSE SELECT seller_id INTO store_id FROM public.seller_whatsapp_connections WHERE id=NEW.connection_id;END IF;
  PERFORM public.assert_store_actor(store_id,NEW.actor_user_id,'messages.write');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER team_instagram_reply_authorized BEFORE INSERT ON public.seller_instagram_replies FOR EACH ROW EXECUTE FUNCTION public.authorize_conversation_write();
CREATE TRIGGER team_whatsapp_reply_authorized BEFORE INSERT ON public.seller_whatsapp_replies FOR EACH ROW EXECUTE FUNCTION public.authorize_conversation_write();
CREATE TRIGGER team_sale_authorized BEFORE INSERT ON public.instagram_conversation_sales FOR EACH ROW EXECUTE FUNCTION public.authorize_conversation_write();
REVOKE ALL ON FUNCTION public.valid_team_permissions(text[]),public.assert_store_actor(uuid,text,text),public.create_team_invite(uuid,text,uuid,text,text,text[]),public.set_team_permissions(uuid,text,text,integer,text[]),public.authorize_conversation_write(),public.team_access_revision() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.valid_team_permissions(text[]),public.assert_store_actor(uuid,text,text),public.create_team_invite(uuid,text,uuid,text,text,text[]),public.set_team_permissions(uuid,text,text,integer,text[]),public.authorize_conversation_write(),public.team_access_revision() TO service_role;

CREATE OR REPLACE FUNCTION public.accept_seller_team_invite(p_invite uuid,p_user text,p_verified_emails text[])
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE invite public.seller_team_invites;
BEGIN
 SELECT * INTO invite FROM public.seller_team_invites WHERE id=p_invite;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(invite.seller_id::text,7));
 SELECT * INTO invite FROM public.seller_team_invites WHERE id=p_invite FOR UPDATE;
 IF NOT FOUND OR NOT(invite.email=ANY(p_verified_emails)) OR p_verified_emails IS NULL OR p_user IS NULL THEN RETURN NULL; END IF;
 IF invite.status='ACCEPTED' AND invite.accepted_by=p_user THEN
  IF EXISTS(SELECT 1 FROM public.seller_team_members WHERE seller_id=invite.seller_id AND user_id=p_user AND NOT revoked) THEN RETURN invite.seller_id; END IF;
  RETURN NULL;
 END IF;
 IF invite.status<>'PENDING' OR invite.expires_at<=now() OR EXISTS(SELECT 1 FROM public.sellers WHERE id=invite.seller_id AND user_id=p_user) THEN RETURN NULL; END IF;
 INSERT INTO public.seller_team_members(seller_id,user_id,role,permissions,display_email) VALUES(invite.seller_id,p_user,invite.role,invite.permissions,invite.email)
 ON CONFLICT(seller_id,user_id) DO UPDATE SET role=EXCLUDED.role,permissions=EXCLUDED.permissions,display_email=EXCLUDED.display_email,revoked=false;
 UPDATE public.seller_team_invites SET status='ACCEPTED',accepted_by=p_user WHERE id=invite.id;
 INSERT INTO public.seller_team_activity(seller_id,actor,action,subject) VALUES(invite.seller_id,p_user,'accepted',invite.id::text);
 RETURN invite.seller_id;
END $$;

CREATE OR REPLACE FUNCTION public.save_local_dispatch(p_seller uuid,p_actor text,p_order uuid,p_revision integer,p_responsible text,p_planned timestamptz,p_note text,p_out boolean) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; d public.order_local_dispatch%ROWTYPE; r integer;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'orders.dispatch');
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

CREATE OR REPLACE FUNCTION public.create_return_case(p_seller uuid,p_actor text,p_order uuid,p_item uuid,p_client uuid,p_kind text,p_quantity integer,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; i public.order_items%ROWTYPE;c public.order_return_cases%ROWTYPE; result uuid;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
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

CREATE OR REPLACE FUNCTION public.transition_return_case(p_seller uuid,p_actor text,p_case uuid,p_revision integer,p_state text,p_inspection text,p_restock boolean) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; c public.order_return_cases%ROWTYPE;i public.order_items%ROWTYPE;order_key uuid;received integer;r integer;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'returns.manage');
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

CREATE OR REPLACE FUNCTION public.set_conversation_stage(p_seller uuid,p_actor text,p_channel text,p_connection uuid,p_sender text,p_revision integer,p_stage text,p_note text) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.conversation_pipeline%ROWTYPE; next_revision integer;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'messages.write');
 IF p_stage NOT IN ('inquiry','quoting','awaiting_payment','paused','lost') OR p_note IS NULL OR char_length(p_note)>1000 THEN RAISE EXCEPTION 'Invalid stage'; END IF;
 IF NOT (
  (p_channel='instagram' AND EXISTS(SELECT 1 FROM public.seller_instagram_connections c JOIN public.seller_instagram_messages m ON m.connection_id=c.id WHERE c.id=p_connection AND c.seller_id=p_seller AND c.connected_at IS NOT NULL AND m.sender_id=p_sender)) OR
  (p_channel='whatsapp' AND EXISTS(SELECT 1 FROM public.seller_whatsapp_connections c JOIN public.seller_whatsapp_messages m ON m.connection_id=c.id WHERE c.id=p_connection AND c.seller_id=p_seller AND c.connected_at IS NOT NULL AND m.sender_id=p_sender))
 ) THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_seller::text||p_channel||p_connection::text||p_sender,8));
 SELECT * INTO previous FROM public.conversation_pipeline WHERE seller_id=p_seller AND channel=p_channel AND connection_id=p_connection AND sender_id=p_sender FOR UPDATE;
 IF FOUND THEN
  IF previous.stage=p_stage AND previous.note=p_note AND previous.revision IN (p_revision,p_revision+1) THEN RETURN previous.revision; END IF;
  IF previous.revision<>p_revision THEN RETURN NULL; END IF;
  next_revision:=previous.revision+1;
 ELSE
  IF p_revision<>0 THEN RETURN NULL; END IF;
  next_revision:=1;
 END IF;
 INSERT INTO public.conversation_pipeline(seller_id,channel,connection_id,sender_id,stage,note,revision)
 VALUES(p_seller,p_channel,p_connection,p_sender,p_stage,p_note,next_revision)
 ON CONFLICT(seller_id,channel,connection_id,sender_id) DO UPDATE SET stage=EXCLUDED.stage,note=EXCLUDED.note,revision=EXCLUDED.revision,updated_at=now();
 INSERT INTO public.conversation_pipeline_activity(seller_id,channel,connection_id,sender_id,actor,stage,note,revision) VALUES(p_seller,p_channel,p_connection,p_sender,p_actor,p_stage,p_note,next_revision);
 RETURN next_revision;
END $$;
