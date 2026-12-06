CREATE TABLE public.variant_business_costs (
 variant_id uuid PRIMARY KEY REFERENCES public.product_variants(id) ON DELETE CASCADE,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 unit_cost numeric(12,2) CHECK(unit_cost BETWEEN 0 AND 500000),revision integer NOT NULL CHECK(revision>0),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.variant_cost_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,actor text NOT NULL,client_id uuid NOT NULL,
 previous_cost numeric(12,2),unit_cost numeric(12,2),revision integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(variant_id,client_id)
);
CREATE INDEX variant_cost_seller ON public.variant_business_costs(seller_id,variant_id);
CREATE INDEX variant_cost_history_recent ON public.variant_cost_history(seller_id,variant_id,created_at DESC);
ALTER TABLE public.variant_business_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.variant_cost_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.variant_business_costs,public.variant_cost_history FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.variant_business_costs TO service_role;
GRANT SELECT,INSERT ON public.variant_cost_history TO service_role;
GRANT USAGE ON SEQUENCE public.variant_cost_history_id_seq TO service_role;
CREATE FUNCTION public.set_variant_business_cost(p_seller uuid,p_actor text,p_variant uuid,p_client uuid,p_revision integer,p_cost numeric) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.variant_business_costs%ROWTYPE;attempt public.variant_cost_history%ROWTYPE;next_revision integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required';END IF;
 IF p_client IS NULL OR p_revision IS NULL OR p_revision<0 OR (p_cost IS NOT NULL AND (p_cost<0 OR p_cost>500000 OR p_cost<>round(p_cost,2))) THEN RAISE EXCEPTION 'Invalid cost';END IF;
 PERFORM 1 FROM public.product_variants v JOIN public.products p ON p.id=v.product_id WHERE v.id=p_variant AND p.seller_id=p_seller FOR KEY SHARE OF v,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'Variant unavailable';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_variant::text,9));
 SELECT * INTO attempt FROM public.variant_cost_history WHERE variant_id=p_variant AND client_id=p_client;
 IF FOUND THEN IF attempt.unit_cost IS DISTINCT FROM p_cost THEN RAISE EXCEPTION 'Changed retry';END IF;RETURN attempt.revision;END IF;
 SELECT * INTO previous FROM public.variant_business_costs WHERE variant_id=p_variant FOR UPDATE;
 IF coalesce(previous.revision,0)<>p_revision THEN RETURN NULL;END IF;
 next_revision:=p_revision+1;
 INSERT INTO public.variant_business_costs(variant_id,seller_id,unit_cost,revision) VALUES(p_variant,p_seller,p_cost,next_revision)
 ON CONFLICT(variant_id) DO UPDATE SET unit_cost=EXCLUDED.unit_cost,revision=EXCLUDED.revision,updated_at=now();
 INSERT INTO public.variant_cost_history(variant_id,seller_id,actor,client_id,previous_cost,unit_cost,revision) VALUES(p_variant,p_seller,p_actor,p_client,previous.unit_cost,p_cost,next_revision);
 RETURN next_revision;
END $$;

CREATE OR REPLACE FUNCTION public.capture_order_merchandise_cost() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE items jsonb;total numeric;ready boolean;
BEGIN
 IF NEW.payment_status::text<>'SUCCEEDED' OR OLD.payment_status::text='SUCCEEDED' THEN RETURN NEW;END IF;
 WITH order_lines AS (
 SELECT i.id AS item_id,i.product_id,i.variant_id,i.quantity FROM public.order_items i WHERE i.order_id=NEW.id
 UNION ALL SELECT NULL::uuid,l.product_id,NULL::uuid,1 FROM public.purchase_links l WHERE l.id=NEW.purchase_link_id AND l.seller_id=NEW.seller_id AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=NEW.id)
 ),cost_lines AS (
 SELECT l.*,coalesce(v.unit_cost,d.unit_cost) AS unit_cost,p.currency,CASE WHEN v.unit_cost IS NOT NULL THEN 'variant' ELSE 'product' END AS basis
 FROM order_lines l LEFT JOIN public.products p ON p.id=l.product_id AND p.seller_id=NEW.seller_id
 LEFT JOIN public.product_business_details d ON d.product_id=p.id AND d.seller_id=NEW.seller_id
 LEFT JOIN public.variant_business_costs v ON v.variant_id=l.variant_id AND v.seller_id=NEW.seller_id
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('orderItemId',item_id,'productId',product_id,'variantId',variant_id,'quantity',quantity,'unitCost',unit_cost,'currency',currency,'basis',basis)),'[]'::jsonb),sum(unit_cost*quantity),coalesce(bool_and(unit_cost IS NOT NULL AND currency=NEW.currency),false) AND count(*)>0 INTO items,total,ready FROM cost_lines;
 INSERT INTO public.order_merchandise_costs(order_id,seller_id,currency,lines,total_cost,complete) VALUES(NEW.id,NEW.seller_id,NEW.currency,items,CASE WHEN ready THEN total ELSE NULL END,ready) ON CONFLICT(order_id) DO NOTHING;
 RETURN NEW;
