# Sign up and add a site plan

Feature: **Sign up and add a site** (`docs/04-scope.md`, Phase 1): "email-code and GitHub sign-in, enter a URL, and the Sites screen listing every site the user belongs to with its latest score." Depends on *Site foundation*. Size M.

Written 2026-12-09 from `docs/01-goal.md`, `docs/04-scope.md`, `docs/07-security-review.md`, and the code in `src/`, `test/`, and `migrations/`. I built a throwaway draft outside the repo to test the approach. It type-checked, its tests and the existing ones passed (107), and it ran under `wrangler dev`. The code below comes from that draft, which is deleted. Real GitHub sign-in and real email delivery are untested, because both need accounts only you can set up. After your notes I rebuilt the draft with the landing page, the one score, starting a scan, removing a site, and the site limits. It type-checked, 79 Worker tests passed (the existing ones plus a short set for the new parts), and I clicked through it in Chrome at 375 px and 1280 px wide. The full test list under Verification is still to be written.

**The bar is Linear's website and Apple Notes** (decided, `docs/01-goal.md`, Experience Principles). Each choice has to help the user, the developer, and the agent at once:

- **Users**: one field, one button, and one number per site. Nothing to read first.
- **Developers**: one Worker, with no build step and no new package.
- **Agents**: one file per job, and every screen can be tested with a plain request.

## Decisions for you

1 and 3 are settled. 2 needs a domain from you, and 4 needs your yes or no.

1. **Settled: the UI is HTML rendered by the Worker, with no framework and no client JavaScript.** You left the call to me. Next.js is a big lift here, and these screens don't need it. See Why not Next.js yet.
2. **Pick a domain.** It serves the app and sends the email. None of these four had a registration when I checked on 2026-12-09; Cloudflare's checkout confirms availability and price.
   - **`hobbes.app`** is my pick if the price is normal: short, and it still fits once Hobbes also fixes, deploys, and monitors.
   - **`hobbescheck.com`** is the best of your two. It's friendly and easy to say.
   - `hobbesscan.com` matches the button people press.
   - `hobbesaudit.com` is the weakest. "Audit" sounds like a one-time report, and possibly a legal one.

   **Check the name with a lawyer before you pay for branding.** A tiger called Hobbes is also the *Calvin and Hobbes* character, so the name and the tiger together invite a trademark or copyright complaint. The tiger in this plan is original art and shouldn't drift toward that one.
3. **Settled: "latest score" is one number**, `35% performance + 30% accessibility + 20% SEO + 15% best practices`, rounded down. See The score.
4. **Adding a site starts a scan, but the scan can't finish until the next feature.** `addSite` now calls `startAnalysis("signup")`. The `measure` step still always fails (`src/analysis-workflow.ts:13`), so every site shows "Scan failed" until *First scan with live progress* ships. [NOTE: fix this]

   **My reasoning for leaving this note:** I fixed the half that belongs here. The other half is the next feature in `docs/04-scope.md`: running the measurement container, storing its results, and queueing. It's as big as this whole plan, so folding it in would double the plan and hold up sign-in. Instead, **nothing goes public until First scan ships**, because the landing page promises a free scan. Build First scan right after this, and no customer ever sees "Scan failed" for this reason. If you'd still rather have both in one plan, say so here.

## What exists today

- `src/auth.ts` checks sessions and membership, but nothing creates a session. Tests insert them (`test/helpers.ts`).
- D1 has `users` (with `github_user_id`), `sessions`, `sites` (with `latest_score_json`, which nothing reads or writes), and `memberships` (`migrations/0001_init.sql`, `0002_session_expiry_ms.sql`). This plan adds one table and two columns.
- `src/index.ts` has three routes, all for a known site. There is no page, no stylesheet, and no email.
- Earlier docs left four jobs for this feature, and this plan does all of them:
  - Drop malformed session tokens before they cost a D1 read (`docs/07-security-review.md`, item 2).
  - Close a signed-out session's open sockets (same doc, item 3).
  - Reject private and loopback URLs when a site is added (`docs/08-measurement-container-plan.md`, Risks).
  - Run `bannedWords()` on every email before it goes out (`docs/04-scope.md`, *Banned-word check*).

## Approach

### Screens

| Path | Shows |
| --- | --- |
| `GET /`, signed out | The landing page: a header with **Sign in**, an ASCII tiger, one headline, "Your first scan is free.", and **Scan your site**. Both buttons open the sign-in dialog: email field, **Continue**, **Continue with GitHub** |
| `GET /sign-in` | The same form as a page. Every sign-in error shows here |
| `GET /sign-in/code` | "Enter the code sent to you@shop.com", code field, **Continue**, "Start over" |
| `GET /`, signed in | **Sites**: a URL field with **Add site**, then the table of sites, newest first, each with its score and **Remove**, and **Sign out** |

Signing up and signing in are the same action. A new user goes from email, to code, to a focused URL field. An error shows next to the field and keeps what was typed. The app's screens have no taglines or helper text (Experience Principles). The landing page is the one exception, because its job is to say what Hobbes does.

**The landing page** is one screen in a retro terminal style: black, orange, monospace, and a tiger made of text. It loads no images, fonts, or scripts, so it should score well on Hobbes's own checks.

**The dialogs** (sign in, and confirming a removal) use the browser's built-in `popover`, which needs no JavaScript. Escape or a click outside closes them, and focus starts in the email field. The newer `<dialog>` button commands would also lock the page behind, but they only reached every major browser in December 2025 ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Invoker_Commands_API)), and in an older one the sign-in button would do nothing.

### Why server-rendered HTML

- These screens are forms and a table. Plain forms need no build step, client bundle, or new package.
- Every screen can be tested in the existing Workers test setup. The repo has no browser test setup.
- With no scripts, the Content Security Policy can block all of them. That matters once findings quote text from customers' sites.
- Later live screens can add one small script that listens to the site's WebSocket and reloads the changed part.

A small `html` template tag escapes every value. CSS is one static file in `public/`, served without running the Worker.

### Why not Next.js yet

- **It's a second app around the first one.** `src/index.ts` also exports the site agent and the Workflow. Next.js wants to own that entry point, the routes, and the build.
- **Its Cloudflare support is moving.** Cloudflare now recommends vinext, a reimplementation of Next.js that is still in beta, over the older OpenNext adapter ([docs](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)).
- **It ships JavaScript these screens don't need.** That also weakens the rule that blocks all scripts.

**When a screen needs real interaction, use React with Vite for that screen.** The likely first one is UX Swarm's step replay. Vite builds browser files that this same Worker serves, so the agent, the Workflow, and the tests stay as they are. Next.js's main extra is rendering pages on the server, and the Worker already does that. Nothing here blocks the move: the handlers and tables stay, and only the HTML is replaced.

### Email codes

`POST /sign-in` makes a 6-digit code and a random browser token. The token goes into a 10-minute cookie. D1 stores only hashes of the token and of the token plus the code.

- **A code works only in the browser that asked for it.** A code read out to someone else is useless to them.
- **A leaked table can't be searched for codes**, because each hash also covers the browser token.
- **Limits, all enforced on the server**: 10 minutes, 5 tries per code, 10 codes per address per day, and 10 code requests a minute per IP. That allows at most 50 guesses a day at one address, a 1 in 20,000 chance per day.
- **A code works once.** Checks and updates share one SQL statement, so parallel requests can't get around them.

