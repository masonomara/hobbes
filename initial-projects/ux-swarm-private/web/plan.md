# UX Swarm Web — Implementation Plan

## Current State

The landing page exists: `src/app/page.tsx` renders an animated 18-column scrolling background (`ScrollingTextBackground.tsx`), the ux-swarm logo, and three external links (GitHub, PyPI, npm). Design system is in place (DM_Mono font, Dracula palette, CSS modules). No Supabase client, no auth, no API integration, no routes beyond `/`.

The Python backend is complete and deployed:

- **API** (Railway): `POST /jobs`, `GET /jobs/:id`, `POST /estimate`, `POST /webhooks/stripe`
- **Worker** (Railway private): receives `JobPayload`, runs swarm, writes progress to Supabase
- **Three Supabase RPCs**: `deduct_balance`, `add_balance`, `refund_balance`

---

## Design System (do not deviate)

```text
--bg:      #282a36   background
--accent:  #8be9fd   cyan
--white:   #F8F8F2   primary text
--muted:   #6272A4   secondary text
font:      DM_Mono 300/400/500
buttons:   120×34px, 1px solid accent, uppercase, hover = accent fill
breakpoint: 600px mobile
```

**Token display rule:** `balance_cents` stored in DB maps 1:1 to tokens in the UI. `balance_cents=1000` → "1,000 tokens". Never display "$" or "cents" in the UI.

---

## Architecture

```text
Browser ──────────────────────────────────────────────────────────────────
  │                                              │
  │  Next.js App Router (Vercel)                 │  Supabase Realtime
  │  - Auth: OTP via Supabase Auth               │  (websocket push)
  │  - Reads: server components → Supabase       │
  │  - Writes: server actions + fetch to API     ↓
  │                                         Supabase Postgres
  │                                         jobs row updates
  │
  └──── POST /jobs (Bearer JWT) ──────────→ FastAPI API (Railway)
                                                │
                                                ├─ deduct_balance RPC
                                                ├─ insert job row
                                                └─ POST /run ──→ Worker (private)
                                                                   │
                                                                   └─ writes progress/result
```

---

## Database Schema

**File:** `supabase/schema.sql` — run manually in Supabase SQL Editor.

```sql
-- ─────────────────────────────────────────────
-- USERS
-- ─────────────────────────────────────────────
CREATE TABLE users (
  id                 UUID        PRIMARY KEY,  -- matches auth.users uid
  email              TEXT        NOT NULL,
  balance_cents      INT         NOT NULL DEFAULT 0,
  stripe_customer_id TEXT,                     -- null until first purchase
  free_runs_used     INT         NOT NULL DEFAULT 0,
  has_purchased      BOOLEAN     NOT NULL DEFAULT false,
  is_onboarded       BOOLEAN     NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT users_balance_non_negative CHECK (balance_cents >= 0)
);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users: select own row"
  ON users FOR SELECT USING (auth.uid() = id);

CREATE POLICY "users: insert own row"
  ON users FOR INSERT WITH CHECK (auth.uid() = id);

CREATE POLICY "users: update own row"
  ON users FOR UPDATE USING (auth.uid() = id);

-- ─────────────────────────────────────────────
-- PERSONAS
-- ─────────────────────────────────────────────
CREATE TABLE personas (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label          TEXT        NOT NULL,
  weight         FLOAT       NOT NULL DEFAULT 0.0,
  description    TEXT        NOT NULL,
  accessibility  TEXT,                     -- "screen_reader" or null
  is_active      BOOLEAN     NOT NULL DEFAULT true,
  sort_order     INT         NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_personas_user_id ON personas(user_id);

ALTER TABLE personas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "personas: select own"
  ON personas FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "personas: insert own"
  ON personas FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "personas: update own"
  ON personas FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "personas: delete own"
  ON personas FOR DELETE USING (auth.uid() = user_id);

-- ─────────────────────────────────────────────
-- JOBS
-- ─────────────────────────────────────────────
CREATE TABLE jobs (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        TEXT        NOT NULL DEFAULT 'queued',  -- queued | running | complete | failed
  mode          TEXT        NOT NULL,                   -- screenshot | browser
  target        TEXT        NOT NULL,
  task          TEXT        NOT NULL,
  config        JSONB       NOT NULL DEFAULT '{}',
  progress      INT         NOT NULL DEFAULT 0,
  total         INT         NOT NULL DEFAULT 0,
  result        JSONB,                                  -- SwarmResult or {"error": "..."}
  billed_cents  INT         NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ,

  CONSTRAINT jobs_status_valid CHECK (status IN ('queued', 'running', 'complete', 'failed')),
  CONSTRAINT jobs_mode_valid   CHECK (mode IN ('screenshot', 'browser'))
);

CREATE INDEX idx_jobs_user_id    ON jobs(user_id);
CREATE INDEX idx_jobs_status     ON jobs(status);
CREATE INDEX idx_jobs_created_at ON jobs(created_at DESC);

ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "jobs: select own"
  ON jobs FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "jobs: insert own"
  ON jobs FOR INSERT WITH CHECK (auth.uid() = user_id);

-- ─────────────────────────────────────────────
-- SUPABASE RPCs (called by Python API)
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION deduct_balance(p_user_id UUID, p_amount_cents INT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE users
    SET balance_cents = balance_cents - p_amount_cents
  WHERE id = p_user_id AND balance_cents >= p_amount_cents;

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION add_balance(p_customer_id TEXT, p_amount_cents INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE users
    SET balance_cents  = balance_cents + p_amount_cents,
        has_purchased  = true
  WHERE stripe_customer_id = p_customer_id;
END;
$$;

CREATE OR REPLACE FUNCTION refund_balance(p_user_id UUID, p_amount_cents INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE users
    SET balance_cents = balance_cents + p_amount_cents
  WHERE id = p_user_id;
END;
$$;

-- ─────────────────────────────────────────────
-- TRIGGER: auto-insert users row on signup
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO users (id, email)
  VALUES (new.id, new.email);
  RETURN new;
END;
$$;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE handle_new_user();

-- ─────────────────────────────────────────────
-- TRIGGER: increment free_runs_used on completion
-- Only fires while the user has not yet purchased credits.
-- Once has_purchased = true, free run accounting stops.
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION handle_job_completed()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.status = 'complete' AND OLD.status != 'complete' THEN
    UPDATE users
      SET free_runs_used = free_runs_used + 1
    WHERE id = NEW.user_id AND has_purchased = false;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER on_job_completed
  AFTER UPDATE ON jobs
  FOR EACH ROW EXECUTE PROCEDURE handle_job_completed();
```

