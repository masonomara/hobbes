import { getAgentByName } from "agents";
import { requireMember, type Role, type User } from "./auth";
import type { Ranges } from "./measurer";
import type { Run } from "./site-agent";
import { errorText, formField, type Html, html, page, redirect } from "./html";

/** `sites.latest_score_json`: each category's latest score, 0 to 100. */
export type LatestScore = { performance: number; accessibility: number; bestPractices: number; seo: number };

// Each category's share of the one score on the Sites screen, out of 100.
const WEIGHTS: LatestScore = { performance: 35, accessibility: 30, seo: 20, bestPractices: 15 };

/** Rounded down, so only a site with four perfect categories shows 100. */
export function blendedScore(score: LatestScore): number {
  const keys = Object.keys(WEIGHTS) as (keyof LatestScore)[];
  return Math.floor(keys.reduce((sum, key) => sum + WEIGHTS[key] * score[key], 0) / 100);
}

const METRICS: Record<keyof LatestScore, string> = { performance: "perf", accessibility: "a11y", bestPractices: "bp", seo: "seo" };

/** Each category's median, averaged across pages and devices, and rounded down. */
export function latestScore(ranges: Ranges[]): LatestScore {
  const rows = ranges.flatMap((r) => Object.values(r));
  const average = (metric: string) => {
    const medians = rows.map((row) => row[metric]?.median ?? NaN);
    const mean = medians.reduce((a, b) => a + b, 0) / medians.length;
    // Lighthouse leaves a category out when one of its audits breaks. A score of the rest would mislead.
    if (Number.isNaN(mean)) throw new Error(`A page has no ${metric} score`);
    return Math.floor(mean);
  };
  return Object.fromEntries(Object.entries(METRICS).map(([key, metric]) => [key, average(metric)])) as LatestScore;
}

// Provisional: both will vary by plan once billing exists.
const MAX_SITES = 10;
const ADDS_PER_DAY = 20;
const DAY_MS = 86_400_000;

const PRIVATE_SUFFIX = /\.(localhost|local|localdomain|internal|intranet|private|lan|home|corp|test|invalid|example|onion|arpa)$/;

/** The site's origin, or null if the text isn't a public website's address. */
export function siteOrigin(input: string): string | null {
  const text = input.trim();
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(withScheme)) return null;
  const url = new URL(withScheme);
  const host = url.hostname.replace(/\.+$/, "");
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null;
  // The parser turns every spelling of an IPv4 address (0x7f.1, 2130706433) into dotted form.
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (!host.includes(".") || PRIVATE_SUFFIX.test(host)) return null;
  return `${url.protocol}//${host}`;
}

const siteName = (url: string) => url.replace("https://", "");

type SiteRow = { id: string; url: string; role: Role; score: string | null; latestRunAt: string | null; removedAt: string | null };

function siteRow(site: SiteRow): Html {
  const name = siteName(site.url);
  // Adding a site starts its first scan, so a site with no finished run is still being scanned.
  const score =
    site.removedAt ? "Removal didn’t finish"
    : site.score ? `${blendedScore(JSON.parse(site.score) as LatestScore)} out of 100`
    : site.latestRunAt ? "Scan failed" : "Scanning";
  // Nobody can watch a site whose removal hasn't finished.
  const live = site.removedAt ? "" : html` data-live="${site.id}"`;
  const remove = html`<button type="button" class="quiet" popovertarget="remove-${site.id}" aria-label="Remove ${name}">Remove</button>
<dialog popover id="remove-${site.id}" aria-labelledby="remove-${site.id}-title"><h2 id="remove-${site.id}-title">Remove ${name} and its results?</h2>
<form method="post" action="/sites/remove"><input type="hidden" name="site" value="${site.id}"><button data-busy="Removing">Remove</button></form></dialog>`;
  return html`<tr><th scope="row"><a href="/sites/${site.id}">${name}</a></th><td id="score-${site.id}"${live}>${score}</td><td>${site.role === "owner" ? remove : ""}</td></tr>`;
}

export async function sitesScreen(env: Env, user: User, failed?: { url: string; error: string }): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.url, m.role, s.latest_score_json AS score, s.latest_run_at AS latestRunAt, s.removed_at AS removedAt
       FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ?
        AND (s.removed_at IS NULL OR m.role = 'owner') ORDER BY s.created_at DESC`,
  )
    .bind(user.id)
    .all<SiteRow>();
  return page(
    html`<header><h1>Sites</h1><form method="post" action="/sign-out"><button class="quiet">Sign out</button></form></header>
