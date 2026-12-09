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
