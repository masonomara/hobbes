import { describe, expect, it } from "vitest";
import { landing } from "../src/landing";

describe("landing", () => {
  it("offers sign-in from two buttons and a dialog, and says the first scan is free", async () => {
    const res = landing();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.match(/<button type="button"[^>]*popovertarget="sign-in"/g)).toHaveLength(2);
    expect(text).toContain('<dialog popover id="sign-in"');
    expect(text).toContain('<form method="post" action="/sign-in">');
    expect(text).toContain('href="/sign-in/github"');
    expect(text).toContain("Your first scan is free.");
  });
});
