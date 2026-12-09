import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it } from "vitest";
import type { Catalog, Finding, SiteAgent } from "../src/site-agent";
import { seedSite } from "./helpers";

const finding = (key: string, title = key): Finding => ({
  key, displayId: "A11Y-1", domain: "A11Y", system: "Accessibility", title,
  what: "w", why: "y", source: "s", target: "t", measured: "m", golden: "g", site: "", evidence: [],
});
const catalog = (...keys: string[]): Catalog => ({
  systems: ["Accessibility"], findings: keys.map((k) => finding(k)), markdown: `# ${keys.join(",")}`,
});

type Row = Record<string, string | null>;

async function setup(runIds: string[]) {
  const siteId = await seedSite();
  const stub = await getAgentByName(env.SITE_AGENT, siteId);
  await runInDurableObject(stub, (_a: SiteAgent, ctx) => {
    for (const id of runIds) {
      ctx.storage.sql.exec(
        `INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at)
         VALUES (?, 'manual', 'running', ?, 't')`, id, `sites/${siteId}/runs/${id}/raw/`);
    }
  });
  const record = (runId: string, c: Catalog) => runInDurableObject(stub, (a: SiteAgent) => a.recordFindings(runId, c));
  const rows = () =>
    runInDurableObject(stub, (_a: SiteAgent, ctx) =>
      ctx.storage.sql.exec("SELECT * FROM findings ORDER BY key").toArray() as Row[]);
  return { siteId, stub, record, rows };
}

describe("recordFindings", () => {
  it("inserts every key as open and writes the catalog beside raw/", async () => {
    const { siteId, record, rows } = await setup(["r1"]);
    await record("r1", catalog("a", "b"));
    expect(await rows()).toEqual([
      { key: "a", status: "open", domain: "A11Y", system: "Accessibility", title: "a", first_seen_run_id: "r1", last_seen_run_id: "r1", resolved_run_id: null },
      { key: "b", status: "open", domain: "A11Y", system: "Accessibility", title: "b", first_seen_run_id: "r1", last_seen_run_id: "r1", resolved_run_id: null },
    ]);
    const json = await env.FILES.get(`sites/${siteId}/runs/r1/findings.json`);
    expect(Object.keys(JSON.parse((await json!.text())))).toEqual(["systems", "findings"]);
    expect(await (await env.FILES.get(`sites/${siteId}/runs/r1/02-evaluation.md`))!.text()).toBe("# a,b");
  });

  it("keeps one row for a key seen again", async () => {
    const { record, rows } = await setup(["r1", "r2"]);
    await record("r1", catalog("a"));
    await record("r2", catalog("a"));
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ status: "open", first_seen_run_id: "r1", last_seen_run_id: "r2" });
  });

  it("resolves a key the run didn't see, then reopens it", async () => {
    const { record, rows } = await setup(["r1", "r2", "r3"]);
    await record("r1", catalog("a", "b"));
    await record("r2", catalog("b"));
    expect((await rows())[0]).toMatchObject({ key: "a", status: "resolved", resolved_run_id: "r2" });
    await record("r3", catalog("a", "b"));
    expect((await rows())[0]).toMatchObject({
      key: "a", status: "open", resolved_run_id: "r2", first_seen_run_id: "r1", last_seen_run_id: "r3",
    });
  });

  it("leaves every row as the first call left it when repeated", async () => {
    const { record, rows } = await setup(["r1", "r2", "r3"]);
    await record("r1", catalog("a", "b", "c"));
    await record("r2", catalog("b", "c"));
    await record("r3", catalog("a", "b"));
    const first = await rows();
    await record("r3", catalog("a", "b"));
    expect(await rows()).toEqual(first);
    expect(first.map((r) => [r.key, r.status])).toEqual([["a", "open"], ["b", "open"], ["c", "resolved"]]);
  });

  it("throws for a run that isn't running and writes nothing", async () => {
    const { siteId, stub, record, rows } = await setup(["r1"]);
    await runInDurableObject(stub, (_a: SiteAgent, ctx) => {
      ctx.storage.sql.exec("UPDATE analysis_runs SET status = 'complete' WHERE id = 'r1'");
    });
    await expect(record("r1", catalog("a"))).rejects.toThrow("complete");
    await expect(record("nope", catalog("a"))).rejects.toThrow("Unknown run");
    expect(await rows()).toEqual([]);
    expect(await env.FILES.get(`sites/${siteId}/runs/r1/findings.json`)).toBeNull();
  });
});