**After running schema in Supabase SQL Editor:**

```bash
cd web && npm run types
```

(requires `SUPABASE_PROJECT_ID` in `.env.local` and `"types"` script in `package.json`)

---

## Free Run Model

Free runs are the first 3 runs a user takes before purchasing any credits. The logic is:

- `free_runs_used` counts completed jobs taken while `has_purchased = false`
- `has_purchased` is set to `true` permanently by `add_balance` (the Stripe webhook handler) on first purchase
- Once `has_purchased = true`, `free_runs_used` is irrelevant — the user is on the paid tier
- Free trial balance seed: `balance_cents = 216` on account creation (covers 3 × browser, 10 users, 8 steps at conservative pricing). This lets the existing `deduct_balance` RPC work without modification
- Free tier UI gate: `!has_purchased && free_runs_used >= 3` → block submission, link to `/buy`
- Free tier user cap: `!has_purchased` → users slider max = 10 with label "Free tier: max 10 users"

---

## Environment Variables

**`web/.env.local`** (create manually):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://lupogvnooutmnemepsuc.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
NEXT_PUBLIC_API_URL=https://ux-swarm-api-production.up.railway.app
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_SECRET_KEY=sk_live_...
SUPABASE_PROJECT_ID=lupogvnooutmnemepsuc
NEXT_PUBLIC_SITE_URL=https://ux-swarm.com
```

`NEXT_PUBLIC_SITE_URL` is required by `api/checkout/route.ts` for Stripe `success_url` and `cancel_url`. Also add it to Vercel environment variables.

---

## Final File Structure

```text
web/src/
  app/
    layout.tsx                    ← root layout (DM_Mono, globals.css)
    page.tsx                      ← landing page (keep background, replace buttons)
    page.module.css               ← existing, minor additions
    auth/
      callback/
        route.ts                  ← Supabase auth code exchange
    (app)/
      layout.tsx                  ← auth-gated shell: sidebar + content
      layout.module.css
      runs/
        page.tsx                  ← empty state / redirects to latest run
        [id]/
          page.tsx                ← run workspace (config → live → results)
          page.module.css
      personas/
        page.tsx                  ← persona editor
        page.module.css
      account/
        page.tsx                  ← balance, settings
        page.module.css
      buy/
        page.tsx                  ← token top-up
        page.module.css
    api/
      upload-url/
        route.ts                  ← Supabase Storage presigned URL
      checkout/
        route.ts                  ← Stripe Checkout session
    actions/
      auth.ts                     ← signOut server action
      onboarding.ts               ← activateFreeTrial server action
  lib/
    supabase/
      client.ts                   ← createBrowserClient<Database>
      server.ts                   ← createServerClient<Database> (async, cookies)
    api.ts                        ← fetch wrapper for Railway API
  types/
    database.ts                   ← generated by `npm run types`
  components/
    Sidebar.tsx                   ← job history list + nav links
    Sidebar.module.css
    AuthModal.tsx                 ← email → OTP → account creation modal
    AuthModal.module.css
    RunForm.tsx                   ← URL/screenshot input, task, config
    RunForm.module.css
    JobProgress.tsx               ← realtime progress + thinking steps
    JobProgress.module.css
    SwarmResults.tsx              ← final results display
    SwarmResults.module.css
    AgentDetail.tsx               ← per-agent expanded view (right panel)
    AgentDetail.module.css
    BrowserPanel.tsx              ← right panel default (preview/iframe)
    BrowserPanel.module.css
    PersonasEditor.tsx            ← client-side persona list editor
    PersonasEditor.module.css
    PersonaCard.tsx               ← single persona editor row
    PersonaCard.module.css
    TokenBalance.tsx              ← balance display chip
```

---

## Phase 0 — Foundation (manual + automated)

### 0a. Install dependencies (run in `web/`)

```bash
npm install @supabase/supabase-js @supabase/ssr @stripe/stripe-js stripe
```

### 0b. Add scripts to `web/package.json`

```json
"scripts": {
  "dev": "next dev",
  "build": "next build",
  "start": "next start",
  "lint": "eslint",
  "types": "npx --yes supabase gen types typescript --project-id $SUPABASE_PROJECT_ID > src/types/database.ts"
}
```

### 0c. Create `web/src/lib/supabase/client.ts`

```ts
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
```

### 0d. Create `web/src/lib/supabase/server.ts`

```ts
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(toSet) {
          try {
            toSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {}
        },
      },
    },
  );
}
```

### 0e. Create `web/src/app/auth/callback/route.ts`

```ts
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/runs";

  if (code) {
    const supabase = await createClient();
    await supabase.auth.exchangeCodeForSession(code);
  }

  return NextResponse.redirect(`${origin}${next}`);
}
```

### 0f. Create `web/src/app/actions/auth.ts`

```ts
"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
```

### 0g. Supabase dashboard — manual steps

1. Run `supabase/schema.sql` in Supabase SQL Editor
2. Set Site URL to `https://ux-swarm.com`
3. Add redirect URL `https://www.ux-swarm.com/auth/callback`
4. Enable Realtime for the `jobs` table (Database → Replication)

