import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { getAgentByName } from "agents";
import type { Catalog } from "./site-agent";

export type Device = "mobile" | "desktop";
/** One container each, so no job slows another down. */
export const JOBS = ["resolve", "mobile", "desktop", "site", "findings"] as const;
export type Scan = { siteId: string; runId: string; url: string };
/** ranges-<device>.json: each page's median per metric. */
export type Ranges = Record<string, Record<string, { median: number }>>;
export type Failure = { error: "address" | "locked" | "challenge" | "failed" | "timeout"; message: string };
type Event = { file: string; text: string } | { early: { key: string; system: string }[] } | { done: { versions: unknown } } | Failure;

export const measurer = (env: Env, runId: string, job: (typeof JOBS)[number]) => env.MEASURER.getByName(`${runId}:${job}`);
export const runPrefix = (siteId: string, runId: string) => `sites/${siteId}/runs/${runId}/`;

// The crawl samples these instead of visiting every product.
const SAMPLE_PATH = "/products/";

// No page, redirect, or DNS change may lead Chrome to a private address.
const PRIVATE_RANGES = [
  "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7", "fe80::/10",
];
export class DenyPrivate extends WorkerEntrypoint<Env> {
  override fetch() {
    return new Response("Forbidden", { status: 403 });
  }
}

/** Splits a job's reply into its events. A file can be several megabytes on one line. */
export async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Event> {
  let parts: string[] = [];
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const lines = chunk.split("\n");
    const rest = lines.pop()!;
    for (const line of lines) {
      yield JSON.parse(parts.join("") + line) as Event;
      parts = [];
    }
    parts.push(rest);
  }
}

// Runs one job in its own container. Holds no secrets and passes none: the container loads strangers' pages.
export class Measurer extends DurableObject<Env> {
  private job: Promise<unknown> | undefined;
  private stops = 0;

  async resolve(url: string): Promise<{ url: string } | Failure> {
    return this.inContainer("basic", async (port) => (await post(port, "resolve", { pages: [{ url }] })).json());
  }

  async lab(scan: Scan, device: Device): Promise<{ ranges: Ranges } | Failure> {
    const agent = await getAgentByName(this.env.SITE_AGENT, scan.siteId);
    let ranges: Ranges = {};
    let runs = 0;
    const failure = await this.stream("standard-3", "lab", { device, pages: [{ url: scan.url }] }, scan, async (event) => {
      if ("early" in event) return agent.foundEarly(scan.runId, event.early);
      if (event.file === `ranges-${device}.json`) ranges = JSON.parse(event.text) as Ranges;
      if (/-r\d\.psi\.json$/.test(event.file)) await agent.landed(scan.runId, device, ++runs);
    });
    return failure ?? { ranges };
  }

  async site(scan: Scan): Promise<Failure | null> {
    const failure = await this.stream("standard-1", "site", { pages: [{ url: scan.url }], sample_path: SAMPLE_PATH }, scan);
    if (!failure) await (await getAgentByName(this.env.SITE_AGENT, scan.siteId)).landed(scan.runId, "site", 1);
    return failure;
  }

  async findings(scan: Scan): Promise<Failure | null> {
    const prefix = `${runPrefix(scan.siteId, scan.runId)}raw/`;
    const files: Record<string, string> = {};
    for (const { key } of (await this.env.FILES.list({ prefix })).objects) {
      const name = key.slice(prefix.length);
      // The median runs, axe, SEO, and the crawl. Not the single runs, the ranges, or the crawl's HTML report.
      if (name !== "crawl.json" && !/(\.(axe|seo)|-(mobile|desktop)\.psi)\.json$/.test(name)) continue;
      files[name] = await (await this.env.FILES.get(key))!.text();
    }
    const reply = await this.inContainer("standard-1", async (port) =>
      (await post(port, "findings", { pages: [{ url: scan.url }], files })).json<Catalog | Failure>(),
    );
    if ("error" in reply) return reply;
    await (await getAgentByName(this.env.SITE_AGENT, scan.siteId)).recordFindings(scan.runId, reply);
    return null;
  }

  /** Ends the job, and waits until it can't write anything more. */
  async stop() {
    this.stops++;
    if (this.ctx.container?.running) await this.ctx.container.destroy();
    await this.job?.catch(() => {});
  }

  // Stores each file as it arrives. Null when the job finished.
  private async stream(
    instance: "standard-1" | "standard-3",
    path: "lab" | "site",
    body: object,
    scan: Scan,
    on?: (event: Extract<Event, { file: string } | { early: unknown }>) => Promise<void>,
  ): Promise<Failure | null> {
    const dir = runPrefix(scan.siteId, scan.runId);
    return this.inContainer(instance, async (port) => {
      for await (const event of events((await post(port, path, body)).body!)) {
        if ("error" in event) return event;
        if ("done" in event) {
          await this.env.FILES.put(`${dir}versions.json`, JSON.stringify(event.done.versions));
          return null;
        }
        if ("file" in event) await this.env.FILES.put(`${dir}raw/${event.file}`, event.text);
        await on?.(event);
      }
      throw new Error(`The container stopped during /${path}`);
    });
  }

  private async inContainer<T>(instance: "basic" | "standard-1" | "standard-3", use: (port: Fetcher) => Promise<T>): Promise<T> {
    const container = this.ctx.container!;
    // A retried step can find its last attempt still running.
    await this.stop();
    const { stops } = this;
    const run = async () => {
      for (const range of PRIVATE_RANGES) await container.interceptOutboundHttp(range, this.ctx.exports.DenyPrivate);
      if (this.stops !== stops) throw new Error("Stopped before the container started");
      container.start({ image: container.images.measure!, instance, enableInternet: true });
      try {
        const port = container.getTcpPort(8080);
        await ready(port);
        return await use(port);
      } finally {
        await container.destroy();
      }
    };
    const job = run();
    this.job = job;
    return job;
  }
}

async function ready(port: Fetcher) {
  for (let tries = 0; ; tries++) {
    try {
      if ((await port.fetch("http://measure/health")).ok) return;
    } catch (error) {
      if (tries >= 150) throw error;
    }
    await scheduler.wait(200);
  }
}

async function post(port: Fetcher, path: string, body: object): Promise<Response> {
  const res = await port.fetch(`http://measure/${path}`, { method: "POST", body: JSON.stringify(body) });
  // 422 carries a Failure. Anything else is a bug or a busy container.
  if (!res.ok && res.status !== 422) throw new Error(`/${path} answered ${res.status}: ${await res.text()}`);
  return res;
}
