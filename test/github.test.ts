import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gitHubCallback, toGitHub } from "../src/github";

type Account = { id: number; emails: { email: string; primary: boolean; verified: boolean }[]; denyCode?: boolean };

function mockGitHub(account: Account) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/login/oauth/access_token"))
      return Response.json(account.denyCode ? { error: "bad_verification_code" } : { access_token: "gho_x" });
    if (url.endsWith("/user")) return Response.json({ id: account.id });
    if (url.endsWith("/user/emails")) return Response.json(account.emails);
    throw new Error(`unexpected fetch ${url}`);
  });
}

// Starts the flow and returns the state and the cookie that belong to it.
async function start() {
  const res = await toGitHub(env);
  const location = new URL(res.headers.get("Location")!);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("__Host-github="))!.split(";")[0]!;
  return { res, location, state: location.searchParams.get("state")!, cookie };
}

const callback = (state: string, cookie: string, code = "abc") =>
  gitHubCallback(new Request(`http://example.com/sign-in/github/callback?code=${code}&state=${state}`, { headers: { Cookie: cookie } }), env);

const hasSession = (res: Response) => res.headers.getSetCookie().some((c) => c.startsWith("__Host-session=") && !c.includes("Max-Age=0"));
const userIds = async (email: string) =>
  (await env.DB.prepare("SELECT id, github_user_id FROM users WHERE email = ?").bind(email).all<{ id: string; github_user_id: number | null }>()).results;

afterEach(() => vi.restoreAllMocks());

describe("GitHub sign-in", () => {
  it("sends the browser to GitHub with PKCE and a state", async () => {
    const { res, location, state } = await start();
    expect(res.status).toBe(303);
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("code_challenge")).toBe(state);
  });

  it("creates a user from a verified primary email", async () => {
    const fetchSpy = mockGitHub({ id: 1001, emails: [{ email: "New@Example.com", primary: true, verified: true }] });
    const { state, cookie } = await start();
    const res = await callback(state, cookie);
    expect(res.status).toBe(303);
    expect(hasSession(res)).toBe(true);
    expect(await userIds("new@example.com")).toMatchObject([{ github_user_id: 1001 }]);
    expect(fetchSpy).toHaveBeenCalled();
  });

  it("links to an existing email account", async () => {
    await env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES ('u-link', 'link@example.com', ?)").bind(new Date().toISOString()).run();
    mockGitHub({ id: 1002, emails: [{ email: "link@example.com", primary: true, verified: true }] });
    const { state, cookie } = await start();
    expect(hasSession(await callback(state, cookie))).toBe(true);
    expect(await userIds("link@example.com")).toEqual([{ id: "u-link", github_user_id: 1002 }]);
  });

  it("finds the user by GitHub ID after their GitHub email changes", async () => {
    await env.DB.prepare("INSERT INTO users (id, email, github_user_id, created_at) VALUES ('u-id', 'old@example.com', 1003, ?)").bind(new Date().toISOString()).run();
    mockGitHub({ id: 1003, emails: [{ email: "changed@example.com", primary: true, verified: true }] });
    const { state, cookie } = await start();
    expect(hasSession(await callback(state, cookie))).toBe(true);
    expect(await userIds("changed@example.com")).toEqual([]);
  });

  it("refuses an unverified email", async () => {
    mockGitHub({ id: 1004, emails: [{ email: "unv@example.com", primary: true, verified: false }] });
    const { state, cookie } = await start();
    const res = await callback(state, cookie);
    expect(res.status).toBe(400);
    expect(hasSession(res)).toBe(false);
    expect(await userIds("unv@example.com")).toEqual([]);
  });

  it("refuses a wrong state before calling GitHub", async () => {
    const fetchSpy = mockGitHub({ id: 1005, emails: [] });
    const { cookie } = await start();
    const res = await callback("wrong", cookie);
    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a code GitHub rejects", async () => {
    mockGitHub({ id: 1006, emails: [], denyCode: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { state, cookie } = await start();
    const res = await callback(state, cookie);
    expect(res.status).toBe(400);
    expect(hasSession(res)).toBe(false);
  });
});
