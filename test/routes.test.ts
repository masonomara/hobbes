import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockMeasure } from "./helpers";

let ipCount = 0;
const send = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  exports.default.fetch(
    new Request(`http://example.com${path}`, {
      redirect: "manual",
      ...init,
      headers: { "CF-Connecting-IP": `10.1.0.${++ipCount}`, ...init.headers },
    }),
  );
const post = (path: string, data: Record<string, string>, headers: Record<string, string> = {}) =>
  send(path, { method: "POST", body: new URLSearchParams(data), headers: { Origin: env.APP_ORIGIN, ...headers } });
const cookieOf = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!.split(";")[0]!;

afterEach(() => vi.restoreAllMocks());

describe("routes", () => {
  it("goes from email to a listed site", async () => {
    await mockMeasure();
    const mail = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });

    const landing = await send("/");
    expect(await landing.text()).toContain("Your first scan is free.");
    expect((await send("/sign-in")).status).toBe(200);

    const sent = await post("/sign-in", { email: "route@example.com" });
    expect(sent.status).toBe(303);
    expect(sent.headers.get("Location")).toBe("/sign-in/code");
    const codeCookie = cookieOf(sent, "__Host-sign-in");
    const code = /^(\d{6}) is your Hobbes code/.exec(mail.mock.calls.at(-1)![0].subject)![1]!;

    expect((await send("/sign-in/code", { headers: { Cookie: codeCookie } })).status).toBe(200);
    const verified = await post("/sign-in/code", { code }, { Cookie: codeCookie });
    expect(verified.status).toBe(303);
    const session = cookieOf(verified, "__Host-session");

    const added = await post("/sites", { url: "route-shop.com" }, { Cookie: session });
    expect(added.status).toBe(303);
    const list = await send("/", { headers: { Cookie: session } });
    expect(await list.text()).toContain("route-shop.com");

    const out = await post("/sign-out", {}, { Cookie: session });
    expect(out.status).toBe(303);
    expect(await (await send("/", { headers: { Cookie: session } })).text()).toContain("Your first scan is free.");
  });

  it("sends POST /sites signed out to /sign-in", async () => {
    const res = await post("/sites", { url: "shop.com" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/sign-in");
  });

  it("refuses a form post with a foreign Origin", async () => {
    const res = await post("/sign-in", { email: "a@example.com" }, { Origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it.each(["/sign-in", "/sign-in/code", "/sites", "/sites/remove"])("answers a POST %s that isn't a form with 400", async (path) => {
    const headers = { Origin: env.APP_ORIGIN };
    expect((await send(path, { method: "POST", body: "{}", headers: { ...headers, "Content-Type": "application/json" } })).status).toBe(400);
    expect((await send(path, { method: "POST", body: "x", headers: { ...headers, "Content-Type": "multipart/form-data" } })).status).toBe(400);
  });

  it.each(["/", "/sign-in"])("answers HEAD %s with 200 and no body", async (path) => {
    const res = await send(path, { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });
});
