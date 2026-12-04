import { introspectWorkflow } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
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
