"use client";
import { useEffect, useState } from "react";
import { useStoreWorkspace, useWorkspaceJson } from "@/components/shared/StoreWorkspace";
import { conversationStages } from "@/domain/conversationPipeline";
import { Button, buttonStyles } from "@/components/ui/Button";
type Row = {
  sender_id: string;
  stage: keyof typeof conversationStages;
  note: string;
  follow_up_at: string | null;
};
export function FollowupQueue({ channel }: { channel: "instagram" | "whatsapp" }) {
  const json = useWorkspaceJson(),
    workspace = useStoreWorkspace(),
    [stage, setStage] = useState(""),
    [scope, setScope] = useState("all"),
    [due, setDue] = useState("all"),
    [page, setPage] = useState(0),
    [data, setData] = useState<{ rows: Row[]; count: number } | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    json<{ rows: Row[]; count: number }>(
      `/api/dashboard/followups?${new URLSearchParams({ channel, stage, scope, due, page: String(page) })}`,
      { signal: c.signal },
    )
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
  }, [json, channel, stage, scope, due, page, refresh]);
  return (
    <details className="mb-5 rounded-xl border border-line bg-white p-4">
      <summary className="cursor-pointer font-semibold">Seguimientos del equipo</summary>
      <p className="mt-2 text-xs text-muted">
        Conversaciones que ya tienen seguimiento guardado. Los filtros consultan todos esos
        registros del canal conectado, no solo los mensajes visibles.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Etapa
          <select
            className="mt-1 w-full rounded-lg border border-line p-2"
            value={stage}
            onChange={(e) => {
              setStage(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Todas</option>
            {Object.entries(conversationStages).map(([s, l]) => (
              <option key={s} value={s}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Responsable
          <select
            className="mt-1 w-full rounded-lg border border-line p-2"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Todo el equipo</option>
            <option value="mine">Asignadas a mí</option>
            <option value="unassigned">Sin asignar</option>
          </select>
        </label>
        <label className="text-sm">
          Fecha
          <select
            className="mt-1 w-full rounded-lg border border-line p-2"
            value={due}
            onChange={(e) => {
              setDue(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Todas</option>
            <option value="overdue">Pendientes vencidos</option>
            <option value="next24h">Próximas 24 horas</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm">
          {error}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="mt-3 text-sm">
          Consultando…
        </p>
      )}
      {data && (
        <>
          <p className="mt-3 text-sm text-muted">{data.count} seguimientos encontrados</p>
          <ul className="divide-y divide-line">
            {data.rows.map((r) => (
              <li
                key={r.sender_id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    Cliente · {r.sender_id.slice(-6)} · {conversationStages[r.stage]}
                  </p>
                  <p className="text-sm whitespace-pre-wrap break-words">{r.note || "Sin nota"}</p>
                  {r.follow_up_at && (
                    <p className="text-xs text-muted">
                      {new Date(r.follow_up_at).toLocaleString("es-MX")}
                    </p>
                  )}
                </div>
                <a
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                  href={`${workspace ? `/equipo?sellerId=${workspace.sellerId}&` : "/dashboard/messages?"}channel=${channel}&sender=${encodeURIComponent(r.sender_id)}`}
                >
                  Abrir conversación
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={!page}
              onClick={() => setPage((n) => n - 1)}
            >
              Anterior
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={(page + 1) * 30 >= data.count}
              onClick={() => setPage((n) => n + 1)}
            >
              Siguiente
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRefresh((n) => n + 1)}>
              Actualizar
            </Button>
          </div>
        </>
      )}
    </details>
  );
}
