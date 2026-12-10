import { BlockList, isIPv6 } from "node:net";
import lighthouse, { desktopConfig } from "lighthouse";
import puppeteer from "puppeteer-core";
import { AxePuppeteer } from "@axe-core/puppeteer";
import { screenEmulationMetrics, userAgents } from "lighthouse/core/config/constants.js";

const [mode, url, device] = process.argv.slice(2);
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

// address.py checks where the URL leads before the scan. DNS can change after that, and a page can
// send Chrome elsewhere, so the address each response came from is checked too.
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]]) PRIVATE.addSubnet(net, bits);
for (const [net, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]]) PRIVATE.addSubnet(net, bits, "ipv6");
const isPrivate = (ip) => !process.env.HOBBES_ALLOW_PRIVATE && PRIVATE.check(ip, isIPv6(ip) ? "ipv6" : "ipv4");

// Lighthouse's Puppeteer recipe: no --enable-automation and no default viewport.
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  defaultViewport: null,
  ignoreDefaultArgs: ["--enable-automation"],
  // Root-free container, no user namespaces for Chrome's sandbox. The container is the isolation boundary.
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await browser.newPage();
  // The main document's status. Lighthouse reports none when the document errored (a 403).
  let status = null;
  let privateUrl = null;
  page.on("response", (r) => {
    const ip = r.remoteAddress().ip?.replace(/^\[|\]$/g, "");
    if (ip && isPrivate(ip)) privateUrl ??= r.url();
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
  });
  const config = device === "desktop" ? desktopConfig : undefined;
  let out;
  if (mode === "lighthouse") {
    const { lhr } = await lighthouse(url, { output: "json", logLevel: "error", onlyCategories: CATEGORIES }, config, page);
    out = { lighthouseResult: lhr, _page: { status } };
  } else {
    // Lighthouse's own emulation for this device, so axe sees the layout Lighthouse scored.
    // lighthouse() resets it when it returns, so it's set here instead.
    const screen = screenEmulationMetrics[device];
    await page.setUserAgent({ userAgent: userAgents[device] });
    await page.setViewport({ width: screen.width, height: screen.height, deviceScaleFactor: screen.deviceScaleFactor, isMobile: screen.mobile, hasTouch: screen.mobile });
    await page.goto(url, { waitUntil: "load", timeout: 45_000 });
    out = { axe: await new AxePuppeteer(page).analyze(), _page: { status } };
  }
  out._page.private = privateUrl;
  out._page.title = await page.title();
  out._page.html = (await page.content()).slice(0, 200_000);
  process.stdout.write(JSON.stringify(out));
} finally {
  await browser.close();
}
