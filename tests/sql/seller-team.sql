BEGIN;
DO $$
DECLARE s uuid; other uuid; inv uuid; result jsonb; task uuid;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES('team_owner','team_'||replace(gen_random_uuid()::text,'-',''),'Team fixture') RETURNING id INTO s;
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES('other_owner','other_'||replace(gen_random_uuid()::text,'-',''),'Other fixture') RETURNING id INTO other;
 result:=public.manage_seller_team(s,'team_owner','invite',gen_random_uuid(),'operator@example.test','operations'); inv:=(result->>'id')::uuid;
 IF public.accept_seller_team_invite(inv,'operator',ARRAY['wrong@example.test']) IS NOT NULL THEN RAISE EXCEPTION 'Wrong email accepted'; END IF;
 IF public.accept_seller_team_invite(inv,'operator',ARRAY['operator@example.test']) IS DISTINCT FROM s THEN RAISE EXCEPTION 'Valid invite failed'; END IF;
 IF public.accept_seller_team_invite(inv,'operator',ARRAY['operator@example.test']) IS DISTINCT FROM s THEN RAISE EXCEPTION 'Accept retry failed'; END IF;
 result:=public.create_seller_task(s,'team_owner',gen_random_uuid(),'Team test','Synthetic',NULL); task:=(result->>'id')::uuid;
 IF public.team_set_task_done(other,'operator',task,1,true) IS NOT NULL THEN RAISE EXCEPTION 'Other store permitted'; END IF;
 IF public.team_set_task_done(s,'operator',task,1,true)<>2 THEN RAISE EXCEPTION 'Operator blocked'; END IF;
 result:=public.manage_seller_team(s,'team_owner','invite',gen_random_uuid(),'operator@example.test','operations');
 PERFORM public.manage_seller_team(s,'team_owner','revoke',NULL,NULL,NULL,'operator');
 PERFORM public.accept_seller_team_invite(inv,'operator',ARRAY['operator@example.test']);
 IF public.accept_seller_team_invite((result->>'id')::uuid,'operator',ARRAY['operator@example.test']) IS NOT NULL THEN RAISE EXCEPTION 'Pending reinvitation bypassed revoke'; END IF;
 IF public.team_set_task_done(s,'operator',task,2,false) IS NOT NULL THEN RAISE EXCEPTION 'Revocation bypassed'; END IF;
 result:=public.manage_seller_team(s,'team_owner','invite',gen_random_uuid(),'reader@example.test','support'); inv:=(result->>'id')::uuid;
 PERFORM public.accept_seller_team_invite(inv,'reader',ARRAY['reader@example.test']);
 IF public.team_set_task_done(s,'reader',task,2,false) IS NOT NULL THEN RAISE EXCEPTION 'Reader mutated task'; END IF;
 BEGIN
  PERFORM public.manage_seller_team(s,'reader','invite',gen_random_uuid(),'bad@example.test','operations'); RAISE EXCEPTION 'non_owner_invited';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM='non_owner_invited' THEN RAISE; END IF; END;
 result:=public.manage_seller_team(s,'team_owner','invite',gen_random_uuid(),'expired@example.test','support');inv:=(result->>'id')::uuid;
 UPDATE public.seller_team_invites SET expires_at=now()-interval '1 day' WHERE id=inv;
 IF public.accept_seller_team_invite(inv,'expired',ARRAY['expired@example.test']) IS NOT NULL THEN RAISE EXCEPTION 'Expired invite accepted'; END IF;
 IF has_table_privilege('anon','public.seller_team_members','SELECT') OR has_function_privilege('authenticated','public.accept_seller_team_invite(uuid,text,text[])','EXECUTE') THEN RAISE EXCEPTION 'Team exposed directly'; END IF;
END $$;
SELECT 'PASS: verified-email binding, role restriction, tenant isolation, revocation, replay and expiry' AS verification;
ROLLBACK;
