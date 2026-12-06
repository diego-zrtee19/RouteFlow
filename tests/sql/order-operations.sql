BEGIN;
DO $$
DECLARE s uuid;p uuid;v uuid;o uuid;i uuid;c uuid;c2 uuid;client uuid:=gen_random_uuid();actor text:='operations_'||gen_random_uuid();r integer;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES(actor,'ops_'||replace(gen_random_uuid()::text,'-',''),'Operations fixture') RETURNING id INTO s;
 INSERT INTO public.products(seller_id,title,price,currency,stock) VALUES(s,'Return fixture',100,'MXN',8) RETURNING id INTO p;
 INSERT INTO public.product_variants(product_id,label,stock) VALUES(p,'Variant fixture',8) RETURNING id INTO v;
 INSERT INTO public.orders(order_number,seller_id,buyer_name,buyer_email,buyer_phone,shipping_address,amount,buyer_token_hash,delivery_method,status,payment_status,stock_reservation_confirmed) VALUES('OPS-'||gen_random_uuid(),s,'Fixture','fixture@example.test','0000000000','{}',200,repeat('a',64),'coordinated','PAID','SUCCEEDED',true) RETURNING id INTO o;
 INSERT INTO public.order_items(order_id,product_id,variant_id,title,unit_price,quantity,line_total) VALUES(o,p,v,'Return fixture',100,2,200) RETURNING id INTO i;
 r:=public.save_local_dispatch(s,actor,o,0,'Test driver',now(),'Internal fixture',true);
 IF r<>1 OR (SELECT status::text FROM public.orders WHERE id=o)<>'PAID' THEN RAISE EXCEPTION 'Dispatch altered order'; END IF;
 IF public.save_local_dispatch(s,actor,o,0,'Other driver',now(),'Stale',true) IS NOT NULL THEN RAISE EXCEPTION 'Stale dispatch accepted'; END IF;
 UPDATE public.orders SET status='COMPLETED' WHERE id=o;
 c:=public.create_return_case(s,actor,o,i,client,'return',1,'Fixture reason');
 IF public.create_return_case(s,actor,o,i,client,'return',1,'Fixture reason')<>c THEN RAISE EXCEPTION 'Duplicate request'; END IF;
 BEGIN
  PERFORM public.transition_return_case(s,actor,c,1,'RECEIVED','Premature receipt',true);
  RAISE EXCEPTION 'Skipped approval';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Invalid transition' THEN RAISE; END IF; END;
 PERFORM public.transition_return_case(s,actor,c,1,'APPROVED','Approved by fixture',false);
 IF (SELECT stock FROM public.products WHERE id=p)<>8 THEN RAISE EXCEPTION 'Approval restored stock'; END IF;
 PERFORM public.transition_return_case(s,actor,c,2,'RECEIVED','Inspected and sellable',true);
 PERFORM public.transition_return_case(s,actor,c,2,'RECEIVED','Inspected and sellable',true);
 IF (SELECT stock FROM public.products WHERE id=p)<>9 OR (SELECT stock FROM public.product_variants WHERE id=v)<>9 THEN RAISE EXCEPTION 'Stock not restored once'; END IF;
 PERFORM public.transition_return_case(s,actor,c,3,'CLOSED','Closed fixture',true);
 c2:=public.create_return_case(s,actor,o,i,gen_random_uuid(),'exchange',2,'Overlapping request');
 PERFORM public.transition_return_case(s,actor,c2,1,'APPROVED','Approved fixture',false);
 BEGIN
  PERFORM public.transition_return_case(s,actor,c2,2,'RECEIVED','Too many units',true);
  RAISE EXCEPTION 'Excess return accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'Quantity already received' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.transition_return_case(s,'other-user',c2,2,'REJECTED','Attack',false);
  RAISE EXCEPTION 'Wrong owner accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN('Owner required','Store permission required') THEN RAISE; END IF; END;
 IF (SELECT payment_status::text FROM public.orders WHERE id=o)<>'SUCCEEDED' THEN RAISE EXCEPTION 'Return changed payment'; END IF;
 IF has_table_privilege('anon','public.order_return_cases','SELECT') THEN RAISE EXCEPTION 'Private cases exposed'; END IF;
END $$;
SELECT 'PASS: dispatch, return transitions, variant stock once, limits and private access' AS verification;
ROLLBACK;
