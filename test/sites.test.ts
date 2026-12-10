import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { User } from "../src/auth";
import { type Run, SiteAgent } from "../src/site-agent";
import { addSite, blendedScore, latestScore, removeSite, siteOrigin, sitesScreen } from "../src/sites";
import { addMember, connect, get, mockMeasure, openSocket, ownerOfNewSite, seedSite, seedUser } from "./helpers";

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

  it("redirects to the site's screen on success and shows an error, keeping the input, on a bad URL", async () => {
    const user = await newUser();
    const ok = await add(user, "fine.com");
    expect(ok.status).toBe(303);
    expect(ok.headers.get("Location")).toBe(`/sites/${(await sitesOf(user.id))[0]!.id}`);
    expect((await add(user, "fine.com")).headers.get("Location")).toBe("/");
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
    expect(text).toContain(`<a href="/sites/${site.id}">scanned.com</a>`);
    expect(text).toContain(`<td id="score-${site.id}" data-live="${site.id}">73 out of 100</td>`);
    expect(text).not.toContain("Scan failed");
  });
});

// Puts a site's agent in one state, without a Workflow that could change it.
async function setRun(siteId: string, run: Partial<Run>) {
  const agent = await getAgentByName(env.SITE_AGENT, siteId);
  await runInDurableObject(agent, (a: SiteAgent) =>
    a.setState({
      run: {
        id: "r", status: "running", startedAt: new Date().toISOString(), finishedAt: null, error: null,
        landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: [], ...run,
      },
    }),
  );
}
const siteText = async (siteId: string, cookie: string) => (await get(`/sites/${siteId}`, cookie)).text();
const SCORE = { performance: 40, accessibility: 90, seo: 100, bestPractices: 80 };   // blends to 73
const SCORED = '<h2>Score</h2><p class="score">73<span> out of 100</span></p>';
const LONG_AGO = "2020-01-01T00:00:00.000Z";

describe("the queue", () => {
  it("numbers waiting sites in order, moves them up when one starts, and skips removed sites", async () => {
    const sites = await Promise.all([1, 2, 3, 4].map(() => ownerOfNewSite()));
    for (const [i, { siteId }] of sites.entries()) {
      await setRun(siteId, { status: "queued", startedAt: LONG_AGO });
      await env.DB.prepare("UPDATE sites SET scan_queued_at = ? WHERE id = ?").bind(`2020-01-01T00:00:0${i}.000Z`, siteId).run();
    }
    const [removed, ...waiting] = sites;
    await env.DB.prepare("UPDATE sites SET removed_at = 't' WHERE id = ?").bind(removed!.siteId).run();
    const places = () =>
      Promise.all(waiting.map(async (s) => /Number \d+ in line/.exec(await siteText(s.siteId, s.cookie))?.[0]));
    expect(await places()).toEqual(["Number 1 in line", "Number 2 in line", "Number 3 in line"]);

    const first = waiting[0]!.siteId;
    const agent = await getAgentByName(env.SITE_AGENT, first);
    await runInDurableObject(agent, (a: SiteAgent, ctx) => {
      ctx.storage.sql.exec(
        "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at) VALUES ('r', 'manual', 'queued', 'p/', 't')",
      );
      return a.markRun("r", "running");
    });
    expect(await places()).toEqual([undefined, "Number 1 in line", "Number 2 in line"]);
  });
});

