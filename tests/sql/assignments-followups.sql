BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE s uuid;task uuid;c uuid;actor text:='owner_'||gen_random_uuid();a text:='member_a_'||gen_random_uuid();b text:='member_b_'||gen_random_uuid();due timestamptz:=now()+interval '1 day';r integer;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES(actor,'assign_'||replace(gen_random_uuid()::text,'-',''),'Assignment fixture') RETURNING id INTO s;
 INSERT INTO public.seller_team_members(seller_id,user_id,role,permissions) VALUES(s,a,'operations',ARRAY['messages.read','messages.write']),(s,b,'operations',ARRAY['messages.read','messages.write']);
 task:=(public.create_seller_task(s,actor,gen_random_uuid(),'Fixture','',NULL)->>'id')::uuid;
 r:=public.assign_seller_task(s,actor,task,1,a);
 IF r<>2 OR public.assign_seller_task(s,actor,task,1,a)<>2 THEN RAISE EXCEPTION 'Assignment retry failed';END IF;
 IF public.team_set_task_done(s,b,task,2,true) IS NOT NULL THEN RAISE EXCEPTION 'Other assignee completed task';END IF;
 IF public.assign_seller_task(s,actor,task,1,b) IS NOT NULL THEN RAISE EXCEPTION 'Stale assignment accepted';END IF;
 IF public.team_set_task_done(s,a,task,2,true)<>3 THEN RAISE EXCEPTION 'Assignee could not complete task';END IF;
 INSERT INTO public.seller_instagram_connections(seller_id,instagram_account_id,username,connected_at) VALUES(s,gen_random_uuid()::text,'fixture',now()) RETURNING id INTO c;
 INSERT INTO public.seller_instagram_messages(connection_id,message_id,sender_id,message_text,sent_at) VALUES(c,'fixture','123456','Rollback fixture',now());
 r:=public.set_conversation_followup(s,actor,'instagram',c,'123456',0,'quoting','Next step',a,due);
 IF r<>1 OR public.set_conversation_followup(s,actor,'instagram',c,'123456',0,'quoting','Next step',a,due)<>1 THEN RAISE EXCEPTION 'Follow-up retry failed';END IF;
 IF public.set_conversation_followup(s,b,'instagram',c,'123456',0,'lost','Stale',b,due) IS NOT NULL THEN RAISE EXCEPTION 'Stale follow-up accepted';END IF;
 r:=public.set_conversation_followup(s,b,'instagram',c,'123456',1,'quoting','Next step',b,due);
 IF r<>2 THEN RAISE EXCEPTION 'Assignment-only change lost';END IF;
 PERFORM public.set_conversation_stage(s,actor,'instagram',c,'123456',2,'awaiting_payment','Legacy client');
 IF (SELECT assigned_to FROM public.conversation_pipeline WHERE seller_id=s)<>b THEN RAISE EXCEPTION 'Legacy client wiped assignment';END IF;
 UPDATE public.seller_team_members SET revoked=true WHERE seller_id=s AND user_id=b;
 BEGIN
  PERFORM public.set_conversation_followup(s,actor,'instagram',c,'123456',3,'quoting','Invalid assignee',b,due);
  RAISE EXCEPTION 'Revoked assignee accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Active messaging member required' THEN RAISE;END IF;END;
 IF public.team_set_task_done(s,b,task,3,false) IS NOT NULL THEN RAISE EXCEPTION 'Revoked user changed task';END IF;
 IF has_function_privilege('anon','public.assign_seller_task(uuid,text,uuid,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'Assignment function exposed';END IF;
END $$;
SELECT 'PASS: task assignment, permissions, revocation, follow-up revision, retry, legacy compatibility' AS verification;
ROLLBACK;
