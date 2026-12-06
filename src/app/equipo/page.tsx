"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { BrandMark } from "@/components/shared/BrandMark";
import { TeamWorkspace } from "@/components/dashboard/TeamWorkspace";
import { teamPermissions, type TeamPermission } from "@/domain/teamPermissions";
type Membership = {
  seller_id: string;
  role: string;
  permissions: TeamPermission[];
  sellers: { store_name: string } | null;
};
type Invite = {
  id: string;
  role: string;
  permissions: TeamPermission[];
  expires_at: string;
  sellers: { store_name: string } | null;
};
type Task = {
  id: string;
  title: string;
  detail: string;
  due_at: string | null;
  revision: number;
  done: boolean;
  canComplete: boolean;
};
function Portal() {
  const [members, setMembers] = useState<Membership[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selected, setSelected] = useState("");
  const [role, setRole] = useState("support");
  const [permissions, setPermissions] = useState<TeamPermission[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);
  const load = useCallback(
    async function loadStore(sellerId = "") {
      const sequence = ++requestSequence.current;
      const r = await fetch(
        "/api/team" + (sellerId ? "?sellerId=" + encodeURIComponent(sellerId) : ""),
        { cache: "no-store" },
      );
      const d = await r.json();
      if (sequence !== requestSequence.current) return;
      if (!r.ok) {
        setTasks([]);
        if (sellerId) {
          setSelected("");
          setPermissions([]);
        }
        throw Error(d.error?.message ?? "No se pudo cargar");
      }
      if (sellerId) {
        setTasks(d.tasks);
        setRole(d.role);
        setPermissions(d.permissions ?? []);
        setSelected(sellerId);
      } else {
        setMembers(d.members);
        setInvites(d.invites);
        const requested = new URL(window.location.href).searchParams.get("sellerId");
        if (!selected && requested && d.members.some((m: Membership) => m.seller_id === requested))
          await loadStore(requested);
      }
    },
    [selected],
  );
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [load]);
  useEffect(() => {
    if (!selected) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "hidden")
        void load(selected).catch((e) => setError(e.message));
    }, 30000);
    return () => window.clearInterval(interval);
  }, [selected, load]);
  async function act(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error?.message ?? "No se pudo guardar");
      await load();
      if (selected) await load(selected);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      setTasks([]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-5 py-10">
      <Link href="/" className="inline-flex items-center gap-2 text-accent-700 font-semibold">
        <BrandMark className="size-9" />
        RouteFlow
      </Link>
      <header>
        <h1 className="mt-5 text-3xl font-semibold">Tu espacio de colaboración</h1>
        <p className="mt-2 text-muted">
          Aquí trabajas con los permisos que te dio cada tienda. No necesitas crear una tienda
          propia.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}
      <section className="space-y-3">
        <h2 className="font-semibold">Invitaciones para tu correo verificado</h2>
        {invites.map((i) => (
          <article key={i.id} className="rounded-xl border border-line bg-white p-5">
            <p>
              {i.sellers?.store_name ?? "Tienda"} ·{" "}
              {i.role === "operations" ? "Operar tareas" : "Consultar tareas"}
            </p>
            <p className="mt-2 text-sm text-muted">
              {i.permissions.map((p) => teamPermissions[p]).join(" · ") || "Solo tareas"}
            </p>
            <Button disabled={busy} onClick={() => void act({ action: "accept", inviteId: i.id })}>
              Aceptar invitación
            </Button>
          </article>
        ))}
        {!invites.length && (
          <p className="text-sm text-muted">
            No hay invitaciones pendientes para tus correos verificados.
          </p>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Tus equipos</h2>
        {!members.length && (
          <p className="text-sm text-muted">
            Todavía no perteneces a un equipo. Cuando una tienda te invite, acepta arriba para
            empezar.
          </p>
        )}
        {members.map((m) => (
          <Button
            variant="secondary"
            disabled={busy}
            key={m.seller_id}
            onClick={() => {
              setTasks([]);
              setError("");
              void load(m.seller_id).catch((e) => setError(e.message));
            }}
          >
            {m.sellers?.store_name ?? "Tienda"}
          </Button>
        ))}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setError("");
            void load(selected).catch((e) => setError(e.message));
          }}
        >
          Actualizar
        </Button>
      </section>
      {selected && <TeamWorkspace key={selected} sellerId={selected} permissions={permissions} />}
      {selected && (
        <section className="space-y-3">
          <h2 className="font-semibold">
            Tareas pendientes · {role === "operations" ? "Puedes completarlas" : "Solo consulta"}
          </h2>
          <p className="text-sm text-muted">
            Primeras 50 tareas pendientes. Cada operación vuelve a comprobar tu permiso.
          </p>
          {tasks.map((t) => (
            <article key={t.id} className="rounded-xl border border-line bg-white p-5">
              <h3 className="font-semibold break-words">{t.title}</h3>
              <p className="mt-2 text-sm whitespace-pre-wrap break-words">{t.detail}</p>
              {t.due_at && (
                <p className="text-sm text-muted">{new Date(t.due_at).toLocaleString("es-MX")}</p>
              )}
              {t.canComplete && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void act({
                      action: "task",
                      sellerId: selected,
                      taskId: t.id,
                      revision: t.revision,
                      done: true,
                    })
                  }
                >
                  Completar tarea
                </Button>
              )}
            </article>
          ))}
          {!tasks.length && (
            <p className="text-sm text-muted">
              No hay tareas pendientes en esta lista o necesitas actualizar el acceso.
            </p>
          )}
        </section>
      )}
    </main>
  );
}
export default function TeamPortal() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const { redirectToSignIn } = useClerk();
  useEffect(() => {
    if (isLoaded && !isSignedIn) void redirectToSignIn({ redirectUrl: "/equipo" });
  }, [isLoaded, isSignedIn, redirectToSignIn]);
  return isLoaded && isSignedIn && userId ? (
    <Portal key={userId} />
  ) : (
    <p role="status" className="p-8">
      Inicia sesión para consultar tus equipos…
    </p>
  );
}
