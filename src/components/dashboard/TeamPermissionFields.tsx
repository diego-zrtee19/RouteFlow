"use client";
import {
  teamPermissions,
  toggleTeamPermission,
  type TeamPermission,
} from "@/domain/teamPermissions";
export function TeamPermissionFields({
  value,
  onChange,
  disabled = false,
}: {
  value: TeamPermission[];
  onChange: (value: TeamPermission[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-line p-4">
      <legend className="px-2 text-sm font-semibold">Permisos adicionales</legend>
      <p className="text-xs text-muted">
        Consultar pedidos incluye datos personales necesarios para atender y entregar. Gestionar
        devoluciones puede aumentar el inventario; generar guías puede tener costo según tu
        proveedor. Los costos internos, reembolsos de dinero, cuentas bancarias y ajustes siguen
        reservados al propietario.
      </p>
      {Object.entries(teamPermissions).map(([key, label]) => (
        <label key={key} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={value.includes(key as TeamPermission)}
            onChange={(e) =>
              onChange(toggleTeamPermission(value, key as TeamPermission, e.target.checked))
            }
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