### 0h. Generate types

```bash
cd web && npm run types
```

---

## Phase 1 — Landing Page + Auth Modal

### Landing page changes (`src/app/page.tsx`)

Keep the animated background and logo exactly as-is. Replace the three-button row with a single "Get Started" button that opens the auth modal:

```tsx
"use client";
// replace buttonRow div:
<button className={styles.button} onClick={() => setAuthOpen(true)}>
  Get Started
</button>
{authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
```

Remove the GitHub/PyPI/npm links from the landing page.

### `src/components/AuthModal.tsx`

Three steps, rendered inside a centered overlay (`position: fixed, z-index: 100`):

#### Step 1 — Email input

```tsx
const [step, setStep] = useState<"email" | "otp" | "account">("email");
const [email, setEmail] = useState("");

async function handleEmailSubmit() {
  const supabase = createClient();
  await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  setStep("otp");
}
```

#### Step 2 — OTP input

After OTP verification, check `is_onboarded` to decide which screen to show. The Supabase trigger auto-creates the `users` row with `is_onboarded = false`. Returning users have `is_onboarded = true`.

```tsx
async function handleOtpSubmit() {
  const supabase = createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: otp,
    type: "email",
  });
  if (error) {
    setError(error.message);
    return;
  }

  const { data: userRow } = await supabase
    .from("users")
    .select("is_onboarded")
    .single();

  if (!userRow?.is_onboarded) {
    setStep("account"); // new user → show account creation
  } else {
    router.push("/runs"); // returning user → go to app
  }
}
```

#### Step 3 — Account creation

```tsx
// Two choices: free trial or buy credits
async function handleFreeTrial() {
  await activateFreeTrial(); // server action: seeds balance_cents=216, is_onboarded=true
  router.push("/runs");
}

function handleBuyCredits() {
  router.push("/buy");
}
```

**Modal design:** centered card, `--bg` background, 1px solid border (`--muted`), same DM_Mono font. Input fields: full width, 1px solid `--muted`, `--bg` background, `--white` text, 36px height. Buttons match existing `.button` styles from `page.module.css`.

### `web/src/app/actions/onboarding.ts`

```ts
"use server";

import { createClient } from "@/lib/supabase/server";

export async function activateFreeTrial() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  // 216 cents = 3 × calculate_cost_cents("browser", 10, 8)
  // Enough for 3 browser runs at max free-tier agent count (10).
  // deduct_balance RPC requires positive balance to proceed.
  await supabase
    .from("users")
    .update({ balance_cents: 216, is_onboarded: true })
    .eq("id", user.id);
}

export async function completeOnboarding() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase
    .from("users")
    .update({ is_onboarded: true })
    .eq("id", user.id);
}
```

`completeOnboarding` is called from the "Buy Credits" path in `AuthModal` before redirecting to `/buy`, so returning from a cancelled checkout doesn't re-show the account creation screen.

---

## Phase 2 — App Shell

### `src/app/(app)/layout.tsx`

Server component. Checks session, redirects to `/` if not authenticated. Renders sidebar + main slot.

```tsx
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import styles from "./layout.module.css";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, status, task, mode, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  const { data: userData } = await supabase
    .from("users")
    .select("balance_cents, free_runs_used, has_purchased")
    .single();

  return (
    <div className={styles.shell}>
      <Sidebar jobs={jobs ?? []} userData={userData} />
      <main className={styles.content}>{children}</main>
    </div>
  );
}
```

### `src/components/Sidebar.tsx`

Left sidebar, ~240px wide. Sections:

- Logo (links to `/runs`)
- "New Run" button (navigates to `/runs/new`)
- Job history list: each item shows truncated task text, mode badge, status indicator, relative time
- Bottom nav: "Personas" link, "Account" link with token balance

Status indicators: colored dot — `queued`=muted, `running`=yellow, `complete`=green, `failed`=red.

```tsx
// Job history item
<Link
  href={`/runs/${job.id}`}
  className={`${styles.jobItem} ${isActive ? styles.active : ""}`}
>
  <span className={styles.jobTask}>{truncate(job.task, 40)}</span>
  <div className={styles.jobMeta}>
    <span className={`${styles.statusDot} ${styles[job.status]}`} />
    <span className={styles.jobMode}>{job.mode}</span>
    <span className={styles.jobTime}>{relativeTime(job.created_at)}</span>
  </div>
</Link>
```

Shell layout:

```css
.shell {
  display: flex;
  height: 100vh;
  overflow: hidden;
  background: var(--bg);
}
.sidebar {
  width: 240px;
  flex-shrink: 0;
  border-right: 1px solid var(--muted);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.content {
  flex: 1;
  overflow: hidden;
  display: flex;
}
```

---

## Phase 3 — Run Workspace

### Layout: two-panel workspace

```text
┌──────────────────────────────────────────────────────────────────┐
│  Sidebar (240px)  │  Left Panel (flex 1)  │  Right Panel (380px) │
│  [job history]    │  [config/progress/    │  [browser preview /  │
│                   │   results]            │   agent detail]       │
└──────────────────────────────────────────────────────────────────┘
```

The right panel is always visible inside the run page. On mobile (<600px), it collapses below the left panel.

### `src/app/(app)/runs/[id]/page.tsx`

This page handles three states:

1. **New run** — id is `"new"`, shows the config form
2. **Active run** — job exists and is `queued` or `running`, shows live progress
3. **Complete run** — job is `complete` or `failed`, shows results

