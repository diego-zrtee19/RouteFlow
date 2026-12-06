"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import {
  useWorkspaceFetch,
  useWorkspaceJson,
  useStoreWorkspace,
} from "@/components/shared/StoreWorkspace";
import { Button } from "@/components/ui/Button";
import type { Operation } from "@/domain/orderOperations";
import type { AfterSaleCase } from "@/domain/afterSales";
import { ReturnInstructions } from "./ReturnInstructions";
import { OrderReplacements } from "@/components/shared/OrderReplacements";
import { AfterSaleShipping } from "@/components/shared/AfterSaleShipping";
type ReturnCase = AfterSaleCase & {
  id: string;
  order_item_id: string;
  kind: "return" | "exchange";
  quantity: number;
  reason: string;
  inspection: string;
  state: string;
  restocked: boolean;
  revision: number;
};
type Dispatch = {
  responsible: string;
  planned_at: string;
  note: string;
  out_for_delivery: boolean;
  revision: number;
};
type Data = {
  dispatch: Dispatch | null;
  cases: ReturnCase[];
  items: { id: string; title: string; quantity: number }[];
  canDispatch: boolean;
  canManageReturns: boolean;
  canReturn: boolean;
  canRestock: boolean;
  activity: { id: string; action: string; detail: Record<string, unknown>; created_at: string }[];
};
const input = "mt-1 block w-full rounded-lg border border-line bg-white p-2 text-sm";
const states: Record<string, string> = {
  REQUESTED: "Solicitud registrada",
  APPROVED: "Esperando devolución",
  RECEIVED: "Mercancía recibida",
  CLOSED: "Cerrado",
  REJECTED: "No autorizado",
};
function useOperationPost() {
  const json = useWorkspaceJson();
  return (body: Operation) =>
    json("/api/dashboard/order-operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
}
function DispatchForm({
  orderId,
  initial,
  editable,
  onSaved,
}: {
  orderId: string;
  initial: Dispatch | null;
  editable: boolean;
  onSaved: () => void;
}) {
  const post = useOperationPost();
  const [responsible, setResponsible] = useState(initial?.responsible ?? ""),
    [planned, setPlanned] = useState(() => {
      if (!initial) return "";
      const d = new Date(initial.planned_at);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }),
    [note, setNote] = useState(initial?.note ?? ""),
    [out, setOut] = useState(initial?.out_for_delivery ?? false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await post({
            action: "dispatch",
            orderId,
            revision: initial?.revision ?? 0,
            responsible,
            plannedAt: new Date(planned).toISOString(),
            note,
            out,
          });
          setNotice("Reparto actualizado. La entrega continúa pendiente de confirmación por NIP.");
          onSaved();
        } catch (e) {
          setError(e instanceof Error ? e.message : "No se pudo guardar");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="font-semibold">Reparto propio</h3>
      <p className="text-sm text-muted">
        Organiza una entrega coordinada con tu repartidor. Este registro privado no sustituye el
        acuerdo con el comprador ni libera fondos. Confirma la entrega con el NIP en el apartado de
        entrega.
      </p>
      <fieldset disabled={!editable || busy} className="space-y-3">
        <label className="block text-sm">
          Responsable
          <input
            className={input}
            required
            maxLength={120}
            value={responsible}
            onChange={(e) => setResponsible(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Salida prevista (tu hora local)
          <input
            className={input}
            type="datetime-local"
            required
            value={planned}
            onChange={(e) => setPlanned(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Instrucciones internas
          <textarea
            className={input}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={out} onChange={(e) => setOut(e.target.checked)} />
          El repartidor ya salió
        </label>
        <Button size="sm" type="submit">
          {busy ? "Guardando…" : "Guardar reparto"}
        </Button>
      </fieldset>
      {!editable && (
        <p className="text-sm text-muted">
          El estado actual del pedido no permite editar el reparto.
        </p>
      )}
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
    </form>
  );
}
function CaseActions({
  orderId,
  c,
  canRestock,
  onSaved,
  allowed,
}: {
  allowed: boolean;
  orderId: string;
  c: ReturnCase;
  canRestock: boolean;
  onSaved: () => void;
}) {
  const post = useOperationPost();
  const [inspection, setInspection] = useState(""),
    [restock, setRestock] = useState(false),
    [received, setReceived] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const options = !allowed
    ? []
    : c.state === "REQUESTED"
      ? ["APPROVED", "REJECTED"]
      : c.state === "APPROVED"
        ? ["RECEIVED", "REJECTED"]
        : c.state === "RECEIVED"
          ? ["CLOSED"]
          : [];
  async function move(state: string) {
    setBusy(true);
    setError("");
    try {
      await post({
        action: "transition",
        orderId,
        caseId: c.id,
        revision: c.revision,
        state: state as "APPROVED" | "REJECTED" | "RECEIVED" | "CLOSED",
        inspection,
        restock: state === "RECEIVED" ? restock : c.restocked,
      });
      setInspection("");
      setReceived(false);
      setRestock(false);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {c.inspection && <p className="text-sm text-muted">Última anotación: {c.inspection}</p>}
      {c.restocked && (
        <p className="text-sm font-semibold">Se repusieron {c.quantity} unidades al recibir.</p>
      )}
      {!!options.length && (
        <>
          <label className="block text-sm">
            Anotación / resultado de la inspección
            <textarea
              className={input}
              value={inspection}
              maxLength={1000}
              disabled={busy}
              onChange={(e) => setInspection(e.target.value)}
            />
          </label>
          {c.state === "APPROVED" && (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={received}
                  disabled={busy}
                  onChange={(e) => setReceived(e.target.checked)}
                />
                Confirmo la recepción física de las {c.quantity} unidades de este caso.
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={restock}
                  disabled={busy || !canRestock}
                  onChange={(e) => setRestock(e.target.checked)}
                />
                Reponer estas unidades: inspeccionadas y aptas para venta.
              </label>
              {!canRestock && (
                <p className="text-xs text-muted">
                  Sin reserva confirmada o stock ya liberado: no se permite reposición automática.
                </p>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {options.map((state) => (
              <Button
                key={state}
                variant={state === "REJECTED" ? "ghost" : "secondary"}
                size="sm"
                disabled={busy || !inspection.trim() || (state === "RECEIVED" && !received)}
                onClick={() => move(state)}
              >
                {state === "APPROVED"
                  ? "Autorizar devolución"
                  : state === "REJECTED"
                    ? "No autorizar"
                    : state === "RECEIVED"
                      ? "Registrar recepción"
                      : "Cerrar gestión"}
              </Button>
            ))}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
function Operations({ orderId }: { orderId: string }) {
  const workspaceFetch = useWorkspaceFetch();
  const post = useOperationPost();
  const workspace = useStoreWorkspace();
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0),
    [item, setItem] = useState(""),
    [kind, setKind] = useState<"return" | "exchange">("return"),
    [quantity, setQuantity] = useState(1),
    [reason, setReason] = useState(""),
    [clientId, setClientId] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const reload = () => setRefresh((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    workspaceFetch(`/api/dashboard/order-operations?orderId=${orderId}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message ?? "No se pudo consultar");
        if (!controller.signal.aborted) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [orderId, refresh, workspaceFetch]);
  return (
    <details className="rounded-2xl border border-line bg-white p-5 sm:p-6 space-y-4">
      <summary className="cursor-pointer text-lg font-semibold">
        Reparto propio, cambios y devoluciones
      </summary>
      <p className="text-sm text-muted">
        Gestión interna del vendedor. No cambia el estado del pago ni ejecuta reembolsos. Los
        acuerdos y las respuestas al comprador se guardan en cada caso. Un reemplazo se vincula a la
        compra original y no representa otra venta pagada.
      </p>
      {!workspace && (
        <Link
          href={`/dashboard/disputes#case-order-${orderId}`}
          className="text-sm font-medium text-accent-700 underline"
        >
          Ver atención al comprador
        </Link>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <Button variant="ghost" size="sm" onClick={reload}>
        Consultar estado actual
      </Button>
      {!data && !error && <p role="status">Consultando operación…</p>}
      {data && (
        <>
          {(data.canDispatch || data.dispatch) && (
            <DispatchForm
              orderId={orderId}
              initial={data.dispatch}
              editable={data.canDispatch}
              onSaved={reload}
            />
          )}
          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="font-semibold">Registrar cambio o devolución</h3>
            {data.canReturn && data.items.length ? (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  setError("");
                  setNotice("");
                  const key = clientId ?? crypto.randomUUID();
                  setClientId(key);
                  try {
                    await post({
                      action: "request",
                      orderId,
                      itemId: item,
                      clientId: key,
                      kind,
                      quantity,
                      reason,
                    });
                    setClientId(null);
                    setReason("");
                    setNotice("Solicitud registrada. Aún no cambia el inventario.");
                    reload();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "No se pudo registrar");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <fieldset disabled={busy} className="space-y-3">
                  <label className="block text-sm">
                    Artículo
                    <select
                      className={input}
                      value={item}
                      required
                      onChange={(e) => {
                        setItem(e.target.value);
                        setClientId(null);
                      }}
                    >
                      <option value="">Selecciona el artículo</option>
                      {data.items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.title} · {i.quantity} compradas
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      Tipo
                      <select
                        className={input}
                        value={kind}
                        onChange={(e) => {
                          setKind(e.target.value as "return" | "exchange");
                          setClientId(null);
                        }}
                      >
                        <option value="return">Devolución</option>
                        <option value="exchange">Cambio</option>
                      </select>
                    </label>
                    <label className="block text-sm">
                      Unidades
                      <input
                        className={input}
                        type="number"
                        min={1}
                        max={data.items.find((i) => i.id === item)?.quantity ?? 1}
                        required
                        value={quantity}
                        onChange={(e) => {
                          setQuantity(Number(e.target.value));
                          setClientId(null);
                        }}
                      />
                    </label>
                  </div>
                  <label className="block text-sm">
                    Motivo y acuerdo con el comprador
                    <textarea
                      className={input}
                      maxLength={1000}
                      required
                      value={reason}
                      onChange={(e) => {
                        setReason(e.target.value);
                        setClientId(null);
                      }}
                    />
                  </label>
                  <Button type="submit" size="sm">
                    {busy ? "Guardando…" : "Registrar solicitud"}
                  </Button>
                </fieldset>
              </form>
            ) : (
              <p className="text-sm text-muted">
                Disponible para pedidos enviados, entregados o en revisión posterior al pago, con
                artículos registrados.
              </p>
            )}
            {notice && (
              <p role="status" className="text-sm">
                {notice}
              </p>
            )}
            {data.cases.map((c) => (
              <article key={c.id} className="rounded-xl border border-line p-4 space-y-3">
                {data.canManageReturns && (
                  <ReturnInstructions orderId={orderId} current={c} onSaved={reload} />
                )}
                {c.return_method === "shipping" && (
                  <AfterSaleShipping
                    orderId={orderId}
                    entityId={c.id}
                    kind="return"
                    audience="seller"
                    enabled={data.canManageReturns && c.state === "APPROVED"}
                  />
                )}
                {c.kind === "exchange" && (
                  <OrderReplacements
                    orderId={orderId}
                    audience="seller"
                    caseId={c.id}
                    canReserve={data.canManageReturns && c.state === "RECEIVED"}
                    canDispatch={!workspace || workspace.permissions.includes("orders.dispatch")}
                    onChanged={reload}
                  />
                )}
                <h4 className="font-semibold text-sm">
                  {c.kind === "exchange" ? "Cambio" : "Devolución"} · {states[c.state]}
                </h4>
                <p className="text-sm">
                  {data.items.find((i) => i.id === c.order_item_id)?.title ?? "Artículo"} ×{" "}
                  {c.quantity}
                </p>
                <p className="text-sm text-muted">{c.reason}</p>
                <CaseActions
                  orderId={orderId}
                  c={c}
                  allowed={data.canManageReturns}
                  canRestock={data.canRestock}
                  onSaved={reload}
                />
              </article>
            ))}
            <p className="text-xs text-muted">
              Últimos 50 casos. Revisa físicamente los artículos antes de reponerlos. La mercancía
              dañada puede recibirse sin volver a ponerla a la venta.
            </p>
          </section>
          {!!data.activity.length && (
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                Historial de operación
              </summary>
              <ol className="mt-2 space-y-2 text-xs text-muted">
                {data.activity.map((a) => (
                  <li key={a.id}>
                    {new Date(a.created_at).toLocaleString("es-MX")} ·{" "}
                    {a.action.startsWith("return_")
                      ? `Devolución: ${states[a.action.slice(7).toUpperCase()] ?? "solicitud registrada"}`
                      : "Reparto actualizado"}
                    {typeof a.detail.inspection === "string" && ` · ${a.detail.inspection}`}
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-xs text-muted">Últimos 20 movimientos.</p>
            </details>
          )}
        </>
      )}
    </details>
  );
}
export function OrderOperations({ orderId }: { orderId: string }) {
  const { userId } = useAuth();
  return userId ? <Operations key={`${userId}:${orderId}`} orderId={orderId} /> : null;
}
