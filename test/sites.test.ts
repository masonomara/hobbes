import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { User } from "../src/auth";
import { SiteAgent } from "../src/site-agent";
import { addSite, blendedScore, latestScore, removeSite, siteOrigin, sitesScreen } from "../src/sites";
import { addMember, connect, get, mockMeasure, openSocket, seedSite, seedUser } from "./helpers";

const post = (path: string, data: Record<string, string>) =>
  new Request(`http://example.com${path}`, { method: "POST", body: new URLSearchParams(data) });

async function newUser(): Promise<User & { cookie: string }> {
  const email = `${crypto.randomUUID()}@example.com`;
  const { userId, cookie } = await seedUser(email);
  return { id: userId, email, cookie };
}

const add = (user: User, url: string) => addSite(post("/sites", { url }), env, user);
const remove = (user: User, siteId: string) => removeSite(post("/sites/remove", { site: siteId }), env, user);
const screenText = async (user: User) => (await sitesScreen(env, user)).text();
const sitesOf = (userId: string) =>
  env.DB.prepare(
    "SELECT s.id, s.url, m.role FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ?",
  )
    .bind(userId)
    .all<{ id: string; url: string; role: string }>()
    .then((r) => r.results);

// A site with an Owner and a Member.
async function sharedSite(url: string) {
  const [owner, member] = [await newUser(), await newUser()];
  await add(owner, url);
  const site = (await sitesOf(owner.id))[0]!;
  await addMember(site.id, member.id, "member");
  return { owner, member, site };
}

// Reads the agent's storage without getAgentByName, which would start it and create its tables.
const tablesOf = (siteId: string) =>
  runInDurableObject(env.SITE_AGENT.get(env.SITE_AGENT.idFromName(siteId)), (_agent, ctx) =>
    ctx.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master").toArray().map((t) => t.name),
  );

let introspector: Awaited<ReturnType<typeof mockMeasure>>;
beforeAll(async () => {
  introspector = await mockMeasure();
});
afterAll(() => introspector[Symbol.asyncDispose]());

describe("siteOrigin", () => {
  it.each([
    ["https://Shop.com/a?b#c", "https://shop.com"],
    ["shop.com.", "https://shop.com"],
    ["bücher.de", "https://xn--bcher-kva.de"],
    ["x.com:443", "https://x.com"],
    ["hazel.myshopify.com", "https://hazel.myshopify.com"],
    ["http://shop.com", "http://shop.com"],
  ])("accepts %s", (input, origin) => {
    expect(siteOrigin(input)).toBe(origin);
  });

  it.each([
    "",
    "shop",
    "http://0x7f.1",
    "http://2130706433",
    "169.254.169.254",
    "[::1]",
    "localhost:3000",
    "https://u:p@x.com",
    "ftp://x.com",
    "javascript:alert(1)",
    "mailto:a@b.c",
    "x.com:8443",
    "a.internal",
    "a.local.",
    "localhost..",
    "a.local..",
    "metadata.google.internal..",
    "foo.localdomain",
    "x.private",
    "http://1.2.3.4.",
  ])("rejects %j", (input) => {
    expect(siteOrigin(input)).toBeNull();
  });
});

describe("score", () => {
  it("blends the four categories and rounds down", () => {
    expect(blendedScore({ performance: 100, accessibility: 100, seo: 100, bestPractices: 100 })).toBe(100);
    expect(blendedScore({ performance: 99, accessibility: 100, seo: 100, bestPractices: 100 })).toBe(99);
    expect(blendedScore({ performance: 40, accessibility: 90, seo: 100, bestPractices: 80 })).toBe(73);
  });
});

describe("latestScore", () => {
  const page = (perf: number) => ({ perf: { median: perf }, a11y: { median: 90 }, bp: { median: 80 }, seo: { median: 100 } });

  it("averages the medians across devices and rounds down", () => {
    expect(latestScore([{ "/ — mobile": page(40) }, { "/ — desktop": page(81) }])).toEqual({
      performance: 60, accessibility: 90, bestPractices: 80, seo: 100,
    });
  });

  it("throws when a page has no score for a category, or nothing was measured", () => {
    const { bp: _, ...noBestPractices } = page(50);
    expect(() => latestScore([{ "/ — mobile": page(50) }, { "/ — desktop": noBestPractices }])).toThrow("A page has no bp score");
    expect(() => latestScore([{}, {}])).toThrow("A page has no perf score");
  });
});

