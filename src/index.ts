import { getAgentByName, routeAgentRequest } from "agents";
import { checkOrigin, requireMember } from "./auth";

export { AnalysisWorkflow } from "./analysis-workflow";
export { SiteAgent } from "./site-agent";

const sitePattern = new URLPattern({ pathname: "/api/sites/:siteId" });
const analysesPattern = new URLPattern({ pathname: "/api/sites/:siteId/analyses" });
const agentPattern = new URLPattern({ pathname: "/agents/site-agent/:siteId" });

// /agents/site-agent/<siteId> is the only agent route, and only members reach it.
async function guardAgent(request: Request, env: Env, siteId: string): Promise<Response | void> {
  const denied = checkOrigin(request, env);
  if (denied) return denied;
  const member = await requireMember(request, env, siteId);
  if (member instanceof Response) return member;
}

export default {
  async fetch(request, env) {
    const agentRoute = agentPattern.exec(request.url);
    if (agentRoute) {
      const siteId = agentRoute.pathname.groups.siteId!;
      const routed = await routeAgentRequest(request, env, {
        onBeforeConnect: (req) => guardAgent(req, env, siteId),
        onBeforeRequest: (req) => guardAgent(req, env, siteId),
      });
      return routed ?? new Response("Not found", { status: 404 });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      const denied = checkOrigin(request, env);
      if (denied) return denied;
    }

    const site = sitePattern.exec(request.url);
    if (site && request.method === "GET") {
      const siteId = site.pathname.groups.siteId!;
      const member = await requireMember(request, env, siteId);
      if (member instanceof Response) return member;
      const row = await env.DB.prepare("SELECT id, url, latest_run_at AS latestRunAt FROM sites WHERE id = ?")
        .bind(siteId)
        .first();
      const agent = await getAgentByName(env.SITE_AGENT, siteId);
      return Response.json({ ...row, role: member.role, run: await agent.currentRun() });
    }

    const analyses = analysesPattern.exec(request.url);
    if (analyses && request.method === "POST") {
      const siteId = analyses.pathname.groups.siteId!;
      const member = await requireMember(request, env, siteId);
      if (member instanceof Response) return member;
      const agent = await getAgentByName(env.SITE_AGENT, siteId);
      const { runId, started } = await agent.startAnalysis("manual");
      return Response.json({ runId }, { status: started ? 202 : 409 });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
