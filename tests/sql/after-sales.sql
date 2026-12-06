BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE s uuid;p uuid;v uuid;o uuid;i uuid;c uuid;r uuid;client uuid:=gen_random_uuid();actor text:='after_sales_'||gen_random_uuid();pin text;result jsonb;n integer;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES(actor,'qa_'||replace(gen_random_uuid()::text,'-',''),'Rollback fixture') RETURNING id INTO s;
 INSERT INTO public.products(seller_id,title,price,currency,stock,delivery_options) VALUES(s,'Exchange fixture',100,'MXN',8,ARRAY['coordinated','shipping']) RETURNING id INTO p;
 INSERT INTO public.product_variants(product_id,label,stock) VALUES(p,'Variant',8) RETURNING id INTO v;
 INSERT INTO public.orders(order_number,seller_id,buyer_name,buyer_email,buyer_phone,shipping_address,amount,buyer_token_hash,delivery_method,status,payment_status,stock_reservation_confirmed) VALUES('QA-'||gen_random_uuid(),s,'Fixture','fixture@example.test','0000000000','{}',200,repeat('a',64),'coordinated','COMPLETED','SUCCEEDED',true) RETURNING id INTO o;
 INSERT INTO public.order_items(order_id,product_id,variant_id,title,unit_price,quantity,line_total) VALUES(o,p,v,'Fixture',100,2,200) RETURNING id INTO i;
 c:=public.request_buyer_return(o,i,client,'exchange',1,'Fixture exchange');
 IF public.request_buyer_return(o,i,client,'exchange',1,'Fixture exchange')<>c THEN RAISE EXCEPTION 'Duplicate buyer case';END IF;
 IF (SELECT status::text FROM public.orders WHERE id=o)<>'DISPUTED' OR NOT EXISTS(SELECT 1 FROM public.disputes WHERE order_id=o AND status='OPEN') THEN RAISE EXCEPTION 'Missing dispute hold';END IF;
 BEGIN
  UPDATE public.orders SET settlement_status='PROCESSING' WHERE id=o;
  RAISE EXCEPTION 'Settlement bypassed buyer return';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Buyer return requires resolution before settlement' THEN RAISE;END IF;END;
 BEGIN
  PERFORM public.request_buyer_return(o,i,gen_random_uuid(),'return',2,'Too many units');
  RAISE EXCEPTION 'Overlapping return allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Quantity already requested' THEN RAISE;END IF;END;
 BEGIN
  PERFORM public.request_buyer_return(o,gen_random_uuid(),gen_random_uuid(),'return',1,'Foreign item');
  RAISE EXCEPTION 'Foreign item allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid request' THEN RAISE;END IF;END;
 PERFORM public.update_return_instructions(s,actor,c,1,'meetup','Agree meeting before returning','Review approved');
 PERFORM public.transition_return_case(s,actor,c,2,'APPROVED','Private inspection',false);
 PERFORM public.transition_return_case(s,actor,c,3,'RECEIVED','Inspected sellable',true);
 IF (SELECT stock FROM public.products WHERE id=p)<>9 THEN RAISE EXCEPTION 'Receipt missing';END IF;
 BEGIN
  PERFORM public.transition_return_case(s,actor,c,4,'CLOSED','Premature closure',true);
  RAISE EXCEPTION 'Unfulfilled exchange closed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Deliver replacement or complete refund before closing' THEN RAISE;END IF;END;
 r:=public.reserve_order_replacement(s,actor,c,p,v,'meetup');
 IF public.reserve_order_replacement(s,actor,c,p,v,'meetup')<>r OR (SELECT stock FROM public.products WHERE id=p)<>8 OR (SELECT stock FROM public.product_variants WHERE id=v)<>8 THEN RAISE EXCEPTION 'Replacement not reserved once';END IF;
 SELECT delivery_pin INTO pin FROM public.order_replacements WHERE id=r;
 IF pin IS NULL OR pin!~'^[0-9]{6}$' THEN RAISE EXCEPTION 'Missing cryptographic PIN';END IF;
 FOR n IN 1..5 LOOP
  result:=public.complete_order_replacement(s,actor,r,CASE WHEN pin='000000' THEN '000001' ELSE '000000' END);
  IF (result->>'success')::boolean THEN RAISE EXCEPTION 'Wrong PIN accepted';END IF;
 END LOOP;
 result:=public.complete_order_replacement(s,actor,r,pin);
 IF result->>'error'<>'PIN_LOCKED' THEN RAISE EXCEPTION 'Missing PIN lock';END IF;
 UPDATE public.order_replacements SET locked_until=now()-interval '1 minute' WHERE id=r;
 result:=public.complete_order_replacement(s,actor,r,pin);
 IF NOT (result->>'success')::boolean THEN RAISE EXCEPTION 'Correct PIN rejected';END IF;
 PERFORM public.complete_order_replacement(s,actor,r,pin);
 IF (SELECT count(*) FROM public.order_operation_activity WHERE order_id=o AND action='replacement_delivered')<>1 THEN RAISE EXCEPTION 'Repeated delivery audit';END IF;
 PERFORM public.transition_return_case(s,actor,c,4,'CLOSED','Replacement received',true);
 IF (SELECT payment_status::text FROM public.orders WHERE id=o)<>'SUCCEEDED' OR EXISTS(SELECT 1 FROM public.payments WHERE order_id=o) THEN RAISE EXCEPTION 'Exchange mutated payments';END IF;
 c:=public.request_buyer_return(o,i,gen_random_uuid(),'exchange',1,'Second unit exchange');
 PERFORM public.transition_return_case(s,actor,c,1,'APPROVED','Approved',false);
 PERFORM public.transition_return_case(s,actor,c,2,'RECEIVED','Not sellable',false);
 r:=public.reserve_order_replacement(s,actor,c,p,v,'meetup');
 PERFORM public.cancel_order_replacement(s,actor,r);
 PERFORM public.cancel_order_replacement(s,actor,r);
 IF (SELECT stock FROM public.products WHERE id=p)<>8 OR (SELECT stock FROM public.product_variants WHERE id=v)<>8 THEN RAISE EXCEPTION 'Cancellation restored twice';END IF;
 client:=gen_random_uuid();
 r:=public.prepare_order_replacement(s,actor,c,p,v,'meetup',client);
 IF (SELECT stock FROM public.products WHERE id=p)<>7 THEN RAISE EXCEPTION 'New preparation missing';END IF;
 n:=(SELECT revision FROM public.order_replacements WHERE id=r);
 PERFORM public.change_order_replacement(s,actor,r,n,'cancel',NULL);
 PERFORM public.prepare_order_replacement(s,actor,c,p,v,'meetup',gen_random_uuid());
 IF public.change_order_replacement(s,actor,r,n,'cancel',NULL) IS NOT NULL THEN RAISE EXCEPTION 'Old cancellation changed new generation';END IF;
 PERFORM public.prepare_order_replacement(s,actor,c,p,v,'meetup',client);
 IF (SELECT stock FROM public.products WHERE id=p)<>7 THEN RAISE EXCEPTION 'Old retry repeated stock deduction';END IF;
 PERFORM public.change_order_replacement(s,actor,r,(SELECT revision FROM public.order_replacements WHERE id=r),'cancel',NULL);
 IF has_table_privilege('anon','public.order_replacements','SELECT') OR has_table_privilege('authenticated','public.after_sale_shipments','SELECT') OR has_function_privilege('anon','public.request_buyer_return(uuid,uuid,uuid,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'After sales exposed';END IF;
END $$;
SELECT 'PASS: buyer case, order binding, financial hold, quantity, replacement stock, PIN lock, retries, private access' AS verification;
ROLLBACK;
