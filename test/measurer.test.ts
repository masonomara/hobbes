import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { events, type Measurer, measurer, runPrefix, type Scan } from "../src/measurer";
import { SiteAgent } from "../src/site-agent";
import { ownerOfNewSite } from "./helpers";

const line = (event: object) => `${JSON.stringify(event)}\n`;

// A container that answers /health and one job. Records what happened to it.
function fakeContainer(reply: () => Response) {
  const log: string[] = [];
  const container = {
    running: false,
    images: { measure: "img" },
    interceptOutboundHttp: async (range: string) => {
      await scheduler.wait(5);
      log.push(`deny ${range}`);
    },
    start: (options: { enableInternet: boolean; env?: object }) => {
      container.running = true;
      log.push(`start ${JSON.stringify(options)}`);
    },
    destroy: async () => {
      container.running = false;
      log.push("destroy");
    },
    getTcpPort: () => ({ fetch: async (url: string) => (url.endsWith("/health") ? new Response() : reply()) }),
  };
  return { container, log };
}

async function scanOf(reply: () => Response, use: (m: Measurer, scan: Scan) => Promise<unknown>) {
  const { siteId } = await ownerOfNewSite();
  const scan = { siteId, runId: crypto.randomUUID(), url: "https://example.com/" };
  const { container, log } = fakeContainer(reply);
  const result = await runInDurableObject(measurer(env, scan.runId, "mobile"), async (m: Measurer, ctx) => {
    Object.defineProperty(ctx, "container", { value: container, configurable: true });
    return use(m, scan).catch((e: Error) => e.message);
  });
  return { scan, result, log };
}

describe("events", () => {
  it("joins a file split across chunks and splits events that share one", async () => {
    const big = "é".repeat(3_000_000);
    const bytes = new TextEncoder().encode(line({ file: "a", text: big }) + line({ file: "b", text: "2" }) + line({ done: { versions: {} } }));
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (at >= bytes.length) return c.close();
        c.enqueue(bytes.slice(at, (at += 65_537)));
      },
    });
    const seen = [];
    for await (const e of events(body)) seen.push("file" in e ? [e.file, e.text.length] : "done");
    expect(seen).toEqual([["a", 3_000_000], ["b", 1], "done"]);
  });
});

describe("a lab job", () => {
  const ranges = { "/ — mobile": { perf: { median: 90 } } };
  it("stores each file, returns the ranges, and destroys the container", async () => {
    const body = line({ file: "x-mobile-r0.psi.json", text: "{}" }) + line({ file: "ranges-mobile.json", text: JSON.stringify(ranges) }) + line({ done: { versions: { chrome: "1" } } });
    const { scan, result, log } = await scanOf(() => new Response(body), (m, s) => m.lab(s, "mobile"));
    expect(result).toEqual({ ranges });
    const dir = runPrefix(scan.siteId, scan.runId);
    const keys = (await env.FILES.list({ prefix: dir })).objects.map((o) => o.key.slice(dir.length));
    expect(keys.sort()).toEqual(["raw/ranges-mobile.json", "raw/x-mobile-r0.psi.json", "versions.json"]);
    expect(log.at(-1)).toBe("destroy");
    expect(log).toContain("deny 169.254.0.0/16");
    expect(log.find((l) => l.startsWith("start"))).not.toContain('"env"');
  });

  it("returns a challenge as a failure, and destroys the container", async () => {
    const { result, log } = await scanOf(() => new Response(line({ error: "challenge", message: "m" })), (m, s) => m.lab(s, "mobile"));
    expect(result).toEqual({ error: "challenge", message: "m" });
    expect(log.at(-1)).toBe("destroy");
  });

  it("throws when the stream ends early, so the step is retried", async () => {
    const { result } = await scanOf(() => new Response(line({ file: "a.seo.json", text: "{}" })), (m, s) => m.lab(s, "mobile"));
    expect(result).toBe("The container stopped during /lab");
  });

  it("never starts a container when stopped first", async () => {
    const { result, log } = await scanOf(() => new Response(), async (m, s) => {
      const job = m.lab(s, "mobile").catch((e: Error) => e.message);
      await vi.waitFor(() => expect(m["job"]).toBeDefined(), { interval: 0 });
      await m.stop();
      return job;
    });
    expect(result).toBe("Stopped before the container started");
    expect(log.some((l) => l.startsWith("start"))).toBe(false);
  });

  it.each([
    ["lab", (m: Measurer, s: Scan) => m.lab(s, "mobile")],
    ["findings", (m: Measurer, s: Scan) => m.findings(s)],
  ] as const)("never starts a container when %s is stopped as it begins", async (_name, start) => {
    const { result, log } = await scanOf(() => new Response("{}"), async (m, s) => {
      const job = start(m, s).catch((e: Error) => e.message);
      await m.stop();
      return job;
    });
    expect(result).toBe("Stopped before the container started");
    expect(log.some((l) => l.startsWith("start"))).toBe(false);
  });
});

describe("a findings job", () => {
  it("is still running for stop() until the agent has recorded the catalog", async () => {
    let recorded = false;
    const record = vi.spyOn(SiteAgent.prototype, "recordFindings").mockImplementation(async () => {
      await scheduler.wait(50);
      recorded = true;
    });
    const { result } = await scanOf(() => Response.json({ systems: [], findings: [], markdown: "" }), async (m, s) => {
      const job = m.findings(s);
      await vi.waitFor(() => expect(record).toHaveBeenCalled(), { interval: 1 });
      await m.stop();
      const before = recorded;
      await job;
      return before;
    });
    record.mockRestore();
    expect(result).toBe(true);
  });
});
