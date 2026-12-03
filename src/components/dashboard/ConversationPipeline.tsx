"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { conversationStages } from "@/domain/conversationPipeline";
type Stage = keyof typeof conversationStages;
type Data = {
  state: { stage: Stage; note: string; revision: number; updated_at: string | null };
  history: { stage: Stage; note: string; revision: number; created_at: string }[];
  metrics: { conversations: number; converted: number };
};
export function ConversationPipeline({
  channel,
  sender,
}: {
  channel: "instagram" | "whatsapp";
  sender: string;
}) {
  const [data, setData] = useState<Data | null>(null),
    [stage, setStage] = useState<Stage>("inquiry"),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch(
      `/api/dashboard/conversation-pipeline?channel=${channel}&sender=${encodeURIComponent(sender)}`,
      { cache: "no-store", signal: abort.signal },
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message ?? "No se pudo cargar");
        if (!abort.signal.aborted) {
          setData(d);
          if (!dirtyRef.current) {
            setStage(d.state.stage);
            setNote(d.state.note);
          }
          setError("");
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [channel, sender, refresh]);
  async function save() {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/dashboard/conversation-pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, sender, stage, note, revision: data.state.revision }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error?.message ?? "No se pudo guardar");
      setData({ ...data, state: { ...data.state, stage, note, revision: d.revision } });
      dirtyRef.current = false;
      setDirty(false);
      setRefresh((n) => n + 1);
      setNotice("Etapa guardada. El estado de pago no cambia.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-xl border border-line bg-surface p-4">
      <summary className="cursor-pointer font-semibold">
        Seguimiento comercial · {data ? conversationStages[data.state.stage] : "Cargando…"}
      </summary>
      <p className="mt-3 text-xs text-muted">
        Organización interna. La etapa no confirma pagos ni aparta inventario.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm">
          {error}{" "}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setRefresh((n) => n + 1)}
          >
            Consultar versión actual
          </Button>
        </p>
      )}
      {data && (
        <div className="mt-3 space-y-3">
          <label className="block text-sm font-medium">
            Etapa
            <select
              className="mt-1 block w-full rounded-lg border border-line bg-white p-2"
              value={stage}
              disabled={busy}
              onChange={(e) => {
                dirtyRef.current = true;
                setDirty(true);
                setNotice("");
                setStage(e.target.value as Stage);
              }}
            >
              {Object.entries(conversationStages).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Siguiente paso o motivo de pausa
            <textarea
              className="mt-1 block w-full rounded-lg border border-line bg-white p-2"
              maxLength={1000}
              rows={2}
              value={note}
              disabled={busy}
              onChange={(e) => {
                dirtyRef.current = true;
                setDirty(true);
                setNotice("");
                setNote(e.target.value);
              }}
            />
          </label>
          <Button size="sm" disabled={busy || !dirty} onClick={save}>
            {busy ? "Guardando…" : "Guardar seguimiento"}
          </Button>
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
          {dirty && (
            <p className="text-xs text-muted">
              Borrador sin guardar. Consultar la versión actual conserva lo que escribiste; revisa
              el historial antes de guardar.
            </p>
          )}
          <p className="text-xs text-muted">
            En este canal y conexión: {data.metrics.converted} de {data.metrics.conversations}{" "}
            conversaciones con al menos un pedido actualmente pagado (
            {data.metrics.conversations
              ? Math.round((100 * data.metrics.converted) / data.metrics.conversations)
              : 0}
            %). Histórico disponible, sin límite de fecha. Excluye reembolsos completos; reenviar un
            enlace no verifica la identidad del comprador.
          </p>
          {!!data.history.length && (
            <details>
              <summary className="cursor-pointer text-sm">Últimos cambios</summary>
              <ol className="mt-2 space-y-2 text-xs text-muted">
                {data.history.map((h) => (
                  <li key={h.revision}>
                    {new Date(h.created_at).toLocaleString("es-MX")} · {conversationStages[h.stage]}
                    {h.note && ` · ${h.note}`}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </details>
  );
}
