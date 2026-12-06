BEGIN;
DO $$
DECLARE s uuid;c uuid;actor text:='pipeline_'||gen_random_uuid(); r integer; n integer;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES(actor,'pipe_'||replace(gen_random_uuid()::text,'-',''),'Pipeline fixture') RETURNING id INTO s;
 INSERT INTO public.seller_instagram_connections(seller_id,instagram_account_id,username,connected_at) VALUES(s,gen_random_uuid()::text,'fixture',now()) RETURNING id INTO c;
 INSERT INTO public.seller_instagram_messages(connection_id,message_id,sender_id,message_text,sent_at) VALUES(c,'fixture','123456','Internal fixture',now());
 r:=public.set_conversation_stage(s,actor,'instagram',c,'123456',0,'quoting','Preparing quote');
 IF r<>1 THEN RAISE EXCEPTION 'Initial stage missing'; END IF;
 r:=public.set_conversation_stage(s,actor,'instagram',c,'123456',0,'quoting','Preparing quote');
 IF r<>1 THEN RAISE EXCEPTION 'Retry not idempotent'; END IF;
 IF public.set_conversation_stage(s,actor,'instagram',c,'123456',0,'lost','Changed') IS NOT NULL THEN RAISE EXCEPTION 'Stale update accepted'; END IF;
 SELECT count(*) INTO n FROM public.conversation_pipeline_activity WHERE seller_id=s;
 IF n<>1 THEN RAISE EXCEPTION 'Duplicate history'; END IF;
 BEGIN
  PERFORM public.set_conversation_stage(s,'other-user','instagram',c,'123456',1,'lost','Attack');
  RAISE EXCEPTION 'Wrong owner accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN('Owner required','Store permission required') THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.set_conversation_stage(s,actor,'instagram',c,'999999',0,'lost','Missing thread');
  RAISE EXCEPTION 'Invented thread accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Conversation unavailable' THEN RAISE; END IF; END;
 IF (public.conversation_conversion(s,'instagram',c)->>'conversations')::integer<>1 OR (public.conversation_conversion(s,'instagram',c)->>'converted')::integer<>0 THEN RAISE EXCEPTION 'Wrong conversion denominator'; END IF;
 IF has_table_privilege('anon','public.conversation_pipeline','SELECT') THEN RAISE EXCEPTION 'Private stages exposed'; END IF;
END $$;
SELECT 'PASS: conversation ownership, revision, retry, audit and denominator' AS verification;
ROLLBACK;
