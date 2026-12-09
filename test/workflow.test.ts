import { introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it } from "vitest";
import { addMember, seedSite, seedUser } from "./seed";

async function ownerOfNewSite() {
  const siteId = await seedSite();
  const user = await seedUser(`${siteId}@example.com`);
  await addMember(siteId, user.userId, "owner");
  return { siteId, cookie: user.cookie };
}

const startRun = (siteId: string, cookie: string) =>
  exports.default.fetch(
    new Request(`http://example.com/api/sites/${siteId}/analyses`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: env.APP_ORIGIN },
    }),
  );

const getSite = async (siteId: string, cookie: string) => {
  const res = await exports.default.fetch(new Request(`http://example.com/api/sites/${siteId}`, { headers: { Cookie: cookie } }));
  return (await res.json()) as { latestRunAt: string | null; run: { id: string; status: string; error: string | null } | null };
};

describe("analysis workflow", () => {
  it("ends the run complete and records it in D1 when measure succeeds", async () => {
    await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
    await introspector.modifyAll(async (m) => {
      await m.mockStepResult({ name: "measure" }, {});
    });
    const { siteId, cookie } = await ownerOfNewSite();

    const { runId } = (await (await startRun(siteId, cookie)).json()) as { runId: string };
    const [instance] = await introspector.get();
    await instance!.waitForStatus("complete");

    const site = await getSite(siteId, cookie);
    expect(site.run).toMatchObject({ id: runId, status: "complete", error: null });
    expect(site.latestRunAt).not.toBeNull();
  });

  it("ends the run failed with the reason, then allows a new run", async () => {
    await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
    const { siteId, cookie } = await ownerOfNewSite();

    const first = (await (await startRun(siteId, cookie)).json()) as { runId: string };
    const [instance] = await introspector.get();
    await instance!.waitForStatus("errored");

    const site = await getSite(siteId, cookie);
    expect(site.run).toMatchObject({
      id: first.runId,
      status: "failed",
      error: "Measurement is not available yet",
    });

    const second = await startRun(siteId, cookie);
    expect(second.status).toBe(202);
    expect(((await second.json()) as { runId: string }).runId).not.toBe(first.runId);
  });
});

describe("failure messages", () => {
  it("shows members a public message, not an internal error's text", async () => {
    await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
    await introspector.modifyAll(async (m) => {
      // A plain Error is retried, so skip the backoff between attempts.
      await m.disableRetryDelays([{ name: "measure" }]);
      await m.mockStepError({ name: "measure" }, new Error("connect ECONNREFUSED db-7.internal:5432"));
    });
    const { siteId, cookie } = await ownerOfNewSite();

    await startRun(siteId, cookie);
    const [instance] = await introspector.get();
    await instance!.waitForStatus("errored");

    const site = await getSite(siteId, cookie);
    expect(site.run).toMatchObject({ status: "failed", error: "The analysis failed" });
  });
});

describe("live progress", () => {
  it("shows a member's open socket each status of a run, and keeps the run in the site's storage", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const res = await exports.default.fetch(
      new Request(`http://example.com/agents/site-agent/${siteId}`, {
        headers: { Upgrade: "websocket", Cookie: cookie, Origin: env.APP_ORIGIN },
      }),
    );
    const ws = res.webSocket!;
    const statuses: (string | null)[] = [];
    const finished = new Promise<void>((resolve) =>
      ws.addEventListener("message", (e) => {
        const message = JSON.parse(String(e.data)) as { type: string; state?: { run: { status: string } | null } };
        if (message.type !== "cf_agent_state") return;
        const status = message.state?.run?.status ?? null;
        statuses.push(status);
        if (status === "failed") resolve();
      }),
    );
    ws.accept();

    const { runId } = (await (await startRun(siteId, cookie)).json()) as { runId: string };
    await finished;
    ws.close();

    expect(statuses).toEqual([null, "queued", "running", "failed"]);
    const stub = await getAgentByName(env.SITE_AGENT, siteId);
    const row = await runInDurableObject(stub, (_agent, ctx) =>
      ctx.storage.sql.exec("SELECT status, raw_prefix FROM analysis_runs WHERE id = ?", runId).one(),
    );
    expect(row).toEqual({ status: "failed", raw_prefix: `sites/${siteId}/runs/${runId}/raw/` });
  });
});
