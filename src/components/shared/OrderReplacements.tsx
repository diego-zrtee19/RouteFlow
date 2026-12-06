"use client";
import { useCallback, useEffect, useState } from "react";
import { useWorkspaceFetch } from "@/components/shared/StoreWorkspace";
import { Button } from "@/components/ui/Button";
import { AfterSaleShipping } from "./AfterSaleShipping";
type Replacement = {
  id: string;
  case_id: string;
  title: string;
  quantity: number;
  delivery_method: string;
  status: string;
  revision: number;
  delivery_pin?: string | null;
};
type Product = {
  id: string;
  title: string;
  stock: number;
  currency: string;
  delivery_options: string[];
  product_variants: { id: string; label: string; stock: number; is_active: boolean }[];
};
const statuses: Record<string, string> = {
  READY: "Preparando reemplazo",
  IN_TRANSIT: "En camino",
  DELIVERED: "Reemplazo entregado",
  CANCELLED: "Reemplazo cancelado",
};
export function OrderReplacements({
  orderId,
  audience,
  token,
  sessionId,
  caseId,
  canReserve = false,
  canDispatch = false,
  onChanged,
}: {
  orderId: string;
  audience: "buyer" | "seller";
  token?: string | null;
  sessionId?: string | null;
  caseId?: string;
  canReserve?: boolean;
  canDispatch?: boolean;
  onChanged?: () => void;
}) {
  const fetchWorkspace = useWorkspaceFetch(),
    [rows, setRows] = useState<Replacement[]>([]),
    [products, setProducts] = useState<Product[] | null>(null),
    [productId, setProduct] = useState(""),
    [variantId, setVariant] = useState(""),
    [method, setMethod] = useState("meetup"),
    [pin, setPin] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [clientId, setClient] = useState<string | null>(null);
  const request = useCallback(
    async (suffix = "", body?: Record<string, unknown>, signal?: AbortSignal) => {
      const r = await fetchWorkspace(`/api/orders/${orderId}/replacements${suffix}`, {
        method: body ? "POST" : "GET",
        signal,
        headers: {
          "Content-Type": "application/json",
          "x-routeflow-audience": audience,
          ...(token
            ? { "x-buyer-token": token }
            : sessionId
              ? { "x-checkout-session-id": sessionId }
              : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error?.message ?? "No se pudo consultar el reemplazo");
      return data;
    },
    [fetchWorkspace, orderId, audience, token, sessionId],
  );
  useEffect(() => {
    const c = new AbortController();
    request("", undefined, c.signal)
      .then((d) => {
        if (!c.signal.aborted) {
          setRows(d.replacements);
          setError("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [request, refresh]);
  useEffect(() => {
    if (audience !== "buyer") return;
    const t = setInterval(() => setRefresh((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, [audience]);
  async function send(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request("", body);
      setPin("");
      setClient(null);
      setRefresh((n) => n + 1);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  }
  const visible = rows.filter((r) => !caseId || r.case_id === caseId),
    product = products?.find((p) => p.id === productId);
  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {visible.map((r) => (
        <article key={r.id} className="rounded-xl border border-line p-4 space-y-2">
          <h3 className="text-sm font-semibold">{statuses[r.status] ?? r.status}</h3>
          <p className="text-sm">
            {r.title} × {r.quantity}
          </p>
          <p className="text-xs text-muted">
            Vinculado a la compra original. No es una nueva venta ni genera otro cobro.
          </p>
          {audience === "buyer" && r.delivery_pin && (
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-sm">NIP de este reemplazo</p>
              <p className="font-mono text-2xl tracking-widest">{r.delivery_pin}</p>
              <p className="text-xs">Compártelo únicamente al recibir el artículo de reemplazo.</p>
            </div>
          )}
          {audience === "seller" && r.status === "READY" && canReserve && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "¿Cancelar el reemplazo y devolver sus unidades reservadas al inventario?",
                  )
                )
                  void send({ action: "cancel", replacementId: r.id, revision: r.revision });
              }}
            >
              Cancelar reemplazo
            </Button>
          )}
          {audience === "seller" &&
            ["READY", "IN_TRANSIT"].includes(r.status) &&
            r.delivery_method === "meetup" &&
            canDispatch && (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send({ action: "complete", replacementId: r.id, revision: r.revision, pin });
                }}
              >
                <label className="text-sm">
                  NIP del comprador
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    className="ml-2 rounded-lg border border-line p-2 w-28"
                  />
                </label>
                <Button type="submit" size="sm" disabled={busy}>
                  Confirmar reemplazo
                </Button>
              </form>
            )}
          {r.delivery_method === "shipping" && r.status !== "CANCELLED" && (
            <AfterSaleShipping
              orderId={orderId}
              entityId={r.id}
              kind="replacement"
              audience={audience}
              token={token}
              sessionId={sessionId}
              enabled={canDispatch && ["READY", "IN_TRANSIT"].includes(r.status)}
            />
          )}
        </article>
      ))}
      {audience === "seller" &&
        caseId &&
        canReserve &&
        !visible.some((r) => r.status !== "CANCELLED") && (
          <details
            onToggle={async (e) => {
              if (!e.currentTarget.open || products) return;
              try {
                const d = await request("?catalog=1");
                setProducts(d.products);
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudo cargar el inventario");
              }
            }}
          >
            <summary className="cursor-pointer text-sm font-medium">
              Preparar artículo de reemplazo
            </summary>
            <p className="my-2 text-xs text-muted">
              Reserva las mismas unidades del caso. No cobra diferencias de precio: acuerda el
              cambio antes de prepararlo. La entrega y el costo quedarán vinculados a esta compra.
            </p>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const key = clientId ?? crypto.randomUUID();
                setClient(key);
                void send({
                  action: "reserve",
                  caseId,
                  productId,
                  variantId: variantId || null,
                  method,
                  clientId: key,
                });
              }}
            >
              <fieldset disabled={busy} className="space-y-3">
                <label className="block text-sm">
                  Producto
                  <select
                    required
                    className="mt-1 w-full rounded-lg border border-line p-2"
                    value={productId}
                    onChange={(e) => {
                      setProduct(e.target.value);
                      setVariant("");
                      setClient(null);
                    }}
                  >
                    <option value="">Selecciona un producto</option>
                    {products?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} · {p.stock} disponibles
                      </option>
                    ))}
                  </select>
                </label>
                {!!product?.product_variants.some((v) => v.is_active) && (
                  <label className="block text-sm">
                    Variante
                    <select
                      required
                      value={variantId}
                      onChange={(e) => {
                        setVariant(e.target.value);
                        setClient(null);
                      }}
                      className="mt-1 w-full rounded-lg border border-line p-2"
                    >
                      <option value="">Selecciona la variante</option>
                      {product.product_variants
                        .filter((v) => v.is_active)
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} · {v.stock} disponibles
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm">
                  Entrega
                  <select
                    className="mt-1 w-full rounded-lg border border-line p-2"
                    value={method}
                    onChange={(e) => {
                      setMethod(e.target.value);
                      setClient(null);
                    }}
                  >
                    <option value="meetup">Entrega coordinada con nuevo NIP</option>
                    <option value="shipping">Envío por paquetería</option>
                  </select>
                </label>
                <Button type="submit" size="sm">
                  {busy ? "Guardando…" : "Reservar reemplazo"}
                </Button>
              </fieldset>
            </form>
          </details>
        )}
      {(visible.length > 0 || error) && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
          Consultar estado del reemplazo
        </Button>
      )}
    </div>
  );
}