```tsx
"use client";

export default function RunPage({ params }: { params: { id: string } }) {
  const isNew = params.id === "new";
  const [job, setJob] = useState<JobRow | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentResult | null>(null);

  // Load existing job on mount (Realtime only fires on future updates)
  useEffect(() => {
    if (isNew) return;
    createClient()
      .from("jobs")
      .select("*")
      .eq("id", params.id)
      .single()
      .then(({ data }) => { if (data) setJob(data); });
  }, [params.id, isNew]);

  // Realtime subscription while job is in-flight
  useEffect(() => {
    if (!job || job.status === "complete" || job.status === "failed") return;
    const supabase = createClient();
    const channel = supabase
      .channel(`job-${job.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "jobs",
          filter: `id=eq.${job.id}`,
        },
        (payload) => setJob(payload.new as JobRow),
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [job?.id, job?.status]);

  return (
    <div className={styles.workspace}>
      <div className={styles.leftPanel}>
        {isNew && <RunForm onJobCreated={setJob} />}
        {job && (job.status === "queued" || job.status === "running") && (
          <JobProgress job={job} />
        )}
        {job && (job.status === "complete" || job.status === "failed") && (
          <SwarmResults job={job} onAgentSelect={setSelectedAgent} />
        )}
      </div>
      <div className={styles.rightPanel}>
        {selectedAgent ? (
          <AgentDetail agent={selectedAgent} />
        ) : (
          <BrowserPanel job={job} />
        )}
      </div>
    </div>
  );
}
```

### `src/components/RunForm.tsx`

Config form with three sections:

#### Section 1 — Target input

```text
[  screenshot  |  url  ]          ← segmented toggle
[ paste url or drop screenshot ]  ← single input/dropzone
```

For screenshot mode: `<input type="file" accept="image/*">`, on change calls `/api/upload-url` then uploads directly to Supabase Storage using the returned signed URL.

For URL mode: text input, validated as a URL on blur.

#### Section 2 — Task input

```text
[ Describe the task you want users to attempt... ]
```

A `<textarea>` with 3 rows, auto-grows.

#### Section 3 — Config

```text
Users     [─────────●──] 20
Max Steps [──●───────] 8     (browser mode only)
Viewport  [1280]              (browser mode only)
```

Three range inputs. Defaults: users=20, max_steps=8, viewport=1280.

**Free tier gate:** `!has_purchased && free_runs_used >= 3` → disable submit, show "You've used your 3 free runs — add tokens to continue" with link to `/buy`.

**Free tier user cap:** `!has_purchased` → users slider max = 10 with label "Free tier: max 10 users". Once `has_purchased = true` the slider unlocks to 20 (or up to whatever the API supports).

**Estimate display:** Debounced call to `POST /estimate` on config change:

```tsx
const [estimate, setEstimate] = useState<number | null>(null);

async function fetchEstimate() {
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, users, max_steps: maxSteps }),
  });
  const data = await res.json();
  setEstimate(data.cost_cents); // 1:1 with tokens
}
// debounce 300ms on mode/users/maxSteps changes
```

Display: `Estimated cost: ~${estimate} tokens` in `--muted` color, below the config sliders.

**Submission:**

```tsx
async function handleSubmit() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();

  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/jobs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session!.access_token}`,
    },
    body: JSON.stringify({
      mode,
      target,
      task,
      config: { users, model: "anthropic/claude-sonnet-4-5", max_steps: maxSteps, viewport },
    }),
  });

  if (res.status === 402) { router.push("/buy"); return; }
  if (!res.ok) { setError("Submission failed"); return; }

  const { job_id } = await res.json();
  router.push(`/runs/${job_id}`);
}
```

`model` is hardcoded to `"anthropic/claude-sonnet-4-5"` (not user-configurable).

### `src/components/JobProgress.tsx`

Renders while `status === "queued" | "running"`. Shows:

1. Progress bar: `progress / total` agents complete (0 if queued)
2. Status label: "Queued..." or "Running {progress}/{total} agents"
3. A pulsing animation to indicate activity

```tsx
<div className={styles.progressBar}>
  <div
    className={styles.progressFill}
    style={{ width: `${total > 0 ? (progress / total) * 100 : 0}%` }}
  />
</div>
<p className={styles.statusLabel}>
  {status === "queued" ? "Queued..." : `Running ${progress}/${total} agents`}
</p>
```

On `status === "complete"`, the parent re-renders with `SwarmResults` instead.

### `src/components/SwarmResults.tsx`

Renders the full `SwarmResult` from `job.result`. Sections in order:

#### Summary bar

```text
75% completion  ±8%     4.2 avg steps     browser mode
```

#### Per-persona breakdown — horizontal bars

```text
Default User  ████████░░  83%
Blind User    ████░░░░░░  40%
```

#### Friction points — numbered list from `friction_points[]`

#### Individual agents — collapsible list

Each row shows agent index, persona label, status badge (completed/abandoned/timeout/error), steps taken. Click → calls `onAgentSelect(agent)` to populate the right panel with `AgentDetail`.

### `src/components/AgentDetail.tsx` (right panel content)

When an agent is selected:

For **browser mode**:

```text
Agent 3 — Default User — completed

Actions:
  1. navigate: https://example.com
  2. click: [5] Sign up button
  3. type: [12] mason@email.com
  ...

URLs visited:
  - https://example.com
  - https://example.com/signup

Friction: ["No visible login label"]
Comment: "Completed the task after minor confusion..."
```

For **screenshot mode**: shows `target_element`, `reasoning`, `comment`, `friction_points` (the field is `agent.friction_points`, not `friction_observed`).

