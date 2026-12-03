CREATE TABLE public.seller_team_members (
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,user_id text NOT NULL,
 role text NOT NULL CHECK(role IN ('support','operations')),revoked boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(seller_id,user_id)
);
CREATE INDEX seller_team_user ON public.seller_team_members(user_id,seller_id);
CREATE TABLE public.seller_team_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 client_id uuid NOT NULL,email text NOT NULL CHECK(email=lower(trim(email)) AND char_length(email) BETWEEN 3 AND 254),
 role text NOT NULL CHECK(role IN ('support','operations')),status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REVOKED')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',created_at timestamptz NOT NULL DEFAULT now(),accepted_by text,
 UNIQUE(seller_id,client_id)
);
CREATE UNIQUE INDEX seller_team_pending_email ON public.seller_team_invites(seller_id,email) WHERE status='PENDING';
CREATE INDEX seller_team_invite_email ON public.seller_team_invites(email,status);
CREATE TABLE public.seller_team_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 actor text NOT NULL,action text NOT NULL CHECK(action IN ('invited','accepted','revoked','cancelled')),subject text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_team_activity_seller ON public.seller_team_activity(seller_id,created_at DESC);
ALTER TABLE public.seller_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_team_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_team_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_team_members,public.seller_team_invites,public.seller_team_activity FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.seller_team_members,public.seller_team_invites TO service_role;
GRANT SELECT,INSERT ON public.seller_team_activity TO service_role;
GRANT USAGE ON SEQUENCE public.seller_team_activity_id_seq TO service_role;

CREATE FUNCTION public.manage_seller_team(p_seller uuid,p_actor text,p_action text,p_client uuid DEFAULT NULL,p_email text DEFAULT NULL,p_role text DEFAULT NULL,p_target text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE invite public.seller_team_invites;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_seller::text,7));
 IF p_action='invite' THEN
  SELECT * INTO invite FROM public.seller_team_invites WHERE seller_id=p_seller AND client_id=p_client;
  IF FOUND THEN
   IF invite.email IS DISTINCT FROM lower(trim(p_email)) OR invite.role IS DISTINCT FROM p_role THEN RAISE EXCEPTION 'Changed retry'; END IF;
   RETURN jsonb_build_object('id',invite.id,'duplicate',true);
  END IF;
  IF p_client IS NULL OR p_email IS NULL OR p_role IS NULL OR p_role NOT IN ('support','operations') THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
  UPDATE public.seller_team_invites SET status='REVOKED' WHERE seller_id=p_seller AND email=lower(trim(p_email)) AND status='PENDING' AND expires_at<=now();
  INSERT INTO public.seller_team_invites(seller_id,client_id,email,role) VALUES(p_seller,p_client,lower(trim(p_email)),p_role) RETURNING * INTO invite;
  INSERT INTO public.seller_team_activity(seller_id,actor,action,subject) VALUES(p_seller,p_actor,'invited',invite.email);
  RETURN jsonb_build_object('id',invite.id,'duplicate',false);
 ELSIF p_action='revoke' THEN
  UPDATE public.seller_team_members SET revoked=true WHERE seller_id=p_seller AND user_id=p_target AND NOT revoked;
  IF FOUND THEN INSERT INTO public.seller_team_activity(seller_id,actor,action,subject) VALUES(p_seller,p_actor,'revoked',p_target); END IF;
 ELSIF p_action='cancel' THEN
  UPDATE public.seller_team_invites SET status='REVOKED' WHERE seller_id=p_seller AND id::text=p_target AND status='PENDING';
  IF FOUND THEN INSERT INTO public.seller_team_activity(seller_id,actor,action,subject) VALUES(p_seller,p_actor,'cancelled',p_target); END IF;
 ELSE RAISE EXCEPTION 'Invalid action'; END IF;
 RETURN jsonb_build_object('saved',true);
END $$;

CREATE FUNCTION public.accept_seller_team_invite(p_invite uuid,p_user text,p_verified_emails text[])
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE invite public.seller_team_invites;
BEGIN
 SELECT * INTO invite FROM public.seller_team_invites WHERE id=p_invite FOR UPDATE;
 IF NOT FOUND OR NOT(invite.email=ANY(p_verified_emails)) OR p_verified_emails IS NULL OR p_user IS NULL THEN RETURN NULL; END IF;
 IF invite.status='ACCEPTED' AND invite.accepted_by=p_user THEN RETURN invite.seller_id; END IF;
 IF invite.status<>'PENDING' OR invite.expires_at<=now() OR EXISTS(SELECT 1 FROM public.sellers WHERE id=invite.seller_id AND user_id=p_user) THEN RETURN NULL; END IF;
 INSERT INTO public.seller_team_members(seller_id,user_id,role) VALUES(invite.seller_id,p_user,invite.role)
 ON CONFLICT(seller_id,user_id) DO UPDATE SET role=EXCLUDED.role,revoked=false;
 UPDATE public.seller_team_invites SET status='ACCEPTED',accepted_by=p_user WHERE id=invite.id;
 INSERT INTO public.seller_team_activity(seller_id,actor,action,subject) VALUES(invite.seller_id,p_user,'accepted',invite.id::text);
 RETURN invite.seller_id;
END $$;

CREATE FUNCTION public.team_set_task_done(p_seller uuid,p_user text,p_task uuid,p_revision integer,p_done boolean)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.seller_team_members WHERE seller_id=p_seller AND user_id=p_user AND role='operations' AND NOT revoked FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN public.set_seller_task_done(p_seller,p_user,p_task,p_revision,p_done);
END $$;
REVOKE ALL ON FUNCTION public.manage_seller_team(uuid,text,text,uuid,text,text,text),public.accept_seller_team_invite(uuid,text,text[]),public.team_set_task_done(uuid,text,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_seller_team(uuid,text,text,uuid,text,text,text),public.accept_seller_team_invite(uuid,text,text[]),public.team_set_task_done(uuid,text,uuid,integer,boolean) TO service_role;
