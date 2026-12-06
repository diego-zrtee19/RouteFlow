"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
type Row = {
  id: string;
  number: string;
  currency: string;
  paid: number;
  commission: number;
  shipping: number;
  refunded: boolean;
  cost: number | null;
  capturedAt: string | null;
  processorCost?: { fee: number; currency: string; payer: string; testMode: boolean } | null;
};
function ProcessorCost({ orderId, initial }: { orderId: string; initial: Row["processorCost"] }) {
  const [cost, setCost] = useState(initial ?? null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="mt-2 space-y-2">
      {cost && (
        <p className="text-xs text-muted">
          Costo original del cargo en Stripe: {cost.fee.toFixed(2)} {cost.currency} · cubierto por
          RouteFlow · {cost.testMode ? "TEST" : "LIVE"}. No se descuenta nuevamente al vendedor. No
          incluye otras cuotas o ajustes del proveedor.
        </p>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const r = await fetch("/api/dashboard/processor-cost", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ orderId }),
            });
            const d = await r.json();
            if (!r.ok) throw Error(d.error?.message ?? "No se pudo consultar");
            setCost(d);
          } catch (e) {
            setError(e instanceof Error ? e.message : "No se pudo consultar");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Consultando Stripe…" : "Consultar costo del cargo en Stripe"}
      </Button>
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
export function OrderCostSummary() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    fetch("/api/dashboard/order-costs", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message ?? "No se pudo cargar");
        if (active) {
          setRows(d.orders);
          setLoaded(true);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [retry]);
  return (
    <details className="my-6 rounded-2xl border border-line bg-white p-5">
      <summary className="cursor-pointer py-2 font-semibold text-lg">Costos por venta</summary>
      <p className="mt-2 text-sm text-muted">
        El costo de mercancía se conserva al confirmarse el pago. Los pedidos anteriores a esta
        función no se completan con el costo actual.
      </p>
      <p className="mt-2 text-sm text-muted">
        El resto mostrado descuenta envío cobrado, comisión registrada y mercancía. Todavía faltan
        cargos del procesador, costo real de entrega, gastos, impuestos y ajustes: no es utilidad
        neta.
      </p>
      {error && (
        <p role="alert" className="mt-3">
          {error}{" "}
          <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>
            Reintentar
          </Button>
        </p>
      )}
      {!loaded && !error && <p role="status">Cargando costos…</p>}
      <ul className="mt-4 divide-y divide-line">
        {rows.map((o) => (
          <li key={o.id} className="py-4">
            <Link
              href={`/dashboard/orders/${o.id}`}
              className="font-semibold text-accent-700 underline"
            >
              {o.number}
            </Link>
            <p className="text-sm">
              Cobrado: {o.paid.toFixed(2)} {o.currency} · Comisión: {o.commission.toFixed(2)} ·
              Envío cobrado: {o.shipping.toFixed(2)}
            </p>
            <p className="text-sm">
              Mercancía:{" "}
              {o.cost === null
                ? "Sin costo histórico completo"
                : `${o.cost.toFixed(2)} ${o.currency}`}
            </p>
            <ProcessorCost orderId={o.id} initial={o.processorCost} />
            {o.refunded ? (
              <p className="text-sm text-muted">
                Con reembolso total o parcial: revisa los movimientos; no se estima resultado de
                esta venta.
              </p>
            ) : (
              o.cost !== null && (
                <p className="text-sm font-semibold">
                  Resto antes de otros costos:{" "}
                  {(o.paid - o.shipping - o.commission - o.cost).toFixed(2)} {o.currency}
                </p>
              )
            )}
          </li>
        ))}
      </ul>
      {loaded && !rows.length && (
        <p className="text-sm text-muted">Todavía no hay pedidos pagados en esta lista.</p>
      )}
      <p className="mt-3 text-xs text-muted">
        Últimos 50 pedidos pagados o reembolsados. Costo base por producto; aún no diferencia costos
        por variante.
      </p>
    </details>
  );
}
