import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { csvCell } from "@/domain/financeLedger";
import { financialReport, type ReportOrder, type ReportExpense } from "@/domain/financialReport";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  const params = new URL(request.url).searchParams,
    month = params.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
    return apiErrorResponse("VALIDATION_ERROR", "Mes inválido", 400);
  const start = new Date(`${month}-01T00:00:00Z`),
    end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  try {
    const db = getSupabaseAdmin();
    const orderResult = await db
      .from("orders")
      .select(
        "id,order_number,amount,platform_fee,refunded_amount,payment_status,currency,order_merchandise_costs(total_cost,complete,lines),order_items(id,product_id,variant_id),order_return_cases(order_item_id,quantity,state,restocked),order_replacements(quantity,unit_cost,currency,status)",
      )
      .eq("seller_id", a.value.id)
      .in("payment_status", ["SUCCEEDED", "REFUNDED"])
      .gte("paid_at", start.toISOString())
      .lt("paid_at", end.toISOString())
      .order("paid_at", { ascending: false })
      .order("id")
      .limit(501);
    if (orderResult.error) throw orderResult.error;
    const raw = orderResult.data ?? [],
      ids = raw.slice(0, 500).map((o) => o.id);
    const [linked, overhead] = await Promise.all([
      ids.length
        ? db
            .from("seller_finance_entries")
            .select("order_id,amount,currency,category", { count: "exact" })
            .eq("seller_id", a.value.id)
            .eq("kind", "expense")
            .is("voided_at", null)
            .in("order_id", ids)
            .limit(5001)
        : Promise.resolve({ data: [], error: null, count: 0 }),
      db
        .from("seller_finance_entries")
        .select("order_id,amount,currency,category", { count: "exact" })
        .eq("seller_id", a.value.id)
        .eq("kind", "expense")
        .is("voided_at", null)
        .is("order_id", null)
        .gte("created_at", start.toISOString())
        .lt("created_at", end.toISOString())
        .limit(5001),
    ]);
    if (linked.error || overhead.error) throw Error("Expenses unavailable");
    const truncated =
      raw.length > 500 ||
      (linked.data ?? []).length > 5000 ||
      (overhead.data ?? []).length > 5000 ||
      linked.count === null ||
      overhead.count === null ||
      linked.count > (linked.data ?? []).length ||
      overhead.count > (overhead.data ?? []).length;
    const orders: ReportOrder[] = raw.slice(0, 500).map((o) => ({
      id: o.id,
      order_number: o.order_number,
      amount: Number(o.amount),
      platform_fee: Number(o.platform_fee),
      refunded_amount:
        o.payment_status === "REFUNDED" ? Number(o.amount) : Number(o.refunded_amount ?? 0),
      currency: o.currency,
      cost:
        (Array.isArray(o.order_merchandise_costs)
          ? o.order_merchandise_costs[0]
          : o.order_merchandise_costs) ?? null,
      items: o.order_items ?? [],
      returns: o.order_return_cases ?? [],
      replacements: o.order_replacements ?? [],
    }));
    const report = financialReport(
      orders,
      [
        ...(linked.data ?? []).slice(0, 5000),
        ...(overhead.data ?? []).slice(0, 5000),
      ] as ReportExpense[],
      truncated,
    );
    if (params.get("format") === "csv") {
      if (truncated)
        return apiErrorResponse(
          "CONFLICT",
          "El periodo supera el límite de exportación. No descargamos un reporte parcial.",
          409,
        );
      const rows = [
        [
          "Tipo",
          "Pedido",
          "Moneda",
          "Cobrado",
          "Reembolsado",
          "Comisión",
          "Mercancía consumida",
          "Gastos vinculados",
          "Gastos generales",
          "Resultado según registros",
          "Pendientes",
        ],
        ...report.rows.map((r) => [
          "Venta",
          r.number,
          r.currency,
          r.paid,
          r.refunded,
          r.commission,
          r.merchandise ?? "Sin dato",
          r.expenses,
          "",
          r.result ?? "Sin dato",
          r.issues.join("; "),
        ]),
        ...report.totals.map((t) => [
          "Resumen del periodo",
          "",
          t.currency,
          t.paid,
          t.refunded,
          t.commission,
          "",
          "",
          t.overhead,
          t.result ?? "Sin dato",
          t.result === null
            ? "Periodo con datos incompletos"
            : "Resultado según registros; no utilidad neta",
        ]),
      ];
      return new Response("\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n"), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="routeflow-resultado-${month}.csv"`,
        },
      });
    }
    return NextResponse.json({ month, ...report }, { headers });
  } catch {
    return apiErrorResponse(
      "INTERNAL_ERROR",
      "No pudimos calcular el reporte. No se mostraron cifras inventadas.",
      500,
    );
  }
}