Email goes through Cloudflare Email Service, a binding on the Worker. It needs the Workers Paid plan: 3,000 emails a month included, then $0.35 per 1,000 ([pricing](https://developers.cloudflare.com/email-service/platform/pricing/)). `wrangler dev` prints the email instead of sending it.

**Cloudflare is cheaper than Resend for Hobbes** (both checked 2026-12-09). The measurement container already needs the $5 Workers Paid plan, so Cloudflare's email adds nothing until 3,000 a month.

| Emails a month | Cloudflare | Resend ([pricing](https://resend.com/pricing)) |
| --- | --- | --- |
| Up to 3,000 | $0 extra | $0, but at most 100 a day |
| 10,000 | $2.45 | $20 |
| 50,000 | $16.45 | $20 |

Resend also needs an API key and a second account. It stays the fallback, and switching would change only `src/email.ts` and its settings.

### GitHub

Sign-in uses the GitHub App that Phase 2 will install on repos (decided, `docs/02-research.md` Q2). It follows GitHub's [web flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) with PKCE and `state`.

- Hobbes looks up the user by GitHub ID first, then by the primary **verified** email. Someone who signed up by email code and later uses GitHub lands in the same account.
- An unverified email is refused, because it could belong to someone else.
- The GitHub token is used for two reads and never stored.

### Sessions

A session lasts 30 days, in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Signing out deletes the row and closes that session's sockets on each of the user's sites. Other devices stay signed in.

### Adding a site

Hobbes keeps only the origin: `Hazel-Shop.com/a?b` becomes `https://hazel-shop.com`. It rejects IP addresses, ports, usernames, single-word hosts, and private suffixes such as `.local`. The site and its Owner membership are written in one transaction. Adding the same URL twice keeps one site. Two different users can each add the same URL, and their sites stay separate.

Adding a site starts its first scan. The Sites screen shows "Scanning" until that run ends, then the score or "Scan failed". It updates on reload; *First scan with live progress* makes it live.

### Site limits and removal

- **10 sites per user**, counting the ones they added and not ones they're invited to.
- **20 new sites a day per user**, counting removed ones. Without this, someone could add and remove sites all day, and each add starts a scan.
- Both are provisional and will vary by plan once billing exists. The same SQL statement checks them and inserts the site, so parallel requests can't get past.
- **Only an Owner can remove a site**, after confirming in a dialog. Everyone loses access at once, open sockets close, and the site agent deletes its stored runs and findings. The `sites` row stays up to a day, hidden, for the daily count. The next site anyone adds clears old ones.

### The score

| Category | Share | Why |
| --- | --- | --- |
| Performance | 35% | Shoppers feel it first, and it varies most between sites |
| Accessibility | 30% | It decides whether people can use the site, and carries legal risk |
| SEO | 20% | It matters, but most sites already score high |
| Best practices | 15% | Broad hygiene, with the least direct effect on a shopper |

For example, 40 performance, 90 accessibility, 100 SEO, and 80 best practices make 73. Rounding down means 100 only appears when all four are 100. D1 stores the four numbers and not the blend, so changing the shares needs no new scans, and the Scorecard screen can show all four. The shares are my judgment. *Pass-bar calibration* can tune them.

### Private addresses

The risk is that someone adds a site whose address leads inside the container or a private network, and Hobbes fetches it. One check can't cover it, so there are three:

1. **When a site is added (this plan).** `siteOrigin` rejects IP addresses, ports, single-word hosts, and private suffixes.
2. **Before each scan (*First scan*).** The container looks up every page's hostname and follows its redirects. If any address isn't public (Python's `ipaddress` `is_global`), the run fails with "This site's address isn't public."
3. **While the page loads (*First scan*, needs a short test first).** DNS can change after step 2, and a page can request a private address itself. A firewall rule inside the container should block private ranges for the browser, while still allowing the local ports that Chrome and the container's server use. Whether Cloudflare's containers allow such a rule is unverified.

Cloudflare can also route a container's traffic through a Worker ([docs](https://developers.cloudflare.com/containers/platform-details/outbound-traffic/)), but that adds time to every request and would skew the performance score. Use it only if step 3 fails.

Until steps 2 and 3 are built, the container must hold no secrets, so a request that slips through finds little to take.

## Alternatives rejected

- **React with Vite, for now.** It adds a build, a client bundle, a JSON API per screen, and a second test setup for three forms and a table. It's the choice once a screen needs heavy interaction.
- **Next.js.** See Why not Next.js yet.
- **Hono.** Its JSX would replace the 15-line `html` tag, and its router a `switch`. Not worth a dependency yet.
- **An auth provider, for now.** You want one eventually (decided 2026-12-09), which replaces the "no auth provider" choice in `docs/02-research.md` Q2. The hand-off adds it to `docs/04-scope.md` as its own feature, before *Team and roles*. The move stays small because:
  - Only `src/sign-in.ts`, `src/github.ts`, and the session functions in `src/auth.ts` know how someone signed in.
  - Sites and memberships point at Hobbes's own user ID, and accounts can be matched by verified email.
- **Magic links.** Mail scanners open links and use them up, and a link can open in the wrong browser.
- **Resend or Postmark.** They cost more and add a vendor and an API key. See Email codes.
- **8-digit codes.** Harder to type, and the limits already make 6 digits safe enough.
- **Letting a visitor scan a URL before signing up.** The goal's flow is sign up, then enter a URL, and an anonymous scan would let anyone spend container time. The landing page says the first scan is free instead.
- **Checking that the site responds before adding it.** Shopify blocks some bots, so a good site could be refused. The first scan reports it instead.

## Files

| File | Change |
| --- | --- |
| `src/html.ts` | New: `html`, `page`, `redirect` |
| `src/email.ts` | New: `sendEmail`, the only place that sends email |
| `src/sign-in.ts` | New: email-code screens and handlers |
| `src/github.ts` | New: GitHub sign-in |
| `src/landing.ts` | New: the landing page |
| `src/sites.ts` | New: URL check, score, add and remove a site, Sites screen |
| `src/auth.ts` | Create and end sessions; stricter cookie read |
| `src/site-agent.ts` | Remember each socket's session; `closeSession()`; `remove()` |
| `src/index.ts` | New routes; pass the session ID to the agent |
| `public/style.css` | New |
| `migrations/0003_sign_in_codes.sql` | New table |
| `migrations/0004_site_limits.sql` | Two new columns on `sites` |
| `wrangler.jsonc`, `worker-configuration.d.ts`, `vitest.config.ts` | Assets, email binding, GitHub settings |
| `package.json` | `--host` on the `dev` script |
| `test/html.test.ts`, `test/email.test.ts`, `test/sign-in.test.ts`, `test/github.test.ts`, `test/landing.test.ts`, `test/sites.test.ts`, `test/routes.test.ts` | New |
| `test/helpers.ts`, `test/auth.test.ts`, `test/agent.test.ts`, `test/banned-words.test.ts` | Extended |
| `docs/04-scope.md`, `AGENTS.md` | Tick the feature, hand-off notes, layout |

## Code

### `migrations/0003_sign_in_codes.sql`

```sql
-- id is the SHA-256 hex of the browser's sign-in cookie. code_hash covers that cookie and the code,
-- so a leaked table can't be searched for a 6-digit code.
CREATE TABLE sign_in_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer')
);
CREATE INDEX sign_in_codes_email ON sign_in_codes(email);
```

### `migrations/0004_site_limits.sql`

```sql
-- added_by is who a site counts against. removed_at hides the row but keeps it for a day, so
-- removing and adding sites can't get around the daily limit.
ALTER TABLE sites ADD COLUMN added_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE sites ADD COLUMN removed_at TEXT;
CREATE INDEX sites_added_by ON sites(added_by);
```

### `wrangler.jsonc`: additions

```jsonc
"assets": { "directory": "./public" },
"send_email": [{ "name": "EMAIL" }],
"secrets": { "required": ["GITHUB_CLIENT_SECRET"] },
"vars": {
  "APP_ORIGIN": "https://hobbes.mason-omara.workers.dev",
  "EMAIL_FROM": "hobbes@example.com",  // replaced once you have the domain
  "GITHUB_CLIENT_ID": ""               // replaced once the GitHub App exists
}
```

Once you have the domain, three more edits go in. `workers_dev` is off so the app has one address, because `checkOrigin` accepts only one.

```jsonc
"workers_dev": false,
"routes": [{ "pattern": "YOUR-DOMAIN", "custom_domain": true }],
"vars": { "APP_ORIGIN": "https://YOUR-DOMAIN", "EMAIL_FROM": "hello@YOUR-DOMAIN" }  // and GITHUB_CLIENT_ID
```

In `package.json`, the `dev` script gains `--host localhost:8790`. Without it, setting `routes` makes `wrangler dev` change the `Origin` header to the real domain, and every local form gets a `403` (seen in the draft).

`secrets.required` keeps the generated types the same on every machine. Tests have no `.dev.vars`, so `vitest.config.ts` sets a fake value above `export default`:

```ts
// wrangler.jsonc lists this secret as required, and tests have no .dev.vars.
process.env.GITHUB_CLIENT_SECRET ??= "test-secret";
```

### `src/html.ts`

```ts
export class Html {
  constructor(readonly text: string) {}
}
type Part = string | number | Html | Html[];

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function render(part: Part): string {
  if (part instanceof Html) return part.text;
  if (Array.isArray(part)) return part.map(render).join("");
  return String(part).replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Markup with every value escaped, unless the value is itself made by html``. Quote every attribute. */
export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, s, i) => out + render(parts[i - 1]!) + s));
}

export function page(body: Html, status = 200): Response {
  const doc = html`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hobbes</title>
<meta name="description" content="Hobbes finds what’s wrong with your website. Your first scan is free.">
<link rel="stylesheet" href="/style.css">
<body>${body}</body>
</html>`;
  return new Response(doc.text, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

export function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ Location: location });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
```

### `src/auth.ts`: additions

`readToken` replaces `readCookie`. `requireMember` hashes the token once, as `sessionId`, and returns it in `Member`.

```ts
const SESSION_COOKIE = "__Host-session";
const SESSION_MS = 30 * 86_400_000;

// 32 random bytes as 64 hex characters.
export function newToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Anything that isn't a newToken() is dropped here, before it costs a hash and a D1 read.
export function readToken(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, value] = part.trim().split("=");
    if (key === name) return /^[0-9a-f]{64}$/.test(value ?? "") ? value! : null;
  }
  return null;
}

// Lax, not Strict: GitHub's redirect back to Hobbes is a cross-site navigation and needs the cookies.
export function cookie(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export type User = { id: string; email: string };

export async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = readToken(request, SESSION_COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?",
  )
    .bind(await hashToken(token), Date.now())
    .first<User>();
}

/** Stores a new session and returns its Set-Cookie value. */
export async function startSession(env: Env, userId: string): Promise<string> {
  const token = newToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").bind(userId, now),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(
      await hashToken(token), userId, now + SESSION_MS, new Date(now).toISOString(),
    ),
  ]);
  return cookie(SESSION_COOKIE, token, SESSION_MS / 1000);
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const token = readToken(request, SESSION_COOKIE);
  if (token) {
    const sessionId = await hashToken(token);
    const [sites] = await env.DB.batch<{ siteId: string }>([
      env.DB.prepare(
        "SELECT m.site_id AS siteId FROM sessions s JOIN memberships m ON m.user_id = s.user_id WHERE s.id = ?",
      ).bind(sessionId),
      env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId),
    ]);
    await Promise.all(
      sites!.results.map(async ({ siteId }) => (await getAgentByName(env.SITE_AGENT, siteId)).closeSession(sessionId)),
    );
  }
  return redirect("/", cookie(SESSION_COOKIE, "", 0));
}
```

### `src/site-agent.ts`: additions

`guardAgent` in `src/index.ts` already sets the expiry header. It also sets `SESSION_ID_HEADER`, from `member.sessionId`.

```ts
// Set by the Worker's guard on each agent request: the session's ID (a hash, never the cookie), and
// its expiry in epoch milliseconds.
export const SESSION_ID_HEADER = "x-hobbes-session-id";
export const SESSION_EXPIRES_HEADER = "x-hobbes-session-expires";
type ConnectionInfo = { sessionId: string | null; sessionExpiresAt: number };

// In SiteAgent:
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

  // Closes every socket and deletes everything this agent stores.
  async remove() {
    for (const connection of this.getConnections()) connection.close(4004, "Site removed");
    await this.destroy();
  }
```

### `src/email.ts`

```ts
import { bannedWords } from "./banned-words";

export async function sendEmail(env: Env, to: string, subject: string, text: string): Promise<void> {
  const banned = bannedWords(`${subject}\n${text}`);
  if (banned.length) throw new Error(`Email not sent, banned words: ${banned.join(", ")}`);
  await env.EMAIL.send({ to, from: { email: env.EMAIL_FROM, name: "Hobbes" }, subject, text });
}
```

### `src/sign-in.ts`

```ts
import { cookie, hashToken, newToken, readToken, startSession } from "./auth";
import { sendEmail } from "./email";
import { type Html, html, page, redirect } from "./html";

const CODE_COOKIE = "__Host-sign-in";
const CODE_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const DAY_MS = 86_400_000;
const CODES_PER_DAY = 10;
// Out of RATE_LIMITER's 300 a minute, on a key of its own: 10 codes a minute per IP.
const SEND_COST = 30;

// Shared by the landing page's dialog and the /sign-in page, which shows every error.
export function signInForm(opts: { email?: string; error?: string } = {}): Html {
  return html`<form method="post" action="/sign-in">
<input type="email" name="email" value="${opts.email ?? ""}" aria-label="Email" placeholder="Email" autocomplete="email" maxlength="254" required autofocus>
${opts.error ? html`<p role="alert">${opts.error}</p>` : ""}
<button>Continue</button>
</form>
<a class="button" href="/sign-in/github">Continue with GitHub</a>`;
}

export function signInScreen(opts: { email?: string; error?: string; status?: number } = {}): Response {
  return page(html`<main class="sign-in"><h1>Hobbes</h1>${signInForm(opts)}</main>`, opts.status);
}

function enterCode(email: string, error?: string): Response {
  return page(
    html`<main class="sign-in">
<h1>Enter the code sent to ${email}</h1>
<form method="post" action="/sign-in/code">
<input name="code" aria-label="Code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required autofocus>
${error ? html`<p role="alert">${error}</p>` : ""}
<button>Continue</button>
</form>
<a href="/sign-in">Start over</a>
</main>`,
    error ? 400 : 200,
  );
}

export async function sendCode(request: Request, env: Env): Promise<Response> {
  const email = String((await request.formData()).get("email") ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return signInScreen({ email, error: "Enter a valid email.", status: 400 });
  }
  const { success } = await env.RATE_LIMITER.limit({
    key: `sign-in:${request.headers.get("CF-Connecting-IP") ?? "unknown"}`,
    delta: SEND_COST,
  });
  if (!success) return signInScreen({ email, error: "Too many tries. Wait a minute.", status: 429 });

  const token = newToken();
  const id = await hashToken(token);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
  const now = Date.now();
  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM sign_in_codes WHERE created_at <= ?").bind(now - DAY_MS),
    // The count and the insert are one statement, so two requests can't both take the last one.
    env.DB.prepare(
      `INSERT INTO sign_in_codes (id, email, code_hash, created_at)
       SELECT ?1, ?2, ?3, ?4 WHERE (SELECT count(*) FROM sign_in_codes WHERE email = ?2) < ?5`,
    ).bind(id, email, await hashToken(`${token}:${code}`), now, CODES_PER_DAY),
  ]);
  if (!inserted!.meta.changes) {
    return signInScreen({ email, error: "Too many codes today. Continue with GitHub, or try tomorrow.", status: 429 });
  }
  try {
    await sendEmail(env, email, `${code} is your Hobbes code`, `${code} is your Hobbes code. It works for 10 minutes.`);
  } catch (error) {
    console.error("Sign-in email failed:", error);
    await env.DB.prepare("DELETE FROM sign_in_codes WHERE id = ?").bind(id).run();
    return signInScreen({ email, error: "The email didn't send. Try again.", status: 502 });
  }
  return redirect("/sign-in/code", cookie(CODE_COOKIE, token, CODE_MS / 1000));
}

export async function codeScreen(request: Request, env: Env): Promise<Response> {
  const token = readToken(request, CODE_COOKIE);
  const row =
    token &&
    (await env.DB.prepare("SELECT email FROM sign_in_codes WHERE id = ?").bind(await hashToken(token)).first<{ email: string }>());
  return row ? enterCode(row.email) : redirect("/sign-in");
}

export async function verifyCode(request: Request, env: Env): Promise<Response> {
  const token = readToken(request, CODE_COOKIE);
  if (!token) return redirect("/sign-in");
  const code = String((await request.formData()).get("code") ?? "").replace(/\s/g, "");
  const id = await hashToken(token);
  // Counting the attempt and checking the limit are one statement, so parallel guesses can't share one.
  const row = await env.DB.prepare(
    `UPDATE sign_in_codes SET attempts = attempts + 1
      WHERE id = ? AND attempts < ? AND created_at > ? RETURNING email, code_hash AS codeHash`,
  )
    .bind(id, MAX_ATTEMPTS, Date.now() - CODE_MS)
    .first<{ email: string; codeHash: string }>();
  if (!row) return signInScreen({ error: "That code no longer works. Get a new one.", status: 400 });
  if (row.codeHash !== (await hashToken(`${token}:${code}`))) return enterCode(row.email, "That code isn't right.");
  // A code works once: of two correct submits, only one deletes the row.
  const used = await env.DB.prepare("DELETE FROM sign_in_codes WHERE id = ? RETURNING id").bind(id).first();
  if (!used) return redirect("/");
  const user = await env.DB.prepare(
    `INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id`,
  )
    .bind(crypto.randomUUID(), row.email, new Date().toISOString())
    .first<{ id: string }>();
  return redirect("/", await startSession(env, user!.id), cookie(CODE_COOKIE, "", 0));
}
```

### `src/github.ts`

```ts
import { cookie, newToken, readToken, startSession } from "./auth";
import { redirect } from "./html";
import { signInScreen } from "./sign-in";

const COOKIE = "__Host-github";

// The PKCE challenge doubles as the state: only the browser holding the verifier cookie can match it.
async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

const callbackUrl = (env: Env) => `${env.APP_ORIGIN}/sign-in/github/callback`;

export async function toGitHub(env: Env): Promise<Response> {
  const verifier = newToken();
  const challenge = await challengeFor(verifier);
  const query = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: callbackUrl(env),
    state: challenge,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return redirect(`https://github.com/login/oauth/authorize?${query}`, cookie(COOKIE, verifier, 600));
}

async function gitHub(path: string, accessToken: string): Promise<Response> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": "hobbes",
      "X-GitHub-Api-Version": "2026-03-10",
    },
  });
  if (!res.ok) throw new Error(`GitHub ${path} answered ${res.status}`);
  return res;
}

