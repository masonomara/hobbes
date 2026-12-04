import { checkOrigin, requireMember } from "./auth";

const sitePattern = new URLPattern({ pathname: "/api/sites/:siteId" });

export default {
  async fetch(request, env) {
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
      return Response.json({ ...row, role: member.role });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
