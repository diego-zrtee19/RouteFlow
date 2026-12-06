export const teamPermissions = {
  "orders.read": "Consultar pedidos y datos de entrega",
  "orders.dispatch": "Preparar envíos y confirmar entregas",
  "returns.manage": "Gestionar devoluciones y reponer inventario",
  "messages.read": "Consultar conversaciones",
  "messages.write": "Responder y dar seguimiento a conversaciones",
  "sales.manage": "Preparar y desactivar enlaces desde conversaciones",
} as const;
export type TeamPermission = keyof typeof teamPermissions;
export const permissionDependencies: Partial<Record<TeamPermission, TeamPermission>> = {
  "orders.dispatch": "orders.read",
  "returns.manage": "orders.read",
  "messages.write": "messages.read",
  "sales.manage": "messages.read",
};
export function parseTeamPermissions(value: unknown): TeamPermission[] | null {
  if (
    !Array.isArray(value) ||
    value.length > 6 ||
    value.some((p) => typeof p !== "string" || !Object.hasOwn(teamPermissions, p))
  )
    return null;
  const result = [...new Set(value)] as TeamPermission[];
  if (result.some((p) => permissionDependencies[p] && !result.includes(permissionDependencies[p]!)))
    return null;
  return result.sort();
}
export function toggleTeamPermission(
  current: TeamPermission[],
  permission: TeamPermission,
  on: boolean,
): TeamPermission[] {
  const next = new Set(current);
  if (on) {
    next.add(permission);
    const dependency = permissionDependencies[permission];
    if (dependency) next.add(dependency);
  } else {
    next.delete(permission);
    for (const [child, parent] of Object.entries(permissionDependencies))
      if (parent === permission) next.delete(child as TeamPermission);
  }
  return [...next].sort();
}
