import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { hashToken } from "../src/auth";
import { JOBS, Measurer, runPrefix } from "../src/measurer";
import { MIGRATIONS, type Run, type SiteAgent } from "../src/site-agent";
import { addMember, connect, get, mockMeasure, openSocket, ownerOfNewSite, seedSite, seedUser, startRun } from "./helpers";

const liveRun = (id: string, startedAt = "t"): Run => ({
  id, status: "running", startedAt, finishedAt: null, error: null,
  landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: [],
});

describe("agent routing", () => {
  it("returns 404 for any other agent path", async () => {
    const { cookie } = await ownerOfNewSite();
    const res = await exports.default.fetch(
      new Request("http://example.com/agents/other/x", { headers: { Cookie: cookie, Origin: env.APP_ORIGIN } }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 404 on the agent route for a non-member", async () => {
    const siteId = await seedSite();
    const outsider = await seedUser("agent-outsider@example.com");
    expect((await connect(siteId, outsider.cookie)).status).toBe(404);
  });

  it("lets a member's plain GET through without an Origin header", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const res = await get(`/agents/site-agent/${siteId}`, cookie);
    expect(res.status).not.toBe(403);
  });

  it.each(["websocket", "WebSocket"])("returns 403 on the agent route with a wrong Origin (Upgrade: %s)", async (upgrade) => {
    const { siteId, cookie } = await ownerOfNewSite();
    const res = await exports.default.fetch(
      new Request(`http://example.com/agents/site-agent/${siteId}`, {
        headers: { Upgrade: upgrade, Cookie: cookie, Origin: "https://evil.example" },
      }),
    );
    expect(res.status).toBe(403);
  });
});

type Message = { type: string; [key: string]: unknown };

// Every message the socket receives, up to and including the first of the given type.
function messagesUntil(ws: WebSocket, type: string): Promise<Message[]> {
  const seen: Message[] = [];
  return new Promise((resolve) =>
    ws.addEventListener("message", (e) => {
      const message = JSON.parse(String(e.data)) as Message;
      seen.push(message);
      if (message.type === type) resolve(seen);
    }),
  );
}

describe("live state", () => {
  it("upgrades a member's WebSocket and sends the current state right after the identity", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const res = await connect(siteId, cookie);
    expect(res.status).toBe(101);
    const ws = res.webSocket!;
    const received = messagesUntil(ws, "cf_agent_state");
    ws.accept();
    const messages = await received;
    expect(messages.map((m) => m.type)).toEqual(["cf_agent_identity", "cf_agent_state"]);
    expect(messages[1]).toMatchObject({ state: { run: null } });
    ws.close();
  });

  it("refuses a state update sent by the client and leaves the stored state alone", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const ws = (await connect(siteId, cookie)).webSocket!;
    const refused = messagesUntil(ws, "cf_agent_state_error");
    ws.accept();
    const forged = { id: "forged", status: "complete", startedAt: "x", finishedAt: "x", error: null };
    ws.send(JSON.stringify({ type: "cf_agent_state", state: { run: forged } }));
    const messages = await refused;
    expect(messages.at(-1)).toMatchObject({ error: "Connection is readonly" });
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const state = await runInDurableObject(stub, (agent: SiteAgent) => agent.state);
    expect(state.run).toBeNull();
    ws.close();
  });
});

describe("analysis start", () => {
  it("returns 202 with a run ID for a member", async () => {
    await using _introspector = await mockMeasure();
    const { siteId, cookie } = await ownerOfNewSite();
    const res = await startRun(siteId, cookie);
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ runId: expect.any(String) });
  });

  it("returns 409 with the active run's ID while a run is queued or running", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    // Seed the active run directly, so no Workflow can finish it mid-test.
    await runInDurableObject(stub, (_agent: SiteAgent, state) => {
      state.storage.sql.exec(
        "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at) VALUES ('active', 'manual', 'running', 'p/', 't')",
      );
    });
    const res = await startRun(siteId, cookie);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ runId: "active" });
  });
});

describe("daily analysis cap", () => {
  it("returns 429 with Retry-After once a site has started 20 runs in 24 hours", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const oldest = Date.now() - 23 * 3_600_000;
    await runInDurableObject(stub, (_agent: SiteAgent, ctx) => {
      for (let i = 0; i < 20; i++) {
        const startedAt = new Date(oldest + i * 60_000).toISOString();
        ctx.storage.sql.exec(
          "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at, finished_at) VALUES (?, 'manual', 'complete', 'p/', ?, ?)",
          `run-${i}`,
          startedAt,
          startedAt,
        );
      }
    });
    const res = await startRun(siteId, cookie);
    expect(res.status).toBe(429);
    // The oldest run in the window leaves it about an hour from now.
    const retryAfter = Number(res.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThan(3_500);
    expect(retryAfter).toBeLessThanOrEqual(3_600);
    const count = await runInDurableObject(stub, (_agent: SiteAgent, ctx) =>
      ctx.storage.sql.exec("SELECT count(*) AS n FROM analysis_runs").one().n,
    );
    expect(count).toBe(20);
  });
});

