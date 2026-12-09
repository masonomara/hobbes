import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { currentUser, hashToken, signOut, startSession } from "../src/auth";
import { SiteAgent } from "../src/site-agent";
import { addMember, connect, seedSite, seedUser } from "./helpers";

const get = (path: string, cookie?: string) =>
  exports.default.fetch(new Request(`http://example.com${path}`, { headers: cookie ? { Cookie: cookie } : {} }));

describe("membership check", () => {
  it("returns 401 with no cookie", async () => {
    const siteId = await seedSite();
    expect((await get(`/api/sites/${siteId}`)).status).toBe(401);
  });

  it("returns 401 for an unknown token", async () => {
    const siteId = await seedSite();
    expect((await get(`/api/sites/${siteId}`, "__Host-session=nope")).status).toBe(401);
  });

  it("returns 401 for an expired session", async () => {
    const siteId = await seedSite();
    const user = await seedUser("expired@example.com", { expiresAt: Date.now() - 1000 });
    await addMember(siteId, user.userId, "owner");
    expect((await get(`/api/sites/${siteId}`, user.cookie)).status).toBe(401);
  });

  it("returns 404 for a signed-in non-member", async () => {
    const siteId = await seedSite();
    const outsider = await seedUser("outsider@example.com");
    expect((await get(`/api/sites/${siteId}`, outsider.cookie)).status).toBe(404);
  });

  it.each(["owner", "member", "operator"] as const)("returns 200 for a %s", async (role) => {
    const siteId = await seedSite("https://shop.example");
    const user = await seedUser(`${role}@example.com`);
    await addMember(siteId, user.userId, role);
    const res = await get(`/api/sites/${siteId}`, user.cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: siteId, url: "https://shop.example", role });
  });

  it("rejects a non-GET with a wrong Origin before touching the site", async () => {
    const siteId = await seedSite();
    const user = await seedUser("origin@example.com");
    await addMember(siteId, user.userId, "owner");
    for (const origin of [undefined, "https://evil.example"]) {
      const headers: Record<string, string> = { Cookie: user.cookie };
      if (origin) headers.Origin = origin;
      const res = await exports.default.fetch(
        new Request(`http://example.com/api/sites/${siteId}/analyses`, { method: "POST", headers }),
      );
      expect(res.status).toBe(403);
    }
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    // Reading wakes the agent and creates its schema; the rejected POSTs must have left no run.
    const count = await runInDurableObject(stub, (_agent, state) =>
      state.storage.sql.exec("SELECT count(*) AS n FROM analysis_runs").one().n,
    );
    expect(count).toBe(0);
  });
});

describe("per-IP rate limit", () => {
  it("returns 429 once one IP goes over 300 requests a minute", async () => {
    const siteId = await seedSite();
    const send = () =>
      exports.default.fetch(
        new Request(`http://example.com/api/sites/${siteId}`, {
          headers: { Cookie: `__Host-session=${crypto.randomUUID()}`, "CF-Connecting-IP": "203.0.113.7" },
        }),
      );
    const statuses: number[] = [];
    for (let i = 0; i < 301; i++) statuses.push((await send()).status);
    expect(statuses.slice(0, 300).every((s) => s === 401)).toBe(true);
    expect(statuses[300]).toBe(429);
  });
});

describe("session expiry storage", () => {
  it("refuses an expiry that isn't an integer of epoch milliseconds", async () => {
    const userId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)")
      .bind(userId, `${userId}@example.com`, new Date().toISOString())
      .run();
    const insert = env.DB.prepare(
      "INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, datetime('now', '+1 hour'), ?)",
    ).bind(crypto.randomUUID(), userId, new Date().toISOString());
    await expect(insert.run()).rejects.toThrow(/CHECK constraint failed/);
  });
});

