"use client";
import { useCallback, useEffect, useState } from "react";
import { useWorkspaceFetch } from "./StoreWorkspace";
import { Button } from "@/components/ui/Button";
import type { ShippingRate } from "@/domain/types";
type Job = {
  id: string;
  entity_type: string;
  entity_id: string;
  state: string;
  service_code: string;
  tracking_number: string | null;
  tracking_status: string | null;
  tracking_checked_at: string | null;
  hasLabel: boolean;
};
export function AfterSaleShipping({
  orderId,
  entityId,
  kind,
  audience,
  enabled,
  token,
  sessionId,
}: {
  orderId: string;
  entityId: string;
  kind: "return" | "replacement";
  audience: "buyer" | "seller";
  enabled: boolean;
  token?: string | null;
  sessionId?: string | null;
}) {
  const workspaceFetch = useWorkspaceFetch(),
    [job, setJob] = useState<Job | null>(null),
    [rates, setRates] = useState<ShippingRate[] | null>(null),
    [service, setService] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [quote, setQuote] = useState<{
    fingerprint: string;
    package: { weightKg: number; dimensions: { length: number; width: number; height: number } };
    route: { origin: string; destination: string };
  } | null>(null);
  const request = useCallback(
    (suffix = "", init?: RequestInit) =>
      workspaceFetch(`/api/orders/${orderId}/after-sale-shipping${suffix}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          "x-routeflow-audience": audience,
          ...(token
            ? { "x-buyer-token": token }
            : sessionId
              ? { "x-checkout-session-id": sessionId }
              : {}),
        },
      }),
    [workspaceFetch, orderId, audience, token, sessionId],
  );
  useEffect(() => {
    const c = new AbortController();
    request("", { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message || "No se pudo consultar");
        if (!c.signal.aborted) {
          setJob(
            d.shipments.find((j: Job) => j.entity_id === entityId && j.entity_type === kind) ??
              null,
          );
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [request, entityId, kind, refresh]);
  useEffect(() => {
    if (audience !== "buyer") return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") setRefresh((n) => n + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, [audience]);
  async function send(action: "quote" | "create") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await request("", {
          method: "POST",
          body: JSON.stringify({
            action,
            type: kind,
            entityId,
            serviceCode: job?.service_code ?? service,
            fingerprint: quote?.fingerprint,
            confirmPackage: job?.state === "CREATED" || confirmed,
          }),
        }),
        d = await r.json();
      if (!r.ok) throw Error(d.error?.message || d.message || "No se pudo completar");
      if (action === "quote") {
        setRates(d.rates);
        setQuote(d);
        setService("");
        setConfirmed(false);
      } else setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
      setRefresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      {job && (
        <>
          <p className="text-sm">
            {job.tracking_number
              ? `FedEx · ${job.tracking_number}`
              : "Guía en proceso o pendiente de revisión"}
          </p>
          {job.tracking_number && (
            <a
              className="text-sm underline"
              target="_blank"
              rel="noreferrer"
              href={`https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(job.tracking_number)}`}
            >
              Ver rastreo en FedEx
            </a>
          )}
          <p className="text-xs text-muted">
            Estado del transportista: {job.tracking_status ?? "Sin confirmación"}. Crear la etiqueta
            no confirma la entrega.
            {job.tracking_checked_at &&
              ` Actualizado: ${new Date(job.tracking_checked_at).toLocaleString("es-MX")}`}
          </p>
          {job.hasLabel && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const r = await request(`?label=${job.id}`);
                  if (!r.ok) throw Error("No se pudo descargar la etiqueta");
                  const url = URL.createObjectURL(await r.blob()),
                    a = document.createElement("a");
                  a.href = url;
                  a.download = "routeflow-guia.pdf";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "No se pudo descargar");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Descargar etiqueta PDF
            </Button>
          )}
        </>
      )}
      {audience === "seller" && enabled && (!job || (job.state === "CREATED" && !job.hasLabel)) && (
        <>
          <p className="text-xs text-muted">
            FedEx de prueba. La dirección y el paquete se toman del pedido, ajustes de la tienda y
            producto. Revisa estos datos antes de generar.
          </p>
          {!job && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void send("quote")}
            >
              {busy ? "Consultando…" : "Consultar servicios FedEx"}
            </Button>
          )}
          {rates && !rates.length && (
            <p className="text-sm">FedEx no devolvió servicios para esta ruta.</p>
          )}
          {!!rates?.length && (
            <fieldset disabled={busy} className="space-y-2">
              <label className="block text-sm">
                Servicio
                <select
                  className="mt-1 w-full rounded-lg border border-line p-2"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                >
                  <option value="">Selecciona un servicio</option>
                  {rates.map((r) => (
                    <option key={r.serviceCode} value={r.serviceCode}>
                      {r.serviceName} · {r.rate} {r.currency} (prueba)
                    </option>
                  ))}
                </select>
              </label>
              {quote && (
                <p className="text-xs text-muted">
                  {quote.route.origin} → {quote.route.destination}. Paquete completo:{" "}
                  {quote.package.weightKg} kg · {quote.package.dimensions.length} ×{" "}
                  {quote.package.dimensions.width} × {quote.package.dimensions.height} cm. Corrige
                  el producto antes de generar si no corresponde al paquete cerrado.
                </p>
              )}
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Confirmo direcciones, peso total y dimensiones del paquete.
              </label>
              <Button
                size="sm"
                disabled={!service || !confirmed}
                onClick={() => void send("create")}
              >
                Generar etiqueta de prueba
              </Button>
            </fieldset>
          )}
          {job?.state === "CREATED" && !job.hasLabel && (
            <Button size="sm" disabled={busy} onClick={() => void send("create")}>
              Recuperar etiqueta existente
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {job && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
          Actualizar rastreo guardado
        </Button>
      )}
    </div>
  );
}
