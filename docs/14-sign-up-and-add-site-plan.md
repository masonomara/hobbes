# Sign up and add a site plan

Feature: **Sign up and add a site** (`docs/04-scope.md`, Phase 1): "email-code and GitHub sign-in, enter a URL, and the Sites screen listing every site the user belongs to with its latest score." Depends on *Site foundation*. Size M.

Written 2026-12-09 from `docs/01-goal.md`, `docs/04-scope.md`, `docs/07-security-review.md`, and the code in `src/`, `test/`, and `migrations/`. I built a throwaway draft outside the repo to test the approach. It type-checked, its tests and the existing ones passed (107), and it ran under `wrangler dev`. The code below comes from that draft, which is deleted. Real GitHub sign-in and real email delivery are untested, because both need accounts only you can set up.

[NOTE: I want this to be as perfect as linear’s website or apple notes. Simple purpose, simple design, simple architecture, simple implementation.  Every decision should elevate the user experience (UX), the developer experience (DX), and agent experience (AX) at once, without breaking anything]

## Decisions for you

Each has a default, and the plan uses it. Add a `NOTE:` to change one.

1. **The UI is HTML rendered by the Worker, with no React and no client JavaScript.** This sets the pattern for every later screen, so it's the one to check first. See Approach. [NOTE: I would prefer to use Next if it isnt a huge lift]
2. **The sending domain is open.** Cloudflare Email Service only sends from a domain on Cloudflare DNS. `hobbes.com` uses Namecheap's nameservers today (checked 2026-12-09). Do you own it, and can it move to Cloudflare DNS? If not, name another domain. This blocks real email, not the build. [NOTE: I need another domain, how does "hobbesaudit.com or hobbescheck.com sound? any other suggestions?]
3. **"Latest score" is four numbers**: performance, accessibility, best practices, SEO. One blended number would need a formula nobody has decided. [NOTE: I like the blended score idea, jsut make the formula yourself]
4. **Adding a site doesn't start a scan yet.** `measure` always fails today (`src/analysis-workflow.ts:13`), so every new site would show a failure. *First scan with live progress* adds the call. [NOTE: fix this]

## What exists today

- `src/auth.ts` checks sessions and membership, but nothing creates a session. Tests insert them (`test/helpers.ts`). [NOTE: correct]
- D1 has `users` (with `github_user_id`), `sessions`, `sites` (with `latest_score_json`, which nothing reads or writes), and `memberships` (`migrations/0001_init.sql`, `0002_session_expiry_ms.sql`). [NOTE: feel free to edit d1 freely]
- `src/index.ts` has three routes, all for a known site. There is no page, no stylesheet, and no email.
- Earlier docs left four jobs for this feature: [NOTE: correct, do all these jobs]
  - Drop malformed session tokens before they cost a D1 read (`docs/07-security-review.md`, item 2).
  - Close a signed-out session's open sockets (same doc, item 3).
  - Reject private and loopback URLs when a site is added (`docs/08-measurement-container-plan.md`, Risks).
  - Run `bannedWords()` on every email before it goes out (`docs/04-scope.md`, *Banned-word check*).

## Approach

### Screens

| Path | Shows |
| --- | --- |
| `GET /`, signed out | Email field, **Continue**, **Continue with GitHub** [NOTE: add a quickly built "minimalist digital retro-techno-ASCII tiger aesthetic" marketing one-pager with sign in, I think the email field, continuek and continue with github shoudl be a modal triggered by a button in the header and the hero section] |
| `GET /sign-in/code` | "Enter the code sent to you@shop.com", code field, **Continue**, "Start over" [NOTE: that works] |
| `GET /`, signed in | **Sites**: a URL field with **Add site**, then the table of sites, newest first, and **Sign out** [NOTE: that works] |

Signing up and signing in are the same action. A new user goes from email, to code, to a focused URL field. An error shows next to the field and keeps what was typed. There are no taglines or helper text (Experience Principles). On a phone, each site's name sits on its own line above its scores.

### Why server-rendered HTML

- These screens are forms and a table. Plain forms need no build step, client bundle, or new package.
- Every screen can be tested in the existing Workers test setup. The repo has no browser test setup.
- With no scripts, the Content Security Policy can block all of them. That matters once findings quote text from customers' sites.
- Later live screens can add one small script that listens to the site's WebSocket and reloads the changed part.

A small `html` template tag escapes every value. CSS is one static file in `public/`, served without running the Worker.

[NOTE: I would like to consider Next.js but ultimaitely if its too much overhead its nfine to not do next.js, your call]

### Email codes

