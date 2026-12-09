import { introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { connect, mockMeasure, ownerOfNewSite, startRun } from "./helpers";

const getSite = async (siteId: string, cookie: string) => {
  const res = await exports.default.fetch(new Request(`http://example.com/api/sites/${siteId}`, { headers: { Cookie: cookie } }));
  return (await res.json()) as { latestRunAt: string | null; run: { id: string; status: string; error: string | null } | null };
};

describe("analysis workflow", () => {
  it("ends the run complete and records it in D1 when measure succeeds", async () => {
    await using introspector = await mockMeasure();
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

describe("failure logs", () => {
  const errorsFrom = async (opts: { failStepBreaks: boolean }) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
      if (opts.failStepBreaks) {
        await introspector.modifyAll(async (m) => {
          await m.disableRetryDelays([{ name: "fail" }]);
          await m.mockStepError({ name: "fail" }, new Error("D1 down"));
        });
      }
      const { siteId, cookie } = await ownerOfNewSite();
      await startRun(siteId, cookie);
      const [instance] = await introspector.get();
      await instance!.waitForStatus("errored");
      return logged.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
    } finally {
      logged.mockRestore();
    }
  };

  it("logs an error when the run can't be marked failed", async () => {
    expect(await errorsFrom({ failStepBreaks: true })).toContain("D1 down");
  });

  it("doesn't log a failure thrown on purpose as an error", async () => {
    expect(await errorsFrom({ failStepBreaks: false })).not.toContain("Measurement is not available yet");
  });
});

describe("live progress", () => {
  it("shows a member's open socket each status of a run, and keeps the run in the site's storage", async () => {
    const { siteId, cookie } = await ownerOfNewSite();
    const ws = (await connect(siteId, cookie)).webSocket!;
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