END $$;

ALTER TABLE public.seller_finance_entries ADD COLUMN category text CHECK(category IN ('merchandise_purchase','shipping','processing','tax','other'));
CREATE TABLE public.finance_category_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,entry_id uuid NOT NULL REFERENCES public.seller_finance_entries(id) ON DELETE CASCADE,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,actor text NOT NULL,category text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_category_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_category_history FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.finance_category_history TO service_role;
GRANT USAGE ON SEQUENCE public.finance_category_history_id_seq TO service_role;
CREATE FUNCTION public.record_categorized_finance_entry(p_seller uuid,p_actor text,p_client uuid,p_order uuid,p_kind text,p_method text,p_amount numeric,p_currency text,p_description text,p_category text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE previous public.seller_finance_entries%ROWTYPE;result uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required';END IF;
 IF p_kind='expense' AND (p_category IS NULL OR p_category NOT IN('merchandise_purchase','shipping','processing','tax','other')) THEN RAISE EXCEPTION 'Category required';END IF;
 IF p_kind='receipt' AND p_category IS NOT NULL THEN RAISE EXCEPTION 'Receipt cannot be an expense';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_seller::text,0));
 SELECT * INTO previous FROM public.seller_finance_entries WHERE seller_id=p_seller AND client_id=p_client;
 IF FOUND AND previous.category IS DISTINCT FROM p_category THEN RAISE EXCEPTION 'Changed category retry';END IF;
 result:=public.record_seller_finance_entry(p_seller,p_actor,p_client,p_order,p_kind,p_method,p_amount,p_currency,p_description);
 IF previous.id IS NULL THEN
  UPDATE public.seller_finance_entries SET category=p_category WHERE id=result;
  IF p_category IS NOT NULL THEN INSERT INTO public.finance_category_history(entry_id,seller_id,actor,category) VALUES(result,p_seller,p_actor,p_category);END IF;
 END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.classify_finance_expense(p_seller uuid,p_actor text,p_entry uuid,p_category text) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE entry public.seller_finance_entries%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sellers WHERE id=p_seller AND user_id=p_actor) THEN RAISE EXCEPTION 'Owner required';END IF;
 IF p_category IS NULL OR p_category NOT IN('merchandise_purchase','shipping','processing','tax','other') THEN RAISE EXCEPTION 'Invalid category';END IF;
 SELECT * INTO entry FROM public.seller_finance_entries WHERE id=p_entry AND seller_id=p_seller AND kind='expense' AND voided_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 IF entry.category IS NOT NULL THEN RETURN entry.category=p_category;END IF;
 UPDATE public.seller_finance_entries SET category=p_category WHERE id=entry.id;
 INSERT INTO public.finance_category_history(entry_id,seller_id,actor,category) VALUES(entry.id,p_seller,p_actor,p_category);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.set_variant_business_cost(uuid,text,uuid,uuid,integer,numeric),public.record_categorized_finance_entry(uuid,text,uuid,uuid,text,text,numeric,text,text,text),public.classify_finance_expense(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_variant_business_cost(uuid,text,uuid,uuid,integer,numeric),public.record_categorized_finance_entry(uuid,text,uuid,uuid,text,text,numeric,text,text,text),public.classify_finance_expense(uuid,text,uuid,text) TO service_role;

CREATE TABLE public.order_processor_costs (
 order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 fee_minor bigint NOT NULL CHECK(fee_minor>=0),charged_amount_minor bigint NOT NULL CHECK(charged_amount_minor>=0),currency text NOT NULL,
 payer text NOT NULL CHECK(payer='platform'),balance_transaction_id text NOT NULL UNIQUE,live_mode boolean NOT NULL,
 checked_by text NOT NULL,checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX processor_cost_seller ON public.order_processor_costs(seller_id,order_id);
ALTER TABLE public.order_processor_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_processor_costs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.order_processor_costs TO service_role;