// The account's GitHub ID and primary verified email. The access token is used here and never stored.
async function identify(code: string, verifier: string, env: Env): Promise<{ id: number; email: string | null }> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: callbackUrl(env),
      code_verifier: verifier,
    }),
  });
  // GitHub answers a bad code with 200 and an error field.
  const token = await res.json<{ access_token?: unknown; error?: unknown }>();
  if (typeof token.access_token !== "string") throw new Error(`GitHub refused the code: ${String(token.error)}`);
  const [user, emails] = await Promise.all([
    gitHub("/user", token.access_token).then((r) => r.json<{ id?: unknown }>()),
    gitHub("/user/emails", token.access_token).then((r) => r.json<{ email: string; primary: boolean; verified: boolean }[]>()),
  ]);
  if (typeof user.id !== "number") throw new Error("GitHub sent no user ID");
  return { id: user.id, email: emails.find((e) => e.primary && e.verified)?.email.toLowerCase() ?? null };
}

export async function gitHubCallback(request: Request, env: Env): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const verifier = readToken(request, COOKIE);
  const code = query.get("code");
  const failed = () => signInScreen({ error: "GitHub sign-in didn't finish. Try again.", status: 400 });
  if (!verifier || !code || query.get("state") !== (await challengeFor(verifier))) return failed();

  let account;
  try {
    account = await identify(code, verifier, env);
  } catch (error) {
    console.error("GitHub sign-in failed:", error);
    return failed();
  }
  let user = await env.DB.prepare("SELECT id FROM users WHERE github_user_id = ?").bind(account.id).first<{ id: string }>();
  if (!user) {
    if (!account.email) return signInScreen({ error: "Verify your email on GitHub, or use it here.", status: 400 });
    // Both sides verified this email, so it's the same person as an email-code account.
    user = await env.DB.prepare(
      `INSERT INTO users (id, email, github_user_id, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET github_user_id = excluded.github_user_id RETURNING id`,
    )
      .bind(crypto.randomUUID(), account.email, account.id, new Date().toISOString())
      .first<{ id: string }>();
  }
  return redirect("/", await startSession(env, user!.id), cookie(COOKIE, "", 0));
}
```

### `src/landing.ts`

```ts
import { html, page } from "./html";
import { signInForm } from "./sign-in";

