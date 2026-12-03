import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  owner: vi.fn(),
  user: vi.fn(),
  current: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({ requireSeller: mocks.owner, requireUserId: mocks.user }));
vi.mock("@clerk/nextjs/server", () => ({ currentUser: mocks.current }));
vi.mock("@/lib/supabaseAdmin", () => ({
  getSupabaseAdmin: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
import { POST as ownerPost } from "@/app/api/dashboard/team/route";
import { GET, POST } from "@/app/api/team/route";
const url = "https://routeflow.test/api/team";
const id = "00000000-0000-0000-0000-000000000001";
beforeEach(() => vi.resetAllMocks());
it("requires authentication for team lists and acceptance", async () => {
  mocks.user.mockResolvedValue({ ok: false, status: 401, code: "UNAUTHENTICATED" });
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await POST(new Request(url, { method: "POST" }))).status).toBe(401);
  expect(mocks.from).not.toHaveBeenCalled();
});
it("takes only verified emails from Clerk, ignoring caller-supplied email and user", async () => {
  mocks.user.mockResolvedValue({ ok: true, value: "session-user" });
  mocks.current.mockResolvedValue({
    id: "session-user",
    emailAddresses: [
      { emailAddress: "Verified@Example.test", verification: { status: "verified" } },
      { emailAddress: "unverified@example.test", verification: { status: "unverified" } },
    ],
  });
  mocks.rpc.mockResolvedValue({ data: id, error: null });
  const r = await POST(
    new Request(url, {
      method: "POST",
      headers: { origin: "https://routeflow.test" },
      body: JSON.stringify({
        action: "accept",
        inviteId: id,
        email: "victim@example.test",
        user: "victim",
      }),
    }),
  );
  expect(r.status).toBe(200);
  expect(mocks.rpc).toHaveBeenCalledWith("accept_seller_team_invite", {
    p_invite: id,
    p_user: "session-user",
    p_verified_emails: ["verified@example.test"],
  });
});
it("blocks cross-origin member mutations", async () => {
  mocks.user.mockResolvedValue({ ok: true, value: "session-user" });
  expect(
    (await POST(new Request(url, { method: "POST", headers: { origin: "https://other.test" } })))
      .status,
  ).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("members cannot access owner invitation management", async () => {
  mocks.owner.mockResolvedValue({ ok: false, status: 403, code: "SELLER_NOT_FOUND" });
  expect((await ownerPost(new Request(url, { method: "POST" }))).status).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
