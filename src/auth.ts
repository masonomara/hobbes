export type Role = "owner" | "member" | "operator";
export type Member = { userId: string; role: Role; expiresAt: string };

const COOKIE = "__Host-session";

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

// One query decides access. A signed-in user who isn't a member gets 404, so a site's existence never leaks.
export async function requireMember(request: Request, env: Env, siteId: string): Promise<Member | Response> {
  const token = readCookie(request, COOKIE);
  if (!token) return new Response("Unauthorized", { status: 401 });
  const row = await env.DB.prepare(
    `SELECT s.user_id AS userId, m.role AS role, s.expires_at AS expiresAt
       FROM sessions s
       LEFT JOIN memberships m ON m.user_id = s.user_id AND m.site_id = ?2
      WHERE s.id = ?1 AND s.expires_at > ?3`,
  )
    .bind(await hashToken(token), siteId, new Date().toISOString())
    .first<{ userId: string; role: Role | null; expiresAt: string }>();
  if (!row) return new Response("Unauthorized", { status: 401 });
  if (!row.role) return new Response("Not found", { status: 404 });
  return { userId: row.userId, role: row.role, expiresAt: row.expiresAt };
}

// Cookies ride along on cross-site POSTs and WebSocket upgrades; Origin is how we refuse them.
// A plain GET or HEAD changes nothing, and same-origin ones carry no Origin header.
export function checkOrigin(request: Request, env: Env): Response | null {
  const readOnly = (request.method === "GET" || request.method === "HEAD") && request.headers.get("Upgrade")?.toLowerCase() !== "websocket";
  if (readOnly) return null;
  return request.headers.get("Origin") === env.APP_ORIGIN ? null : new Response("Forbidden", { status: 403 });
}