### `src/components/BrowserPanel.tsx` (right panel default)

When no agent is selected:

- **No job / new run form:** empty panel with muted text "Browser preview will appear here"
- **Screenshot mode, file uploaded:** shows the uploaded image
- **Browser mode, running:** shows the target URL in an `<iframe>` (best-effort — will fail for CORS-blocked sites) with a label "Live target URL"
- **Complete:** shows the target URL or image, with "Click an agent to see their journey"

---

## Phase 4 — Personas Page

### `src/app/(app)/personas/page.tsx`

Server component. Reads the user's persona rows. If none exist (new user), seeds with the 5 default personas on first visit.

```tsx
export default async function PersonasPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let { data: personas } = await supabase
    .from("personas")
    .select("*")
    .order("sort_order");

  if (!personas || personas.length === 0) {
    await supabase.from("personas").insert(
      DEFAULT_PERSONAS.map((p, i) => ({
        user_id: user!.id,
        label: p.label,
        weight: p.weight,
        description: p.description,
        accessibility: p.accessibility ?? null,
        is_active: true,
        sort_order: i,
      })),
    );
    const { data } = await supabase
      .from("personas")
      .select("*")
      .order("sort_order");
    personas = data;
  }

  return <PersonasEditor initialPersonas={personas ?? []} />;
}
```

`DEFAULT_PERSONAS` is the 5 personas from `src/ux_swarm/users.py` converted to a TS constant at the top of this file.

### `src/components/PersonasEditor.tsx` (client component)

List of `PersonaCard` rows. Each card:

- Toggle switch for `is_active`
- Label (readonly or editable on click)
- Weight slider (0.0 – 1.0, step 0.1)
- Description textarea (expandable)
- Accessibility badge ("Screen Reader") if `accessibility === "screen_reader"`
- Delete button (only for user-added personas — identified by `sort_order >= 5`)

"Add persona" button at the bottom inserts a new blank persona row.

Server actions in `src/app/actions/personas.ts`:

```ts
"use server";

export async function togglePersona(id: string, is_active: boolean) {
  const supabase = await createClient();
  await supabase.from("personas").update({ is_active }).eq("id", id);
}

export async function updatePersonaWeight(id: string, weight: number) {
  const supabase = await createClient();
  await supabase.from("personas").update({ weight }).eq("id", id);
}
```

**Note on personas in job config:** `RunForm` does not yet pass custom personas to the API. The worker reads `load_users()` from `.swarm/users.json` on its filesystem. Personas stored in the DB are visible to the user for reference and will wire up to job submission in a future pass.

---

## Phase 5 — Account + Payments

### `src/app/(app)/account/page.tsx`

```tsx
import { signOut } from "@/app/actions/auth";

export default async function AccountPage() {
  const supabase = await createClient();
  const { data: userData } = await supabase
    .from("users")
    .select("balance_cents, free_runs_used, has_purchased, email")
    .single();

  return (
    <div>
      <h1>Account</h1>
      <p>{userData?.email}</p>
      <TokenBalance cents={userData?.balance_cents ?? 0} />
      {!userData?.has_purchased && (
        <p>Free runs used: {userData?.free_runs_used ?? 0} / 3</p>
      )}
      <Link href="/buy">Buy tokens</Link>
      <form action={signOut}>
        <button>Sign out</button>
      </form>
    </div>
  );
}
```

The "Free runs used" counter only appears while `has_purchased = false`. Once the user buys tokens it disappears — only the token balance is shown.

### `src/components/TokenBalance.tsx`

```tsx
export function TokenBalance({ cents }: { cents: number }) {
  return (
    <span className={styles.balance}>{cents.toLocaleString()} tokens</span>
  );
}
```

### `src/app/(app)/buy/page.tsx`

Four token packs displayed as a card grid:

```text
┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│  1,000       │  │  2,500       │  │  5,000       │  │  11,000      │
│  tokens      │  │  tokens      │  │  tokens      │  │  tokens      │
│              │  │              │  │              │  │  +1,000 bonus│
│   $10        │  │   $25        │  │   $50        │  │   $100       │
└──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘
```

On card click → POST to `/api/checkout`, then redirect to returned `url`.

### `src/app/api/checkout/route.ts`

```ts
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@/lib/supabase/server";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

const PACKS: Record<string, { amount_cents: number; price: number }> = {
  "1000":  { amount_cents: 1000,  price: 1000 },
  "2500":  { amount_cents: 2500,  price: 2500 },
  "5000":  { amount_cents: 5000,  price: 5000 },
  "11000": { amount_cents: 11000, price: 10000 }, // $100 with 10% bonus
};

export async function POST(request: Request) {
  const { pack } = await request.json();
  const packConfig = PACKS[pack];
  if (!packConfig)
    return NextResponse.json({ error: "Invalid pack" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: userData } = await supabase
    .from("users")
    .select("stripe_customer_id")
    .single();

  let customerId = userData?.stripe_customer_id;
  if (!customerId) {
    const customer = await stripe.customers.create({ email: user.email });
    customerId = customer.id;
    await supabase.from("users").update({ stripe_customer_id: customerId });
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: "payment",
    line_items: [{
      price_data: {
        currency: "usd",
        unit_amount: packConfig.price,
        product_data: {
          name: `${packConfig.amount_cents.toLocaleString()} tokens`,
        },
      },
      quantity: 1,
    }],
    metadata: { amount_cents: String(packConfig.amount_cents) },
    success_url: `${process.env.NEXT_PUBLIC_SITE_URL}/account?topup=success`,
    cancel_url: `${process.env.NEXT_PUBLIC_SITE_URL}/buy`,
  });

  return NextResponse.json({ url: session.url });
}
```

