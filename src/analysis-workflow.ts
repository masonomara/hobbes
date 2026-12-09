import { AgentWorkflow } from "agents/workflows";
import type { AgentWorkflowEvent, AgentWorkflowStep } from "agents/workflows";
import { NonRetryableError } from "cloudflare:workflows";
import type { SiteAgent } from "./site-agent";

export class AnalysisWorkflow extends AgentWorkflow<SiteAgent, { runId: string }> {
  async run(event: AgentWorkflowEvent<{ runId: string }>, step: AgentWorkflowStep) {
    const { runId } = event.payload;
    try {
      await step.do("start", () => this.agent.markRun(runId, "running"));
      await step.do("measure", async () => {
        throw new NonRetryableError("Measurement is not available yet");
      });
      await step.do("finish", () => this.agent.markRun(runId, "complete"));
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      // Members see only what the code throws on purpose (a NonRetryableError, whose class name the
      // runtime prefixes). Anything else may carry internal detail, so it stays in the logs.
      const ours = raw.match(/^NonRetryableError: (.*)$/s);
      if (!ours) console.error(`Analysis run ${runId} failed:`, error);
      const message = ours ? ours[1]! : "The analysis failed";
      try {
        await step.do("fail", () => this.agent.markRun(runId, "failed", message));
      } catch (failError) {
        console.error(`Analysis run ${runId} couldn't be marked failed:`, failError);
        throw failError;
      }
      throw error;
    }
  }
}
