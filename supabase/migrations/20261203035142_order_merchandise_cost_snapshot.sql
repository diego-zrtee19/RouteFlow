CREATE TABLE public.order_merchandise_costs (
 order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
 currency text NOT NULL,lines jsonb NOT NULL,total_cost numeric(14,2),complete boolean NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_merchandise_cost_seller ON public.order_merchandise_costs(seller_id,captured_at DESC);
ALTER TABLE public.order_merchandise_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_merchandise_costs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.order_merchandise_costs TO service_role;
CREATE FUNCTION public.capture_order_merchandise_cost() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE items jsonb; total numeric; ready boolean;
BEGIN
 IF NEW.payment_status::text<>'SUCCEEDED' OR OLD.payment_status::text='SUCCEEDED' THEN RETURN NEW; END IF;
 WITH order_lines AS (
  SELECT i.product_id,i.quantity FROM public.order_items i WHERE i.order_id=NEW.id
  UNION ALL
  SELECT l.product_id,1 FROM public.purchase_links l WHERE l.id=NEW.purchase_link_id AND l.seller_id=NEW.seller_id AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=NEW.id)
 ), cost_lines AS (
  SELECT l.product_id,l.quantity,d.unit_cost,p.currency FROM order_lines l
  LEFT JOIN public.products p ON p.id=l.product_id AND p.seller_id=NEW.seller_id
  LEFT JOIN public.product_business_details d ON d.product_id=p.id AND d.seller_id=NEW.seller_id
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('productId',product_id,'quantity',quantity,'unitCost',unit_cost,'currency',currency,'basis','product')), '[]'::jsonb),sum(unit_cost*quantity),coalesce(bool_and(unit_cost IS NOT NULL AND currency=NEW.currency),false) AND count(*)>0 INTO items,total,ready FROM cost_lines;
 INSERT INTO public.order_merchandise_costs(order_id,seller_id,currency,lines,total_cost,complete)
 VALUES(NEW.id,NEW.seller_id,NEW.currency,items,CASE WHEN ready THEN total ELSE NULL END,ready) ON CONFLICT(order_id) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER order_merchandise_cost_paid AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.capture_order_merchandise_cost();
REVOKE ALL ON FUNCTION public.capture_order_merchandise_cost() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.capture_order_merchandise_cost() TO service_role;