const TIGER = String.raw`
    /\_____________/\
   /  \  \ ||| /  /  \
   \__/   \ | /   \__/
   |==   __   __   ==|
   |=   ( o) (o )   =|
   |==     ___     ==|
    \=  -- \ / --  =/
     \  -- _|_ -- /
      \=  '---' =/
       \__|||||_/
`;

export function landing(): Response {
  return page(html`<div class="landing">
<header><strong>Hobbes</strong><button type="button" popovertarget="sign-in">Sign in</button></header>
<main>
<pre aria-hidden="true">${TIGER}</pre>
<h1>Hobbes hunts down what’s wrong with your website.</h1>
<p>Speed, accessibility, best practices, and SEO. Your first scan is free.</p>
<button type="button" class="primary" popovertarget="sign-in">Scan your site</button>
</main>
<dialog popover id="sign-in" aria-label="Sign in">${signInForm()}</dialog>
</div>`);
}
```

### `src/sites.ts`

```ts
import { getAgentByName } from "agents";
import type { Role, User } from "./auth";
import { type Html, html, page, redirect } from "./html";

/** `sites.latest_score_json`: each category's latest score, 0 to 100. */
export type LatestScore = { performance: number; accessibility: number; bestPractices: number; seo: number };

// Each category's share of the one score on the Sites screen, out of 100.
const WEIGHTS: LatestScore = { performance: 35, accessibility: 30, seo: 20, bestPractices: 15 };

