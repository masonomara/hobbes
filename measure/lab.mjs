import lighthouse, { desktopConfig } from "lighthouse";
import puppeteer from "puppeteer-core";
import { AxePuppeteer } from "@axe-core/puppeteer";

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
  const config = device === "desktop" ? desktopConfig : undefined;
  let out;
  if (mode === "lighthouse") {
    const { lhr } = await lighthouse(url, { output: "json", logLevel: "error", onlyCategories: CATEGORIES }, config, page);
    const doc = lhr.audits["network-requests"]?.details?.items?.find((r) => r.url === lhr.mainDocumentUrl);
    out = { lighthouseResult: lhr, _page: { status: doc?.statusCode ?? null } };
  } else {
    // Lighthouse's own emulation for this device, so axe sees the layout Lighthouse scored.
    await lighthouse(url, { onlyAudits: ["viewport"], logLevel: "error" }, config, page);
    out = { axe: await new AxePuppeteer(page).analyze(), _page: { status: null } };
  }
  out._page.title = await page.title();
  out._page.html = (await page.content()).slice(0, 200_000);
  process.stdout.write(JSON.stringify(out));
} finally {
  await browser.close();
}
