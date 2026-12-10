import { introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Measurer } from "../src/measurer";
import { connect, failMeasure, get, mockMeasure, ownerOfNewSite, startRun } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const getSite = async (siteId: string, cookie: string) => {
  const res = await get(`/api/sites/${siteId}`, cookie);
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
    failMeasure({ error: "challenge", message: "https://example.com/: challenge page (HTTP 403)" });
    await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
    const { siteId, cookie } = await ownerOfNewSite();

    const first = (await (await startRun(siteId, cookie)).json()) as { runId: string };
    const [instance] = await introspector.get();
    await instance!.waitForStatus("errored");

    const site = await getSite(siteId, cookie);
    expect(site.run).toMatchObject({
      id: first.runId,
      status: "failed",
      error: "This site blocked the scan.",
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
      await m.disableRetryDelays([{ name: "resolve" }]);
      await m.mockStepError({ name: "resolve" }, new Error("connect ECONNREFUSED db-7.internal:5432"));
    });
    const { siteId, cookie } = await ownerOfNewSite();

    await startRun(siteId, cookie);
    const [instance] = await introspector.get();
    await instance!.waitForStatus("errored");

    const site = await getSite(siteId, cookie);
    expect(site.run).toMatchObject({ status: "failed", error: "Something went wrong on our side." });
  });
});

describe("failure logs", () => {
  const errorsFrom = async (opts: { failStepBreaks: boolean }) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    failMeasure({ error: "failed", message: "m" });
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
    expect(await errorsFrom({ failStepBreaks: false })).not.toContain("This site couldn't be scanned.");
  });
});

describe("live progress", () => {
  it("shows a member's open socket each status of a run, and keeps the run in the site's storage", async () => {
    failMeasure({ error: "failed", message: "m" });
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

describe("a whole scan", () => {
  const ranges = { "/ — x": { perf: { median: 41 }, a11y: { median: 90 }, bp: { median: 80 }, seo: { median: 100 } } };

  it("shows the score before the crawl ends, and saves it when the run completes", async () => {
    vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue({ url: "https://www.example.com/" });
    const lab = vi.spyOn(Measurer.prototype, "lab").mockResolvedValue({ ranges });
    let endCrawl = () => {};
    vi.spyOn(Measurer.prototype, "site").mockReturnValue(new Promise((r) => (endCrawl = () => r(null))));
    vi.spyOn(Measurer.prototype, "findings").mockResolvedValue(null);
    const { siteId, cookie } = await ownerOfNewSite();
    await startRun(siteId, cookie);

    const score = { performance: 41, accessibility: 90, bestPractices: 80, seo: 100 };
    const saved = () => env.DB.prepare("SELECT latest_score_json AS s FROM sites WHERE id = ?").bind(siteId).first<string>("s");
    await vi.waitFor(async () => expect((await getSite(siteId, cookie)).run).toMatchObject({ status: "running", score }));
    expect(await saved()).toBeNull();
    expect(lab.mock.calls.map(([scan, device]) => [scan.url, device]).sort()).toEqual([
      ["https://www.example.com/", "desktop"],
      ["https://www.example.com/", "mobile"],
    ]);

    endCrawl();
    await vi.waitFor(async () => expect((await getSite(siteId, cookie)).run!.status).toBe("complete"));
    expect(JSON.parse((await saved())!)).toEqual(score);
  });

  it("stops the other containers when one job fails", async () => {
    vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue({ url: "https://example.com/" });
    vi.spyOn(Measurer.prototype, "lab").mockResolvedValue({ error: "challenge", message: "m" });
    vi.spyOn(Measurer.prototype, "site").mockReturnValue(new Promise(() => {}));
    const stop = vi.spyOn(Measurer.prototype, "stop");
    const { siteId, cookie } = await ownerOfNewSite();
    await startRun(siteId, cookie);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(5));
    expect((await getSite(siteId, cookie)).run).toMatchObject({ status: "failed", error: "This site blocked the scan." });
  });
});