describe("adding sites", () => {
  it("makes one site and one Owner membership from two submits at once", async () => {
    const user = await newUser();
    await Promise.all([add(user, "twice.com"), add(user, "twice.com")]);
    expect(await sitesOf(user.id)).toEqual([expect.objectContaining({ url: "https://twice.com", role: "owner" })]);
  });

  it("redirects home on success and shows an error, keeping the input, on a bad URL", async () => {
    const user = await newUser();
    const ok = await add(user, "fine.com");
    expect(ok.status).toBe(303);
    expect(ok.headers.get("Location")).toBe("/");
    const bad = await add(user, "localhost:3000");
    expect(bad.status).toBe(400);
    const text = await bad.text();
    expect(text).toContain("Enter a public website&#39;s address.");
    expect(text).toContain('value="localhost:3000"');
  });

  it("keeps two users' copies of one URL separate and never shows another user's sites", async () => {
    const [a, b] = [await newUser(), await newUser()];
    await add(a, "shared.com");
    await add(b, "shared.com");
    const [siteA, siteB] = [(await sitesOf(a.id))[0]!, (await sitesOf(b.id))[0]!];
    expect(siteA.id).not.toBe(siteB.id);
    await add(a, "only-a.com");
    const text = await screenText(b);
    expect(text).toContain("shared.com");
    expect(text).not.toContain("only-a.com");
  });
});

describe("scans", () => {
  it("starts one signup run, and the row shows Scanning, then Scan failed, then the score", async () => {
    const user = await newUser();
    await add(user, "scanned.com");
    const site = (await sitesOf(user.id))[0]!;
    const agent = await getAgentByName(env.SITE_AGENT, site.id);
    const runs = await runInDurableObject(agent, (_agent, ctx) =>
      ctx.storage.sql.exec("SELECT trigger FROM analysis_runs").toArray(),
    );
    expect(runs).toEqual([{ trigger: "signup" }]);

    // Let the scan finish, then clear its time, so it can't change the row between these checks.
    await vi.waitFor(async () => expect((await agent.currentRun())?.status).toBe("complete"));
    await env.DB.prepare("UPDATE sites SET latest_run_at = NULL, latest_score_json = NULL WHERE id = ?").bind(site.id).run();
    expect(await screenText(user)).toContain("Scanning");
    await env.DB.prepare("UPDATE sites SET latest_run_at = ? WHERE id = ?").bind(new Date().toISOString(), site.id).run();
    expect(await screenText(user)).toContain("Scan failed");
    const score = JSON.stringify({ performance: 40, accessibility: 90, seo: 100, bestPractices: 80 });
    await env.DB.prepare("UPDATE sites SET latest_score_json = ? WHERE id = ?").bind(score, site.id).run();
    const text = await screenText(user);
    expect(text).toContain("<td>73</td>");
    expect(text).not.toContain("Scan failed");
  });
});

describe("a first scan that can't reach the agent", () => {
  it("shows Scan failed, not Scanning", async () => {
    const user = await newUser();
    const failing = vi.spyOn(SiteAgent.prototype, "startAnalysis").mockRejectedValueOnce(new Error("agent down"));
    expect((await add(user, "unreachable.com")).status).toBe(303);
    failing.mockRestore();
    const text = await screenText(user);
    expect(text).toContain("unreachable.com");
    expect(text).toContain("Scan failed");
  });
});

