"use client";
import { useEffect, useState } from "react";
import type { toSellerOrderView } from "@/domain/dto";
import { Button } from "@/components/ui/Button";
import { OrderOperations } from "@/components/dashboard/OrderOperations";
import { MessageInbox } from "@/components/dashboard/MessageInbox";
import { FollowupQueue } from "@/components/dashboard/FollowupQueue";
import {
  StoreWorkspaceProvider,
  useWorkspaceJson,
  useStoreWorkspace,
} from "@/components/shared/StoreWorkspace";
import type { TeamPermission } from "@/domain/teamPermissions";
type Order = ReturnType<typeof toSellerOrderView>;
function TeamOrders() {
  const json = useWorkspaceJson(),
    workspace = useStoreWorkspace()!;
  useEffect(() => {
    setId(new URL(window.location.href).searchParams.get("orderId") ?? "");
  }, []);
  const [orders, setOrders] = useState<Order[]>([]),
    [order, setOrder] = useState<Order | null>(null),
    [id, setId] = useState(""),
    [refresh, setRefresh] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [pin, setPin] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    json<{ orders: Order[] }>("/api/dashboard/orders", { signal: abort.signal })
      .then((d) => {
        if (!abort.signal.aborted) {
          setOrders(d.orders.slice(0, 50));
          setError("");
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setOrders([]);
          setOrder(null);
          setError(e.message);
        }
      });
    return () => abort.abort();
  }, [json, refresh]);
  useEffect(() => {
    if (!id) {
      setOrder(null);
      return;
    }
    const abort = new AbortController();
    setOrder(null);
    setPin("");
    json<{ order: Order }>(`/api/dashboard/orders?id=${encodeURIComponent(id)}`, {
      signal: abort.signal,
    })
      .then((d) => {
        if (!abort.signal.aborted) {
          setOrder(d.order);
          setError("");
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [json, id, refresh]);
  async function act(action: "ship" | "complete-delivery") {
    if (!order || busy) return;
    setBusy(true);
    setError("");
    try {
      await json(`/api/orders/${order.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "ship" ? { provider: "FEDEX" } : { pin }),
      });
      setPin("");
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Pedidos del equipo</h2>
        <Button variant="secondary" size="sm" onClick={() => setRefresh((n) => n + 1)}>
          Actualizar pedidos
        </Button>
      </div>
      <label className="block text-sm font-medium">
        Pedido
        <select
          className="mt-1 block w-full rounded-xl border border-line bg-white p-3"
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">Selecciona un pedido</option>
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.orderNumber} · {o.buyerName} · {o.status}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted">
        Hasta 50 pedidos recientes. Tus permisos se comprueban al consultar o realizar una acción.
      </p>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {order && (
        <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
          <h3 className="text-lg font-semibold">{order.orderNumber}</h3>
          <p className="text-sm">
            {order.status} · Pago: {order.paymentStatus}
          </p>
          <div className="text-sm">
            <p>{order.buyerName}</p>
            <p className="break-all">{order.buyerEmail}</p>
            <p>{order.buyerPhone}</p>
            <p>
              {[
                order.shippingAddress.street,
                order.shippingAddress.city,
                order.shippingAddress.state,
                order.shippingAddress.postalCode,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
          <ul className="space-y-2 text-sm">
            {order.items.map((i) => (
              <li key={i.id}>
                {i.title} × {i.quantity}
              </li>
            ))}
          </ul>
          <p className="font-semibold">
            Total del pedido: {order.amount.toFixed(2)} {order.currency}
          </p>
          {order.shipment && (
            <p className="text-sm">
              {order.shipment.carrierName} · Rastreo: {order.shipment.trackingNumber}
            </p>
          )}
          {order.shipment?.labelUrl && (
            <a
              className="inline-block text-sm font-medium text-accent-700 underline"
              target="_blank"
              rel="noreferrer"
              href={`/api/orders/${order.id}/label?teamStore=${workspace.sellerId}`}
            >
              Abrir etiqueta
            </a>
          )}
          {workspace.permissions.includes("orders.dispatch") &&
            order.paymentStatus === "SUCCEEDED" &&
            ["PAID", "READY_TO_SHIP"].includes(order.status) &&
            (order.deliveryMethod === "shipping" ? (
              <Button disabled={busy || !!order.shipment} onClick={() => void act("ship")}>
                {busy ? "Consultando transportista…" : "Generar guía FedEx"}
              </Button>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act("complete-delivery");
                }}
              >
                <label className="block text-sm font-medium">
                  NIP que entrega el comprador al recibir
                  <input
                    className="mt-1 block w-full max-w-xs rounded-xl border border-line p-3"
                    inputMode="numeric"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    autoComplete="off"
                    value={pin}
                    disabled={busy}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                  />
                </label>
                <Button type="submit" disabled={busy || pin.length !== 6}>
                  {busy ? "Confirmando…" : "Confirmar entrega con NIP"}
                </Button>
              </form>
            ))}
          <OrderOperations key={order.id} orderId={order.id} />
        </article>
      )}
    </section>
  );
}
function Workspace({ permissions }: { permissions: TeamPermission[] }) {
  const [tab, setTab] = useState<"orders" | "instagram" | "whatsapp">(
    permissions.includes("orders.read") ? "orders" : "instagram",
  );
  const canReadMessages = permissions.includes("messages.read");
  useEffect(() => {
    const channel = new URL(window.location.href).searchParams.get("channel");
    if (canReadMessages && (channel === "instagram" || channel === "whatsapp")) setTab(channel);
  }, [canReadMessages]);
  function chooseTab(value: "orders" | "instagram" | "whatsapp") {
    setTab(value);
    const url = new URL(window.location.href);
    url.searchParams.delete("sender");
    if (value === "orders") url.searchParams.delete("channel");
    else {
      url.searchParams.set("channel", value);
      url.searchParams.delete("orderId");
    }
    window.history.replaceState(null, "", url);
  }
  const allowed =
    tab === "orders" ? permissions.includes("orders.read") : permissions.includes("messages.read");
  return (
    <div className="space-y-5 rounded-2xl border border-line bg-surface p-4 sm:p-6">
      <nav aria-label="Trabajo del equipo" className="flex flex-wrap gap-2">
        {permissions.includes("orders.read") && (
          <Button
            size="sm"
            variant={tab === "orders" ? "primary" : "secondary"}
            onClick={() => chooseTab("orders")}
          >
            Pedidos y entregas
          </Button>
        )}
        {permissions.includes("messages.read") &&
          (["instagram", "whatsapp"] as const).map((c) => (
            <Button
              key={c}
              size="sm"
              variant={tab === c ? "primary" : "secondary"}
              onClick={() => chooseTab(c)}
            >
              {c === "instagram" ? "Instagram" : "WhatsApp"}
            </Button>
          ))}
      </nav>
      {allowed &&
        (tab === "orders" ? (
          <TeamOrders />
        ) : (
          <>
            <FollowupQueue key={tab} channel={tab} />
            <MessageInbox channel={tab} />
          </>
        ))}
    </div>
  );
}
export function TeamWorkspace({
  sellerId,
  permissions,
}: {
  sellerId: string;
  permissions: TeamPermission[];
}) {
  if (!permissions.includes("orders.read") && !permissions.includes("messages.read")) return null;
  return (
    <StoreWorkspaceProvider value={{ sellerId, permissions }}>
      <Workspace key={`${sellerId}:${permissions.join(",")}`} permissions={permissions} />
    </StoreWorkspaceProvider>
  );
}
