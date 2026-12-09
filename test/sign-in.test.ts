import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "../src/auth";
import { codeScreen, sendCode, verifyCode } from "../src/sign-in";

let ipCount = 0;
const form = (path: string, data: Record<string, string>, headers: Record<string, string> = {}) =>
  new Request(`http://example.com${path}`, {
    method: "POST",
    body: new URLSearchParams(data),
    headers: { "CF-Connecting-IP": `10.0.0.${++ipCount}`, ...headers },
  });

const cookieOf = (res: Response, name: string) => /* name=value */ res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!.split(";")[0]!;

// Sends a code and returns the code, and the cookie that goes with it.
async function signIn(email: string) {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });
  const res = await sendCode(form("/sign-in", { email }), env);
  expect(res.status).toBe(303);
  const code = /^(\d{6}) is your Hobbes code/.exec(send.mock.calls.at(-1)![0].subject)![1]!;
  return { code, cookie: cookieOf(res, "__Host-sign-in") };
}

const verify = (code: string, cookie: string) => verifyCode(form("/sign-in/code", { code }, { Cookie: cookie }), env);
const userCount = async (email: string) =>
  (await env.DB.prepare("SELECT count(*) AS n FROM users WHERE email = ?").bind(email).first<{ n: number }>())!.n;

afterEach(() => vi.restoreAllMocks());

describe("codes", () => {
  it("creates one user, and the same email in other capitals finds them", async () => {
    const a = await signIn("Casey@Example.com");
    const first = await verify(a.code, a.cookie);
    expect(first.status).toBe(303);
    expect(first.headers.getSetCookie().some((c) => c.startsWith("__Host-session="))).toBe(true);
    const b = await signIn("CASEY@example.com");
    await verify(b.code, b.cookie);
    expect(await userCount("casey@example.com")).toBe(1);
  });

  it("makes one session from two parallel correct submits", async () => {
    const { code, cookie } = await signIn("parallel@example.com");
    const results = await Promise.all([verify(code, cookie), verify(code, cookie)]);
    const sessions = results.filter((r) => r.headers.getSetCookie().some((c) => c.startsWith("__Host-session=")));
    expect(sessions).toHaveLength(1);
    const { n } = (await env.DB.prepare(
      "SELECT count(*) AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ?",
    )
      .bind("parallel@example.com")
      .first<{ n: number }>())!;
    expect(n).toBe(1);
  });

  it("checks 5 of 8 parallel wrong guesses, then the right code fails", async () => {
    const { code, cookie } = await signIn("guess@example.com");
    const wrong = code === "000000" ? "111111" : "000000";
    const results = await Promise.all(Array.from({ length: 8 }, () => verify(wrong, cookie)));
    const checked = await Promise.all(results.map(async (r) => (await r.text()).includes("That code isn&#39;t right.")));
    expect(checked.filter(Boolean)).toHaveLength(5);
    const res = await verify(code, cookie);
    expect(res.status).toBe(400);
    expect(res.headers.getSetCookie().some((c) => c.startsWith("__Host-session="))).toBe(false);
  });

  it("fails from another browser", async () => {
    const { code } = await signIn("other@example.com");
    const res = await verify(code, "__Host-sign-in=" + "a".repeat(64));
    expect(res.status).toBe(400);
    expect(await userCount("other@example.com")).toBe(0);
  });

  it("fails after 10 minutes", async () => {
    const { code, cookie } = await signIn("late@example.com");
    const token = cookie.split("=")[1]!;
    await env.DB.prepare("UPDATE sign_in_codes SET created_at = ? WHERE id = ?")
      .bind(Date.now() - 11 * 60_000, await hashToken(token))
      .run();
    const res = await verify(code, cookie);
    expect(res.status).toBe(400);
    expect(await userCount("late@example.com")).toBe(0);
  });

  it("shows the code screen only to the browser that asked", async () => {
    const { cookie } = await signIn("screen@example.com");
    const ok = await codeScreen(new Request("http://example.com/sign-in/code", { headers: { Cookie: cookie } }), env);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("screen@example.com");
    const no = await codeScreen(new Request("http://example.com/sign-in/code"), env);
    expect(no.status).toBe(303);
  });

  it("refuses the 11th code in a day", async () => {
    for (let i = 0; i < 10; i++) await signIn("many@example.com");
    const res = await sendCode(form("/sign-in", { email: "many@example.com" }), env);
    expect(res.status).toBe(429);
  });

  it("refuses the 11th request in a minute from one IP", async () => {
    vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await sendCode(form("/sign-in", { email: `ip${i}@example.com` }, { "CF-Connecting-IP": "203.0.113.9" }), env);
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 303)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("leaves no row when the send fails", async () => {
    vi.spyOn(env.EMAIL, "send").mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await sendCode(form("/sign-in", { email: "fail@example.com" }), env);
    expect(res.status).toBe(502);
    const row = await env.DB.prepare("SELECT count(*) AS n FROM sign_in_codes WHERE email = ?").bind("fail@example.com").first<{ n: number }>();
    expect(row!.n).toBe(0);
  });
});