describe("limits", () => {
  it("lets 10 of 12 parallel adds through", async () => {
    const user = await newUser();
    await Promise.all(Array.from({ length: 12 }, (_, i) => add(user, `parallel${i}.com`)));
    expect(await sitesOf(user.id)).toHaveLength(10);
  });

  it("refuses an 11th site with a message about the limit", async () => {
    const user = await newUser();
    for (let i = 0; i < 10; i++) await add(user, `full${i}.com`);
    const res = await add(user, "one-more.com");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("You have 10 sites. Remove one to add another.");
  });

  it("counts removed sites toward 20 a day, and allows more a day later", async () => {
    const user = await newUser();
    for (let i = 0; i < 20; i++) {
      await add(user, `daily${i}.com`);
      const site = (await sitesOf(user.id))[0]!;
      await remove(user, site.id);
    }
    const refused = await add(user, "daily-extra.com");
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("Too many new sites today");

    const dayAgo = new Date(Date.now() - 86_400_000 - 1000).toISOString();
    await env.DB.prepare("UPDATE sites SET created_at = ? WHERE added_by = ?").bind(dayAgo, user.id).run();
    expect((await add(user, "daily-extra.com")).status).toBe(303);
    expect(await sitesOf(user.id)).toHaveLength(1);
  });
});

describe("removal", () => {
  it("lets an Owner remove: sockets close with 4004, members lose access, and the API returns 404", async () => {
    const { owner, member, site } = await sharedSite("removable.com");

    const socket = await openSocket(site.id, member.cookie);

    const res = await remove(owner, site.id);
    expect(res.status).toBe(303);
    await vi.waitFor(() => expect(socket.code).toBe(4004));
    expect(await sitesOf(owner.id)).toEqual([]);
    expect(await sitesOf(member.id)).toEqual([]);
    for (const user of [owner, member]) {
      expect((await get(`/api/sites/${site.id}`, user.cookie)).status).toBe(404);
    }
  });

  it("ends access and stays listed for the Owner when the agent fails, so a retry finishes it", async () => {
    const { owner, member, site } = await sharedSite("stuck.com");
    const listed = async (user: User) => (await screenText(user)).includes("stuck.com");

    const failing = vi.spyOn(SiteAgent.prototype, "remove").mockRejectedValueOnce(new Error("agent down"));
    await expect(remove(owner, site.id)).rejects.toThrow("agent down");
    failing.mockRestore();
    expect(await listed(owner)).toBe(true);
    expect(await listed(member)).toBe(false);
    for (const user of [owner, member]) expect((await connect(site.id, user.cookie)).status).toBe(404);

    // Adding a site clears old removed ones. One whose removal isn't finished must survive that.
    await env.DB.prepare("UPDATE sites SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(site.id).run();
    await add(owner, "another.com");
    expect(await listed(owner)).toBe(true);

    expect((await remove(owner, site.id)).status).toBe(303);
    expect(await listed(owner)).toBe(false);
    expect(await tablesOf(site.id)).not.toContain("analysis_runs");
  });

  it("stops a running scan, so nothing wakes the removed agent and recreates its tables", async () => {
    const user = await newUser();
    const markRun = vi.spyOn(SiteAgent.prototype, "markRun");
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      await add(user, `mid-scan${i}.com`);
      const site = (await sitesOf(user.id))[0]!;
      ids.push(site.id);
      await remove(user, site.id);
    }
    // Long enough for a Workflow that wasn't stopped to call its agent again.
    await new Promise((r) => setTimeout(r, 500));
    const calls = await Promise.allSettled(markRun.mock.results.map((r) => r.value));
    markRun.mockRestore();
    expect(calls.filter((c) => c.status === "rejected")).toEqual([]);
    for (const id of ids) expect(await tablesOf(id)).not.toContain("hobbes_schema");
  });

  it("does nothing when a Member removes", async () => {
    const { owner, member, site } = await sharedSite("kept.com");
    await remove(member, site.id);
    expect(await sitesOf(owner.id)).toHaveLength(1);
    expect(await sitesOf(member.id)).toHaveLength(1);
  });

  it("doesn't touch an unrelated site", async () => {
    const user = await newUser();
    const other = await seedSite("https://unrelated.com");
    await remove(user, other);
    expect(await env.DB.prepare("SELECT removed_at FROM sites WHERE id = ?").bind(other).first()).toEqual({ removed_at: null });
  });
});
