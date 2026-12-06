"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
const fields = {
  name: "Nombre completo",
  phone: "Teléfono",
  street: "Calle, número y colonia",
  city: "Ciudad",
  state: "Estado",
  postalCode: "Código postal",
  country: "País (dos letras, por ejemplo MX)",
};
export function ReturnAddress({
  orderId,
  caseId,
  token,
  sessionId,
}: {
  orderId: string;
  caseId: string;
  token?: string | null;
  sessionId?: string | null;
}) {
  const [address, setAddress] = useState({
      name: "",
      phone: "",
      street: "",
      city: "",
      state: "",
      postalCode: "",
      country: "MX",
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <details className="pt-2">
      <summary className="cursor-pointer text-sm font-medium">
        Cambiar dirección de origen de la devolución
      </summary>
      <p className="mt-2 text-xs text-muted">
        Inicialmente se usa la dirección de tu compra. Puedes sustituirla antes de que el vendedor
        genere la guía. Esto no modifica tu recibo ni la dirección de la compra original.
      </p>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const r = await fetch(`/api/orders/${orderId}/return-address`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(token
                    ? { "x-buyer-token": token }
                    : sessionId
                      ? { "x-checkout-session-id": sessionId }
                      : {}),
                },
                body: JSON.stringify({ caseId, address }),
              }),
              d = await r.json();
            if (!r.ok) throw Error(d.error?.message || d.message || "No se pudo guardar");
            setNotice(
              "Dirección guardada para esta devolución. El vendedor la usará al generar la guía.",
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : "No se pudo guardar");
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          {Object.entries(fields).map(([key, label]) => (
            <label key={key} className="text-sm">
              {label}
              <input
                required
                maxLength={key === "country" ? 2 : 200}
                className="mt-1 w-full rounded-lg border border-line p-2"
                value={address[key as keyof typeof address]}
                onChange={(e) =>
                  setAddress((old) => ({
                    ...old,
                    [key]: key === "country" ? e.target.value.toUpperCase() : e.target.value,
                  }))
                }
              />
            </label>
          ))}
          <Button type="submit" size="sm">
            {busy ? "Guardando…" : "Guardar dirección"}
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
