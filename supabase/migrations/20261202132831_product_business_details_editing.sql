ALTER TABLE public.product_business_details
  ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  ADD COLUMN provenance text NOT NULL DEFAULT '' CHECK(char_length(provenance)<=1000),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
GRANT UPDATE ON public.product_business_details TO service_role;

CREATE TABLE public.product_business_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  actor text NOT NULL,
  payload jsonb NOT NULL,
  before_data jsonb,
  after_data jsonb NOT NULL,
  revision integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(seller_id,client_id)
);
CREATE INDEX product_business_history_product ON public.product_business_history(product_id,created_at DESC);
ALTER TABLE public.product_business_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_business_history FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.product_business_history TO service_role;
GRANT USAGE ON SEQUENCE public.product_business_history_id_seq TO service_role;

CREATE FUNCTION public.save_product_business_details(p_seller uuid,p_actor text,p_client uuid,p_product uuid,p_revision integer,p_values jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.product_business_details; saved public.product_business_details;
  attempt public.product_business_history; request jsonb; before_snapshot jsonb;
BEGIN
  PERFORM 1 FROM public.products WHERE id=p_product AND seller_id=p_seller FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_revision IS NULL OR p_revision<0 OR jsonb_typeof(p_values) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_values->'sku') IS DISTINCT FROM 'string'
    OR char_length(trim(p_values->>'sku')) NOT BETWEEN 1 AND 64
    OR p_values->>'condition' IS NULL OR p_values->>'condition' NOT IN ('new','used','refurbished','unspecified')
    OR jsonb_typeof(p_values->'threshold') IS DISTINCT FROM 'number'
    OR (p_values->>'threshold')::integer NOT BETWEEN 0 AND 100000
    OR (p_values->>'threshold')::numeric<>trunc((p_values->>'threshold')::numeric)
    OR jsonb_typeof(p_values->'provenance') IS DISTINCT FROM 'string'
    OR char_length(p_values->>'provenance')>1000
    OR NOT(p_values ? 'unitCost') THEN RAISE EXCEPTION 'Invalid business details'; END IF;
  IF p_values->'unitCost'<>'null'::jsonb AND (
    jsonb_typeof(p_values->'unitCost') IS DISTINCT FROM 'number'
    OR (p_values->>'unitCost')::numeric NOT BETWEEN 0 AND 500000
    OR (p_values->>'unitCost')::numeric<>round((p_values->>'unitCost')::numeric,2))
    THEN RAISE EXCEPTION 'Invalid unit cost'; END IF;
  request:=jsonb_build_object('productId',p_product,'revision',p_revision,'values',p_values);
  SELECT * INTO attempt FROM public.product_business_history WHERE seller_id=p_seller AND client_id=p_client;
  IF FOUND THEN
    IF attempt.payload<>request THEN RAISE EXCEPTION 'Save key reused with changed content'; END IF;
    RETURN attempt.revision;
  END IF;
  SELECT * INTO previous FROM public.product_business_details WHERE product_id=p_product AND seller_id=p_seller;
  IF FOUND THEN
    IF previous.revision<>p_revision THEN RETURN NULL; END IF;
    before_snapshot:=jsonb_build_object('sku',previous.sku,'unitCost',previous.unit_cost,'condition',previous.condition,'threshold',previous.low_stock_threshold,'provenance',previous.provenance);
    UPDATE public.product_business_details SET sku=trim(p_values->>'sku'),unit_cost=(p_values->>'unitCost')::numeric,
      condition=p_values->>'condition',low_stock_threshold=(p_values->>'threshold')::integer,
      provenance=p_values->>'provenance',revision=revision+1,updated_at=now()
      WHERE product_id=p_product AND seller_id=p_seller RETURNING * INTO saved;
  ELSE
    IF p_revision<>0 THEN RETURN NULL; END IF;
    INSERT INTO public.product_business_details(product_id,seller_id,sku,unit_cost,condition,low_stock_threshold,provenance)
      VALUES(p_product,p_seller,trim(p_values->>'sku'),(p_values->>'unitCost')::numeric,p_values->>'condition',(p_values->>'threshold')::integer,p_values->>'provenance') RETURNING * INTO saved;
  END IF;
  INSERT INTO public.product_business_history(product_id,seller_id,client_id,actor,payload,before_data,after_data,revision)
    VALUES(p_product,p_seller,p_client,p_actor,request,before_snapshot,p_values,saved.revision);
  RETURN saved.revision;
END $$;
REVOKE ALL ON FUNCTION public.save_product_business_details(uuid,text,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_product_business_details(uuid,text,uuid,uuid,integer,jsonb) TO service_role;

-- A private business record no longer necessarily means the product was imported.
CREATE OR REPLACE FUNCTION public.publish_imported_product(p_seller uuid,p_product uuid,p_public_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.products;
BEGIN
 SELECT * INTO p FROM public.products WHERE id=p_product AND seller_id=p_seller FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.product_business_details WHERE product_id=p.id AND seller_id=p_seller AND import_batch_id IS NOT NULL) THEN RAISE EXCEPTION 'Imported product unavailable'; END IF;
 IF p.stock<=0 OR p.price<=0 OR coalesce(jsonb_array_length(to_jsonb(p)->'images'),0)=0 THEN RAISE EXCEPTION 'Complete product photos price and stock'; END IF;
 IF 'shipping'=ANY(p.delivery_options) AND (p.weight_kg IS NULL OR p.package_dimensions IS NULL OR NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND ship_from_address IS NOT NULL)) THEN RAISE EXCEPTION 'Complete shipping configuration'; END IF;
 UPDATE public.products SET is_active=true,catalog_visible=true WHERE id=p.id;
 IF NOT EXISTS(SELECT 1 FROM public.purchase_links WHERE product_id=p.id AND seller_id=p_seller) THEN
  INSERT INTO public.purchase_links(seller_id,product_id,public_id,status) VALUES(p_seller,p.id,p_public_id,'active');
 END IF;
END $$;
