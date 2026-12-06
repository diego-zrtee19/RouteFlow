"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useWorkspaceJson } from "@/components/shared/StoreWorkspace";
import type { AfterSaleCase } from "@/domain/afterSales";
export function ReturnInstructions({
  orderId,
  current,
  onSaved,
}: {
  orderId: string;
  current: AfterSaleCase;
  onSaved: () => void;
}) {
  const json = useWorkspaceJson(),
    [method, setMethod] = useState(current.return_method ?? "meetup"),
    [instructions, setInstructions] = useState(current.return_instructions),
    [update, setUpdate] = useState(current.buyer_update),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(current.revision);
  // Keep edits if another action changed the case. The user chooses whether to discard them.
  const stale = revision !== current.revision;
  useEffect(() => {
    setNotice("");
  }, [current.revision]);
  return (
    <details className="border-t border-line pt-3">
      <summary className="cursor-pointer text-sm font-medium">
        Respuesta e instrucciones para el comprador
      </summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || stale) return;
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const r = await json<{ result: number }>(`/api/orders/${orderId}/after-sales`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-routeflow-audience": "seller" },
              body: JSON.stringify({ caseId: current.id, revision, method, instructions, update }),
            });
            setRevision(r.result);
            setNotice("Respuesta visible en el seguimiento del comprador.");
            onSaved();
          } catch (e) {
            setError(e instanceof Error ? e.message : "No se pudo guardar");
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-xs text-muted">
          Estos textos sí los verá el comprador. Las notas de inspección siguen siendo internas. No
          generan una guía ni realizan un reembolso.
        </p>
        {stale && (
          <p role="status" className="text-sm">
            El caso cambió.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                setRevision(current.revision);
                setMethod(current.return_method ?? "meetup");
                setInstructions(current.return_instructions);
                setUpdate(current.buyer_update);
              }}
            >
              Descartar mi borrador y usar la versión guardada
            </button>
          </p>
        )}
        <fieldset
          disabled={busy || stale || ["CLOSED", "REJECTED"].includes(current.state)}
          className="space-y-3"
        >
          <label className="block text-sm">
            Forma de devolución
            <select
              className="mt-1 w-full rounded-lg border border-line p-2"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="meetup">Entrega coordinada</option>
              <option value="shipping">Envío acordado</option>
            </select>
          </label>
          <label className="block text-sm">
            Respuesta al comprador
            <textarea
              className="mt-1 w-full rounded-lg border border-line p-2"
              maxLength={1000}
              value={update}
              onChange={(e) => setUpdate(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            Dónde, cuándo y cómo devolver
            <textarea
              className="mt-1 w-full rounded-lg border border-line p-2"
              maxLength={1000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </label>
          <Button type="submit" size="sm">
            {busy ? "Guardando…" : "Guardar respuesta"}
          </Button>
        </fieldset>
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
    </details>
  );
}
