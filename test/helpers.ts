import { introspectWorkflow } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { vi } from "vitest";
import { type Failure, Measurer } from "../src/measurer";
import { hashToken, newToken, type Role } from "../src/auth";
import type { Run } from "../src/site-agent";

const now = () => new Date().toISOString();

export async function seedUser(email: string, opts: { expiresAt?: number } = {}) {
  const userId = crypto.randomUUID();
  const token = newToken();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)").bind(userId, email, now()),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(
      await hashToken(token),
      userId,
      opts.expiresAt ?? Date.now() + 3_600_000,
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

export async function ownerOfNewSite() {
  const siteId = await seedSite();
  const user = await seedUser(`${siteId}@example.com`);
  await addMember(siteId, user.userId, "owner");
  return { siteId, cookie: user.cookie };
}

/** A run as the agent's state holds it: running, with nothing landed yet. */
export const liveRun = (change: Partial<Run> = {}): Run => ({
  id: "r", status: "running", startedAt: "t", finishedAt: null, error: null,
  landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: [], ...change,
});

/** Adds a run to an agent's table directly, without a Workflow that could change it. */
export function insertRun(
  ctx: DurableObjectState,
  { id, status, startedAt = "t", finishedAt = null, error = null }: Pick<Run, "id" | "status"> & Partial<Run>,
) {
  ctx.storage.sql.exec(
    `INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at, finished_at, error)
     VALUES (?, 'manual', ?, 'p/', ?, ?, ?)`,
    id, status, startedAt, finishedAt, error,
  );
}

export const get = (path: string, cookie?: string) =>
  exports.default.fetch(
    new Request(`http://example.com${path}`, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} }),
  );

export const startRun = (siteId: string, cookie: string) =>
  exports.default.fetch(
    new Request(`http://example.com/api/sites/${siteId}/analyses`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: env.APP_ORIGIN },
    }),
  );

export const connect = (siteId: string, cookie: string) =>
  exports.default.fetch(
    new Request(`http://example.com/agents/site-agent/${siteId}`, {
      headers: { Upgrade: "websocket", Cookie: cookie, Origin: env.APP_ORIGIN },
    }),
  );

// An open socket. Its code stays 0 until the server closes it.
export async function openSocket(siteId: string, cookie: string) {
  const ws = (await connect(siteId, cookie)).webSocket!;
  const socket = { code: 0 };
  ws.addEventListener("close", (e) => {
    socket.code = e.code;
  });
  ws.accept();
  return socket;
}

/** The name=value pair of one cookie a response sets. */
export const cookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!.split(";")[0]!;

export const mockEmail = () => vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });

export const lastCode = (email: ReturnType<typeof mockEmail>) =>
  /^(\d{6}) is your Hobbes code/.exec(email.mock.calls.at(-1)![0].subject)![1]!;

const medians = (device: string) => ({
  [`/ — ${device}`]: { perf: { median: 40 }, a11y: { median: 90 }, bp: { median: 80 }, seo: { median: 100 } },
});

// Stands in for every container, so a run finishes without Docker. The score step still runs.
export async function mockMeasure() {
  const introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
  await introspector.modifyAll(async (m) => {
    await m.mockStepResult({ name: "resolve" }, "https://example.com/");
    await m.mockStepResult({ name: "measure mobile" }, medians("mobile"));
    await m.mockStepResult({ name: "measure desktop" }, medians("desktop"));
    await m.mockStepResult({ name: "measure site" }, {});
    await m.mockStepResult({ name: "findings" }, {});
  });
  return introspector;
}

/** Every scan ends at its first job with this failure, without a container. */
export const failMeasure = (failure: Failure) => vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue(failure);