`POST /sign-in` makes a 6-digit code and a random browser token. The token goes into a 10-minute cookie. D1 stores only hashes of the token and of the token plus the code.

- **A code works only in the browser that asked for it.** A code read out to someone else is useless to them.
- **A leaked table can't be searched for codes**, because each hash also covers the browser token.
- **Limits, all enforced on the server**: 10 minutes, 5 tries per code, 10 codes per address per day, and 10 code requests a minute per IP. That allows at most 50 guesses a day at one address, a 1 in 20,000 chance per day.
- **A code works once.** Checks and updates share one SQL statement, so parallel requests can't get around them.

Email goes through Cloudflare Email Service, a binding on the Worker. It needs the Workers Paid plan: 3,000 emails a month included, then $0.35 per 1,000 ([pricing](https://developers.cloudflare.com/email-service/platform/pricing/)). `wrangler dev` prints the email instead of sending it. [NOTE: im open to using resend for emails if its cheaper and not too much overhead]

### GitHub

Sign-in uses the GitHub App that Phase 2 will install on repos (decided, `docs/02-research.md` Q2). It follows GitHub's [web flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) with PKCE and `state`.

- Hobbes looks up the user by GitHub ID first, then by the primary **verified** email. Someone who signed up by email code and later uses GitHub lands in the same account.
- An unverified email is refused, because it could belong to someone else.
- The GitHub token is used for two reads and never stored.

### Sessions

A session lasts 30 days, in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Signing out deletes the row and closes that session's sockets on each of the user's sites. Other devices stay signed in.

### Adding a site

Hobbes keeps only the origin: `Hazel-Shop.com/a?b` becomes `https://hazel-shop.com`. It rejects IP addresses, ports, usernames, single-word hosts, and private suffixes such as `.local`. The site and its Owner membership are written in one transaction. Adding the same URL twice keeps one site. Two different users can each add the same URL, and their sites stay separate.

## Alternatives rejected

- **React with Vite.** It adds a build, a client bundle, a JSON API per screen, and a second test setup for two forms and a table. Revisit if a screen needs heavy interaction, such as UX Swarm's step replay. [NOTE: why this over next.js? I'm open to react with vite honestlyand the admin screen will eventually be more interacion-rich, but for this pahse if html is simpler thats fine]
- **Hono.** Its JSX would replace the 15-line `html` tag, and its router a `switch`. Not worth a dependency yet.
- **An auth library or hosted auth.** Hobbes already owns its tables and session check, and `docs/02-research.md` Q2 chose no auth provider. [NOTE: we shoudl definitely have an auth provider, i dont want to be in charge of that, but we can do it at a later stage for the sake of standign this up]
- **Magic links.** Mail scanners open links and use them up, and a link can open in the wrong browser.
- **Resend or Postmark.** Another vendor and API key for what a Cloudflare binding does. They're the fallback if Email Service won't work with your domain.
- **8-digit codes.** Harder to type, and the limits already make 6 digits safe enough.
- **Letting a visitor scan a URL before signing up.** The goal's flow is sign up, then enter a URL, and an anonymous scan would let anyone spend container time. [NOTE: correct, but lets make a point on the hero screen where the first scan is free]
- **Checking that the site responds before adding it.** Shopify blocks some bots, so a good site could be refused. The first scan reports it instead.

## Files

| File | Change |
| --- | --- |
| `src/html.ts` | New: `html`, `page`, `redirect` |
| `src/email.ts` | New: `sendEmail`, the only place that sends email |
| `src/sign-in.ts` | New: email-code screens and handlers |
| `src/github.ts` | New: GitHub sign-in |
| `src/sites.ts` | New: URL check, add a site, Sites screen |
| `src/auth.ts` | Create and end sessions; stricter cookie read |
| `src/site-agent.ts` | Remember each socket's session; `closeSession()` |
| `src/index.ts` | New routes; pass the session ID to the agent |
| `public/style.css` | New |
| `migrations/0003_sign_in_codes.sql` | New table |
| `wrangler.jsonc`, `worker-configuration.d.ts`, `vitest.config.ts` | Assets, email binding, GitHub settings |
| `test/html.test.ts`, `test/email.test.ts`, `test/sign-in.test.ts`, `test/github.test.ts`, `test/sites.test.ts`, `test/routes.test.ts` | New |
| `test/helpers.ts`, `test/auth.test.ts`, `test/agent.test.ts`, `test/banned-words.test.ts` | Extended |
| `docs/04-scope.md`, `AGENTS.md` | Tick the feature, hand-off notes, layout |

[NOTE: dont be attatched to any of these given we might use a JS framework to develop the site]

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

### `wrangler.jsonc`: additions

```jsonc
"assets": { "directory": "./public" },
"send_email": [{ "name": "EMAIL" }],
"secrets": { "required": ["GITHUB_CLIENT_SECRET"] },
"vars": {
  "APP_ORIGIN": "https://hobbes.mason-omara.workers.dev",
  "EMAIL_FROM": "hobbes@example.com",  // replaced once decision 2 is settled
  "GITHUB_CLIENT_ID": ""               // replaced once the GitHub App exists
}
```

`secrets.required` keeps the generated types the same on every machine. Tests have no `.dev.vars`, so `vitest.config.ts` sets a fake value above `export default`:

```ts
// wrangler.jsonc lists this secret as required, and tests have no .dev.vars.
process.env.GITHUB_CLIENT_SECRET ??= "test-secret";
```

### `src/html.ts`

```ts
class Html {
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
import { html, page, redirect } from "./html";

const CODE_COOKIE = "__Host-sign-in";
const CODE_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const DAY_MS = 86_400_000;
const CODES_PER_DAY = 10;
// Out of RATE_LIMITER's 300 a minute, on a key of its own: 10 codes a minute per IP.
const SEND_COST = 30;

export function signInScreen(opts: { email?: string; error?: string; status?: number } = {}): Response {
  return page(
    html`<main class="sign-in">
<h1>Hobbes</h1>
<form method="post" action="/sign-in">
<input type="email" name="email" value="${opts.email ?? ""}" aria-label="Email" placeholder="Email" autocomplete="email" maxlength="254" required autofocus>
${opts.error ? html`<p role="alert">${opts.error}</p>` : ""}
<button>Continue</button>
</form>
<a class="button" href="/sign-in/github">Continue with GitHub</a>
</main>`,
    opts.status,
  );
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
<a href="/">Start over</a>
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
  return row ? enterCode(row.email) : redirect("/");
}

export async function verifyCode(request: Request, env: Env): Promise<Response> {
  const token = readToken(request, CODE_COOKIE);
  if (!token) return redirect("/");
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

### `src/sites.ts`

```ts
import type { User } from "./auth";
import { html, page, redirect } from "./html";

/** `sites.latest_score_json`: each category's latest score, 0 to 100. */
export type LatestScore = { performance: number; accessibility: number; bestPractices: number; seo: number };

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

export async function sitesScreen(env: Env, user: User, failed?: { url: string; error: string }): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT s.url, s.latest_score_json AS score FROM memberships m JOIN sites s ON s.id = m.site_id
      WHERE m.user_id = ? ORDER BY s.created_at DESC`,
  )
    .bind(user.id)
    .all<{ url: string; score: string | null }>();
  const rows = results.map((site) => {
    const score = site.score === null ? null : (JSON.parse(site.score) as LatestScore);
    return html`<tr><th scope="row">${site.url.replace("https://", "")}</th>
<td>${score?.performance ?? "–"}</td><td>${score?.accessibility ?? "–"}</td><td>${score?.bestPractices ?? "–"}</td><td>${score?.seo ?? "–"}</td></tr>`;
  });
  return page(
    html`<header><h1>Sites</h1><form method="post" action="/sign-out"><button class="quiet">Sign out</button></form></header>
<main>
<form class="add" method="post" action="/sites">
<input name="url" value="${failed?.url ?? ""}" aria-label="Website" placeholder="yourstore.com" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="2048" required autofocus>
<button>Add site</button>
</form>
${failed ? html`<p role="alert">${failed.error}</p>` : ""}
${rows.length ? html`<table><thead><tr><th scope="col">Site</th><th scope="col">Performance</th><th scope="col">Accessibility</th><th scope="col">Best practices</th><th scope="col">SEO</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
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
  // One transaction. A second submit of the same URL finds the first one's site and inserts nothing.
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sites (id, url, created_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (
         SELECT 1 FROM memberships m JOIN sites s ON s.id = m.site_id WHERE m.user_id = ?4 AND s.url = ?2)`,
    ).bind(id, url, now, user.id),
    env.DB.prepare(
      "INSERT INTO memberships (site_id, user_id, role, created_at) SELECT id, ?, 'owner', ? FROM sites WHERE id = ?",
    ).bind(user.id, now, id),
  ]);
  return redirect("/");
}
```

### `src/index.ts`: routes, after `checkOrigin`

```ts
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case "GET /": {
      const user = await currentUser(request, env);
      return user ? sitesScreen(env, user) : signInScreen();
    }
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
      return user ? addSite(request, env, user) : redirect("/");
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
form button { background: var(--text); color: light-dark(#fff, #161617); border-color: var(--text); }
form button.quiet { background: transparent; color: var(--muted); border-color: transparent; }
a { color: inherit; }
:focus-visible { outline: 2px solid light-dark(#0066cc, #4da3ff); outline-offset: 2px; }
[role="alert"] { color: var(--error); margin: 0; }
.sign-in { max-width: 20rem; margin: 20vh auto 0; display: grid; gap: 0.75rem; }
.sign-in form { display: grid; gap: 0.75rem; }
.add { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
table { width: 100%; border-collapse: collapse; margin-top: 1.5rem; font-variant-numeric: tabular-nums; }
th, td { padding: 0.75rem 0.5rem; border-bottom: 1px solid var(--line); text-align: right; font-weight: 400; }
th:first-child { text-align: left; padding-left: 0; overflow-wrap: anywhere; }
thead th { color: var(--muted); font-size: 0.875rem; }
@media (max-width: 36rem) {
  tr { display: grid; grid-template-columns: 5fr 5fr 6fr 2fr; border-bottom: 1px solid var(--line); }
  th, td { border: 0; padding: 0.25rem 0; text-align: left; }
  th:first-child { grid-column: 1 / -1; padding-top: 0.75rem; }
  td { padding-bottom: 0.75rem; }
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
- [ ] **Sites**: one site and one Owner membership per submit, even for two at once; another user's sites never show; scores show when set; the accepted and rejected URL lists pass.
- [ ] **Routes**: the whole path from email to a listed site through `exports.default.fetch`; `POST /sites` signed out goes to `/`; a form post with a foreign `Origin` gets `403`.
- [ ] **Banned words**: the five new source files join the list in `test/banned-words.test.ts`.

Two things to know when writing them:
- Mock GitHub with `vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(…))`. A `Response` built outside the callback fails with "Cannot perform I/O on behalf of a different request".
- Give each code request its own `CF-Connecting-IP`, or the per-IP limit stops the file partway.

### Commands

- [ ] `npm run typecheck && npm test`
- [ ] `npm run db:migrate:local`, then `npm run dev`, then sign up in a browser at `http://localhost:8790` with the code printed in the terminal.

## Risks

| Risk | Mitigation |
| --- | --- |
| The sending domain isn't ready | Build and test locally without it. GitHub sign-in doesn't need it [NOTE: im goign to set up real domain, add that to the plan] |
| New Email Service accounts start with a low daily sending limit, and someone could use it up from many IPs, which blocks email sign-in | GitHub sign-in keeps working. Add Cloudflare Turnstile to the email form if it happens [NOTE: evalaute resend if its cheaper use resend] |
| Someone can use up another person's 10 codes for the day | That person can use GitHub, or an existing session, which lasts 30 days |
| A public hostname can point to a private address, and the URL check can't see that | Any check here could be bypassed by changing DNS later. *First scan* must block private addresses when the container fetches [NOTE: correct, lets have a plan for private addresses] |
| The Workers rate limit is per Cloudflare location and approximate | It only slows abuse. The per-address and per-code limits are exact, in D1 [NOTE: thats fine it seems, i trust your judgement on hwo to get around this risk] |
| Safari doesn't keep `Secure` cookies on `http://localhost` | Use Chrome or Firefox for local work. The deployed site is HTTPS [NOTE: emphasize this] |
| There is no limit on how many sites a user can add, and no way to remove one | Harmless until scans run. Both are in the hand-off notes [NOTE: we shoudl make sure there is a way to remove sites and limit how many can be added] |

## Your steps before this works in production

None of these block the build. I won't touch your accounts without asking.

1. **Email**: put the sending domain on Cloudflare DNS, onboard it under Compute → Email Service → Email Sending, confirm the Workers Paid plan, and set `EMAIL_FROM`.
2. **GitHub App**: register one that is **public**, so anyone can sign in. Give it one permission, Account → Email addresses → Read-only. Add two callback URLs: `https://hobbes.mason-omara.workers.dev/sign-in/github/callback` and `http://localhost:8790/sign-in/github/callback`. Put the client ID in `GITHUB_CLIENT_ID`.
3. **Secret**: run `npx wrangler secret put GITHUB_CLIENT_SECRET`, and put the same value in `.dev.vars` for local use.
4. **Deploy**: `npx wrangler d1 migrations apply hobbes --remote`, then `npx wrangler deploy`.
[NOTE: fo rthese, add my dummy-proof human step-by-steps so i can execute them]

If the app moves to another domain, change `APP_ORIGIN` and the callback URL together.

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

### Phase 3: GitHub
- [ ] GitHub sign-in

### Phase 4: Sites
- [ ] Add and list sites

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
- Files: `wrangler.jsonc`, `worker-configuration.d.ts`, `vitest.config.ts`
- Steps:
  1. Add `send_email`, `secrets`, `EMAIL_FROM`, and `GITHUB_CLIENT_ID` to `wrangler.jsonc` as in this plan. Keep the existing `APP_ORIGIN`.
  2. Set the fake `GITHUB_CLIENT_SECRET` in `vitest.config.ts`.
  3. Run `npm run types`.
- Check: `npm run typecheck && npm test`
- Done when: both pass, `Env` has `EMAIL`, `EMAIL_FROM`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET`, and the test output has no "Missing required secrets" warning.
- Out of scope: real values, `wrangler secret put`, anything on the Cloudflare account. Don't push.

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

## Task docs/14-sign-up-and-add-site-plan.md · Phase 3, GitHub sign-in
- Goal: a user signs up or signs in with GitHub and lands in the same account as their email.
- Files: `src/github.ts` (new), `test/github.test.ts` (new)
- Steps:
  1. Write the GitHub tests from Verification with a mocked `fetch` and see them fail. Call `toGitHub` and `gitHubCallback` directly.
  2. Write `src/github.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/github.test.ts`
- Done when: the tests pass.
- Out of scope: storing tokens, repo permissions, webhooks. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 4, add and list sites
- Goal: a signed-in user adds a site by URL and sees every site they belong to, with its scores.
- Files: `src/sites.ts` (new), `test/sites.test.ts` (new)
- Steps:
  1. Write the Sites tests from Verification and see them fail. Accept `https://Shop.com/a?b#c`, `shop.com.`, `bücher.de`, `x.com:443`, `hazel.myshopify.com`, and `http://shop.com`. Reject an empty string, `shop`, `http://0x7f.1`, `http://2130706433`, `169.254.169.254`, `[::1]`, `localhost:3000`, `https://u:p@x.com`, `ftp://x.com`, `javascript:alert(1)`, `mailto:a@b.c`, `x.com:8443`, `a.internal`, `a.local.`, and `http://1.2.3.4.`.
  2. Write `src/sites.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/sites.test.ts`
- Done when: the tests pass.
- Out of scope: starting a scan, removing a site, a page per site. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, routes
- Goal: every screen and form is reachable.
- Files: `src/index.ts`, `test/routes.test.ts` (new), `test/banned-words.test.ts`
- Steps:
  1. Write the Routes tests from Verification and see them fail.
  2. Add the `switch` to `route()`, after `checkOrigin` and before the `/api/sites` routes.
  3. Add `email`, `github`, `html`, `sign-in`, and `sites` to the source list in `test/banned-words.test.ts`.
- Check: `npm run typecheck && npm test`
- Done when: all tests pass.
- Out of scope: changes to the `/api` and `/agents` routes. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, browser check
- Goal: the whole flow works and looks right in a real browser.
- Files: `public/style.css`, only if a screen looks wrong
- Steps:
  1. Run `npm run db:migrate:local`, then `npm run dev`.
  2. Open `http://localhost:8790`. Sign up with an email and the code in the terminal, add a site, enter a bad URL, and sign out.
  3. Look at all three screens at 375 px and 1280 px wide, in light and dark mode, and use them with only the keyboard.
- Check: the three screens at `http://localhost:8790`
- Done when: every step works, nothing overflows, and focus is always visible.
- Out of scope: GitHub sign-in, unless the GitHub App exists. Don't push.

## Task docs/14-sign-up-and-add-site-plan.md · Phase 5, hand-off
- Goal: the scope is ticked, and later features know what this one left them.
- Files: `docs/04-scope.md`, `docs/14-sign-up-and-add-site-plan.md`, `AGENTS.md`
- Steps:
  1. Run `npm run typecheck && npm test`.
  2. Tick this feature in `docs/04-scope.md`. Under *First scan with live progress*, note that it must: call `startAnalysis("signup")` after `addSite` inserts a site; write `sites.latest_score_json` in the `LatestScore` shape (`src/sites.ts`); block private addresses when the container fetches; and limit sites per user before scans cost money.
  3. Under *Scorecard and Findings screens*, note that it links each row on the Sites screen to its site, and builds pages with `html` and `page` (`src/html.ts`).
  4. In `AGENTS.md`, add `public/` and the screens to Layout.
  5. Tick everything done in this plan.
- Check: `npm run typecheck && npm test`
- Done when: both pass, and the notes are in.
- Out of scope: the steps under "Your steps before this works in production". Don't push.
