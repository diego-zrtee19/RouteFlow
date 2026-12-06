import { requireSeller, requireUserId, rowToSeller, type AuthzResult } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { financeUuid } from "@/domain/financeLedger";
import type { TeamPermission } from "@/domain/teamPermissions";
import type { Seller } from "@/domain/types";
import { AppError } from "@/lib/errors";
export type StoreAccess = Seller & {
  actorUserId: string;
  isOwner: boolean;
  permissions: TeamPermission[];
};
/** An in-flight action is authorized at this claim, never from a cached browser role. */
export async function claimStoreOperation(
  access: StoreAccess,
  orderId: string,
  action: "shipping_requested" | "delivery_confirmation_requested",
) {
  if (access.isOwner) return;
  const db = getSupabaseAdmin();
  const order = await db
    .from("orders")
    .select("id")
    .eq("id", orderId)
    .eq("seller_id", access.id)
    .maybeSingle();
  if (order.error || !order.data) throw Error("Order unavailable");
  const permission = await db.rpc("assert_store_actor", {
    p_seller: access.id,
    p_actor: access.actorUserId,
    p_permission: "orders.dispatch",
  });
  if (permission.error || !permission.data)
    throw new AppError(
      "FORBIDDEN",
      "Tu permiso cambió. Actualiza el equipo antes de continuar.",
      403,
    );
  const audit = await db.from("order_operation_activity").insert({
    seller_id: access.id,
    order_id: orderId,
    actor: access.actorUserId,
    action,
    detail: {},
  });
  if (audit.error) throw Error("Action could not be recorded");
}
/** Explicit workspace context. requireSeller itself remains strictly owner-only. */
export async function requireStoreAccess(
  request: Request | undefined,
  permission: TeamPermission,
): Promise<AuthzResult<StoreAccess>> {
  const header = request?.headers.get("x-routeflow-store"),
    query =
      request && request.method === "GET"
        ? new URL(request.url).searchParams.get("teamStore")
        : null;
  if (header && query && header !== query) return { ok: false, status: 403, code: "FORBIDDEN" };
  const id = header ?? query;
  if (!id) {
    const owner = await requireSeller();
    return owner.ok
      ? {
          ok: true,
          value: {
            ...owner.value,
            actorUserId: owner.value.userId,
            isOwner: true,
            permissions: [],
          },
        }
      : owner;
  }
  if (!financeUuid.test(id)) return { ok: false, status: 403, code: "FORBIDDEN" };
  const user = await requireUserId();
  if (!user.ok) return user;
  try {
    const db = getSupabaseAdmin();
    const [store, member] = await Promise.all([
      db.from("sellers").select("*").eq("id", id).maybeSingle(),
      db
        .from("seller_team_members")
        .select("permissions")
        .eq("seller_id", id)
        .eq("user_id", user.value)
        .eq("revoked", false)
        .maybeSingle(),
    ]);
    if (store.error || member.error) return { ok: false, status: 500, code: "INTERNAL_ERROR" };
    if (!store.data) return { ok: false, status: 403, code: "FORBIDDEN" };
    const isOwner = store.data.user_id === user.value;
    if (!isOwner && !member.data?.permissions?.includes(permission))
      return { ok: false, status: 403, code: "FORBIDDEN" };
    return {
      ok: true,
      value: {
        ...rowToSeller(store.data),
        actorUserId: user.value,
        isOwner,
        permissions: member.data?.permissions ?? [],
      },
    };
  } catch {
    return { ok: false, status: 500, code: "INTERNAL_ERROR" };
  }
}