/** Rounded down, so only a site with four perfect categories shows 100. */
export function blendedScore(score: LatestScore): number {
  const keys = Object.keys(WEIGHTS) as (keyof LatestScore)[];
  return Math.floor(keys.reduce((sum, key) => sum + WEIGHTS[key] * score[key], 0) / 100);
}

// Provisional: both will vary by plan once billing exists.
const MAX_SITES = 10;
const ADDS_PER_DAY = 20;
const DAY_MS = 86_400_000;

const PRIVATE_SUFFIX = /\.(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion|arpa)$/;

/** The site's origin, or null if the text isn't a public website's address. */
export function siteOrigin(input: string): string | null {
  const text = input.trim();
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(withScheme)) return null;
  const url = new URL(withScheme);
  const host = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port || url.username || url.password) return null;
  // The parser turns every spelling of an IPv4 address (0x7f.1, 2130706433) into dotted form.
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (!host.includes(".") || PRIVATE_SUFFIX.test(host)) return null;
  return `${url.protocol}//${host}`;
}

type SiteRow = { id: string; url: string; role: Role; score: string | null; latestRunAt: string | null };

function siteRow(site: SiteRow): Html {
  const name = site.url.replace("https://", "");
  // Adding a site starts its first scan, so a site with no finished run is still being scanned.
  const score = site.score ? blendedScore(JSON.parse(site.score) as LatestScore) : site.latestRunAt ? "Scan failed" : "Scanning";
  const remove = html`<button type="button" class="quiet" popovertarget="remove-${site.id}" aria-label="Remove ${name}">Remove</button>
<dialog popover id="remove-${site.id}" aria-labelledby="remove-${site.id}-title"><h2 id="remove-${site.id}-title">Remove ${name} and its results?</h2>
<form method="post" action="/sites/remove"><input type="hidden" name="site" value="${site.id}"><button>Remove</button></form></dialog>`;
  return html`<tr><th scope="row">${name}</th><td>${score}</td><td>${site.role === "owner" ? remove : ""}</td></tr>`;
}

export async function sitesScreen(env: Env, user: User, failed?: { url: string; error: string }): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.url, m.role, s.latest_score_json AS score, s.latest_run_at AS latestRunAt
       FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ? ORDER BY s.created_at DESC`,
  )
    .bind(user.id)
    .all<SiteRow>();
  return page(
    html`<header><h1>Sites</h1><form method="post" action="/sign-out"><button class="quiet">Sign out</button></form></header>
<main>
<form class="add" method="post" action="/sites">
<input name="url" value="${failed?.url ?? ""}" aria-label="Website" placeholder="yourstore.com" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="2048" required autofocus>
<button>Add site</button>
</form>
${failed ? html`<p role="alert">${failed.error}</p>` : ""}
${results.length ? html`<table><thead><tr><th scope="col">Site</th><th scope="col">Score</th><td></td></tr></thead><tbody>${results.map(siteRow)}</tbody></table>` : ""}
</main>`,
    failed ? 400 : 200,
  );
}

export async function addSite(request: Request, env: Env, user: User): Promise<Response> {
  const input = String((await request.formData()).get("url") ?? "");
  const url = siteOrigin(input);
  if (!url) return sitesScreen(env, user, { url: input, error: "Enter a public website's address." });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const dayAgo = new Date(Date.now() - DAY_MS).toISOString();
  // One transaction, and the duplicate check, both limits, and the insert are one statement, so two
  // submits at once can't both get through.
  const [, inserted, , listed, kept] = await env.DB.batch<{ n: number }>([
    env.DB.prepare("DELETE FROM sites WHERE removed_at IS NOT NULL AND created_at <= ?").bind(dayAgo),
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
  if (inserted!.meta.changes) {
    try {
      await (await getAgentByName(env.SITE_AGENT, id)).startAnalysis("signup");
    } catch (error) {
      // The site is added either way. startAnalysis has already marked the run failed.
      console.error(`First scan of site ${id} couldn't start:`, error);
    }
  } else if (!listed!.results[0]!.n) {
    const full = kept!.results[0]!.n >= MAX_SITES;
    return sitesScreen(env, user, {
      url: input,
      error: full ? `You have ${MAX_SITES} sites. Remove one to add another.` : "Too many new sites today. Try again tomorrow.",
    });
  }
  return redirect("/");
}

