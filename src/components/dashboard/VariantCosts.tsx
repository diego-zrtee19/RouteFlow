"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
type Variant = { id: string; label: string; cost: number | null; revision: number };
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  const d = await r.json();
  if (!r.ok) throw Error(d.error?.message ?? "No se pudo completar");
  return d;
}
function CostRow({
  variant,
  currency,
  onSaved,
}: {
  variant: Variant;
  currency: string;
  onSaved: () => void;
}) {
  const [cost, setCost] = useState(variant.cost === null ? "" : String(variant.cost)),
    [revision, setRevision] = useState(variant.revision),
    [client, setClient] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <form
      className="space-y-2 rounded-xl border border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        setNotice("");
        const key = client ?? crypto.randomUUID();
        setClient(key);
        try {
          const d = await request<{ revision: number }>("/api/dashboard/inventory/variant-costs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              variantId: variant.id,
              clientId: key,
              revision,
              cost: cost === "" ? null : Number(cost),
            }),
          });
          setRevision(d.revision);
          setClient(null);
          setNotice("Costo de variante guardado. Las ventas anteriores conservan su costo.");
          onSaved();
        } catch (e) {
          setError(e instanceof Error ? e.message : "No se pudo guardar");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block text-sm font-medium">
        {variant.label} · costo por unidad ({currency})
        <input
          type="number"
          min="0"
          max="500000"
          step="0.01"
          className="mt-1 block w-full rounded-lg border border-line p-2"
          value={cost}
          disabled={busy}
          placeholder="Usar costo del producto"
          onChange={(e) => {
            setCost(e.target.value);
            setClient(null);
            setNotice("");
          }}
        />
      </label>
      <p className="text-xs text-muted">
        Guardado:{" "}
        {variant.cost === null
          ? "Usa el costo del producto"
          : `${variant.cost.toFixed(2)} ${currency}`}
      </p>
      {variant.revision !== revision && (
        <p role="status" className="text-xs text-muted">
          Hay una versión más reciente. Revisa el costo guardado antes de reemplazar tu borrador.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={busy || variant.revision !== revision}
        >
          {busy ? "Guardando…" : "Guardar costo de variante"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setCost(variant.cost === null ? "" : String(variant.cost));
            setRevision(variant.revision);
            setClient(null);
            setError("");
            setNotice("");
          }}
        >
          Usar valor guardado
        </Button>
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
    </form>
  );
}
export function VariantCosts({ productId, currency }: { productId: string; currency: string }) {
  const [open, setOpen] = useState(false),
    [variants, setVariants] = useState<Variant[]>([]),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    request<{ variants: Variant[] }>(
      `/api/dashboard/inventory/variant-costs?productId=${productId}`,
      { signal: controller.signal },
    )
      .then((d) => {
        if (!controller.signal.aborted) {
          setVariants(d.variants);
          setLoaded(true);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [productId, open, refresh]);
  return (
    <details
      className="mt-4 rounded-xl border border-line p-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Costos por variante · privados
      </summary>
      <p className="mt-2 text-xs text-muted">
        Deja vacío para usar el costo general del producto. Cero significa que esa variante no tuvo
        costo de compra. Los cambios aplican a pagos confirmados a partir de ahora.
      </p>
      <Button size="sm" variant="ghost" onClick={() => setRefresh((n) => n + 1)}>
        Actualizar costos guardados
      </Button>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {!loaded && !error && (
        <p role="status" className="text-sm">
          Consultando variantes…
        </p>
      )}
      <div className="mt-3 space-y-3">
        {variants.map((v) => (
          <CostRow
            key={v.id}
            variant={v}
            currency={currency}
            onSaved={() => setRefresh((n) => n + 1)}
          />
        ))}
      </div>
      {loaded && !variants.length && (
        <p className="text-sm text-muted">Este producto no tiene variantes.</p>
      )}
    </details>
  );
}