The Stripe webhook (`POST /webhooks/stripe` on Railway) handles `checkout.session.completed` and calls `add_balance(customer_id, amount_cents)`, which also sets `has_purchased = true`.

### `src/app/api/upload-url/route.ts`

```ts
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const { filename } = await request.json();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const path = `${user.id}/${Date.now()}-${filename}`;
  const { data, error } = await supabase.storage
    .from("screenshots")
    .createSignedUploadUrl(path);

  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ signedUrl: data.signedUrl, path });
}
```

---

## Phase 6 — "New Run" navigation

The sidebar "New Run" button navigates to `/runs/new`. The `[id]/page.tsx` handles `id === "new"` by rendering `RunForm` without loading a job. After `RunForm` submits successfully, it navigates to `/runs/${job_id}` and calls `router.refresh()` so the sidebar server component re-fetches and shows the new job immediately.

Each run has a permanent URL (`/runs/{uuid}`) that can be bookmarked. The page is auth-gated by the `(app)` group layout.

---

## Phase 7 — Styling Pass

All screens use the existing design system. Additional conventions:

### Section headers

11px, uppercase, `--muted`, letter-spacing 0.1em

### Input fields

36px height, 1px solid `--muted`, `--bg` background, `--white` text, DM_Mono

### Status badges

Inline-block, 1px solid, 4px horizontal padding:

```css
.queued  { color: var(--muted); border-color: var(--muted); }
.running { color: #f1fa8c;      border-color: #f1fa8c; }  /* Dracula yellow */
.complete{ color: #50fa7b;      border-color: #50fa7b; }  /* Dracula green */
.failed  { color: #ff5555;      border-color: #ff5555; }  /* Dracula red */
```

### Progress bar

```css
.progressBar  { height: 2px; background: var(--muted); opacity: 0.3; }
.progressFill { height: 100%; background: var(--accent); transition: width 0.4s; }
```

### Sidebar states

- Active item: left border 2px solid `--accent`, `--white` text
- Default item: `--muted` text, no border

---

## Key Integration Notes

### Auth state in client components

Use the `@supabase/ssr` pattern — never store the session in React state across navigation. The server layout reads `auth.getUser()` (secure, server-side). Client components call `createClient()` from `lib/supabase/client.ts` and read the session from the cookie store.

### `next.config.ts` — no changes needed

This project does not use `middleware.ts`. When adding auth redirects in the future, name the file `proxy.ts` instead of `middleware.ts` per the Next.js proxy rename convention noted in `goal.md`.

### Realtime table config (Supabase dashboard — manual)

Enable Realtime for the `jobs` table under Database → Replication. Without this the channel subscription connects but never receives push updates.

### Stripe webhook in development

Use `stripe listen --forward-to localhost:3000/api/...` — but note the webhook endpoint is on Railway (`POST /webhooks/stripe`), not Next.js. In development, test balance updates by calling the `add_balance` RPC directly in the Supabase SQL Editor.

---

## Build Order Summary

| #   | What                                                   | Who                         |
| --- | ------------------------------------------------------ | --------------------------- |
| 1   | Run `schema.sql` in Supabase SQL Editor                | Manual                      |
| 2   | Enable Realtime for `jobs` table                       | Manual (Supabase dashboard) |
| 3   | Create `.env.local`                                    | Manual                      |
| 4   | Phase 0: install deps, supabase clients, auth callback | Claude                      |
| 5   | `npm run types`                                        | Manual (or Claude)          |
| 6   | Phase 1: landing page + auth modal                     | Claude                      |
| 7   | Verify: sign up, OTP, user appears in Supabase Auth    | Manual                      |
| 8   | Phase 2: app shell + sidebar                           | Claude                      |
| 9   | Verify: authenticated user sees sidebar with job list  | Manual                      |
| 10  | Phase 3: run workspace (form + progress + results)     | Claude                      |
| 11  | Verify: submit a job, see it run live, see results     | Manual                      |
| 12  | Phase 4: personas page                                 | Claude                      |
| 13  | Phase 5: account + payments                            | Claude                      |
| 14  | Verify: Stripe test checkout, balance updates          | Manual (Stripe test mode)   |
| 15  | Phase 6–7: new run nav + styling pass                  | Claude                      |

---

## Confirmation Criteria (per phase)

**Phase 0:** `npm run dev` zero errors. `/auth/callback` route responds.

**Phase 1:** Landing page shows "Get Started". Clicking opens modal. Email → OTP flow completes. User appears in Supabase Auth Users table. New users see account creation screen. Returning users go directly to `/runs`. Session persists on page refresh.

**Phase 2:** Authenticated user sees sidebar with job list (empty on first login). Unauthenticated visit to `/runs` redirects to `/`.

**Phase 3:** Can submit a browser job with a URL and task. Job row appears in Supabase Table Editor. Progress bar updates in real time. On completion, SwarmResult renders with completion rate, friction points, and agent list. Clicking an agent populates the right panel.

**Phase 4:** Personas page shows 5 default personas. Can toggle active/inactive. Changes persist in Supabase.

**Phase 5:** Account page shows token balance and free runs count (until first purchase). Clicking a buy pack opens Stripe Checkout. After test payment, balance updates and `has_purchased` is true.

**Phase 6–7:** All screens are visually consistent. New run button works. Mobile layout is not broken.

---

## Todo

### Pre-implementation — Manual