describe("workflow start failure", () => {
  it("marks the run failed and lets a new run start", async () => {
    await using _introspector = await mockMeasure();
    const { siteId } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const outcome = await runInDurableObject(stub, async (agent: SiteAgent) => {
      const realRunWorkflow = agent.runWorkflow.bind(agent);
      agent.runWorkflow = async () => {
        throw new Error("Workflows unavailable");
      };
      const thrown = await agent.startAnalysis("manual").then(
        () => null,
        (e: Error) => e.message,
      );
      const failedRun = agent.currentRun();
      agent.runWorkflow = realRunWorkflow;
      return { thrown, failedRun };
    });
    expect(outcome.thrown).toBe("Workflows unavailable");
    expect(outcome.failedRun).toMatchObject({ status: "failed", error: "The analysis couldn't start" });
    const next = await runInDurableObject(stub, (agent: SiteAgent) => agent.startAnalysis("manual"));
    expect(next).toMatchObject({ started: true });
  });
});

describe("markRun", () => {
  it("ignores a repeat for an older run once a newer run is live", async () => {
    const { siteId } = await ownerOfNewSite();
    await env.DB.prepare("UPDATE sites SET latest_run_at = 'newer' WHERE id = ?").bind(siteId).run();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const state = await runInDurableObject(stub, async (agent: SiteAgent, ctx) => {
      ctx.storage.sql.exec(
        `INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at, finished_at, error)
         VALUES ('old', 'manual', 'failed', 'p/', 't0', 't1', 'boom'),
                ('live', 'manual', 'running', 'p/', 't2', NULL, NULL)`,
      );
      agent.setState({ run: liveRun("live", "t2") });
      await agent.markRun("old", "failed", "boom");
      return agent.state;
    });
    expect(state.run).toMatchObject({ id: "live", status: "running" });
    const site = await env.DB.prepare("SELECT latest_run_at AS at FROM sites WHERE id = ?").bind(siteId).first<{ at: string }>();
    expect(site?.at).toBe("newer");
  });
});

describe("markRun when the D1 summary write fails", () => {
  it("leaves the run running, so the fail step can still mark it failed", async () => {
    const { siteId } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const result = await runInDurableObject(stub, async (agent: SiteAgent, ctx) => {
      ctx.storage.sql.exec(
        "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at) VALUES ('r', 'manual', 'running', 'p/', 't')",
      );
      agent.setState({ run: liveRun("r") });
      const prepare = vi.spyOn(env.DB, "prepare").mockImplementation(() => {
        throw new Error("D1 down");
      });
      const completeError = await agent.markRun("r", "complete").then(
        () => null,
        (e: Error) => e.message,
      );
      const statusAfterComplete = ctx.storage.sql.exec("SELECT status FROM analysis_runs WHERE id = 'r'").one().status;
      prepare.mockRestore();
      await agent.markRun("r", "failed", "D1 down");
      return { completeError, statusAfterComplete, final: agent.state.run };
    });
    expect(result.completeError).toBe("D1 down");
    expect(result.statusAfterComplete).toBe("running");
    expect(result.final).toMatchObject({ status: "failed", error: "D1 down" });
  });
});

