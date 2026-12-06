"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, buttonStyles } from "@/components/ui/Button";
import type { financialReport } from "@/domain/financialReport";
type Report = ReturnType<typeof financialReport>;
const money = (n: number, currency: string) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(n);
export function FinancialReport({ month, refresh }: { month: string; refresh: number }) {
  const [data, setData] = useState<Report | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    fetch(`/api/dashboard/financial-report?month=${month}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message ?? "No se pudo consultar");
        if (!controller.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [month, refresh, retry]);
  return (
    <section className="mb-7 space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">Resultado de las ventas del mes</h2>
        <a
          className={buttonStyles({ variant: "secondary", size: "sm" })}
          href={`/api/dashboard/financial-report?month=${month}&format=csv`}
        >
          Exportar resultados
        </a>
      </div>
      <p className="text-sm text-muted">
        Ventas con pago confirmado durante el mes seleccionado (UTC). El resultado actual descuenta
        comisión, mercancía consumida y gastos registrados; las devoluciones y gastos posteriores
        pueden actualizarlo. No es utilidad neta ni una declaración fiscal. Los cobros manuales se
        consultan en el libro de movimientos.
      </p>
      {error && (
        <p role="alert" className="text-sm">
          {error}{" "}
          <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)}>
            Reintentar reporte
          </Button>
        </p>
      )}
      {!data && !error && (
        <p role="status" className="text-sm">
          Calculando con tus registros…
        </p>
      )}
      {data?.truncated && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">
          No se recibieron todos los registros del periodo. Esta vista es parcial; no se muestra un
          resultado total ni se exporta un archivo incompleto.
        </p>
      )}
      {data?.totals.map((t) => (
        <article key={t.currency} className="rounded-xl border border-line p-4 space-y-2">
          <h3 className="font-semibold">
            {t.currency} · {t.sales} ventas
          </h3>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted">Cobrado</dt>
              <dd className="font-semibold">{money(t.paid, t.currency)}</dd>
            </div>
            <div>
              <dt className="text-muted">Reembolsado</dt>
              <dd className="font-semibold">{money(t.refunded, t.currency)}</dd>
            </div>
            <div>
              <dt className="text-muted">Comisión retenida</dt>
              <dd className="font-semibold">{money(t.commission, t.currency)}</dd>
            </div>
          </dl>
          <p className="text-sm">Gastos generales del mes: {money(t.overhead, t.currency)}</p>
          {t.result === null ? (
            <>
              <p className="text-sm font-semibold">
                Faltan datos para mostrar el resultado del periodo.
              </p>
              <p className="text-sm text-muted">
                {t.unresolved} ventas con datos pendientes · {t.unknownExpenses} gastos generales
                sin clasificar. Subtotal de ventas con datos completos:{" "}
                {money(t.knownSubtotal, t.currency)}; este subtotal no representa todas tus ventas.
              </p>
            </>
          ) : (
            <p className="text-base font-semibold">
              Resultado según registros: {money(t.result, t.currency)}
            </p>
          )}
        </article>
      ))}
      {data && !data.totals.length && (
        <p className="text-sm text-muted">
          No hay ventas confirmadas ni gastos generales en este periodo.
        </p>
      )}
      {!!data?.rows.length && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Ver resultado por pedido</summary>
          <ul className="mt-3 divide-y divide-line">
            {data.rows.map((r) => (
              <li key={r.id} className="py-4 space-y-1 text-sm">
                <Link
                  href={`/dashboard/orders/${r.id}`}
                  className="font-semibold text-accent-700 underline"
                >
                  {r.number}
                </Link>
                <p>Disponible después de reembolsos y comisión: {money(r.available, r.currency)}</p>
                <p>
                  Mercancía consumida:{" "}
                  {r.merchandise === null
                    ? "Sin costo histórico completo"
                    : money(r.merchandise, r.currency)}{" "}
                  · Gastos vinculados: {money(r.expenses, r.currency)}
                </p>
                {r.restored > 0 && (
                  <p className="text-muted">
                    Costo recuperado al reponer mercancía: {money(r.restored, r.currency)}
                  </p>
                )}
                <p className="font-medium">
                  {r.result === null
                    ? "Resultado pendiente de datos"
                    : `Resultado según registros: ${money(r.result, r.currency)}`}
                </p>
                {!!r.issues.length && <p className="text-muted">{r.issues.join(" · ")}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-muted">
        La compra de inventario no se descuenta dos veces: su costo se reconoce con la mercancía
        vendida. No se supone que una comisión del procesador sea un gasto del vendedor; registra
        únicamente los gastos que realmente pagaste. Los pedidos antiguos sin fecha de pago
        confirmada no se asignan a un mes inventado.
      </p>
    </section>
  );
}
