import { Agent, type Connection, type ConnectionContext } from "agents";
import { JOBS, measurer, runPrefix } from "./measurer";
import type { LatestScore } from "./sites";

type RunStatus = "queued" | "running" | "complete" | "failed";
export type Run = {
  id: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  // Lighthouse runs landed per device, and 1 once the crawl is done.
  landed: { mobile: number; desktop: number; site: number };
  score: LatestScore | null;
  // What the first Lighthouse run already shows. The finished catalog replaces it.
  early: { key: string; system: string }[];
};
type SiteState = { run: Run | null };

type Domain = "A11Y" | "SEO" | "PERF" | "SEC" | "BP";
export type Finding = {
  key: string; displayId: string; domain: Domain; system: string;
  title: string; what: string; why: string; source: string; target: string;
  measured: string; golden: string; site: string; evidence: string[];
};
export type Catalog = { systems: string[]; findings: Finding[]; markdown: string };

// Append-only. Each agent applies what it hasn't seen when it wakes.
export const MIGRATIONS = [
  `CREATE TABLE analysis_runs (
     id TEXT PRIMARY KEY,
     trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'signup', 'schedule', 'deploy')),
     status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'complete', 'failed')),
     raw_prefix TEXT NOT NULL,
     error TEXT,
     started_at TEXT NOT NULL,
     finished_at TEXT
   )`,
  // An open row with a resolved_run_id came back after a fix: a regression.
  `CREATE TABLE findings (
     key TEXT PRIMARY KEY,
     status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
     domain TEXT NOT NULL,
     system TEXT NOT NULL,
     title TEXT NOT NULL,
     first_seen_run_id TEXT NOT NULL,
     last_seen_run_id TEXT NOT NULL,
     resolved_run_id TEXT
   )`,
];

// Set by the Worker's guard on each agent request: the session's ID (a hash, never the cookie), and
// its expiry in epoch milliseconds.
export const SESSION_ID_HEADER = "x-hobbes-session-id";
export const SESSION_EXPIRES_HEADER = "x-hobbes-session-expires";
type ConnectionInfo = { sessionId: string | null; sessionExpiresAt: number };

// Every run will cost a crawl and a container, so each site gets a rolling daily cap.
// Provisional: the number will vary by plan once billing exists.
const DAILY_RUN_CAP = 20;
const DAY_MS = 86_400_000;

// Which statuses a run may move from, per target status.
const ALLOWED_FROM: Record<Exclude<RunStatus, "queued">, RunStatus[]> = {
  running: ["queued"],
  complete: ["running"],
  failed: ["queued", "running"],
};

export class SiteAgent extends Agent<Env, SiteState> {
  initialState: SiteState = { run: null };

