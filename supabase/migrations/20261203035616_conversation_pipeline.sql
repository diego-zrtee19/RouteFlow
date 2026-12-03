CREATE TABLE public.conversation_pipeline (
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 channel text NOT NULL CHECK(channel IN ('instagram','whatsapp')), connection_id uuid NOT NULL,
 sender_id text NOT NULL,stage text NOT NULL CHECK(stage IN ('inquiry','quoting','awaiting_payment','paused','lost')),
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=1000), revision integer NOT NULL CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(seller_id,channel,connection_id,sender_id)
);
CREATE TABLE public.conversation_pipeline_activity (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 channel text NOT NULL,connection_id uuid NOT NULL,sender_id text NOT NULL,actor text NOT NULL,
 stage text NOT NULL,note text NOT NULL,revision integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversation_pipeline_history ON public.conversation_pipeline_activity(seller_id,channel,connection_id,sender_id,created_at DESC);
ALTER TABLE public.conversation_pipeline ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_pipeline_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation_pipeline, public.conversation_pipeline_activity FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.conversation_pipeline TO service_role;
GRANT SELECT,INSERT ON public.conversation_pipeline_activity TO service_role;
CREATE FUNCTION public.set_conversation_stage(p_seller uuid,p_actor text,p_channel text,p_connection uuid,p_sender text,p_revision integer,p_stage text,p_note text) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.conversation_pipeline%ROWTYPE; next_revision integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required'; END IF;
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
REVOKE ALL ON FUNCTION public.set_conversation_stage(uuid,text,text,uuid,text,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_conversation_stage(uuid,text,text,uuid,text,integer,text,text) TO service_role;

CREATE FUNCTION public.conversation_conversion(p_seller uuid,p_channel text,p_connection uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH threads AS (
  SELECT DISTINCT m.sender_id FROM public.seller_instagram_messages m JOIN public.seller_instagram_connections c ON c.id=m.connection_id WHERE p_channel='instagram' AND c.id=p_connection AND c.seller_id=p_seller
  UNION
  SELECT DISTINCT m.sender_id FROM public.seller_whatsapp_messages m JOIN public.seller_whatsapp_connections c ON c.id=m.connection_id WHERE p_channel='whatsapp' AND c.id=p_connection AND c.seller_id=p_seller
 ), paid AS (
  SELECT DISTINCT s.sender_id FROM public.instagram_conversation_sales s JOIN public.orders o ON o.id=s.order_id AND o.seller_id=s.seller_id
  WHERE s.seller_id=p_seller AND s.channel=p_channel AND (CASE WHEN p_channel='instagram' THEN s.connection_id ELSE s.whatsapp_connection_id END)=p_connection AND o.payment_status::text='SUCCEEDED'
 ) SELECT jsonb_build_object('conversations',(SELECT count(*) FROM threads),'converted',(SELECT count(*) FROM threads t JOIN paid p USING(sender_id)));
$$;
REVOKE ALL ON FUNCTION public.conversation_conversion(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.conversation_conversion(uuid,text,uuid) TO service_role;
