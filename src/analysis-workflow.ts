import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from "agents/workflows";
import { NonRetryableError } from "cloudflare:workflows";
import { type Device, type Failure, JOBS, measurer, type Scan } from "./measurer";
import type { SiteAgent } from "./site-agent";
import { latestScore } from "./sites";

// What members see. The container's own message can quote a tool's output, so it only goes to the logs.
const MESSAGES: Record<Failure["error"], string> = {
  address: "This site's address isn't public.",
  locked: "This site is behind a password.",
  challenge: "This site blocked the scan.",
  failed: "This site couldn't be scanned.",
  timeout: "This site couldn't be scanned.",
};

// A retry covers a container or a deploy that died. It measures everything again, so it gets one.
const JOB = { retries: { limit: 1, delay: "10 seconds", backoff: "constant" }, timeout: "30 minutes" } as const;

export class AnalysisWorkflow extends AgentWorkflow<SiteAgent, { runId: string; siteId: string }> {
  async run(event: AgentWorkflowEvent<{ runId: string; siteId: string }>, step: AgentWorkflowStep) {
    const { runId, siteId } = event.payload;
    const job = (name: (typeof JOBS)[number]) => measurer(this.env, runId, name);
    try {
      await step.do("start", () => this.agent.markRun(runId, "running"));
      const url = await step.do("resolve", JOB, async () => {
        const site = await this.env.DB.prepare("SELECT url FROM sites WHERE id = ?").bind(siteId).first<{ url: string }>();
        return check(await job("resolve").resolve(site!.url)).url;
      });
      const scan: Scan = { siteId, runId, url };
      const lab = (device: Device) =>
        step.do(`measure ${device}`, JOB, async () => check(await job(device).lab(scan, device)).ranges);
      // The score waits for the two labs and not for the crawl, which can take longer.
      const score = Promise.all([lab("mobile"), lab("desktop")]).then((ranges) => {
        // Outside the step, so a missing category fails the run at once instead of being retried.
        const latest = latestScore(ranges);
        return step.do("score", () => this.agent.recordScore(runId, latest));
      });
      const site = step.do("measure site", JOB, async () => void check(await job("site").site(scan)));
      await Promise.all([score, site]);
      await step.do("findings", JOB, async () => void check(await job("findings").findings(scan)));
      await step.do("finish", () => this.agent.markRun(runId, "complete"));
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      // Members see only what the code throws on purpose (a NonRetryableError, whose class name the
      // runtime prefixes). Anything else may carry internal detail, so it stays in the logs.
      const ours = raw.match(/^NonRetryableError: (.*)$/s);
      if (!ours) console.error(`Analysis run ${runId} failed:`, error);
      const message = ours ? ours[1]! : "Something went wrong on our side.";
      try {
        await step.do("fail", () => this.agent.markRun(runId, "failed", message));
      } catch (failError) {
        console.error(`Analysis run ${runId} couldn't be marked failed:`, failError);
        throw failError;
      }
      // One job failed, and the others would keep measuring for no one.
      await step.do("stop", async () => void (await Promise.all(JOBS.map((name) => job(name).stop()))));
      throw error;
    }
  }
}

function check<T>(result: T): Exclude<T, Failure> {
  if (result && typeof result === "object" && "error" in result) {
    const { error, message } = result as unknown as Failure;
    console.warn(`Measurement ended with ${error}: ${message}`);
    throw new NonRetryableError(MESSAGES[error]);
  }
  return result as Exclude<T, Failure>;
}