describe("the site screen", () => {
  it("says Scanning for the first 5 seconds of a wait, with nothing below it", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    await setRun(siteId, { status: "queued" });
    const text = await siteText(siteId, cookie);
    expect(text).toContain('<p class="state">Scanning</p>');
    expect(text).toContain(" data-queued>");
    expect(text).not.toContain("in line");
    expect(text).not.toContain("<progress");
    expect(text).not.toContain("Scan again");
  });

  it("shows progress and early findings per system while running, then the score", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const early = [{ key: "a", system: "CSS" }, { key: "b", system: "Images" }, { key: "c", system: "Images" }];
    await setRun(siteId, { landed: { mobile: 2, desktop: 0, site: 0 }, early });
    const text = await siteText(siteId, cookie);
    expect(text).toContain("Scanning");
    expect(text).toContain('<progress aria-label="Mobile tests" value="2" max="5"></progress><span>2 of 5 done</span>');
    expect(text).toContain('<progress aria-label="Desktop tests" value="0" max="5"></progress><span>0 of 5 done</span>');
    expect(text).toContain('<progress aria-label="Page crawl"></progress><span>In progress</span>');
    expect(text).toContain("<h2>Issues found so far</h2>");
    expect(text).toContain("<li><span>Images</span><span>2 issues</span></li><li><span>CSS</span><span>1 issue</span></li>");
    expect(text).not.toContain("Scan again");

    await setRun(siteId, { landed: { mobile: 5, desktop: 5, site: 0 }, score: SCORE });
    const scored = await siteText(siteId, cookie);
    expect(scored).toContain(SCORED);
    expect(scored).toContain('<p class="state">Scanning</p>');
  });

  it("shows the saved score, or the failure's reason, with the last findings and Scan again", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const agent = await getAgentByName(env.SITE_AGENT, siteId);
    await runInDurableObject(agent, (_a: SiteAgent, ctx) => {
      for (const [key, status] of [["a", "open"], ["b", "open"], ["c", "resolved"]]) {
        ctx.storage.sql.exec("INSERT INTO findings VALUES (?, ?, 'SEO', 'Images', 't', 'r', 'r', NULL)", key!, status!);
      }
    });
    await env.DB.prepare("UPDATE sites SET latest_score_json = ? WHERE id = ?").bind(JSON.stringify(SCORE), siteId).run();
    const finishedAt = "2026-12-10T06:01:41.402Z";
    for (const [run, ...shown] of [
      [{ status: "complete", finishedAt }, SCORED, "Scan finished Dec 10, 2026, 6:01", "<h2>Issues found</h2>"],
      [
        { status: "failed", finishedAt, error: "This site blocked the scan." },
        "Scan failed. This site blocked the scan.", "<h2>Issues from the last finished scan</h2>",
      ],
    ] as const) {
      await setRun(siteId, run);
      const text = await siteText(siteId, cookie);
      for (const part of shown) expect(text).toContain(part);
      expect(text).toContain("<li><span>Images</span><span>2 issues</span></li>");
      expect(text).toContain("Scan again");
    }
  });

  it("says so when a finished scan found nothing", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    await setRun(siteId, { status: "complete", finishedAt: LONG_AGO });
    expect(await siteText(siteId, cookie)).toContain("No automated failures found");
  });

  it("says Scan failed when the first scan never reached the agent", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const text = await siteText(siteId, cookie);
    expect(text).toContain("Scan failed");
    expect(text).toContain("Scan again");
  });

  it("sends anyone who isn't a member to /", async () => {
    const { siteId } = await ownerOfNewSite();
    const outsider = await newUser();
    for (const cookie of [outsider.cookie, undefined]) {
      const res = await exports.default.fetch(
        new Request(`http://example.com/sites/${siteId}`, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} }),
      );
      expect([res.status, res.headers.get("Location")]).toEqual([303, "/"]);
    }
  });
});

describe("Scan again", () => {
  const scan = (siteId: string, cookie?: string) =>
    exports.default.fetch(
      new Request("http://example.com/sites/scan", {
        method: "POST",
        redirect: "manual",
        headers: { Origin: env.APP_ORIGIN, ...(cookie ? { Cookie: cookie } : {}) },
        body: new URLSearchParams({ site: siteId }),
      }),
    );
  const triggers = async (siteId: string) =>
    runInDurableObject(await getAgentByName(env.SITE_AGENT, siteId), (_a: SiteAgent, ctx) =>
      ctx.storage.sql.exec("SELECT trigger FROM analysis_runs").toArray().map((r) => r.trigger),
    );

  it("starts a run for a member, and nothing for anyone else", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const outsider = await newUser();
    for (const stranger of [outsider.cookie, undefined]) {
      expect((await scan(siteId, stranger)).headers.get("Location")).toBe("/");
    }
    expect(await triggers(siteId)).toEqual([]);
    const res = await scan(siteId, cookie);
    expect([res.status, res.headers.get("Location")]).toEqual([303, `/sites/${siteId}`]);
    expect(await triggers(siteId)).toEqual(["manual"]);
  });

  it("turns the row on the Sites screen from Scan failed to Scanning", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    await env.DB.prepare("UPDATE sites SET latest_run_at = 't' WHERE id = ?").bind(siteId).run();
    const row = async () => (await get("/", cookie)).text();
    expect(await row()).toContain("Scan failed");
    const started = vi.spyOn(SiteAgent.prototype, "runWorkflow").mockResolvedValueOnce("id");
    await scan(siteId, cookie);
    started.mockRestore();
    const text = await row();
    expect(text).toContain("Scanning");
    expect(text).not.toContain("Scan failed");
  });

  it("shows a message and starts nothing at the daily limit", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    await runInDurableObject(await getAgentByName(env.SITE_AGENT, siteId), (_a: SiteAgent, ctx) => {
      for (let i = 0; i < 20; i++) {
        ctx.storage.sql.exec(
          "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at) VALUES (?, 'manual', 'complete', 'p/', ?)",
          `r${i}`, new Date().toISOString(),
        );
      }
    });
    const res = await scan(siteId, cookie);
    expect(res.status).toBe(429);
    expect(await res.text()).toContain("Too many scans today. Try again tomorrow.");
    expect(await triggers(siteId)).toHaveLength(20);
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
    expect(await screenText(owner)).toContain("Removal didn’t finish");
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

  it("finishes when the agent's own destruction cuts off its reply", async () => {
    const { owner, site } = await sharedSite("cut-off.com");
    const destroy = SiteAgent.prototype.destroy;
    const cutOff = vi.spyOn(SiteAgent.prototype, "destroy").mockImplementationOnce(async function (this: SiteAgent) {
      await destroy.call(this);
      this["ctx"].abort("destroyed");
    });
    const res = await remove(owner, site.id);
    cutOff.mockRestore();
    expect(res.status).toBe(303);
    expect(await sitesOf(owner.id)).toEqual([]);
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