export async function removeSite(request: Request, env: Env, user: User): Promise<Response> {
  const id = String((await request.formData()).get("site") ?? "");
  // Only an Owner's request marks the site removed, and only a removed site loses its memberships.
  const [removed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE sites SET removed_at = ?1 WHERE id = ?2
          AND EXISTS (SELECT 1 FROM memberships WHERE site_id = ?2 AND user_id = ?3 AND role = 'owner')`,
    ).bind(new Date().toISOString(), id, user.id),
    env.DB.prepare(
      "DELETE FROM memberships WHERE site_id = ?1 AND EXISTS (SELECT 1 FROM sites WHERE id = ?1 AND removed_at IS NOT NULL)",
    ).bind(id),
  ]);
  if (removed!.meta.changes) await (await getAgentByName(env.SITE_AGENT, id)).remove();
  return redirect("/");
}
```

### `src/index.ts`: routes, after `checkOrigin`

```ts
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case "GET /": {
      const user = await currentUser(request, env);
      return user ? sitesScreen(env, user) : landing();
    }
    case "GET /sign-in":
      return signInScreen();
    case "POST /sign-in":
      return sendCode(request, env);
    case "GET /sign-in/code":
      return codeScreen(request, env);
    case "POST /sign-in/code":
      return verifyCode(request, env);
    case "GET /sign-in/github":
      return toGitHub(env);
    case "GET /sign-in/github/callback":
      return gitHubCallback(request, env);
    case "POST /sign-out":
      return signOut(request, env);
    case "POST /sites": {
      const user = await currentUser(request, env);
      return user ? addSite(request, env, user) : redirect("/sign-in");
    }
    case "POST /sites/remove": {
      const user = await currentUser(request, env);
      return user ? removeSite(request, env, user) : redirect("/sign-in");
    }
  }
```

Don't add a `Referrer-Policy: no-referrer` header to these pages. It makes browsers send `Origin: null` on form posts, and `checkOrigin` would refuse every form.

### `public/style.css`

```css
:root {
  color-scheme: light dark;
  --text: light-dark(#1d1d1f, #f5f5f7);
  --muted: light-dark(#6e6e73, #98989d);
  --line: light-dark(#d2d2d7, #3a3a3c);
  --error: light-dark(#b3261e, #ff8a80);
  font: 16px/1.5 system-ui, sans-serif;
  color: var(--text);
  background: light-dark(#fff, #161617);
}
* { box-sizing: border-box; }
body { max-width: 56rem; margin: 0 auto; padding: 2rem 1.25rem; }
h1 { font-size: 1.375rem; font-weight: 600; margin: 0; overflow-wrap: anywhere; }
header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; }
input, button, .button { font: inherit; min-height: 2.75rem; padding: 0 0.875rem; border-radius: 0.5rem; border: 1px solid var(--line); }
input { width: 100%; background: transparent; color: inherit; }
button, .button { display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; color: inherit; background: transparent; text-decoration: none; cursor: pointer; }
form button, .primary { background: var(--text); color: light-dark(#fff, #161617); border-color: var(--text); }
form button.quiet, .quiet { background: transparent; color: var(--muted); border-color: transparent; }
a { color: inherit; }
:focus-visible { outline: 2px solid light-dark(#0066cc, #4da3ff); outline-offset: 2px; }
[role="alert"] { color: var(--error); margin: 0; }
.sign-in { max-width: 20rem; margin: 20vh auto 0; display: grid; gap: 0.75rem; }
.sign-in form { display: grid; gap: 0.75rem; }
.add { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
table { width: 100%; border-collapse: collapse; margin-top: 1.5rem; font-variant-numeric: tabular-nums; }
th, td { padding: 0.75rem 0.5rem; border-bottom: 1px solid var(--line); text-align: right; font-weight: 400; }
td { white-space: nowrap; }
th:first-child { text-align: left; padding-left: 0; overflow-wrap: anywhere; }
thead th { color: var(--muted); font-size: 0.875rem; }
dialog h2 { white-space: normal; font-size: 1rem; font-weight: 600; margin: 0 0 1rem; overflow-wrap: anywhere; }
dialog { text-align: left; width: min(20rem, calc(100vw - 2.5rem)); padding: 1.25rem; color: inherit; background: light-dark(#fff, #161617); border: 1px solid var(--line); border-radius: 0.75rem; }
dialog::backdrop { background: rgb(0 0 0 / 0.6); }
dialog form { display: grid; gap: 0.75rem; }
dialog .button { width: 100%; margin-top: 0.75rem; }

/* The landing page is always dark: :root's light-dark() colors follow color-scheme. */
:root:has(.landing) { color-scheme: dark; --accent: #ff8a1f; background: #0b0b0c; }
.landing { font-family: ui-monospace, Menlo, Consolas, monospace; }
.landing main { padding-top: 10vh; display: grid; gap: 1.25rem; justify-items: center; text-align: center; }
.landing pre { margin: 0; color: var(--accent); font: 700 clamp(0.75rem, 3.5vw, 1.125rem)/1.15 ui-monospace, Menlo, Consolas, monospace; text-align: left; text-shadow: 0 0 1rem rgb(255 138 31 / 0.45); }
.landing h1 { max-width: 22ch; text-wrap: balance; font-size: clamp(1.5rem, 6vw, 2.5rem); line-height: 1.15; }
.landing p { margin: 0; }
.landing .primary { background: var(--accent); border-color: var(--accent); color: #0b0b0c; }
@media (max-width: 36rem) {
  .landing main { padding-top: 2rem; }
}
```

## Verification

### Success State checks (from `docs/01-goal.md`)

- [ ] A new user enters a URL and sees a scorecard with findings, with no repo connected. *(This feature covers signing up and entering the URL. The scorecard and findings come with the next two features.)*

From Business Rules: **every limit is enforced server-side**, and the banned-word check runs on emails.

### Tests

- [ ] **HTML**: values are escaped, nested `html` isn't, and a page carries the Content Security Policy.
- [ ] **Sessions**: a malformed token gets `401`; a new session works; signing out ends it, closes only that session's socket with `4001`, and clears the cookie.
- [ ] **Email**: text with a banned word throws and sends nothing.
- [ ] **Codes**: a new email creates one user, and the same email in other capitals finds that user. Two parallel correct submits make one session. Of 8 parallel wrong guesses, 5 are checked, and then the right code fails. A code fails from another browser and after 10 minutes. The 11th code in a day and the 11th request a minute from one IP get `429`. A failed send leaves no row.
- [ ] **GitHub**: links to an existing email account; finds the user by ID after their GitHub email changes; refuses an unverified email, a wrong `state` (before calling GitHub), and a refused code.
- [ ] **Landing**: signed out, `/` offers sign-in and says the first scan is free; signed in, `/` shows Sites.
- [ ] **Sites**: two submits of one URL at once make one site and one Owner membership; another user's sites never show; the accepted and rejected URL lists pass.
- [ ] **Scans**: adding a site starts one `signup` run; the row shows "Scanning", then "Scan failed" or the score.
- [ ] **Score**: four 100s make 100; 99 performance and the rest 100 makes 99; the example in The score makes 73.
- [ ] **Limits**: of 12 parallel adds, 10 succeed; the 21st add in a day fails even after removals, and works again a day later.
- [ ] **Removal**: an Owner's removal closes open sockets with `4004`, hides the site from every member, and makes its API return `404`; a Member's does nothing.
- [ ] **Routes**: the whole path from email to a listed site through `exports.default.fetch`; `POST /sites` signed out goes to `/sign-in`; a form post with a foreign `Origin` gets `403`.
- [ ] **Banned words**: the six new source files join the list in `test/banned-words.test.ts`.

Three things to know when writing them:
- Mock GitHub with `vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(…))`. A `Response` built outside the callback fails with "Cannot perform I/O on behalf of a different request".
- Give each code request its own `CF-Connecting-IP`, or the per-IP limit stops the file partway.
- Use `mockMeasure()` (`test/helpers.ts`) where the scan isn't the subject. Without it, every added site logs a failed run.

### Commands

> **Use Chrome or Firefox for local work, never Safari.** Safari drops `Secure` cookies on `http://localhost`, so sign-in looks broken: the code is accepted and you land back on the signed-out page. The deployed site is HTTPS and works in Safari.

- [ ] `npm run typecheck && npm test`
- [ ] `npm run db:migrate:local`, then `npm run dev`, then sign up in Chrome or Firefox at `http://localhost:8790` with the code printed in the terminal.

## Risks

| Risk | Mitigation |
| --- | --- |
| The domain isn't ready | You're setting up a real one: steps 1 to 3 under Your steps. Until then, build and test locally, where email goes to the terminal |
| The landing page promises a free scan that can't finish yet | Nothing goes public until *First scan* ships (decision 4) |
| The name and tiger resemble *Calvin and Hobbes* | Original art only, and a lawyer's check before launch (decision 2) |
| New Email Service accounts start with a low daily sending limit, and someone could use it up from many IPs, which blocks email sign-in | GitHub sign-in keeps working. Add Cloudflare Turnstile to the email form if it happens. Resend isn't cheaper, and its free plan stops at 100 emails a day |
| Someone can use up another person's 10 codes for the day | That person can use GitHub, or an existing session, which lasts 30 days |
| A public hostname can point to a private address, and the URL check can't see that | Three checks, one here and two in *First scan*. See Private addresses |
| The Workers rate limit is per Cloudflare location and approximate | It only slows abuse. The limits that matter (codes per address, tries per code, sites per user) are exact, in D1. No more work needed |
| **Safari doesn't keep `Secure` cookies on `http://localhost`** | **Use Chrome or Firefox for local work.** The warning is under Commands, in the browser check, and goes in `AGENTS.md`. The deployed site is HTTPS |
| A site is added but its scan can't start | The error is logged and the site stays listed. Removing and adding it again starts a new scan |

## Your steps before this works in production

None of these block the build, and I won't touch your accounts without asking. Do them in order. Where you see `YOUR-DOMAIN`, type the domain you bought, such as `hobbescheck.com`. Run every command in Terminal, after `cd ~/Documents/hobbes`.

**1. Buy the domain** (about 5 minutes)
1. Go to [dash.cloudflare.com](https://dash.cloudflare.com) and sign in to the account that has the `hobbes` Worker.
2. Open **Register domains**, search for the name, and check the yearly price before you click **Purchase**.
3. Fill in your contact details and click **Complete purchase**.
4. Open the verification email and click its link. If you skip this, the domain gets put on hold.
- **Done when** the domain is listed in your Cloudflare account. Buying it there puts it on Cloudflare DNS, which email needs.

**2. Turn on the paid plan** (about 2 minutes)
1. In the dashboard's left menu, open **Compute → Workers plans**. Older menus call it **Workers & Pages → Plans**.
2. If the current plan isn't already **Paid**, choose **Paid**, click **Select plan**, and add a card if asked. It's $5 a month.
- **Done when** the page shows Paid as your current plan.

**3. Turn on email** (about 5 minutes, then up to 15 of waiting)
1. In the dashboard, go to **Compute → Email Service → Email Sending**.
2. Click **Onboard Domain**, choose `YOUR-DOMAIN`, and click **Done**. Cloudflare adds the DNS records for you.
- **Done when** the domain's **Settings** tab lists its DNS records with no errors.

**4. Create the GitHub App** (about 5 minutes)
1. On GitHub, click your profile picture, then **Settings → Developer settings → GitHub Apps → New GitHub App**.
2. **GitHub App name**: `Hobbes`. If it's taken, try `Hobbes Check`. Users see this name.
3. **Homepage URL**: `https://YOUR-DOMAIN`
4. **Callback URL**: `https://YOUR-DOMAIN/sign-in/github/callback`
5. Click **Add callback URL** and add `http://localhost:8790/sign-in/github/callback`.
6. Under **Webhook**, untick **Active**.
7. Under **Permissions → Account permissions**, set **Email addresses** to **Read-only**. Leave everything else on **No access**.
8. Under **Where can this GitHub App be installed?**, choose **Any account**.
9. Click **Create GitHub App**.
10. On the next page, copy the **Client ID**. It isn't the App ID.
11. Click **Generate a new client secret** and copy it now, because GitHub shows it once.
- **Done when** you have the client ID and the client secret.

**5. Store the secret** (about 2 minutes)
1. Run `npx wrangler secret put GITHUB_CLIENT_SECRET`, paste the secret, and press Enter. If a browser opens, sign in to Cloudflare and click **Allow**.
2. Open the file `.dev.vars` in the `hobbes` folder, or create it, and add one line: `GITHUB_CLIENT_SECRET=` followed by the secret. Git ignores this file.
- **Done when** `npx wrangler secret list` shows `GITHUB_CLIENT_SECRET`.
- **Never paste the secret into chat, a doc, or `wrangler.jsonc`.**

**6. Send me the domain and the client ID**
- Neither is secret. I'll make the `wrangler.jsonc` edits listed under Code, run the checks, and commit.

**7. Deploy** (about 3 minutes, and **only after *First scan* ships**)
1. Run `npx wrangler d1 migrations apply hobbes --remote` and answer `y`.
2. Run `npx wrangler deploy`.
- **Done when** `https://YOUR-DOMAIN` shows the tiger. A new domain can take a few minutes.

**8. Try it** (about 3 minutes)
1. Click **Scan your site**, enter your email, and type the code you receive. Check spam if it isn't there in a minute.
2. Add a site, then sign out.
3. Sign in with **Continue with GitHub**. If your GitHub primary email is the one you used in step 1, you should see the same site.
- **If something fails**, run `npx wrangler tail`, try again, and send me what it prints.

If the app ever moves to another domain, `routes`, `APP_ORIGIN`, `EMAIL_FROM`, and the GitHub callback URL all change together.

## Checklist

### Phase 1: Pages and sessions
- [ ] HTML and page helper
- [ ] Stylesheet
- [ ] Create and read sessions
- [ ] Close a session's sockets
- [ ] Sign out

### Phase 2: Email codes
- [ ] Settings
- [ ] Send email
- [ ] Code sign-in
- [ ] Landing page

### Phase 3: GitHub
- [ ] GitHub sign-in

### Phase 4: Sites
- [ ] Add, scan, and list sites
- [ ] Remove a site

### Phase 5: Connect and check
- [ ] Routes
- [ ] Browser check
- [ ] Hand-off

## Task cards

Do them in order. Each uses the code in this plan. The sign-in, GitHub, and sites tests call the handlers directly with `new Request(...)` and `env`, because the routes come last.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 1, HTML and page helper
- Goal: one template tag builds HTML with every value escaped, and one function wraps it in a page.
- Files: `src/html.ts` (new), `test/html.test.ts` (new)
- Steps:
  1. Write the HTML tests from Verification and see them fail.
  2. Write `src/html.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/html.test.ts`
- Done when: the tests pass.
- Out of scope: routes, screens. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 1, stylesheet
- Goal: the Worker serves `/style.css` as a static file.
- Files: `public/style.css` (new), `wrangler.jsonc`
- Steps:
  1. Write `public/style.css` as in this plan.
  2. Add the `assets` entry to `wrangler.jsonc`.
- Check: `npm test`, then `npm run dev` and `curl -sI localhost:8790/style.css`
- Done when: the tests pass and `curl` shows `200` with `Content-Type: text/css`.
- Out of scope: an `ASSETS` binding, other `wrangler.jsonc` settings. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 1, create and read sessions
- Goal: the Worker can create a session and find its user, and malformed tokens never reach D1.
- Files: `src/auth.ts`, `test/helpers.ts`, `test/auth.test.ts`
- Steps:
  1. Add tests to `test/auth.test.ts`: the cookie from `startSession` works on `GET /api/sites/:id` and with `currentUser`; a malformed token returns `401` without calling `env.DB.prepare` (spy on it).
  2. In `src/auth.ts`, add `newToken`, `readToken`, `cookie`, `currentUser`, and `startSession` as in this plan. Remove `readCookie`. Add `sessionId` to `Member`.
  3. In `test/helpers.ts`, make `seedUser`'s token with `newToken()`.
- Check: `npm run typecheck && npm test`
- Done when: the new and existing tests pass.
- Out of scope: `signOut`, routes. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 1, close a session's sockets
- Goal: the site agent can close every socket opened by one session.
- Files: `src/site-agent.ts`, `src/index.ts`, `test/agent.test.ts`
- Steps:
  1. Add a test: connect two members, call `closeSession(await hashToken(token))` for one, and see only that socket close with `4001`.
  2. Add `SESSION_ID_HEADER`, the connection's `sessionId`, and `closeSession()` as in this plan.
  3. In `guardAgent`, set `SESSION_ID_HEADER` from `member.sessionId`.
- Check: `npm run typecheck && npm test`
- Done when: the new and existing tests pass.
- Out of scope: `@callable` methods, the expiry check in `setState`. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 1, sign out
- Goal: signing out deletes the session, closes its sockets, and clears the cookie.
- Files: `src/auth.ts`, `test/auth.test.ts`
- Steps:
  1. Add a test that calls `signOut(request, env)` directly: the session's socket closes with `4001`, another member's stays open, the old cookie gets `401`, and the response clears the cookie.
  2. Add `signOut` as in this plan.
- Check: `npm run typecheck && npm test`
- Done when: the new and existing tests pass.
- Out of scope: the `/sign-out` route. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 2, settings
- Goal: the Worker has an email binding and the GitHub settings, with types.
- Files: `wrangler.jsonc`, `worker-configuration.d.ts`, `vitest.config.ts`, `package.json`
- Steps:
  1. Add `send_email`, `secrets`, `EMAIL_FROM`, and `GITHUB_CLIENT_ID` to `wrangler.jsonc` as in this plan. Keep the existing `APP_ORIGIN`.
  2. Set the fake `GITHUB_CLIENT_SECRET` in `vitest.config.ts`.
  3. Add `--host localhost:8790` to the `dev` script in `package.json`.
  4. Run `npm run types`.
- Check: `npm run typecheck && npm test`
- Done when: both pass, `Env` has `EMAIL`, `EMAIL_FROM`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET`, and the test output has no "Missing required secrets" warning.
- Out of scope: real values, `routes`, `wrangler secret put`, anything on the Cloudflare account. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 2, send email
- Goal: one function sends every email and refuses banned words.
- Files: `src/email.ts` (new), `test/email.test.ts` (new)
- Steps:
  1. Write tests with `vi.spyOn(env.EMAIL, "send")`: clean text is sent from `EMAIL_FROM`; a banned word in the subject or the text throws and sends nothing.
  2. Write `src/email.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/email.test.ts`
- Done when: the tests pass.
- Out of scope: HTML emails, retries. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 2, code sign-in
- Goal: a user signs up or signs in with a 6-digit code sent by email.
- Files: `migrations/0003_sign_in_codes.sql` (new), `src/sign-in.ts` (new), `test/sign-in.test.ts` (new)
- Steps:
  1. Write the migration as in this plan.
  2. Write the Codes tests from Verification and see them fail. Call `sendCode`, `codeScreen`, and `verifyCode` directly. For the 10-minute test, set the row's `created_at` back.
  3. Write `src/sign-in.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/sign-in.test.ts`
- Done when: the tests pass.
- Out of scope: `src/index.ts`, remote migrations. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 2, landing page
- Goal: a signed-out visitor sees what Hobbes does and can sign in from a dialog.
- Files: `src/landing.ts` (new), `test/landing.test.ts` (new)
- Steps:
  1. Write a test that calls `landing()` and sees it fail: the page has two buttons that open the `sign-in` dialog, the email form, the GitHub link, and "Your first scan is free."
  2. Write `src/landing.ts` as in this plan. Copy the tiger exactly.
- Check: `npm run typecheck && npx vitest run test/landing.test.ts`
- Done when: the test passes.
- Out of scope: routes, images, scripts, more sections. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 3, GitHub sign-in
- Goal: a user signs up or signs in with GitHub and lands in the same account as their email.
- Files: `src/github.ts` (new), `test/github.test.ts` (new)
- Steps:
  1. Write the GitHub tests from Verification with a mocked `fetch` and see them fail. Call `toGitHub` and `gitHubCallback` directly.
  2. Write `src/github.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/github.test.ts`
- Done when: the tests pass.
- Out of scope: storing tokens, repo permissions, webhooks. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 4, add, scan, and list sites
- Goal: a signed-in user adds a site by URL, its first scan starts, and they see every site they belong to with its score.
- Files: `migrations/0004_site_limits.sql` (new), `src/sites.ts` (new), `test/sites.test.ts` (new)
- Steps:
  1. Write the migration as in this plan.
  2. Write the Sites, Scans, and Score tests from Verification, and the Limits test for 12 parallel adds, and see them fail. Accept `https://Shop.com/a?b#c`, `shop.com.`, `bücher.de`, `x.com:443`, `hazel.myshopify.com`, and `http://shop.com`. Reject an empty string, `shop`, `http://0x7f.1`, `http://2130706433`, `169.254.169.254`, `[::1]`, `localhost:3000`, `https://u:p@x.com`, `ftp://x.com`, `javascript:alert(1)`, `mailto:a@b.c`, `x.com:8443`, `a.internal`, `a.local.`, and `http://1.2.3.4.`.
  3. Write `src/sites.ts` as in this plan, without `removeSite`.
- Check: `npm run typecheck && npx vitest run test/sites.test.ts`
- Done when: the tests pass.
- Out of scope: making `measure` work, removing a site, a page per site. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 4, remove a site
- Goal: an Owner removes a site, and its access, sockets, and stored data go with it.
- Files: `src/sites.ts`, `src/site-agent.ts`, `test/sites.test.ts`
- Steps:
  1. Write the Removal tests and the daily-limit test from Verification and see them fail. For "a day later", set the rows' `created_at` back.
  2. Add `remove()` to the site agent and `removeSite` to `src/sites.ts` as in this plan.
- Check: `npm run typecheck && npm test`
- Done when: the new and existing tests pass.
- Out of scope: the `/sites/remove` route, deleting R2 files (nothing writes them yet). Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, routes
- Goal: every screen and form is reachable.
- Files: `src/index.ts`, `test/routes.test.ts` (new), `test/banned-words.test.ts`
- Steps:
  1. Write the Routes tests from Verification and see them fail.
  2. Add the `switch` to `route()`, after `checkOrigin` and before the `/api/sites` routes.
  3. Add `email`, `github`, `html`, `landing`, `sign-in`, and `sites` to the source list in `test/banned-words.test.ts`.
- Check: `npm run typecheck && npm test`
- Done when: all tests pass.
- Out of scope: changes to the `/api` and `/agents` routes. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, browser check
- Goal: the whole flow works and looks right in a real browser.
- Files: `public/style.css`, only if a screen looks wrong
- Steps:
  1. Run `npm run db:migrate:local`, then `npm run dev`.
  2. Open `http://localhost:8790` **in Chrome or Firefox, not Safari**. Open the dialog from both buttons and close it with Escape. Sign up with an email and the code in the terminal, add a site, enter a bad URL, remove the site, and sign out. "Scan failed" is expected until *First scan* ships.
  3. Look at the landing page, its dialog, `/sign-in`, the code screen, and Sites at 375 px and 1280 px wide, in light and dark mode, and use them with only the keyboard.
- Check: every screen at `http://localhost:8790`
- Done when: every step works, nothing overflows, and focus is always visible.
- Out of scope: GitHub sign-in, unless the GitHub App exists. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, hand-off
- Goal: the scope is ticked, and later features know what this one left them.
- Files: `docs/04-scope.md`, `docs/14-sign-up-and-add-site-plan.md`, `AGENTS.md`
- Steps:
  1. Run `npm run typecheck && npm test`.
  2. Tick this feature in `docs/04-scope.md`. Under *First scan with live progress*, note that: `addSite` already starts the run, so it only has to make `measure` work; it writes `sites.latest_score_json` in the `LatestScore` shape (`src/sites.ts`) before the run is marked complete, each number being the average of that category's medians across pages and devices; it does steps 2 and 3 of Private addresses in this plan; removing a site must also delete its R2 files and stop a running scan; and the app can't go public until it ships.
  3. Under *Scorecard and Findings screens*, note that it links each row on the Sites screen to its site, and builds pages with `html` and `page` (`src/html.ts`).
  4. Add a feature before *Team and roles*: **Auth provider**, which moves sign-in and sessions to a hosted provider and matches accounts by verified email. Depends on this feature, size M. Note that it replaces `docs/02-research.md` Q2.
  5. In `AGENTS.md`, add `public/` and the screens to Layout, and the Safari warning beside the dev command.
  6. Tick everything done in this plan.
- Check: `npm run typecheck && npm test`
- Done when: both pass, and the notes are in.
- Out of scope: the steps under "Your steps before this works in production". Don't push.
