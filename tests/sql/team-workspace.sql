BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE s uuid;actor text:='workspace_owner_'||gen_random_uuid();member text:='workspace_member_'||gen_random_uuid();v jsonb;inv uuid;c uuid;rev integer;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES(actor,'ws_'||replace(gen_random_uuid()::text,'-',''),'Workspace fixture') RETURNING id INTO s;
 v:=public.manage_seller_team(s,actor,'invite',gen_random_uuid(),'legacy@example.test','operations');inv:=(v->>'id')::uuid;
 PERFORM public.accept_seller_team_invite(inv,member,ARRAY['legacy@example.test']);
 BEGIN PERFORM public.assert_store_actor(s,member,'orders.read');RAISE EXCEPTION 'Legacy access expanded';EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Store permission required' THEN RAISE;END IF;END;
 IF public.set_team_permissions(s,actor,member,1,ARRAY['messages.read','messages.write']) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit permissions missing';END IF;
 PERFORM public.assert_store_actor(s,member,'messages.write');
 SELECT access_revision INTO rev FROM public.seller_team_members WHERE seller_id=s AND user_id=member;
 IF rev<>2 THEN RAISE EXCEPTION 'Access revision missing';END IF;
 IF public.set_team_permissions(s,actor,member,1,ARRAY['orders.read']) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Stale permission overwrite';END IF;
 INSERT INTO public.seller_instagram_connections(seller_id,instagram_account_id,username,connected_at) VALUES(s,gen_random_uuid()::text,'fixture',now()) RETURNING id INTO c;
 INSERT INTO public.seller_instagram_replies(connection_id,client_id,recipient_id,message_text,actor_user_id) VALUES(c,gen_random_uuid(),'123','Internal fixture; not sent',member);
 PERFORM public.manage_seller_team(s,actor,'revoke',NULL,NULL,NULL,member);
 BEGIN INSERT INTO public.seller_instagram_replies(connection_id,client_id,recipient_id,message_text,actor_user_id) VALUES(c,gen_random_uuid(),'123','Revoked fixture; not sent',member);RAISE EXCEPTION 'Revoked reply accepted';EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Store permission required' THEN RAISE;END IF;END;
 v:=public.create_team_invite(s,actor,gen_random_uuid(),'new@example.test','support',ARRAY['orders.read','returns.manage']);inv:=(v->>'id')::uuid;
 IF public.accept_seller_team_invite(inv,'wrong-user',ARRAY['other@example.test']) IS NOT NULL THEN RAISE EXCEPTION 'Wrong recipient accepted';END IF;
 PERFORM public.accept_seller_team_invite(inv,'return-member',ARRAY['new@example.test']);
 PERFORM public.assert_store_actor(s,'return-member','returns.manage');
 BEGIN PERFORM public.assert_store_actor(s,'return-member','orders.dispatch');RAISE EXCEPTION 'Return permission expanded';EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Store permission required' THEN RAISE;END IF;END;
 IF has_function_privilege('authenticated','public.assert_store_actor(uuid,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Public permission resolver exposed';END IF;
END $$;
SELECT 'PASS: actual service-role permissions, legacy isolation, explicit acceptance, actor, revision and revocation' AS verification;
ROLLBACK;
