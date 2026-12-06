"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { returnStates, type AfterSalesView } from "@/domain/afterSales";
import { OrderReplacements } from "./OrderReplacements";
import { AfterSaleShipping } from "./AfterSaleShipping";
import { ReturnAddress } from "./ReturnAddress";
export function BuyerAfterSales({
  orderId,
  token,
  sessionId,
}: {
  orderId: string;
  token?: string | null;
  sessionId?: string | null;
}) {
  const [data, setData] = useState<AfterSalesView | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [item, setItem] = useState(""),
    [kind, setKind] = useState("return"),
    [quantity, setQuantity] = useState(1),
    [reason, setReason] = useState(""),
    [client, setClient] = useState<string | null>(null),
    [refresh, setRefresh] = useState(0);
  const request = useCallback(
    async (init?: RequestInit) => {
      const response = await fetch(`/api/orders/${orderId}/after-sales`, {
        ...init,
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          ...(token
            ? { "x-buyer-token": token }
            : sessionId
              ? { "x-checkout-session-id": sessionId }
              : {}),
        },
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error?.message || result.message || "No se pudo consultar la solicitud");
      return result;
    },
    [orderId, token, sessionId],
  );
  useEffect(() => {
    const c = new AbortController();
    request({ signal: c.signal })
      .then((r) => {
        if (!c.signal.aborted) {
          setData(r);
          setError("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [request, refresh]);
  useEffect(() => {
    const t = setInterval(() => setRefresh((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const field = "mt-1 w-full rounded-lg border border-line bg-white p-3 text-sm";
  return (
    <section
      className="rounded-2xl border border-line bg-white p-5 space-y-4"
      aria-labelledby="after-sales-title"
    >
      <div>
        <h2 id="after-sales-title" className="text-lg font-semibold">
          Cambios y devoluciones
        </h2>
        <p className="mt-1 text-sm text-muted">
          Envía tu solicitud al vendedor y consulta aquí su respuesta. Solicitarla no significa que
          esté aprobada ni que el reembolso se haya realizado.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {data?.cases.map((c) => (
        <article key={c.id} className="rounded-xl border border-line p-4 space-y-2">
          <h3 className="font-semibold">
            {c.kind === "exchange" ? "Cambio" : "Devolución"} · {returnStates[c.state] ?? c.state}
          </h3>
          <p className="text-sm">
            {data.items.find((i) => i.id === c.order_item_id)?.title ?? "Artículo"} × {c.quantity}
          </p>
          <p className="text-sm whitespace-pre-wrap">Tu motivo: {c.reason}</p>
          {c.buyer_update && (
            <p className="text-sm whitespace-pre-wrap">
              <strong>Respuesta del vendedor:</strong> {c.buyer_update}
            </p>
          )}
          {c.return_instructions && (
            <p className="text-sm whitespace-pre-wrap">
              <strong>Instrucciones:</strong> {c.return_instructions}
            </p>
          )}
          {c.kind === "exchange" && (
            <OrderReplacements
              orderId={orderId}
              audience="buyer"
              token={token}
              sessionId={sessionId}
              caseId={c.id}
            />
          )}
          {c.return_method === "shipping" && (
            <AfterSaleShipping
              orderId={orderId}
              entityId={c.id}
              kind="return"
              audience="buyer"
              token={token}
              sessionId={sessionId}
              enabled={false}
            />
          )}
          {c.return_method === "shipping" && ["REQUESTED", "APPROVED"].includes(c.state) && (
            <ReturnAddress orderId={orderId} caseId={c.id} token={token} sessionId={sessionId} />
          )}
          {!c.return_instructions && ["REQUESTED", "APPROVED"].includes(c.state) && (
            <p className="text-sm text-muted">
              El vendedor debe revisar tu solicitud e indicar el siguiente paso. No envíes el
              producto sin acordarlo.
            </p>
          )}
          <p className="text-xs text-muted">
            Última actualización: {new Date(c.updated_at).toLocaleString("es-MX")}
          </p>
        </article>
      ))}
      {data?.canRequest && (
        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer font-medium">Solicitar un cambio o devolución</summary>
          <form
            className="mt-4 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError("");
              setNotice("");
              const key = client ?? crypto.randomUUID();
              setClient(key);
              try {
                await request({
                  method: "POST",
                  body: JSON.stringify({ itemId: item, clientId: key, kind, quantity, reason }),
                });
                setNotice(
                  "Solicitud registrada. El vendedor podrá revisarla; consulta aquí las actualizaciones.",
                );
                setReason("");
                setClient(null);
                setRefresh((n) => n + 1);
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudo guardar");
              } finally {
                setBusy(false);
              }
            }}
          >
            <fieldset disabled={busy} className="space-y-3">
              <label className="block text-sm">
                Artículo
                <select
                  required
                  className={field}
                  value={item}
                  onChange={(e) => {
                    setItem(e.target.value);
                    setQuantity(1);
                    setClient(null);
                  }}
                >
                  <option value="">Selecciona tu artículo</option>
                  {data.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  Qué necesitas
                  <select
                    className={field}
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value);
                      setClient(null);
                    }}
                  >
                    <option value="return">Devolución</option>
                    <option value="exchange">Cambio</option>
                  </select>
                </label>
                <label className="block text-sm">
                  Unidades
                  <input
                    className={field}
                    type="number"
                    required
                    min={1}
                    max={data.items.find((i) => i.id === item)?.quantity ?? 1}
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(Number(e.target.value));
                      setClient(null);
                    }}
                  />
                </label>
              </div>
              <label className="block text-sm">
                Cuéntanos qué ocurrió
                <textarea
                  className={field}
                  required
                  minLength={3}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setClient(null);
                  }}
                />
              </label>
              <Button type="submit">{busy ? "Enviando…" : "Enviar solicitud"}</Button>
            </fieldset>
          </form>
        </details>
      )}
      {data && !data.canRequest && !data.cases.length && (
        <p className="text-sm text-muted">
          Las solicitudes de devolución estarán disponibles después del envío. Para otro
          inconveniente, utiliza “Tengo un problema” en este pedido.
        </p>
      )}
      <Button variant="ghost" size="sm" onClick={() => setRefresh((n) => n + 1)}>
        Actualizar solicitudes
      </Button>
    </section>
  );
}