describe("response headers", () => {
  it("marks every response no-store and nosniff", async () => {
    const siteId = await seedSite();
    const user = await seedUser(`headers-${siteId}@example.com`);
    await addMember(siteId, user.userId, "owner");
    const outsider = await seedUser(`headers-outsider-${siteId}@example.com`);
    const responses = [
      await get(`/api/sites/${siteId}`, user.cookie), // 200
      await get(`/api/sites/${siteId}`), // 401
      await get(`/api/sites/${siteId}`, outsider.cookie), // 404
      await exports.default.fetch(
        new Request(`http://example.com/api/sites/${siteId}/analyses`, { method: "POST", headers: { Cookie: user.cookie } }),
      ), // 403
    ];
    expect(responses.map((r) => r.status)).toEqual([200, 401, 404, 403]);
    for (const res of responses) {
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });
});

describe("sessions", () => {
  it("works with the cookie startSession returns", async () => {
    const siteId = await seedSite();
    const { userId } = await seedUser("start@example.com");
    await addMember(siteId, userId, "owner");
    const setCookie = await startSession(env, userId);
    expect(setCookie).toMatch(/^__Host-session=[0-9a-f]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    const cookie = setCookie.split(";")[0]!;
    expect((await get(`/api/sites/${siteId}`, cookie)).status).toBe(200);
    const user = await currentUser(new Request("http://example.com", { headers: { Cookie: cookie } }), env);
    expect(user).toEqual({ id: userId, email: "start@example.com" });
  });

  it("drops a malformed token without a D1 read", async () => {
    const siteId = await seedSite();
    const prepare = vi.spyOn(env.DB, "prepare");
    for (const value of ["nope", "A".repeat(64), "a".repeat(63), "a".repeat(65), ""]) {
      expect((await get(`/api/sites/${siteId}`, `__Host-session=${value}`)).status).toBe(401);
    }
    expect(prepare).not.toHaveBeenCalled();
    prepare.mockRestore();
  });

  it("signOut ends the session, closes only its socket with 4001, and clears the cookie", async () => {
    const siteId = await seedSite();
    const leaving = await seedUser("leaving@example.com");
    const staying = await seedUser("staying@example.com");
    await addMember(siteId, leaving.userId, "member");
    await addMember(siteId, staying.userId, "member");

    const open = async (cookie: string) => {
      const ws = (await connect(siteId, cookie)).webSocket!;
      const state = { code: 0 };
      ws.addEventListener("close", (e) => {
        state.code = e.code;
      });
      ws.accept();
      return state;
    };
    const leavingSocket = await open(leaving.cookie);
    const stayingSocket = await open(staying.cookie);

    const res = await signOut(new Request("http://example.com/sign-out", { method: "POST", headers: { Cookie: leaving.cookie } }), env);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/");
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");

    await vi.waitFor(() => expect(leavingSocket.code).toBe(4001));
    expect(stayingSocket.code).toBe(0);
    expect((await get(`/api/sites/${siteId}`, leaving.cookie)).status).toBe(401);
    expect((await get(`/api/sites/${siteId}`, staying.cookie)).status).toBe(200);
    const token = leaving.cookie.split("=")[1]!;
    const row = await env.DB.prepare("SELECT id FROM sessions WHERE id = ?").bind(await hashToken(token)).first();
    expect(row).toBeNull();
  });

  it("signOut still redirects, clears the cookie, and closes the other sites' sockets when one agent fails", async () => {
    const [broken, working] = [await seedSite(), await seedSite()];
    const user = await seedUser("one-agent-down@example.com");
    await addMember(broken, user.userId, "member");
    await addMember(working, user.userId, "member");
    const ws = (await connect(working, user.cookie)).webSocket!;
    const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
    ws.accept();

    const closeSession = SiteAgent.prototype.closeSession;
    const failing = vi.spyOn(SiteAgent.prototype, "closeSession").mockImplementation(function (this: SiteAgent, id) {
      if (this.name === broken) throw new Error("agent down");
      closeSession.call(this, id);
    });
    const res = await signOut(new Request("http://example.com/sign-out", { method: "POST", headers: { Cookie: user.cookie } }), env);
    failing.mockRestore();
    expect(res.status).toBe(303);
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect(await closed).toBe(4001);
  });
});
