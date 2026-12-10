import { getAgentByName, routeAgentRequest } from "agents";
import { checkOrigin, currentUser, requireMember, signOut } from "./auth";
import { gitHubCallback, toGitHub } from "./github";
import { redirect } from "./html";
import { landing } from "./landing";
import { codeScreen, sendCode, signInScreen, verifyCode } from "./sign-in";
import { addSite, removeSite, scanAgain, siteScreen, sitesScreen } from "./sites";
import { SESSION_EXPIRES_HEADER, SESSION_ID_HEADER } from "./site-agent";

export { AnalysisWorkflow } from "./analysis-workflow";
export { DenyPrivate, Measurer } from "./measurer";
export { SiteAgent } from "./site-agent";

const sitePattern = new URLPattern({ pathname: "/api/sites/:siteId" });
const screenPattern = new URLPattern({ pathname: "/sites/:siteId" });
const analysesPattern = new URLPattern({ pathname: "/api/sites/:siteId/analyses" });
const agentPattern = new URLPattern({ pathname: "/agents/site-agent/:siteId" });

// /agents/site-agent/<siteId> is the only agent route, and only members reach it.
async function guardAgent(request: Request, env: Env, siteId: string): Promise<Response | Request> {
  const denied = checkOrigin(request, env);
  if (denied) return denied;
  const member = await requireMember(request, env, siteId);
  if (member instanceof Response) return member;
  // Overwritten on every request, so a client can't choose its own session or expiry.
  const forwarded = new Request(request);
  forwarded.headers.set(SESSION_ID_HEADER, member.sessionId);
  forwarded.headers.set(SESSION_EXPIRES_HEADER, String(member.expiresAt));
  return forwarded;
}

async function route(request: Request, env: Env): Promise<Response> {
  // Each request with a cookie costs a D1 read, so every client IP gets a budget before any lookup.
  const { success } = await env.RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
  if (!success) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });

  const agentRoute = agentPattern.exec(request.url);
  if (agentRoute) {
    const siteId = agentRoute.pathname.groups.siteId!;
    const guard = (req: Request) => guardAgent(req, env, siteId);
    const routed = await routeAgentRequest(request, env, { onBeforeConnect: guard, onBeforeRequest: guard });
    return routed ?? new Response("Not found", { status: 404 });
  }

  const denied = checkOrigin(request, env);
  if (denied) return denied;

  const { pathname } = new URL(request.url);
  // Every screen's form posts this type, and formData() throws on a body it can't read.
  const type = request.headers.get("Content-Type")?.split(";")[0]!.trim().toLowerCase();
  if (request.method === "POST" && !pathname.startsWith("/api/") && type !== "application/x-www-form-urlencoded") {
    return new Response("Bad request", { status: 400 });
  }

  switch (`${request.method} ${pathname}`) {
    case "HEAD /":
    case "GET /": {
      const user = await currentUser(request, env);
      return user ? sitesScreen(env, user) : landing();
    }
    case "HEAD /sign-in":
    case "GET /sign-in":
      return signInScreen();
    case "POST /sign-in":
      return sendCode(request, env);
    case "GET /sign-in/code":
      return codeScreen(request, env);
    case "POST /sign-in/code":
      return verifyCode(request, env);
    case "GET /sign-in/github":
      return toGitHub(env);
    case "GET /sign-in/github/callback":
      return gitHubCallback(request, env);
    case "POST /sign-out":
      return signOut(request, env);
    case "POST /sites": {
      const user = await currentUser(request, env);
      return user ? addSite(request, env, user) : redirect("/sign-in");
    }
    case "POST /sites/scan":
      return scanAgain(request, env);
    case "POST /sites/remove": {
      const user = await currentUser(request, env);
      return user ? removeSite(request, env, user) : redirect("/sign-in");
    }
  }

  const screen = screenPattern.exec(request.url);
  if (screen && (request.method === "GET" || request.method === "HEAD")) {
    const siteId = screen.pathname.groups.siteId!;
    const member = await requireMember(request, env, siteId);
    // Signed out, or not a member: the home page says which.
    return member instanceof Response ? redirect("/") : siteScreen(env, siteId);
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
    const result = await agent.startAnalysis("manual");
    if ("retryAfterSeconds" in result) {
      return new Response("Too many analyses", { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } });
    }
    return Response.json({ runId: result.runId }, { status: result.started ? 202 : 409 });
  }

  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env) {
    const response = await route(request, env);
    // An accepted WebSocket upgrade can't be rebuilt, and its body is the socket, not cacheable data.
    if (response.webSocket) return response;
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
