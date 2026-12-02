-- Development only. Every fixture rolls back. No orders, charges or messages.
BEGIN;
DO $$
DECLARE a uuid; b uuid; p uuid; p2 uuid; client uuid:=gen_random_uuid(); values_json jsonb;
BEGIN
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES('cost_'||gen_random_uuid(),'cost_'||replace(gen_random_uuid()::text,'-',''),'Private inventory fixture') RETURNING id INTO a;
 INSERT INTO public.sellers(user_id,store_username,store_name) VALUES('other_'||gen_random_uuid(),'other_'||replace(gen_random_uuid()::text,'-',''),'Other fixture') RETURNING id INTO b;
 INSERT INTO public.products(seller_id,title,price,currency,stock,is_active,catalog_visible,images,delivery_options) VALUES(a,'Existing product',100,'MXN',8,false,false,ARRAY['https://example.test/product.jpg'],ARRAY['meetup']) RETURNING id INTO p;
 INSERT INTO public.products(seller_id,title,price,currency,stock,is_active,catalog_visible,delivery_options) VALUES(a,'Other product',100,'MXN',8,false,false,ARRAY['meetup']) RETURNING id INTO p2;
 values_json:='{"sku":"A-001","unitCost":42.5,"condition":"used","threshold":4,"provenance":"Local purchase"}';
 IF public.save_product_business_details(a,'fixture',client,p,0,values_json)<>1 THEN RAISE EXCEPTION 'Initial details missing'; END IF;
 IF public.save_product_business_details(a,'fixture',client,p,0,values_json)<>1 THEN RAISE EXCEPTION 'Retry failed'; END IF;
 IF (SELECT count(*) FROM public.product_business_history WHERE product_id=p)<>1 THEN RAISE EXCEPTION 'Retry duplicated history'; END IF;
 IF public.save_product_business_details(b,'other',gen_random_uuid(),p,1,values_json) IS NOT NULL THEN RAISE EXCEPTION 'Wrong seller changed data'; END IF;
 IF public.save_product_business_details(a,'fixture',gen_random_uuid(),p,0,values_json) IS NOT NULL THEN RAISE EXCEPTION 'Stale edit accepted'; END IF;
 BEGIN
  PERFORM public.save_product_business_details(a,'fixture',client,p,0,values_json||'{"unitCost":99}'::jsonb);
  RAISE EXCEPTION 'changed_retry_accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM='changed_retry_accepted' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.save_product_business_details(a,'fixture',gen_random_uuid(),p2,0,values_json);
  RAISE EXCEPTION 'duplicate_sku_accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.product_business_details WHERE product_id=p2) OR EXISTS(SELECT 1 FROM public.product_business_history WHERE product_id=p2) THEN RAISE EXCEPTION 'Partial SKU edit persisted'; END IF;
 IF public.save_product_business_details(a,'fixture',gen_random_uuid(),p,1,values_json||'{"unitCost":null,"threshold":9}'::jsonb)<>2 THEN RAISE EXCEPTION 'Missing cost edit failed'; END IF;
 IF (SELECT unit_cost FROM public.product_business_details WHERE product_id=p) IS NOT NULL THEN RAISE EXCEPTION 'Unknown cost became zero'; END IF;
 IF public.save_product_business_details(a,'fixture',gen_random_uuid(),p,2,values_json||'{"unitCost":0}'::jsonb)<>3 THEN RAISE EXCEPTION 'Zero cost edit failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.product_business_history WHERE product_id=p AND revision=2 AND (before_data->>'unitCost')::numeric=42.5 AND after_data->'unitCost'='null'::jsonb) THEN RAISE EXCEPTION 'Before/after history incomplete'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=p AND price=100 AND stock=8 AND NOT is_active AND NOT catalog_visible) THEN RAISE EXCEPTION 'Private edit changed commerce state'; END IF;
 BEGIN
  PERFORM public.publish_imported_product(a,p,'QAINT123'); RAISE EXCEPTION 'Existing product treated as imported';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM='Existing product treated as imported' THEN RAISE; END IF; END;
 IF has_table_privilege('anon','public.product_business_details','SELECT') OR has_table_privilege('authenticated','public.product_business_history','SELECT') OR has_function_privilege('anon','public.save_product_business_details(uuid,text,uuid,uuid,integer,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Private costs exposed'; END IF;
END $$;
SELECT 'PASS: private costs, CAS, exact retries, unique SKU, atomic history, unchanged stock/prices and imported-draft separation' AS verification;
ROLLBACK;
