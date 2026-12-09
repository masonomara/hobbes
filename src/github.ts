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