<main>
<form class="add" method="post" action="/sites">
<input name="url" value="${failed?.url ?? ""}" aria-label="Website" placeholder="yourstore.com" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="2048" required autofocus>
<button data-busy="Adding">Add site</button>
</form>
${errorText(failed?.error)}
${results.length ? html`<table><thead><tr><th scope="col">Site</th><th scope="col">Score</th><td></td></tr></thead><tbody>${results.map(siteRow)}</tbody></table>` : ""}
</main>
<script src="/live.js" data-page="/" defer></script>`,
    failed ? 400 : 200,
  );
}

export async function addSite(request: Request, env: Env, user: User): Promise<Response> {
  const input = await formField(request, "url");
  const url = siteOrigin(input);
  if (!url) return sitesScreen(env, user, { url: input, error: "Enter a public website's address." });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();
  // One transaction, and the duplicate check, both limits, and the insert are one statement, so two
  // submits at once can't both get through.
  const [, inserted, , listed, kept] = await env.DB.batch<{ n: number }>([
    // A removed site that still has memberships is waiting for its Owner to retry the removal.
    env.DB.prepare(
      `DELETE FROM sites WHERE removed_at IS NOT NULL AND created_at <= ?
          AND NOT EXISTS (SELECT 1 FROM memberships WHERE site_id = sites.id)`,
    ).bind(dayAgo),
    env.DB.prepare(
      `INSERT INTO sites (id, url, created_at, added_by) SELECT ?1, ?2, ?3, ?4
        WHERE NOT EXISTS (SELECT 1 FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ?4 AND s.url = ?2)
          AND (SELECT count(*) FROM sites WHERE added_by = ?4 AND removed_at IS NULL) < ?5
          AND (SELECT count(*) FROM sites WHERE added_by = ?4 AND created_at > ?6) < ?7`,
    ).bind(id, url, now, user.id, MAX_SITES, dayAgo, ADDS_PER_DAY),
    env.DB.prepare(
      "INSERT INTO memberships (site_id, user_id, role, created_at) SELECT id, ?, 'owner', ? FROM sites WHERE id = ?",
    ).bind(user.id, now, id),
    env.DB.prepare(
      "SELECT count(*) AS n FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ? AND s.url = ?",
    ).bind(user.id, url),
    env.DB.prepare("SELECT count(*) AS n FROM sites WHERE added_by = ? AND removed_at IS NULL").bind(user.id),
  ]);
  if (!inserted!.meta.changes) {
    if (listed!.results[0]!.n) return redirect("/");
    const full = kept!.results[0]!.n >= MAX_SITES;
    return sitesScreen(env, user, {
      url: input,
      error: full ? `You have ${MAX_SITES} sites. Remove one to add another.` : "Too many new sites today. Try again tomorrow.",
    });
  }
  try {
    await (await getAgentByName(env.SITE_AGENT, id)).startAnalysis("signup");
  } catch (error) {
    // The site is added either way. If the call never reached the agent, no run exists to fail, so
    // this is what makes the row say "Scan failed".
    console.error(`First scan of site ${id} couldn't start:`, error);
    await env.DB.prepare("UPDATE sites SET latest_run_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
  }
  return redirect(`/sites/${id}`);
}

const RUNS = 5;

function progressRow(name: string, text: string, bar?: { value: number; max: number }): Html {
  const amount = bar ? html` value="${bar.value}" max="${bar.max}"` : "";
  return html`<li><span>${name}</span><progress aria-label="${name}"${amount}></progress><span>${text}</span></li>`;
}

const testsRow = (name: string, done: number) => progressRow(name, `${done} of ${RUNS} done`, { value: done, max: RUNS });

// The crawl doesn't say how far along it is.
const crawlRow = (done: boolean) =>
  done ? progressRow("Page crawl", "Done", { value: 1, max: 1 }) : progressRow("Page crawl", "In progress");

const when = (iso: string) => `${new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`;

function scanStatus(run: Run | null, place: number): string {
  // The first scan never reached the agent.
  if (!run) return "Scan failed. It didn’t start.";
  if (run.status === "failed") return `Scan failed. ${run.error}`;
  if (run.status === "complete") return `Scan finished ${when(run.finishedAt!)}`;
  // A scan with room to run starts in about a second, so only a longer wait is shown as a line.
  const waiting = run.status === "queued" && Date.now() - Date.parse(run.startedAt) > 5_000;
  return waiting ? `Waiting to scan. Number ${place} in line.` : "Scanning";
}

