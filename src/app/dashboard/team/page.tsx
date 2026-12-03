"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/Button";
type Data = {
  members: { user_id: string; role: string; revoked: boolean }[];
  invites: { id: string; email: string; role: string; status: string; expires_at: string }[];
  activity: { id: number; action: string; subject: string; created_at: string }[];
};
const roles: Record<string, string> = {
  support: "Consulta de tareas",
  operations: "Operación de tareas",
};
function Team() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("support");
  const [client, setClient] = useState("");
  async function load() {
    const r = await fetch("/api/dashboard/team", { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw Error(d.error?.message ?? "No se pudo cargar");
    setData(d);
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  async function send(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/dashboard/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error?.message ?? "No se pudo guardar");
      setMessage(
        body.action === "invite"
          ? "Invitación registrada. Comparte la dirección de acceso con esa persona. No se envió correo automáticamente."
          : "Acceso actualizado.",
      );
      if (body.action === "invite") {
        setEmail("");
        setClient("");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Equipo y accesos</h1>
        <p className="mt-2 text-muted">
          Invita a personas a colaborar en las tareas de tu tienda. Tu panel de propietario sigue
          separado.
        </p>
      </header>
      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-semibold">Qué permite cada acceso</h2>
        <p className="mt-2 text-sm text-muted">
          Consulta: ver títulos, detalles y fechas de tareas. Operación: además completarlas.
          Ninguno permite consultar costos, Stripe, reembolsos, clientes o ajustes. Comparte en las
          tareas solo la información necesaria para ese equipo.
        </p>
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const key = client || crypto.randomUUID();
            setClient(key);
            void send({ action: "invite", email, role, clientId: key });
          }}
        >
          <label className="block text-sm">
            Correo del colaborador
            <input
              type="email"
              required
              maxLength={254}
              value={email}
              disabled={busy}
              onChange={(e) => {
                setEmail(e.target.value);
                setClient("");
              }}
              className="mt-1 block w-full rounded-xl border border-line p-3"
            />
          </label>
          <label className="block text-sm">
            Permiso
            <select
              value={role}
              disabled={busy}
              onChange={(e) => {
                setRole(e.target.value);
                setClient("");
              }}
              className="mt-1 block w-full rounded-xl border border-line p-3"
            >
              {Object.entries(roles).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" isLoading={busy}>
            Crear invitación
          </Button>
        </form>
        <p className="mt-4 text-sm text-muted">
          La persona debe iniciar sesión con ese correo verificado en{" "}
          <a href="/equipo" className="underline text-accent-700">
            Acceso del equipo (/equipo)
          </a>{" "}
          y aceptar. La invitación dura 7 días. Cancelarla impide aceptaciones futuras; revocar a un
          miembro retira su acceso activo.
        </p>
      </section>
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => load().catch((e) => setError(e.message))}
      >
        Actualizar equipo
      </Button>
      <section className="space-y-3">
        <h2 className="font-semibold">Miembros</h2>
        {data && !data.members.length && (
          <p className="text-sm text-muted">Tu tienda aún no tiene colaboradores.</p>
        )}
        {data?.members.map((m) => (
          <article key={m.user_id} className="rounded-xl border border-line bg-white p-4">
            <p className="break-all text-sm">Identificador: {m.user_id}</p>
            <p className="text-sm text-muted">
              {roles[m.role]} · {m.revoked ? "Revocado" : "Activo"}
            </p>
            {!m.revoked && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void send({ action: "revoke", target: m.user_id })}
              >
                Revocar acceso
              </Button>
            )}
          </article>
        ))}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Invitaciones recientes</h2>
        {data && !data.invites.length && (
          <p className="text-sm text-muted">Aún no has invitado a nadie.</p>
        )}
        {data?.invites.map((i) => (
          <article key={i.id} className="rounded-xl border border-line bg-white p-4">
            <p className="break-all">{i.email}</p>
            <p className="text-sm text-muted">
              {roles[i.role]} ·{" "}
              {i.status === "ACCEPTED"
                ? "Aceptada"
                : i.status === "REVOKED"
                  ? "Cancelada"
                  : Date.parse(i.expires_at) < Date.now()
                    ? "Vencida"
                    : "Pendiente"}
            </p>
            {i.status === "PENDING" && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void send({ action: "cancel", target: i.id })}
              >
                Cancelar invitación
              </Button>
            )}
          </article>
        ))}
      </section>
      <details>
        <summary className="cursor-pointer py-3 font-semibold">Historial de accesos</summary>
        <ul>
          {data?.activity.map((a) => (
            <li key={a.id} className="border-b border-line py-3 text-sm break-words">
              {
                {
                  invited: "Invitación creada",
                  accepted: "Invitación aceptada",
                  revoked: "Acceso revocado",
                  cancelled: "Invitación cancelada",
                }[a.action]
              }{" "}
              · {a.subject} · {new Date(a.created_at).toLocaleString("es-MX")}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          Hasta 100 miembros, 100 invitaciones recientes y 30 movimientos.
        </p>
      </details>
    </div>
  );
}
export default function TeamPage() {
  const { userId } = useAuth();
  return <DashboardLayout>{userId && <Team key={userId} />}</DashboardLayout>;
}
