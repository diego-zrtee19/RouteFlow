BEGIN;
DO $$
DECLARE s uuid;p uuid;o uuid;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES('snapshot_'||gen_random_uuid(),'snap_'||replace(gen_random_uuid()::text,'-',''),'Snapshot fixture') RETURNING id INTO s;
 INSERT INTO public.products(seller_id,title,price,currency,stock) VALUES(s,'Cost test',100,'MXN',10) RETURNING id INTO p;
 INSERT INTO public.product_business_details(product_id,seller_id,sku,unit_cost,condition,low_stock_threshold) VALUES(p,s,'SNAP',30,'new',3);
 INSERT INTO public.orders(order_number,seller_id,buyer_name,buyer_email,buyer_phone,shipping_address,amount,buyer_token_hash) VALUES('SNAP-'||gen_random_uuid(),s,'Fixture','fixture@example.test','0000000000','{}',200,repeat('a',64)) RETURNING id INTO o;
 INSERT INTO public.order_items(order_id,product_id,title,unit_price,quantity,line_total) VALUES(o,p,'Cost test',100,2,200);
 UPDATE public.orders SET payment_status='SUCCEEDED' WHERE id=o;
 IF NOT EXISTS(SELECT 1 FROM public.order_merchandise_costs WHERE order_id=o AND complete AND total_cost=60) THEN RAISE EXCEPTION 'Cost snapshot missing'; END IF;
 UPDATE public.product_business_details SET unit_cost=99 WHERE product_id=p;
 UPDATE public.orders SET payment_status='SUCCEEDED' WHERE id=o;
 IF (SELECT total_cost FROM public.order_merchandise_costs WHERE order_id=o)<>60 THEN RAISE EXCEPTION 'Historical cost changed'; END IF;
 UPDATE public.orders SET payment_status='REFUNDED' WHERE id=o;
 UPDATE public.orders SET payment_status='SUCCEEDED' WHERE id=o;
 IF (SELECT total_cost FROM public.order_merchandise_costs WHERE order_id=o)<>60 THEN RAISE EXCEPTION 'Repaid order rewrote cost'; END IF;
 UPDATE public.product_business_details SET unit_cost=NULL WHERE product_id=p;
 INSERT INTO public.orders(order_number,seller_id,buyer_name,buyer_email,buyer_phone,shipping_address,amount,buyer_token_hash) VALUES('UNKNOWN-'||gen_random_uuid(),s,'Fixture','fixture@example.test','0000000000','{}',100,repeat('b',64)) RETURNING id INTO o;
 INSERT INTO public.order_items(order_id,product_id,title,unit_price,quantity,line_total) VALUES(o,p,'Unknown cost',100,1,100);
 UPDATE public.orders SET payment_status='SUCCEEDED' WHERE id=o;
 IF NOT EXISTS(SELECT 1 FROM public.order_merchandise_costs WHERE order_id=o AND NOT complete AND total_cost IS NULL) THEN RAISE EXCEPTION 'Unknown cost treated as zero'; END IF;
 IF has_table_privilege('anon','public.order_merchandise_costs','SELECT') THEN RAISE EXCEPTION 'Cost snapshot exposed'; END IF;
END $$;
SELECT 'PASS: paid-order cost freeze, quantity, retry safety and private access' AS verification;
ROLLBACK;