describe("a run's progress", () => {
  const score = { performance: 41, accessibility: 90, bestPractices: 80, seo: 100 };

  async function runningSite() {
    const { siteId } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    await runInDurableObject(stub, (agent: SiteAgent, ctx) => {
      ctx.storage.sql.exec(
        "INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at) VALUES ('r', 'manual', 'running', 'p/', 't')",
      );
      agent.setState({ run: liveRun("r") });
    });
    return { siteId, stub };
  }

  it("counts landed runs per job, and merges early findings by key", async () => {
    const { stub } = await runningSite();
    await stub.landed("r", "mobile", 2);
    await stub.landed("r", "site", 1);
    await stub.foundEarly("r", [{ key: "a", system: "Images" }, { key: "b", system: "CSS" }]);
    await stub.foundEarly("r", [{ key: "a", system: "Images" }, { key: "c", system: "Images" }]);
    const run = (await stub.currentRun())!;
    expect(run.landed).toEqual({ mobile: 2, desktop: 0, site: 1 });
    expect(run.early.map((f) => f.key)).toEqual(["a", "b", "c"]);
  });

  it("ignores updates for an older run", async () => {
    const { stub } = await runningSite();
    await stub.landed("old", "mobile", 5);
    await stub.foundEarly("old", [{ key: "a", system: "Images" }]);
    await stub.recordScore("old", score);
    expect(await stub.currentRun()).toEqual(liveRun("r"));
  });

  it("keeps the site's last score when a run fails", async () => {
    const { siteId, stub } = await runningSite();
    await env.DB.prepare("UPDATE sites SET latest_score_json = 'last', scan_queued_at = 't' WHERE id = ?").bind(siteId).run();
    await stub.recordScore("r", score);
    await stub.markRun("r", "failed", "boom");
    const site = await env.DB.prepare("SELECT latest_score_json AS score, scan_queued_at AS queued FROM sites WHERE id = ?")
      .bind(siteId)
      .first();
    expect(site).toEqual({ score: "last", queued: null });
  });
});

describe("removing a site", () => {
  it("deletes its files and no other site's, and stops all five containers", async () => {
    const stop = vi.spyOn(Measurer.prototype, "stop");
    const { siteId } = await ownerOfNewSite();
    const other = await seedSite();
    for (const id of [siteId, other]) await env.FILES.put(`${runPrefix(id, "r")}raw/a.json`, "{}");
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    await runInDurableObject(stub, (agent: SiteAgent) => agent.setState({ run: liveRun("r") }));
    await stub.remove();
    expect((await env.FILES.list({ prefix: `sites/${siteId}/` })).objects).toEqual([]);
    expect((await env.FILES.list({ prefix: `sites/${other}/` })).objects).toHaveLength(1);
    expect(stop).toHaveBeenCalledTimes(JOBS.length);
    stop.mockRestore();
  });
});

describe("per-site migrations", () => {
  it("applies each migration once across wake-ups", async () => {
    const { siteId } = await ownerOfNewSite();
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const read = (_agent: SiteAgent, state: DurableObjectState) => {
      const sql = state.storage.sql;
      return {
        version: sql.exec<{ version: number }>("SELECT version FROM hobbes_schema").toArray(),
        tables: sql.exec("SELECT name FROM sqlite_master WHERE name = 'analysis_runs'").toArray().length,
      };
    };
    await runInDurableObject(stub, async (agent: SiteAgent) => agent.onStart());
    const after = await runInDurableObject(stub, read);
    expect(after.tables).toBe(1);
    expect(after.version).toHaveLength(1);
    expect(after.version[0]!.version).toBe(MIGRATIONS.length);
  });
});

describe("expired sessions", () => {
  it("closes a socket whose session has expired at the next broadcast, before sending it", async () => {
    await using _introspector = await mockMeasure();
    const siteId = await seedSite();
    const watcher = await seedUser(`watcher-${siteId}@example.com`, {
      expiresAt: Date.now() + 1_500,
    });
    await addMember(siteId, watcher.userId, "member");
    const owner = await seedUser(`${siteId}@example.com`);
    await addMember(siteId, owner.userId, "owner");

    const ws = (await connect(siteId, watcher.cookie)).webSocket!;
    const runs: unknown[] = [];
    const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
    ws.addEventListener("message", (e) => {
      const message = JSON.parse(String(e.data)) as Message & { state?: { run: unknown } };
      if (message.type === "cf_agent_state") runs.push(message.state?.run);
    });
    ws.accept();

    await new Promise((r) => setTimeout(r, 1_600));
    expect((await startRun(siteId, owner.cookie)).status).toBe(202);
    expect(await closed).toBe(4001);
    expect(runs).toEqual([null]);
  });
});

describe("closeSession", () => {
  it("closes only the sockets opened by that session, with 4001", async () => {
    const siteId = await seedSite();
    const first = await seedUser(`first-${siteId}@example.com`);
    const second = await seedUser(`second-${siteId}@example.com`);
    await addMember(siteId, first.userId, "member");
    await addMember(siteId, second.userId, "member");
    const firstSocket = await openSocket(siteId, first.cookie);
    const secondSocket = await openSocket(siteId, second.cookie);
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    await stub.closeSession(await hashToken(first.token));
    await vi.waitFor(() => expect(firstSocket.code).toBe(4001));
    expect(secondSocket.code).toBe(0);
  });
});
