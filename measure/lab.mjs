import lighthouse, { desktopConfig } from "lighthouse";
import puppeteer from "puppeteer-core";
import { AxePuppeteer } from "@axe-core/puppeteer";
import { screenEmulationMetrics, userAgents } from "lighthouse/core/config/constants.js";

const [mode, url, device] = process.argv.slice(2);
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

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
  page.on("response", (r) => {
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
  out._page.title = await page.title();
  out._page.html = (await page.content()).slice(0, 200_000);
  process.stdout.write(JSON.stringify(out));
} finally {
  await browser.close();
}
