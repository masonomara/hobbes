import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "../src/email";

afterEach(() => vi.restoreAllMocks());

describe("sendEmail", () => {
  it("sends clean text from EMAIL_FROM", async () => {
    const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });
    await sendEmail(env, "a@b.co", "Hello", "Your code is 123456.");
    expect(send).toHaveBeenCalledWith({
      to: "a@b.co",
      from: { email: env.EMAIL_FROM, name: "Hobbes" },
      subject: "Hello",
      text: "Your code is 123456.",
    });
  });

  it.each([
    ["Your site is compliant", "Hello"],
    ["Hello", "guaranteed results"],
  ])("throws and sends nothing for a banned word (%s / %s)", async (subject, text) => {
    const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });
    await expect(sendEmail(env, "a@b.co", subject, text)).rejects.toThrow(/banned words/);
    expect(send).not.toHaveBeenCalled();
  });
});
