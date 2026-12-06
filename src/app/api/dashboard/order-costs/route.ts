import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
export async function GET() {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("orders")
      .select(
        "id,order_number,amount,platform_fee,shipping_amount,refunded_amount,currency,payment_status,order_merchandise_costs(total_cost,complete,captured_at),order_processor_costs(fee_minor,currency,payer,live_mode,checked_at)",
      )
      .eq("seller_id", a.value.id)
      .in("payment_status", ["SUCCEEDED", "REFUNDED"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return NextResponse.json(
      {
        orders: (data ?? []).map((o) => {
          const c = Array.isArray(o.order_merchandise_costs)
            ? o.order_merchandise_costs[0]
            : o.order_merchandise_costs;
          const fee = Array.isArray(o.order_processor_costs)
            ? o.order_processor_costs[0]
            : o.order_processor_costs;
          return {
            id: o.id,
            number: o.order_number,
            currency: o.currency,
            paid: Number(o.amount),
            commission: Number(o.platform_fee),
            shipping: Number(o.shipping_amount ?? 0),
            refunded: o.payment_status === "REFUNDED" || Number(o.refunded_amount ?? 0) > 0,
            cost: c?.complete && c.total_cost !== null ? Number(c.total_cost) : null,
            capturedAt: c?.captured_at ?? null,
            processorCost: fee
              ? {
                  fee: Number(fee.fee_minor) / 100,
                  currency: fee.currency,
                  payer: fee.payer,
                  testMode: !fee.live_mode,
                }
              : null,
          };
        }),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar los costos históricos", 500);
  }
}
