"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { Button } from "@/components/ui/Button";
import { VariantCosts } from "@/components/dashboard/VariantCosts";
import {
  conditionLabels,
  parseBusinessDetails,
  type BusinessDetails,
  type BusinessHistory,
} from "@/domain/productBusinessDetails";
type Product = { id: string; currency: string };
type Result = { details: BusinessDetails | null; history: BusinessHistory[] };
type Fields = {
  sku: string;
  cost: string;
  condition: string;
  threshold: string;
  provenance: string;
};
const empty: Fields = {
  sku: "",
  cost: "",
  condition: "unspecified",
  threshold: "3",
  provenance: "",
};
class BusinessRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  const body = await r.json();
  if (!r.ok)
    throw new BusinessRequestError(
      body.error?.message ?? "No pudimos completar la operación",
      r.status,
    );
  return body;
}
function BusinessEditor({ product, onSaved }: { product: Product; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [fields, setFields] = useState<Fields>(empty);
  const [revision, setRevision] = useState(0);
  const [history, setHistory] = useState<BusinessHistory[]>([]);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const attempt = useRef<Record<string, unknown> | null>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setBusy(true);
      try {
        const result = await request<Result>(
          `/api/dashboard/inventory/details?productId=${encodeURIComponent(product.id)}`,
          { signal },
        );
        if (signal?.aborted) return;
        const d = result.details;
        setFields(
          d
            ? {
                sku: d.sku,
                cost: d.unit_cost === null ? "" : String(d.unit_cost),
                condition: d.condition,
                threshold: String(d.low_stock_threshold),
                provenance: d.provenance,
              }
            : empty,
        );
        setRevision(d?.revision ?? 0);
        setHistory(result.history);
        setLoaded(true);
        setDirty(false);
        setError("");
      } catch (e) {
        if (!signal?.aborted)
          setError(e instanceof Error ? e.message : "No pudimos cargar los datos privados");
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [product.id],
  );
  useEffect(() => {
    if (!open || loaded) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [open, loaded, load]);
  function edit(key: keyof Fields, value: string) {
    setFields((old) => ({ ...old, [key]: value }));
    setDirty(true);
    setMessage("");
  }
  return (
    <details className="border-t border-line pt-2" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
        Costo y control interno · privado
      </summary>
      <p className="text-xs text-muted">
        Solo tu tienda puede ver estos datos. Guardarlos no cambia el precio público, las
        existencias ni los pedidos anteriores.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy || uncertain}
        onClick={() => {
          if (dirty && !window.confirm("¿Descartar el borrador y recargar los datos guardados?"))
            return;
          setMessage("");
          void load();
        }}
      >
        Recargar datos guardados
      </Button>
      {!loaded ? (
        busy ? (
          <p role="status" className="py-3 text-sm text-muted">
            Cargando datos privados…
          </p>
        ) : null
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            setMessage("");
            try {
              if (!attempt.current) {
                const body = {
                  productId: product.id,
                  clientId: crypto.randomUUID(),
                  revision,
                  sku: fields.sku,
                  unitCost: fields.cost === "" ? null : Number(fields.cost),
                  condition: fields.condition,
                  threshold: Number(fields.threshold),
                  provenance: fields.provenance,
                };
                if (!parseBusinessDetails(body))
                  throw new BusinessRequestError("Revisa los campos antes de guardar", 400);
                attempt.current = body;
              }
              await request("/api/dashboard/inventory/details", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(attempt.current),
              });
              attempt.current = null;
              setUncertain(false);
              setDirty(false);
              setMessage("Datos privados guardados.");
              await load();
              onSaved?.();
            } catch (e) {
              if (e instanceof BusinessRequestError && e.status >= 400 && e.status < 500) {
                attempt.current = null;
                setUncertain(false);
              } else if (attempt.current) setUncertain(true);
              setError(e instanceof Error ? e.message : "No se pudo confirmar el guardado");
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy || uncertain} className="space-y-3">
            <label className="block text-sm">
              SKU / clave interna
              <input
                required
                maxLength={64}
                value={fields.sku}
                onChange={(e) => edit("sku", e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line p-2.5"
              />
            </label>
            <label className="block text-sm">
              Costo de compra por unidad ({product.currency})
              <input
                type="number"
                min="0"
                max="500000"
                step="0.01"
                value={fields.cost}
                onChange={(e) => edit("cost", e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line p-2.5"
              />
              <span className="mt-1 block text-xs text-muted">
                Vacío significa sin registrar. Cero significa que no tuvo costo de compra.
              </span>
            </label>
            <label className="block text-sm">
              Condición
              <select
                value={fields.condition}
                onChange={(e) => edit("condition", e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line p-2.5"
              >
                {Object.entries(conditionLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Avisarme cuando queden estas unidades
              <input
                required
                type="number"
                min="0"
                max="100000"
                step="1"
                value={fields.threshold}
                onChange={(e) => edit("threshold", e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line p-2.5"
              />
            </label>
            <label className="block text-sm">
              Procedencia / referencia de compra
              <textarea
                maxLength={1000}
                value={fields.provenance}
                onChange={(e) => edit("provenance", e.target.value)}
                className="mt-1 block min-h-24 w-full rounded-lg border border-line p-2.5"
              />
              <span className="mt-1 block text-xs text-muted">
                Una referencia interna de dónde adquiriste este artículo.
              </span>
            </label>
          </fieldset>
          {uncertain && (
            <p className="text-xs text-muted">
              Conservamos el mismo intento para evitar duplicados. Reintenta antes de cambiar los
              datos.
            </p>
          )}
          <Button
            type="submit"
            isLoading={busy}
            disabled={busy || (!dirty && !uncertain)}
            size="sm"
          >
            {uncertain ? "Reintentar guardado" : "Guardar datos privados"}
          </Button>
          {message && (
            <p role="status" className="text-sm text-accent-700">
              {message}
            </p>
          )}
          <details className="pt-2">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
              Historial de datos privados
            </summary>
            <p className="text-xs text-muted">
              Últimos 10 cambios manuales desde esta actualización. Este historial no es el de
              existencias.
            </p>
            <ul className="divide-y divide-line">
              {history.map((h) => (
                <li key={h.id} className="space-y-1 py-3 text-xs">
                  <p className="font-semibold">
                    Revisión {h.revision} · {new Date(h.created_at).toLocaleString("es-MX")}
                  </p>
                  <p>
                    Costo:{" "}
                    {h.before_data
                      ? h.before_data.unitCost == null
                        ? "sin registrar"
                        : String(h.before_data.unitCost)
                      : "sin ficha"}{" "}
                    →{" "}
                    {h.after_data.unitCost == null
                      ? "sin registrar"
                      : String(h.after_data.unitCost)}{" "}
                    {product.currency}
                  </p>
                  <p>
                    SKU: {String(h.before_data?.sku ?? "sin ficha")} → {String(h.after_data.sku)}
                  </p>
                  <p>
                    Condición:{" "}
                    {conditionLabels[String(h.after_data.condition)] ?? "Sin especificar"} · Alerta:{" "}
                    {String(h.after_data.threshold)} unidades
                  </p>
                  {typeof h.after_data.provenance === "string" && h.after_data.provenance && (
                    <p className="whitespace-pre-wrap break-words">
                      Procedencia: {h.after_data.provenance}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {history.length === 0 && (
              <p className="py-3 text-xs text-muted">
                Todavía no hay cambios manuales registrados.
              </p>
            )}
          </details>
        </form>
      )}
      {open && <VariantCosts productId={product.id} currency={product.currency} />}
    </details>
  );
}
export function ProductBusinessEditor({
  product,
  onSaved,
}: {
  product: Product;
  onSaved?: () => void;
}) {
  const { userId } = useAuth();
  return userId ? (
    <BusinessEditor key={`${userId}:${product.id}`} product={product} onSaved={onSaved} />
  ) : null;
}
