import { getAgentByName } from "agents";
import { redirect } from "./html";

export type Role = "owner" | "member" | "operator";
export type Member = { userId: string; sessionId: string; role: Role; expiresAt: number };

const SESSION_COOKIE = "__Host-session";
const SESSION_MS = 30 * 86_400_000;

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 32 random bytes as 64 hex characters.
export function newToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Anything that isn't a newToken() is dropped here, before it costs a hash and a D1 read.
export function readToken(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, value] = part.trim().split("=");
    if (key === name) return /^[0-9a-f]{64}$/.test(value ?? "") ? value! : null;
  }
  return null;
}

// Lax, not Strict: GitHub's redirect back to Hobbes is a cross-site navigation and needs the cookies.
export function cookie(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export type User = { id: string; email: string };

export async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = readToken(request, SESSION_COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?",
  )
    .bind(await hashToken(token), Date.now())
    .first<User>();
}

/** Stores a new session and returns its Set-Cookie value. */
export async function startSession(env: Env, userId: string): Promise<string> {
  const token = newToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").bind(userId, now),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(
      await hashToken(token), userId, now + SESSION_MS, new Date(now).toISOString(),
    ),
  ]);
  return cookie(SESSION_COOKIE, token, SESSION_MS / 1000);
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const token = readToken(request, SESSION_COOKIE);
  if (token) {
    const sessionId = await hashToken(token);
    const [sites] = await env.DB.batch<{ siteId: string }>([
      env.DB.prepare(
        "SELECT m.site_id AS siteId FROM sessions s JOIN memberships m ON m.user_id = s.user_id WHERE s.id = ?",
      ).bind(sessionId),
      env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId),
    ]);
    // The session is already gone, so a site agent that fails must not keep the cookie from clearing.
    await Promise.all(
      sites!.results.map(async ({ siteId }) => {
        try {
          await (await getAgentByName(env.SITE_AGENT, siteId)).closeSession(sessionId);
        } catch (error) {
          console.error(`Sockets of a signed-out session may still be open on site ${siteId}:`, error);
        }
      }),
    );
  }
  return redirect("/", cookie(SESSION_COOKIE, "", 0));
}

// One query decides access. A signed-in user who isn't a member gets 404, so a site's existence never leaks.
export async function requireMember(request: Request, env: Env, siteId: string): Promise<Member | Response> {
  const token = readToken(request, SESSION_COOKIE);
  if (!token) return new Response("Unauthorized", { status: 401 });
  const sessionId = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT s.user_id AS userId, m.role AS role, s.expires_at AS expiresAt
       FROM sessions s
       LEFT JOIN memberships m ON m.user_id = s.user_id AND m.site_id = ?2
            AND NOT EXISTS (SELECT 1 FROM sites WHERE id = ?2 AND removed_at IS NOT NULL)
      WHERE s.id = ?1 AND s.expires_at > ?3`,
  )
    .bind(sessionId, siteId, Date.now())
    .first<{ userId: string; role: Role | null; expiresAt: number }>();
  if (!row) return new Response("Unauthorized", { status: 401 });
  if (!row.role) return new Response("Not found", { status: 404 });
  return { userId: row.userId, sessionId, role: row.role, expiresAt: row.expiresAt };
}

// Cookies ride along on cross-site POSTs and WebSocket upgrades; Origin is how we refuse them.
// A plain GET or HEAD changes nothing, and same-origin ones carry no Origin header.
export function checkOrigin(request: Request, env: Env): Response | null {
  const readOnly = (request.method === "GET" || request.method === "HEAD") && request.headers.get("Upgrade")?.toLowerCase() !== "websocket";
  if (readOnly) return null;
  return request.headers.get("Origin") === env.APP_ORIGIN ? null : new Response("Forbidden", { status: 403 });
}
