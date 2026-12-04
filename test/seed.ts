import { env } from "cloudflare:workers";
import { hashToken, type Role } from "../src/auth";

const now = () => new Date().toISOString();

export async function seedUser(email: string, opts: { expiresAt?: string } = {}) {
  const userId = crypto.randomUUID();
  const token = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)").bind(userId, email, now()),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(
      await hashToken(token),
      userId,
      opts.expiresAt ?? new Date(Date.now() + 3_600_000).toISOString(),
      now(),
    ),
  ]);
  return { userId, token, cookie: `__Host-session=${token}` };
}

export async function seedSite(url = "https://example.com") {
  const siteId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO sites (id, url, created_at) VALUES (?, ?, ?)").bind(siteId, url, now()).run();
  return siteId;
}

export async function addMember(siteId: string, userId: string, role: Role) {
  await env.DB.prepare("INSERT INTO memberships (site_id, user_id, role, created_at) VALUES (?, ?, ?, ?)")
    .bind(siteId, userId, role, now())
    .run();
}
