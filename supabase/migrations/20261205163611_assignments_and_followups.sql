ALTER TABLE public.seller_tasks ADD COLUMN assigned_to text;
ALTER TABLE public.seller_task_activity ADD COLUMN detail jsonb NOT NULL DEFAULT '{}';
ALTER TABLE public.seller_task_activity DROP CONSTRAINT seller_task_activity_action_check;
ALTER TABLE public.seller_task_activity ADD CONSTRAINT seller_task_activity_action_check CHECK(action IN('created','completed','reopened','assigned'));
ALTER TABLE public.conversation_pipeline ADD COLUMN assigned_to text,ADD COLUMN follow_up_at timestamptz;
ALTER TABLE public.conversation_pipeline_activity ADD COLUMN assigned_to text,ADD COLUMN follow_up_at timestamptz;
CREATE INDEX conversation_followup_due ON public.conversation_pipeline(seller_id,follow_up_at) WHERE follow_up_at IS NOT NULL;

CREATE FUNCTION public.assign_seller_task(p_seller uuid,p_actor text,p_task uuid,p_revision integer,p_assignee text) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE task public.seller_tasks%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner required';END IF;
 IF p_assignee IS NOT NULL AND p_assignee<>p_actor THEN
  PERFORM 1 FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_assignee AND role='operations' AND NOT revoked FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active operations member required';END IF;
 END IF;
 SELECT * INTO task FROM public.seller_tasks WHERE id=p_task AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR task.done THEN RETURN NULL;END IF;
 IF task.assigned_to IS NOT DISTINCT FROM p_assignee AND task.revision IN(p_revision,p_revision+1) THEN RETURN task.revision;END IF;
 IF task.revision<>p_revision THEN RETURN NULL;END IF;
 UPDATE public.seller_tasks SET assigned_to=p_assignee,revision=revision+1,updated_at=now() WHERE id=p_task RETURNING * INTO task;
 INSERT INTO public.seller_task_activity(task_id,seller_id,actor,action,revision,detail) VALUES(task.id,p_seller,p_actor,'assigned',task.revision,jsonb_build_object('assignedTo',p_assignee));
 RETURN task.revision;
END $$;
CREATE OR REPLACE FUNCTION public.team_set_task_done(p_seller uuid,p_user text,p_task uuid,p_revision integer,p_done boolean) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE task public.seller_tasks%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_user AND role='operations' AND NOT revoked FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO task FROM public.seller_tasks WHERE id=p_task AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR (task.assigned_to IS NOT NULL AND task.assigned_to<>p_user) THEN RETURN NULL;END IF;
 RETURN public.set_seller_task_done(p_seller,p_user,p_task,p_revision,p_done);
END $$;

CREATE FUNCTION public.set_conversation_followup(p_seller uuid,p_actor text,p_channel text,p_connection uuid,p_sender text,p_revision integer,p_stage text,p_note text,p_assignee text,p_followup timestamptz) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.conversation_pipeline%ROWTYPE;next_revision integer;
BEGIN
 PERFORM public.assert_store_actor(p_seller,p_actor,'messages.write');
 IF p_stage IS NULL OR p_stage NOT IN('inquiry','quoting','awaiting_payment','paused','lost') OR p_note IS NULL OR char_length(p_note)>1000 THEN RAISE EXCEPTION 'Invalid stage';END IF;
 IF p_assignee IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_assignee) THEN
  PERFORM 1 FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_assignee AND NOT revoked AND 'messages.write'=ANY(permissions) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active messaging member required';END IF;
 END IF;
 IF NOT ((p_channel='instagram' AND EXISTS(SELECT 1 FROM public.seller_instagram_connections c JOIN public.seller_instagram_messages m ON m.connection_id=c.id WHERE c.id=p_connection AND c.seller_id=p_seller AND c.connected_at IS NOT NULL AND m.sender_id=p_sender)) OR
 (p_channel='whatsapp' AND EXISTS(SELECT 1 FROM public.seller_whatsapp_connections c JOIN public.seller_whatsapp_messages m ON m.connection_id=c.id WHERE c.id=p_connection AND c.seller_id=p_seller AND c.connected_at IS NOT NULL AND m.sender_id=p_sender))) THEN RAISE EXCEPTION 'Conversation unavailable';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_seller::text||p_channel||p_connection::text||p_sender,8));
 SELECT * INTO previous FROM public.conversation_pipeline WHERE seller_id=p_seller AND channel=p_channel AND connection_id=p_connection AND sender_id=p_sender FOR UPDATE;
 IF FOUND THEN
  IF previous.stage=p_stage AND previous.note=p_note AND previous.assigned_to IS NOT DISTINCT FROM p_assignee AND previous.follow_up_at IS NOT DISTINCT FROM p_followup AND previous.revision IN(p_revision,p_revision+1) THEN RETURN previous.revision;END IF;
  IF previous.revision<>p_revision THEN RETURN NULL;END IF;
  next_revision:=previous.revision+1;
 ELSE
  IF p_revision<>0 THEN RETURN NULL;END IF;next_revision:=1;
 END IF;
 INSERT INTO public.conversation_pipeline(seller_id,channel,connection_id,sender_id,stage,note,revision,assigned_to,follow_up_at)
 VALUES(p_seller,p_channel,p_connection,p_sender,p_stage,p_note,next_revision,p_assignee,p_followup)
 ON CONFLICT(seller_id,channel,connection_id,sender_id) DO UPDATE SET stage=EXCLUDED.stage,note=EXCLUDED.note,revision=EXCLUDED.revision,assigned_to=EXCLUDED.assigned_to,follow_up_at=EXCLUDED.follow_up_at,updated_at=now();
 INSERT INTO public.conversation_pipeline_activity(seller_id,channel,connection_id,sender_id,actor,stage,note,revision,assigned_to,follow_up_at) VALUES(p_seller,p_channel,p_connection,p_sender,p_actor,p_stage,p_note,next_revision,p_assignee,p_followup);
 RETURN next_revision;
END $$;
REVOKE ALL ON FUNCTION public.assign_seller_task(uuid,text,uuid,integer,text),public.set_conversation_followup(uuid,text,text,uuid,text,integer,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assign_seller_task(uuid,text,uuid,integer,text),public.set_conversation_followup(uuid,text,text,uuid,text,integer,text,text,text,timestamptz) TO service_role;