  async onStart() {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      sql.exec("CREATE TABLE IF NOT EXISTS hobbes_schema (version INTEGER NOT NULL)");
      const version = sql.exec<{ version: number }>("SELECT version FROM hobbes_schema").toArray()[0]?.version ?? 0;
      for (const statement of MIGRATIONS.slice(version)) sql.exec(statement);
      sql.exec("DELETE FROM hobbes_schema");
      sql.exec("INSERT INTO hobbes_schema (version) VALUES (?)", MIGRATIONS.length);
    });
  }

  // The Workflow logs every unexpected error itself, including a run it couldn't mark failed, so the
  // SDK's default console.error would only repeat those, or report a failure we threw on purpose.
  async onWorkflowError(workflowName: string, workflowId: string, error: string) {
    console.info(`Workflow ${workflowName}/${workflowId} ended with: ${error}`);
  }

  // Browsers watch; only the Worker and the Workflow change state.
  shouldConnectionBeReadonly() {
    return true;
  }

  onConnect(connection: Connection<ConnectionInfo>, ctx: ConnectionContext) {
    const { headers } = ctx.request;
    connection.setState({
      sessionId: headers.get(SESSION_ID_HEADER),
      sessionExpiresAt: Number(headers.get(SESSION_EXPIRES_HEADER)),
    });
  }

  closeSession(sessionId: string) {
    for (const connection of this.getConnections<ConnectionInfo>()) {
      if (connection.state?.sessionId === sessionId) connection.close(4001, "Signed out");
    }
  }

  // Closes every socket, stops a running scan, and deletes the site's files and this agent's storage.
  async remove() {
    for (const connection of this.getConnections()) connection.close(4004, "Site removed");
    if (this.state.run) {
      const { id } = this.state.run;
      await this.stopWorkflow(id);
      // Its containers outlive the Workflow, and would write files after they're deleted below.
      await Promise.all(JOBS.map((job) => measurer(this.env, id, job).stop()));
    }
    for (;;) {
      const { objects } = await this.env.FILES.list({ prefix: `sites/${this.name}/` });
      if (!objects.length) break;
      await this.env.FILES.delete(objects.map((o) => o.key));
    }
    await this.destroy();
  }

  // A Workflow left running would call this agent after its tables are gone, and wake it to make new
  // ones. It can outlive its run's "failed" or "complete", so this asks the Workflow, not the run.
  private async stopWorkflow(runId: string) {
    try {
      const { status } = await this.getWorkflowStatus("ANALYSIS_WORKFLOW", runId);
      if (!["complete", "errored", "terminated"].includes(status)) await this.terminateWorkflow(runId);
    } catch (error) {
      // It never started, has just ended, or is too old to look up. None of those stops a removal.
      console.warn(`Workflow of run ${runId} wasn't stopped:`, error);
    }
  }

  // Access is checked once, at connect, so a socket whose session has since expired is closed
  // before it can receive anything new.
  override setState(state: SiteState) {
    const now = Date.now();
    for (const connection of this.getConnections<ConnectionInfo>()) {
      // A missing or unreadable expiry counts as expired.
      if (!((connection.state?.sessionExpiresAt ?? 0) > now)) connection.close(4001, "Session expired");
    }
    super.setState(state);
  }

  currentRun(): Run | null {
    return this.state.run;
  }

  async startAnalysis(
    trigger: "manual" | "signup",
  ): Promise<{ runId: string; started: boolean } | { retryAfterSeconds: number }> {
    // No await between these checks and the insert, so two requests can't both start a run.
    const active = this.sql<{ id: string }>`SELECT id FROM analysis_runs WHERE status IN ('queued', 'running')`[0];
    if (active) return { runId: active.id, started: false };
    const now = Date.now();
    const recent = this.sql<{ started_at: string }>`
      SELECT started_at FROM analysis_runs WHERE started_at > ${new Date(now - DAY_MS).toISOString()} ORDER BY started_at`;
    if (recent.length >= DAILY_RUN_CAP) {
      // The window has room again once this run is more than a day old.
      const freedAt = Date.parse(recent[recent.length - DAILY_RUN_CAP]!.started_at) + DAY_MS;
      return { retryAfterSeconds: Math.ceil((freedAt - now) / 1000) };
    }
    const id = crypto.randomUUID();
    const startedAt = new Date(now).toISOString();
    this.sql`INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at)
             VALUES (${id}, ${trigger}, 'queued', ${`${runPrefix(this.name, id)}raw/`}, ${startedAt})`;
    this.setState({
      run: {
        id, status: "queued", startedAt, finishedAt: null, error: null,
        landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: [],
      },
    });
    try {
      // latest_run_at stays empty until this run ends, so the Sites screen doesn't show the last one's failure.
      await this.env.DB.prepare("UPDATE sites SET scan_queued_at = ?, latest_run_at = NULL WHERE id = ?").bind(startedAt, this.name).run();
      await this.runWorkflow("ANALYSIS_WORKFLOW", { runId: id, siteId: this.name }, { id });
    } catch (error) {
      // No Workflow exists to finish this run, so fail it here or it would block the site.
      // The raw error may carry internal detail, so members get a fixed message and the log gets the rest.
      console.error(`Analysis run ${id} couldn't start:`, error);
      await this.markRun(id, "failed", "The analysis couldn't start");
      throw error;
    }
    return { runId: id, started: true };
  }

  // Called only by AnalysisWorkflow from inside a durable step, so it must be safe to repeat.
  async markRun(runId: string, status: Exclude<RunStatus, "queued">, error: string | null = null) {
    const row = this.sql<{ status: RunStatus; finishedAt: string | null; error: string | null }>`
      SELECT status, finished_at AS finishedAt, error FROM analysis_runs WHERE id = ${runId}`[0];
    if (!row) throw new Error(`Unknown run ${runId}`);
    let current = row;
    if (row.status !== status) {
      // A finished run stays finished.
      if (row.status === "complete" || row.status === "failed") return;
      if (!ALLOWED_FROM[status].includes(row.status)) throw new Error(`Run ${runId} can't go ${row.status} → ${status}`);
      const finishedAt = status === "running" ? null : new Date().toISOString();
      // The summary lands before "complete" does, so a run is never complete without it. If this
      // write fails, the run stays running and the Workflow's fail step can still mark it failed.
      if (status === "complete") await this.recordLatestRun(finishedAt!, this.state.run!.score);
      this.sql`UPDATE analysis_runs SET status = ${status}, error = ${error}, finished_at = ${finishedAt} WHERE id = ${runId}`;
      current = { status, error, finishedAt };
    }
    // A retried step for an older run must not overwrite the live run's state or the D1 summary.
    if (this.state.run?.id !== runId) return;
    this.updateRun(runId, current);
    // Repeated on a step retry, so a failed D1 write is retried until it lands.
    if (status === "running") await this.env.DB.prepare("UPDATE sites SET scan_queued_at = NULL WHERE id = ?").bind(this.name).run();
    if (status === "failed") await this.recordLatestRun(current.finishedAt!);
  }

  // The three below come from a running job or step, which may repeat, so each writes a whole value.
  landed(runId: string, job: keyof Run["landed"], count: number) {
    this.updateRun(runId, (run) => ({ landed: { ...run.landed, [job]: count } }));
  }

  foundEarly(runId: string, found: Run["early"]) {
    this.updateRun(runId, (run) => ({ early: [...new Map([...run.early, ...found].map((f) => [f.key, f])).values()] }));
  }

  recordScore(runId: string, score: LatestScore) {
    this.updateRun(runId, { score });
  }

  private updateRun(runId: string, change: Partial<Run> | ((run: Run) => Partial<Run>)) {
    const { run } = this.state;
    if (run?.id !== runId) return;
    this.setState({ run: { ...run, ...(typeof change === "function" ? change(run) : change) } });
  }

  /** Open findings per system, from the last complete scan. */
  systems(): { system: string; count: number }[] {
    return this.sql<{ system: string; count: number }>`
      SELECT system, count(*) AS count FROM findings WHERE status = 'open' GROUP BY system ORDER BY count DESC, system`;
  }

  // Called only from a durable Workflow step, with a complete run's catalog. A repeat writes the
  // same values again, so it's safe to repeat without a guard.
  async recordFindings(runId: string, catalog: Catalog) {
    const run = this.sql<{ status: RunStatus; raw_prefix: string }>`
      SELECT status, raw_prefix FROM analysis_runs WHERE id = ${runId}`[0];
    if (!run) throw new Error(`Unknown run ${runId}`);
    if (run.status !== "running") throw new Error(`Run ${runId} is ${run.status}`);
    const dir = run.raw_prefix.slice(0, -"raw/".length);
    await this.env.FILES.put(`${dir}findings.json`, JSON.stringify({ systems: catalog.systems, findings: catalog.findings }));
    await this.env.FILES.put(`${dir}02-evaluation.md`, catalog.markdown);
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      // New keys open. Keys seen again stay one row (dedupe), and resolved ones open again (reopen).
      for (const f of catalog.findings) {
        sql.exec(
          `INSERT INTO findings (key, status, domain, system, title, first_seen_run_id, last_seen_run_id)
           VALUES (?, 'open', ?, ?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET status = 'open', domain = excluded.domain,
             system = excluded.system, title = excluded.title, last_seen_run_id = excluded.last_seen_run_id`,
          f.key, f.domain, f.system, f.title, runId, runId,
        );
      }
      // Open findings this complete run didn't see are fixed.
      sql.exec(
        `UPDATE findings SET status = 'resolved', resolved_run_id = ? WHERE status = 'open' AND last_seen_run_id != ?`,
        runId, runId,
      );
    });
  }

  // A failed run leaves the last score in place.
  private async recordLatestRun(finishedAt: string, score: LatestScore | null = null) {
    await this.env.DB.prepare(
      `UPDATE sites SET latest_run_at = ?, latest_score_json = coalesce(?, latest_score_json), scan_queued_at = NULL
        WHERE id = ?`,
    )
      .bind(finishedAt, score && JSON.stringify(score), this.name)
      .run();
  }
}
