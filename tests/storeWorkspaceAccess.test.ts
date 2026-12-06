import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ owner: vi.fn(), user: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/authz", () => ({
  requireSeller: m.owner,
  requireUserId: m.user,
  rowToSeller: (row: Record<string, unknown>) => ({ id: row.id, userId: row.user_id }),
}));
vi.mock("@/lib/supabaseAdmin", () => ({ getSupabaseAdmin: () => ({ from: m.from }) }));
import { requireStoreAccess } from "@/lib/storeAccess";
import { parseTeamPermissions, toggleTeamPermission } from "@/domain/teamPermissions";
const id = "00000000-0000-0000-0000-000000000001";
beforeEach(() => vi.resetAllMocks());
function tables(permissions: string[] | null, storeOwner = "owner") {
  const chains: Record<string, { eq: ReturnType<typeof vi.fn> }> = {};
  m.from.mockImplementation((table: string) => {
    const q = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data:
          table === "sellers" ? { id, user_id: storeOwner } : permissions ? { permissions } : null,
        error: null,
      }),
    };
    chains[table] = q;
    return q;
  });
  return chains;
}
it("preserves strict owner resolution when there is no team workspace", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id, userId: "owner" } });
  expect(
    await requireStoreAccess(new Request("https://routeflow.test/api"), "orders.read"),
  ).toMatchObject({ ok: true, value: { isOwner: true, actorUserId: "owner" } });
  expect(m.user).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
});
it("does not turn a legacy operations role into broad permissions", async () => {
  m.user.mockResolvedValue({ ok: true, value: "member" });
  const q = tables([]);
  expect(
    await requireStoreAccess(
      new Request("https://routeflow.test/api", { headers: { "x-routeflow-store": id } }),
      "orders.read",
    ),
  ).toMatchObject({ ok: false, status: 403 });
  expect(q.seller_team_members.eq).toHaveBeenCalledWith("user_id", "member");
  expect(q.seller_team_members.eq).toHaveBeenCalledWith("revoked", false);
});
it("uses the actual member as actor and never borrows the owner's identity", async () => {
  m.user.mockResolvedValue({ ok: true, value: "member" });
  tables(["orders.read"]);
  expect(
    await requireStoreAccess(
      new Request("https://routeflow.test/api", { headers: { "x-routeflow-store": id } }),
      "orders.read",
    ),
  ).toMatchObject({
    ok: true,
    value: { id, userId: "owner", actorUserId: "member", isOwner: false },
  });
  expect(
    await requireStoreAccess(
      new Request("https://routeflow.test/api", { headers: { "x-routeflow-store": id } }),
      "returns.manage",
    ),
  ).toMatchObject({ ok: false, status: 403 });
});
it("rejects revoked/foreign memberships and conflicting workspace selections", async () => {
  m.user.mockResolvedValue({ ok: true, value: "member" });
  tables(null);
  expect(
    await requireStoreAccess(
      new Request(`https://routeflow.test/api?teamStore=${id}`),
      "orders.read",
    ),
  ).toMatchObject({ ok: false, status: 403 });
  m.from.mockClear();
  expect(
    await requireStoreAccess(
      new Request(`https://routeflow.test/api?teamStore=${id}`, {
        headers: { "x-routeflow-store": "00000000-0000-0000-0000-000000000002" },
      }),
      "orders.read",
    ),
  ).toMatchObject({ ok: false, status: 403 });
  expect(m.from).not.toHaveBeenCalled();
});
it("makes write dependencies explicit and rejects unknown capabilities", () => {
  expect(parseTeamPermissions(["orders.dispatch"])).toBeNull();
  expect(parseTeamPermissions(["finance.manage"])).toBeNull();
  expect(toggleTeamPermission([], "orders.dispatch", true)).toEqual([
    "orders.dispatch",
    "orders.read",
  ]);
  expect(
    toggleTeamPermission(
      ["messages.read", "messages.write", "sales.manage"],
      "messages.read",
      false,
    ),
  ).toEqual([]);
});
