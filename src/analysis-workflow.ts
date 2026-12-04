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
      // The runtime prefixes step errors with their class name; the run's error is for people.
      const message = (error instanceof Error ? error.message : String(error)).replace(/^\w+Error: /, "");
      await step.do("fail", () => this.agent.markRun(runId, "failed", message));
      throw error;
    }
  }
}