- [x] Create `supabase/schema.sql` at repo root
- [x] Run `supabase/schema.sql` in Supabase SQL Editor
- [x] Verify all three RPCs exist: `deduct_balance`, `add_balance`, `refund_balance`
- [x] Verify `handle_new_user` trigger is active on `auth.users`
- [x] Verify `handle_job_completed` trigger is active on `jobs`
- [x] Enable Realtime for the `jobs` table (Supabase dashboard → Database → Replication)
- [x] Set Supabase Site URL to `https://ux-swarm.com`
- [x] Add `https://www.ux-swarm.com/auth/callback` to Supabase redirect URLs
- [x] Create `web/.env.local` with all seven variables — created, 3 placeholders remaining (anon key, API URL, Stripe publishable key)
- [x] Add `NEXT_PUBLIC_SITE_URL` to Vercel environment variables

---

### Phase 0 — Foundation

- [ ] `npm install @supabase/supabase-js @supabase/ssr @stripe/stripe-js stripe` in `web/`
- [ ] Add `"types"` script to `web/package.json`
- [ ] Create `web/src/lib/supabase/client.ts` — `createBrowserClient<Database>`
- [ ] Create `web/src/lib/supabase/server.ts` — `createServerClient<Database>` with cookie handling
- [ ] Create `web/src/app/auth/callback/route.ts` — code exchange, redirect to `next` param
- [ ] Create `web/src/app/actions/auth.ts` — `signOut` server action
- [ ] Run `npm run types` to generate `web/src/types/database.ts`
- [ ] Run `npm run dev` — confirm zero errors
- [ ] Confirm `/auth/callback` route responds with a redirect

---

### Phase 1 — Landing Page + Auth Modal

- [x] Convert `src/app/page.tsx` to `"use client"` — add `authOpen` state
- [x] Replace three-button row with single "Get Started" button
- [x] Render `<AuthModal>` when `authOpen` is true; pass `onClose` prop
- [x] Create `src/components/AuthModal.module.css` — overlay, card, input, button styles
- [x] Create `src/components/AuthModal.tsx` — scaffold with `step` state (`email | sent | account`, magic link instead of OTP)
- [x] Implement email step — `supabase.auth.signInWithOtp`, advance to `sent`
- [x] Implement magic link flow — `is_onboarded` check in `/auth/callback`, redirect to `/?onboarding=true` for new users
- [x] Implement account creation step — "Free Trial" and "Buy Credits" buttons
- [x] Create `src/app/actions/onboarding.ts` — `activateFreeTrial` (seed 216 cents, set `is_onboarded=true`) and `completeOnboarding` (set `is_onboarded=true` only)
- [x] Wire "Free Trial" button to `activateFreeTrial()` then `router.push("/runs")`
- [x] Wire "Buy Credits" button to `completeOnboarding()` then `router.push("/buy")`
- [x] Confirm: clicking "Get Started" opens modal
- [x] Confirm: magic link email arrives and logs user in
- [x] Confirm: new user sees account creation step; returning user goes straight to `/runs`
- [x] Confirm: user row appears in Supabase `users` table after signup
- [ ] Confirm: session persists across page refresh

---

### Phase 2 — App Shell

- [x] Create `src/app/(app)/layout.module.css` — `.shell`, `.sidebar`, `.content`
- [x] Create `src/app/(app)/layout.tsx` — auth check (`getUser`), redirect `/` if unauthenticated, fetch jobs + userData, render `<Sidebar>` + `<main>`
- [x] Create `src/app/(app)/runs/page.tsx` — redirect to latest job, or render empty state with "New Run" prompt
- [x] Create `src/components/Sidebar.module.css` — sidebar, jobItem, active/default states, statusDot colors, bottom nav
- [x] Create `src/components/Sidebar.tsx` — logo link, "New Run" button, job history list, "Personas" + "Account" bottom links, token balance display
- [x] Implement `truncate(text, n)` and `relativeTime(iso)` helpers in `src/lib/utils.ts`
- [ ] Confirm: authenticated user at `/runs` sees sidebar with empty job list
- [ ] Confirm: unauthenticated visit to `/runs` redirects to `/`
- [ ] Confirm: sidebar bottom nav links to `/personas` and `/account`

---

### Phase 3 — Run Workspace

#### Route and layout

- [x] Create `src/app/(app)/runs/[id]/page.module.css` — `.workspace`, `.leftPanel`, `.rightPanel`, mobile collapse
- [x] Create `src/app/(app)/runs/[id]/page.tsx` — client component; `isNew` branch; initial fetch on mount; Realtime subscription while in-flight; render `RunForm` / `JobProgress` / `SwarmResults` on left, `AgentDetail` / `BrowserPanel` on right

#### API route

- [x] Create `src/app/api/upload-url/route.ts` — auth check, generate Supabase Storage signed upload URL, return `{ signedUrl, path }`

#### RunForm

- [x] Create `src/components/RunForm.module.css`
- [x] Create `src/components/RunForm.tsx` scaffold with `mode`, `target`, `task`, `users`, `maxSteps`, `viewport` state
- [x] Implement screenshot/URL segmented toggle
- [x] Implement URL input with on-blur validation
- [x] Implement file dropzone / `<input type="file">` for screenshot mode
- [x] Implement screenshot upload: POST `/api/upload-url`, PUT to signed URL, store resulting path as `target`
- [x] Implement task `<textarea>` (auto-grow)
- [x] Implement users range input (default 20; cap at 10 with label when `!has_purchased`)
- [x] Implement max-steps range input (default 8; browser mode only)
- [x] Implement viewport number input (default 1280; browser mode only)
- [x] Implement debounced `fetchEstimate` call on config change; display `~N tokens` below config
- [x] Implement free-tier gate: disable submit + show "buy tokens" link when `!has_purchased && free_runs_used >= 3`
- [x] Implement `handleSubmit`: get session token, POST to Railway `/jobs`, handle 402 → `/buy`, handle errors, `router.push` + `router.refresh` on success

#### JobProgress

