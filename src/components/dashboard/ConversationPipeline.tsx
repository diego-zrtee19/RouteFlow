"use client";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceFetch, useStoreWorkspace } from "@/components/shared/StoreWorkspace";
import { Button } from "@/components/ui/Button";
import { conversationStages } from "@/domain/conversationPipeline";
type Stage = keyof typeof conversationStages;
type Data = {
  state: {
    stage: Stage;
    note: string;
    revision: number;
    updated_at: string | null;
    assigned_to?: string | null;
    follow_up_at?: string | null;
  };
  history: { stage: Stage; note: string; revision: number; created_at: string }[];
  metrics: { conversations: number; converted: number };
  assignees: { user_id: string; display_email: string | null }[];
};
export function ConversationPipeline({
  channel,
  sender,
}: {
  channel: "instagram" | "whatsapp";
  sender: string;
}) {
  const workspaceFetch = useWorkspaceFetch();
  const workspace = useStoreWorkspace();
  const canEdit = !workspace || workspace.permissions.includes("messages.write");
  const [data, setData] = useState<Data | null>(null),
    [stage, setStage] = useState<Stage>("inquiry"),
    [note, setNote] = useState(""),
    [assigned, setAssigned] = useState(""),
    [followup, setFollowup] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    workspaceFetch(
      `/api/dashboard/conversation-pipeline?channel=${channel}&sender=${encodeURIComponent(sender)}`,
      { cache: "no-store", signal: abort.signal },
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error?.message ?? "No se pudo cargar");
        if (!abort.signal.aborted) {
          if (!dirtyRef.current) {
            setData(d);
            setStage(d.state.stage);
            setNote(d.state.note);
            setAssigned(d.state.assigned_to ?? "");
            const date = d.state.follow_up_at ? new Date(d.state.follow_up_at) : null;
            setFollowup(
              date
                ? new Date(date.getTime() - date.getTimezoneOffset() * 60000)
                    .toISOString()
                    .slice(0, 16)
                : "",
            );
          }
          setError("");
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [channel, sender, refresh, workspaceFetch]);
  async function save() {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await workspaceFetch("/api/dashboard/conversation-pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          sender,
          stage,
          note,
          revision: data.state.revision,
          assignedTo: assigned || null,
          followUpAt: followup ? new Date(followup).toISOString() : null,
        }),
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
            disabled={busy || !canEdit}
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
              disabled={busy || !canEdit}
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
              disabled={busy || !canEdit}
              onChange={(e) => {
                dirtyRef.current = true;
                setDirty(true);
                setNotice("");
                setNote(e.target.value);
              }}
            />
          </label>
          <Button size="sm" disabled={busy || !dirty || !canEdit} onClick={save}>
            {busy ? "Guardando…" : "Guardar seguimiento"}
          </Button>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              Responsable
              <select
                value={assigned}
                disabled={busy || !canEdit}
                className="mt-1 w-full rounded-lg border border-line bg-white p-2"
                onChange={(e) => {
                  setAssigned(e.target.value);
                  dirtyRef.current = true;
                  setDirty(true);
                }}
              >
                <option value="">Sin asignar</option>
                {assigned && !data.assignees.some((a) => a.user_id === assigned) && (
                  <option value={assigned}>Acceso ya no disponible · reasignar</option>
                )}
                {data.assignees.map((a) => (
                  <option key={a.user_id} value={a.user_id}>
                    {a.display_email ?? "Integrante del equipo"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Próximo seguimiento (tu hora local)
              <input
                type="datetime-local"
                value={followup}
                disabled={busy || !canEdit}
                className="mt-1 w-full rounded-lg border border-line bg-white p-2"
                onChange={(e) => {
                  setFollowup(e.target.value);
                  dirtyRef.current = true;
                  setDirty(true);
                }}
              />
            </label>
          </div>
          <p className="text-xs text-muted">
            El seguimiento organiza el trabajo del equipo; no envía mensajes automáticamente ni
            amplía la ventana de respuesta de Meta.
          </p>
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
          {dirty && (
            <p className="text-xs text-muted">
              Borrador sin guardar. Consultar la versión actual conserva lo que escribiste; revisa
              el historial antes de guardar.
              <button
                type="button"
                className="ml-2 underline"
                disabled={busy}
                onClick={() => {
                  dirtyRef.current = false;
                  setDirty(false);
                  setRefresh((n) => n + 1);
                }}
              >
                Descartar borrador y cargar versión guardada
              </button>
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