const systemRow = ({ system, count }: { system: string; count: number }) =>
  html`<li><span>${system}</span><span>${count} ${count === 1 ? "issue" : "issues"}</span></li>`;

// One site: its scan while it runs, then its score and what was found.
export async function siteScreen(env: Env, siteId: string, error?: string): Promise<Response> {
  const site = (await env.DB.prepare(
    `SELECT url, latest_score_json AS score,
            (SELECT count(*) FROM sites q WHERE q.removed_at IS NULL AND q.scan_queued_at <= s.scan_queued_at) AS place
       FROM sites s WHERE id = ?`,
  )
    .bind(siteId)
    .first<{ url: string; score: string | null; place: number }>())!;
  const agent = await getAgentByName(env.SITE_AGENT, siteId);
  const run: Run | null = await agent.currentRun();
  const active = run?.status === "queued" || run?.status === "running";
  const score = active ? run.score : site.score ? (JSON.parse(site.score) as LatestScore) : null;
  const systems = active ? countSystems(run.early) : await agent.systems();
  const heading =
    active ? "Issues found so far"
    : run?.status === "complete" ? "Issues found"
    : "Issues from the last finished scan";
  const progress =
    run?.status === "running"
      ? html`<ul class="rows">${[
          testsRow("Mobile tests", run.landed.mobile),
          testsRow("Desktop tests", run.landed.desktop),
          crawlRow(run.landed.site > 0),
        ]}</ul>`
      : "";
  return page(html`<header><a href="/">Sites</a></header>
<main>
<h1>${siteName(site.url)}</h1>
<div id="status" role="status" data-live="${siteId}"><p class="state">${scanStatus(run, site.place)}</p>
${score && run?.status !== "failed" ? html`<h2>Score</h2><p class="score">${blendedScore(score)}<span> out of 100</span></p>` : ""}</div>
<div id="scan" data-live="${siteId}"${run?.status === "queued" ? " data-queued" : ""}>
${progress}
${systems.length ? html`<h2>${heading}</h2><ul class="rows">${systems.map(systemRow)}</ul>` : ""}
${run?.status === "complete" && !systems.length ? html`<h2>No automated failures found</h2>` : ""}
${active ? "" : html`<form method="post" action="/sites/scan"><input type="hidden" name="site" value="${siteId}"><button data-busy="Starting">Scan again</button></form>`}
</div>
${errorText(error)}
</main>
<script src="/live.js" data-page="/sites/${siteId}" defer></script>`, error ? 429 : 200);
}

function countSystems(found: Run["early"]) {
  const counts = new Map<string, number>();
  for (const { system } of found) counts.set(system, (counts.get(system) ?? 0) + 1);
  return [...counts].map(([system, count]) => ({ system, count })).sort((a, b) => b.count - a.count || a.system.localeCompare(b.system));
}

export async function scanAgain(request: Request, env: Env): Promise<Response> {
  const id = await formField(request, "site");
  const member = await requireMember(request, env, id);
  if (member instanceof Response) return redirect("/");
  const result = await (await getAgentByName(env.SITE_AGENT, id)).startAnalysis("manual");
  return "retryAfterSeconds" in result ? siteScreen(env, id, "Too many scans today. Try again tomorrow.") : redirect(`/sites/${id}`);
}

export async function removeSite(request: Request, env: Env, user: User): Promise<Response> {
  const id = await formField(request, "site");
  // Marking the site removed ends everyone's access. The memberships go last, so if the agent fails,
  // the Owner still sees the site and can remove it again.
  const marked = await env.DB.prepare(
    `UPDATE sites SET removed_at = ?1 WHERE id = ?2
        AND EXISTS (SELECT 1 FROM memberships WHERE site_id = ?2 AND user_id = ?3 AND role = 'owner')`,
  )
    .bind(new Date().toISOString(), id, user.id)
    .run();
  if (marked.meta.changes) {
    try {
      await (await getAgentByName(env.SITE_AGENT, id)).remove();
    } catch (error) {
      // The agent aborts itself once its storage is gone, and that can get here before its reply does.
      if (!(error instanceof Error && error.message === "destroyed")) throw error;
    }
    await env.DB.prepare("DELETE FROM memberships WHERE site_id = ?").bind(id).run();
  }
  return redirect("/");
}