- [x] Create `src/components/JobProgress.module.css`
- [x] Create `src/components/JobProgress.tsx` — progress bar (`progress/total`), status label, pulsing indicator

#### SwarmResults

- [x] Create `src/components/SwarmResults.module.css`
- [x] Create `src/components/SwarmResults.tsx` scaffold — parse `job.result` as `SwarmResult`
- [x] Implement summary bar: completion rate + margin of error, avg steps, mode badge
- [x] Implement per-persona breakdown: horizontal fill bars from `user_breakdown`
- [x] Implement friction points: numbered list from `friction_points[]`
- [x] Implement individual agents list: index, persona, status badge, steps; click → `onAgentSelect(agent)`
- [x] Implement show/hide toggle for the agents list

#### AgentDetail

- [x] Create `src/components/AgentDetail.module.css`
- [x] Create `src/components/AgentDetail.tsx` — header (index, persona, status), browser mode: actions list + URLs visited + `friction_points` + comment; screenshot mode: `target_element` + `reasoning` + `friction_points` + comment

#### BrowserPanel

- [x] Create `src/components/BrowserPanel.module.css`
- [x] Create `src/components/BrowserPanel.tsx` — empty state, screenshot image display, URL iframe, post-completion prompt

#### Verification

- [ ] Confirm: `/runs/new` renders `RunForm`
- [ ] Confirm: screenshot upload flow writes file to Supabase Storage bucket `screenshots`
- [ ] Confirm: submitting a browser job creates a row in Supabase `jobs` table
- [ ] Confirm: progress bar updates in real time as worker writes progress
- [ ] Confirm: `SwarmResults` renders on `status === "complete"`
- [ ] Confirm: clicking an agent populates the right panel with `AgentDetail`
- [ ] Confirm: navigating to a completed job from the sidebar renders results (not blank)

---

### Phase 4 — Personas Page

- [x] Create `DEFAULT_PERSONAS` constant in `src/lib/personas.ts` — 5 entries from `src/ux_swarm/users.py`
- [x] Create `src/app/(app)/personas/page.module.css`
- [x] Create `src/app/(app)/personas/page.tsx` — fetch personas; seed defaults if empty; render `<PersonasEditor>`
- [x] Create `src/app/actions/personas.ts` — `togglePersona`, `updatePersonaWeight`, `updatePersonaDescription`, `updatePersonaLabel`, `addPersona`, `deletePersona`
- [x] Create `src/components/PersonaCard.module.css`
- [x] Create `src/components/PersonaCard.tsx` — toggle, label, weight slider, description textarea, accessibility badge, delete button (guard: `sort_order >= 5` only)
- [x] Create `src/components/PersonasEditor.module.css`
- [x] Create `src/components/PersonasEditor.tsx` — client component; list of `PersonaCard`s; "Add persona" button that calls `addPersona` and appends a blank card
- [ ] Confirm: personas page shows 5 default personas on first visit
- [ ] Confirm: toggling a persona updates the row in Supabase immediately
- [ ] Confirm: editing weight persists on blur

---

### Phase 5 — Account + Payments

- [x] Create `src/components/TokenBalance.module.css`
- [x] Create `src/components/TokenBalance.tsx` — renders `cents.toLocaleString() + " tokens"` in `--accent`
- [x] Create `src/app/(app)/account/page.module.css`
- [x] Create `src/app/(app)/account/page.tsx` — email, `<TokenBalance>`, free runs counter (conditional on `!has_purchased`), "Buy tokens" link, sign-out form using `signOut` action
- [x] Create `src/app/(app)/buy/page.module.css`
- [x] Create `src/app/(app)/buy/page.tsx` — four token pack cards ($10/$25/$50/$100); on click POST to `/api/checkout` then `window.location.href = url`
- [x] Create `src/app/api/checkout/route.ts` — auth check, get/create Stripe customer, save `stripe_customer_id` to users row, create Checkout session with `amount_cents` metadata, return `{ url }`
- [ ] Confirm: account page shows correct token balance
- [ ] Confirm: free runs counter is visible before purchase, hidden after
- [ ] Confirm: clicking a token pack opens Stripe Checkout
- [ ] Confirm (Stripe test mode): after payment, `balance_cents` increases and `has_purchased = true` in Supabase

---

### Phase 6 — New Run Navigation

- [x] Wire "New Run" button in `Sidebar.tsx` to `router.push("/runs/new")`
- [x] Confirm `RunForm` calls `router.refresh()` after job creation so sidebar re-fetches
- [ ] Confirm the new job appears in the sidebar immediately after submission
- [ ] Confirm each run has a stable, bookmarkable URL at `/runs/{uuid}`

---

### Phase 7 — Styling Pass

- [x] Audit `globals.css` — confirm `--bg`, `--accent`, `--white`, `--muted` are defined globally (not only in `page.module.css`)
- [x] Apply section header style (11px, uppercase, `--muted`, 0.1em tracking) to all section labels across runs, personas, account pages
- [x] Apply input field style (36px, 1px solid `--muted`, `--bg` bg, `--white` text) uniformly to all inputs and textareas
- [x] Apply status badge styles (colored border, no fill) in `Sidebar.tsx`, `SwarmResults.tsx`, and `AgentDetail.tsx`
- [x] Apply progress bar styles to `JobProgress.tsx`
- [x] Verify sidebar active/default item states are correct on all run pages
- [x] Add empty states to `runs/page.tsx` (no jobs yet), `SwarmResults.tsx` (failed run), `AgentDetail.tsx` (no agent selected)
- [x] Mobile layout pass: confirm sidebar collapses or hides at <600px; right panel stacks below left panel
- [ ] Confirm no layout overflow on the run workspace at any viewport width
- [x] Final pass: `npm run build` zero errors, zero type errors
