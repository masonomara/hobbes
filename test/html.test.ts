import { describe, expect, it } from "vitest";
import { html, page, redirect } from "../src/html";

describe("html", () => {
  it("escapes values", () => {
    expect(html`<p>${`<b>"x" & 'y'</b>`}</p>`.text).toBe("<p>&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;</p>");
  });

  it("doesn't escape nested html, and escapes inside it", () => {
    const inner = html`<i>${"<"}</i>`;
    expect(html`<p>${inner}</p>`.text).toBe("<p><i>&lt;</i></p>");
    expect(html`<ul>${[1, 2].map((n) => html`<li>${n}</li>`)}</ul>`.text).toBe("<ul><li>1</li><li>2</li></ul>");
  });

  it("wraps a page with the Content Security Policy", async () => {
    const res = page(html`<main>hi</main>`, 400);
    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(await res.text()).toContain("<body><main>hi</main></body>");
  });

  it("redirects with cookies", () => {
    const res = redirect("/x", "a=1", "b=2");
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/x");
    expect(res.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });
});
