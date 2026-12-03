# UX Swarm — Frontend Research Report

## What This Project Is

UX Swarm runs synthetic usability tests. A swarm of AI agents—each embodying a different user persona (Default User, First-Time Visitor, Power User, Mobile User, Blind User)—simultaneously tries to complete a task on a URL or screenshot. They report friction, completion rates, and step-by-step navigation paths. The result is a statistical summary: completion rate, margin of error, per-persona breakdown, and a deduplicated list of friction points.

The web frontend's job is to let authenticated users submit jobs, watch them run live, and browse results. Everything else (the actual agent logic) lives in the Python backend.

---

## Architecture at a Glance

```
Browser → Next.js (Vercel)
               ↓ POST /jobs (with Supabase JWT)
         FastAPI API (Railway)
               ↓ deduct balance → insert job → forward to worker
         FastAPI Worker (Railway private network)
               ↓ runs swarm → writes progress to Supabase
         Supabase Postgres + Realtime
               ↑ pushes row updates
         Browser ← Next.js subscribes to Supabase Realtime channel
```

Services:
| Service | Stack | Host |
|---|---|---|
| Frontend | Next.js 16 + React 19 | Vercel |
| API | FastAPI (Python 3.11) | Railway |
| Worker | FastAPI + Playwright | Railway (separate service) |
| Database / Realtime / Auth / Storage | Supabase | Supabase |
| Payments | Stripe Checkout | — |

---

## The Core Python Library (`src/ux_swarm/`)

These files are the heart of the system. The web layer calls them indirectly through the worker service.

### Data Models (`models.py`)

Every response from the backend ultimately maps to these shapes.

**`UserType`** — a synthetic user persona

```ts
{
  label: string           // "Default User", "Blind User", etc.
  weight: number          // relative sampling weight, not a probability
  description: string     // injected verbatim into LLM system prompt
  accessibility?: string  // "screen_reader" → keyboard-only, no screenshots
}
```

**`AgentResult`** — one agent's outcome

```ts
{
  agent_index: number
  user_type: string       // matches UserType.label
  status: "completed" | "abandoned" | "timeout" | "error"
  abandonment_reason?: string
  friction_points: string[]
  comment: string
  target_element?: string   // screenshot mode only
  reasoning?: string        // screenshot mode only
  steps_taken: number
  input_tokens: number
  output_tokens: number
  cost: number              // USD
  actions_taken?: string[]  // browser mode: ["click: [2]", "type: [5] hello", ...]
  urls_visited?: string[]   // browser mode
  duration?: number         // browser mode: wall-clock seconds
}
```

**`SwarmResult`** — the aggregated swarm output (what gets stored as `jobs.result`)

```ts
{
  timestamp: string         // ISO 8601
  mode: "screenshot" | "browser"
  target: string            // URL or Supabase Storage URL
  task: string
  model: string             // LLM model ID (e.g. "claude-opus-4-7")
  users: number             // total agent count
  completion_rate: number   // 0.0–1.0
  margin_of_error: number   // 95% CI: 1.96 * sqrt(p*(1-p)/n)
  user_breakdown: Record<string, number>  // persona label → completion rate
  friction_points: string[] // LLM-deduplicated canonical list
  total_cost: number        // USD for entire swarm
  avg_steps_to_completion: number  // browser mode; 0.0 for screenshot
  individual_results: AgentResult[]
}
```

### Orchestration (`swarm.py`)

Two entry points:

- `run_screenshot_swarm(target, task, users, num_agents, model, max_concurrent, on_agent_done?)` — vision analysis of a static image
- `run_browser_swarm(url, task, users, num_agents, model, max_concurrent, max_steps, viewport, headed, on_agent_done?, on_agent_step?)` — live multi-step browser automation

Both return `SwarmResult`. The `on_agent_done(done_count, total, result | None)` callback fires after each agent completes—this is how the worker writes progress to Supabase.

Concurrency pattern: `asyncio.TaskGroup` launches all agents. A `Semaphore` caps simultaneous Playwright contexts. In browser mode a second `llm_sem` separately caps concurrent LLM API calls. Staggered starts: 0.3s delay between tasks beyond the initial `max_concurrent` batch.

### Agent Logic (`agent.py`)

**Screenshot agent**: one LLM call per agent. Base64-encodes the image, sends it with a user-persona-injected system prompt, parses the JSON response into `ScreenshotDecision`. Retry logic: exponential backoff (60s → 120s → 240s) on rate limits.

**Browser agent**: multi-step loop up to `max_steps`:

1. Extract all interactive DOM elements (JavaScript query, capped at 50)
2. Optionally take a screenshot
3. Send page state to LLM → parse `BrowserStep` JSON
4. Execute the action: click / type / scroll / hover / press_key / select_option / done / give_up
5. Detect new tabs opened by clicks; follow them
6. Repeat until done/give_up/max_steps

Screen-reader mode: activated by `UserType.accessibility == "screen_reader"`. Disables screenshots, restricts actions to press_key/type/done/give_up, navigates by keyboard only.

### User Personas (`users.py`)

Default personas built in:

- **Default User** (weight 0.8): hurried, satisficing
- **First-Time Visitor** (weight 0.0 by default): skeptical, asks "what is this for me?"
- **Power User** (weight 0.0): impatient, wants shortcuts
- **Mobile User** (weight 0.0): one-handed, can't hover, imprecise
- **Blind User** (weight 0.2): screen reader, keyboard-only

`distribute_users(users, n)` allocates agents proportionally by weight. Undershoots get padded with the first user type.

Custom users can be loaded from `.swarm/users.json`. The worker uses `load_users()` which reads the same file.

---

## API Service (`src/api/`)

FastAPI app running on Railway. Public-facing. Validates auth on every request.

### Endpoints

**`GET /health`** → `{"status": "ok"}` — no auth

**`POST /estimate`** — no auth required

```ts
// Request
{
  mode: "browser" | "screenshot"
  users: number
  max_steps?: number  // default 8
}
// Response
{
  cost_cents: number
  cost_display: string  // "$12.34"
}
```

**`POST /jobs`** — requires `Authorization: Bearer <supabase_jwt>`

```ts
// Request
{
  mode: "browser" | "screenshot"
  target: string         // URL (browser) or Supabase Storage URL (screenshot)
  task: string
  config: {
    users: number        // default 20
    model: string        // required: e.g. "anthropic/claude-opus-4-7"
    max_steps?: number   // default 8 (browser mode)
    viewport?: number    // default 1280 (browser mode)
    max_concurrent?: number  // default 5
  }
}
// Response (HTTP 201)
{ job_id: string }
// Error 402: Insufficient balance
// Error 503: Worker unavailable
```

Job creation flow (inside the API):

1. Calculate cost: `calculate_cost_cents(mode, users, max_steps)`
2. `deduct_balance(user_id, cost_cents)` via Supabase RPC — returns false if insufficient
3. Insert job row (`status: "queued"`)
4. Forward `JobPayload` to worker via POST to `{WORKER_URL}/run` (5s timeout)
5. If worker unreachable: mark job failed, refund balance, return 503
6. Return `{ job_id }`

**`GET /jobs/{job_id}`** — requires auth

```ts
// Response
{
  id: string
  status: "queued" | "running" | "complete" | "failed"
  progress: number     // agents completed so far
  total: number        // total agents
  result?: SwarmResult // populated on completion
  created_at: string
  completed_at?: string
}
// Error 404: not found (or wrong user)
```

**`POST /webhooks/stripe`** — verified by Stripe signature

- Handles `checkout.session.completed` events
- Reads `amount_cents` from session metadata
- Calls `add_balance(stripe_customer_id, amount_cents)` via Supabase RPC

### Auth (`services/auth.py`)

`get_current_user` is a FastAPI dependency injected into protected routes via the `CurrentUser` type alias. It:

1. Extracts Bearer token from `Authorization` header
2. Fetches Supabase JWKS from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` (cached globally)
3. Verifies JWT using ES256 or RS256, audience `"authenticated"`
4. Returns the `sub` claim as `user_id` (a UUID string)

### Credit System (`services/credits.py`)

Pricing model: Claude Sonnet 4.5 rates ($3/1M input, $15/1M output).

Token estimates:

- Screenshot mode: 1800 input + 300 output per agent
- Browser mode: 1500 input + 200 output per step per agent, times max_steps
- 20% overhead added for the friction-consolidation LLM pass
- Result rounded up to nearest cent, minimum 1 cent

Three Supabase RPCs:

- `deduct_balance(p_user_id, p_amount_cents)` → boolean success
- `add_balance(p_customer_id, p_amount_cents)` — Stripe customer ID
- `refund_balance(p_user_id, p_amount_cents)` — on job failure

The API's `jobs.result` column stores a `billed_cents` field that the front end can use to show how much a job cost.

### CORS

Allowed origins (hardcoded in `config.py`):

- `https://ux-swarm.com`
- `https://www.ux-swarm.com`
- `http://localhost:3000`

---

## Worker Service (`src/worker/`)

Private FastAPI app on Railway. Not publicly reachable. The API forwards jobs to it.

**`POST /run`** — accepts `JobPayload`, returns 202 immediately, runs `execute_swarm()` as a background task.

### `execute_swarm()` (`services/executor.py`)

```
1. write_running(job_id, num_agents)   → status="running", total=N
2. Define on_agent_done callback       → fires write_progress(job_id, done) per agent
3. For browser mode: acquire global asyncio.Semaphore(3)
4. Call run_browser_swarm() or run_screenshot_swarm()
5. On success: write_result(job_id, swarm_result.model_dump())
6. On CliError / Exception: write_failure(job_id, error_message)
```

Screenshot mode extra step: fetches the image URL (Supabase Storage signed URL) with httpx, saves to a temp file, then deletes it after the run.

### Semaphore Pattern

Global `asyncio.Semaphore(max_concurrent_browsers)` initialized at startup (default: 3). Only 3 browser jobs can run simultaneously across all concurrent requests. Screenshot jobs skip the semaphore entirely.

### Supabase Writes (`services/supabase.py`)

Four functions that update the `jobs` table:

- `write_running(job_id, total)`: `status="running"`, `total=N`
- `write_progress(job_id, progress)`: `progress=N` (count of done agents)
- `write_result(job_id, result_dict)`: `status="complete"`, `result=<SwarmResult>`, `completed_at=now()`
- `write_failure(job_id, error)`: `status="failed"`, `result={"error": "..."}`

These are what Supabase Realtime streams to the frontend.

---

## Database Schema

### `users` table

```sql
id                 uuid primary key   -- matches Supabase Auth uid
email              text
balance_cents      int default 0      -- current credit balance in cents
stripe_customer_id text               -- for add_balance RPC lookup
```

### `jobs` table

```sql
id            uuid primary key default gen_random_uuid()
user_id       uuid references users
status        text          -- queued | running | complete | failed
mode          text          -- screenshot | browser
target        text          -- URL or Supabase Storage signed URL
task          text
config        jsonb         -- { users, model, max_steps, viewport, max_concurrent }
progress      int           -- agents completed so far
total         int           -- total agents in swarm
result        jsonb         -- SwarmResult dict on success, {"error": "..."} on failure
billed_cents  int           -- amount charged for this job
created_at    timestamptz default now()
completed_at  timestamptz   -- null until complete
```

Row-level security: users can only see their own jobs (enforced both by RLS in Supabase and by `.eq("user_id", user_id)` checks in the API).

---

## Supabase Realtime

The frontend subscribes to changes on the specific `jobs` row after job creation. Pattern:

```ts
const channel = supabase
  .channel(`job-${jobId}`)
  .on(
    "postgres_changes",
    {
      event: "UPDATE",
      schema: "public",
      table: "jobs",
      filter: `id=eq.${jobId}`,
    },
    (payload) => {
      const job = payload.new;
      // job.status, job.progress, job.total, job.result
    },
  )
  .subscribe();
```

Updates come from the worker as it calls `write_running`, `write_progress`, `write_result`, or `write_failure`. The frontend renders these incrementally: a progress bar for `running` state (`progress / total`), full results on `complete`.

---

## Storage (Screenshot Upload Flow)

Architecture doc specifies:

1. Next.js API route generates a presigned upload URL (Supabase Storage)
2. Browser uploads the image directly to Supabase Storage (not through Next.js)
3. Browser gets back the signed URL of the uploaded file
4. That URL is passed as `target` in `POST /jobs`
5. The worker fetches the signed URL (httpx), saves to temp file, runs screenshot swarm

Bucket: `screenshots`, access: private (signed URLs only).

The worker's `_fetch_screenshot()` already handles this: it GETs the URL with a 30s timeout and saves to a temp file before calling `run_screenshot_swarm()`.

---

## Auth Flow (Supabase Auth)

1. User signs up / logs in via Supabase Auth (email or OAuth)
2. Supabase returns a session with a JWT
3. Frontend includes JWT as `Authorization: Bearer <token>` on all API calls to Railway
4. Railway API verifies JWT against Supabase's JWKS endpoint

The Supabase JS client handles token refresh automatically. The frontend needs to:

- Initialize Supabase client with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Use `supabase.auth.getSession()` to get the current session
- Pass `session.access_token` as the Bearer token in fetch calls to the Railway API

---

## Payment Flow (Stripe Checkout)

1. Frontend creates a Stripe Checkout session (via a Next.js API route or directly from the client using Stripe.js)
2. Session must include `metadata: { amount_cents: N }` and the user's `stripe_customer_id`
3. User completes payment on Stripe-hosted page
4. Stripe sends `checkout.session.completed` webhook to `POST /webhooks/stripe` on Railway API
5. API calls `add_balance(customer_id, amount_cents)` Supabase RPC
6. User's `balance_cents` increases

Credit packs are pay-as-you-go (no subscriptions). Frontend needs to show current balance and link to purchase flow.

---

## Current Web Frontend State

### What exists

```
web/src/app/
  layout.tsx              — RootLayout with DM_Mono font, dark theme metadata
  page.tsx                — Landing page: logo + GitHub/PyPI/npm links
  globals.css             — Global resets, Dracula palette (#282a36), DM_Mono font
  page.module.css         — Page layout, button styles, logo sizing
  components/
    ScrollingTextBackground.tsx         — Animated 18-column SVG scroll effect
    ScrollingTextBackground.module.css  — CSS animations (scrollUp/scrollDown keyframes)
```

### What the landing page does

- Displays `ux-swarm-logo.svg` (360×104px, mobile; 540×156px, desktop)
- Shows three buttons: GitHub, PyPI, npm (external links)
- Animated background: 18 columns of 54 SVG images scrolling at different speeds
- Wheel event handler: scroll up = speed up animations, scroll down = slow down
- Uses Web Animations API `playbackRate` for smooth rate interpolation
- A commented-out install grid block (npm/pip/uv instructions) exists but is hidden

### What does NOT exist yet

- Supabase client (`@supabase/supabase-js` not installed)
- Authentication UI (login/signup pages, session management)
- Job submission form (URL input, screenshot upload, task field, config options)
- Results display (progress bar, completion rate, friction list, agent breakdown)
- Job history page
- Balance display and Stripe Checkout integration
- Any `lib/` directory (`supabase.ts`, `stripe.ts` — referenced in ARCHITECTURE.md but absent)
- Any API routes (no `app/api/` directory)
- Environment variable usage (no `.env.local`)

### Current dependencies

```json
{
  "next": "16.2.4",
  "react": "19.2.4",
  "react-dom": "19.2.4"
}
```

No Supabase client, no Stripe.js, no form library, no state management, no HTTP client wrapper.

### Design system in place

- **Font**: DM_Mono (300/400/500 weights), applied globally
- **Palette** (Dracula-inspired):
  - Background: `#282a36`
  - Accent: `#8be9fd` (cyan)
  - Text: `#F8F8F2` (off-white)
  - Comment color: `#6272A4` (muted purple)
- **Buttons**: 120×34px, 1px solid cyan border, uppercase, hover = cyan fill + dark text
- **CSS modules** throughout (no Tailwind, no CSS-in-JS)
- **Breakpoint**: 600px for mobile

---

## Environment Variables Needed

```bash
# Supabase (public — exposed to browser)
NEXT_PUBLIC_SUPABASE_URL=https://lupogvnooutmnemepsuc.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>

# Railway API (public — base URL for fetch calls)
NEXT_PUBLIC_API_URL=https://ux-swarm-api-production.up.railway.app

# Stripe (public key only in browser)
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_...

# Stripe (server-only, for API route that creates Checkout sessions)
STRIPE_SECRET_KEY=sk_live_...
```

---

## Job Lifecycle (Frontend Perspective)

```
1. User submits form
       ↓
2. [Screenshot mode] Upload image to Supabase Storage, get signed URL
       ↓
3. POST /jobs with { mode, target, task, config }
   Authorization: Bearer <supabase_jwt>
       ↓ (201) → { job_id }
       ↓ (402) → "Insufficient balance" → redirect to purchase
       ↓ (503) → "Worker unavailable" → show error
       ↓
4. Subscribe to Supabase Realtime:
   channel: `job-${jobId}`, table: jobs, filter: id=eq.${jobId}
       ↓
5. Receive updates:
   status="running", total=N → show "Starting..."
   progress=1..N             → show progress bar (progress/total)
   status="complete"         → render SwarmResult
   status="failed"           → show error from result.error
```

The `GET /jobs/{id}` endpoint exists as a fallback if Realtime fails (polling).

---

## What the SwarmResult Looks Like in the UI

On completion, `jobs.result` contains a full `SwarmResult`. Key display elements:

- **Completion rate**: `(completion_rate * 100).toFixed(0)%` with `±(margin_of_error * 100).toFixed(0)%` margin of error
- **Per-persona breakdown**: `user_breakdown` is `{ "Default User": 0.8, "Blind User": 0.4 }` — render as a small table or bar chart
- **Friction points**: `friction_points` is a deduplicated string array — render as a list
- **Cost**: `total_cost` in USD — show for transparency
- **Agent details**: `individual_results` — each agent's status, steps, friction, actions

Example result shape:

```json
{
  "completion_rate": 0.75,
  "margin_of_error": 0.085,
  "user_breakdown": {
    "Default User": 0.83,
    "Blind User": 0.4
  },
  "friction_points": [
    "No visible 'Login' label — 'Sign in' was ambiguous",
    "Password field has no strength indicator"
  ],
  "total_cost": 0.48,
  "avg_steps_to_completion": 4.2,
  "individual_results": [...]
}
```

---

## Key Integration Points and Gotchas

### Auth token delivery to Railway API

The Supabase JS client does not automatically attach tokens to arbitrary fetch calls. You must manually read the session and set the header:

```ts
const {
  data: { session },
} = await supabase.auth.getSession();
const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/jobs`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${session?.access_token}`,
  },
  body: JSON.stringify(payload),
});
```

### Realtime subscription cleanup

Supabase Realtime channels must be removed when the component unmounts to avoid memory leaks:

```ts
return () => {
  supabase.removeChannel(channel);
};
```

### Signed URL lifetime

Supabase Storage signed URLs expire. The worker fetches the screenshot immediately after job creation (5s API timeout to forward to worker, then worker fetches). This is fast enough that expiry shouldn't be an issue, but generating short-lived URLs (e.g., 1 hour) is sufficient.

### Worker semaphore is a global cap

Only 3 browser jobs can run simultaneously on the worker. If the worker is busy, new jobs queue (they don't fail — they wait inside `execute_swarm`). The frontend shows `status="queued"` while waiting. This is intentional and expected.

### `billed_cents` vs `credits`

The ARCHITECTURE.md mentions `users.credits` (integer count), but the actual code in `credits.py` and the Supabase RPCs use `balance_cents` (cents as an integer). The database schema in the architecture doc is aspirational/simplified. The real schema has `balance_cents` and RPC functions `deduct_balance`, `add_balance`, `refund_balance`.

### Model string format

The `config.model` field passed to the API must be a fully-qualified LiteLLM model string: `"anthropic/claude-opus-4-7"`, `"openai/gpt-4o"`, etc. The worker injects the corresponding API key from its environment and calls the LLM through LiteLLM.

### CORS is locked to specific origins

The API allows `http://localhost:3000` for dev and `https://ux-swarm.com` / `https://www.ux-swarm.com` for production. Any other origin (including Vercel preview deployments) will get CORS errors.

### Screenshot uploads bypass the API

The image never goes through Railway. The browser uploads directly to Supabase Storage using a presigned URL generated by a Next.js API route (or Supabase client directly). The signed URL is then passed as `target` in `POST /jobs`.

---

## Files to Create in the Web Frontend

Based on ARCHITECTURE.md and the gap analysis above, the frontend needs:

```
web/src/
  app/
    (auth)/
      login/page.tsx
      signup/page.tsx
    (app)/
      layout.tsx          — auth-gated layout
      dashboard/page.tsx  — job history + balance
      run/page.tsx        — job submission form
      jobs/[id]/page.tsx  — live job progress + results
    api/
      upload-url/route.ts   — generate Supabase Storage presigned URL
      checkout/route.ts     — create Stripe Checkout session
  lib/
    supabase.ts           — Supabase client singleton
    api.ts                — fetch wrapper for Railway API calls
    stripe.ts             — Stripe.js helpers
  components/
    JobForm.tsx           — URL/screenshot input + config
    JobProgress.tsx       — Realtime progress bar
    SwarmResult.tsx       — results display
    BalanceDisplay.tsx    — current balance + buy credits button
```

---

## Dependencies to Install

```bash
npm install @supabase/supabase-js @stripe/stripe-js stripe
```

These are the three non-negotiable additions. Everything else can be built with native browser APIs and React 19 features (useOptimistic, use(), server actions).

---

## Production Environment

- Supabase project: `lupogvnooutmnemepsuc.supabase.co`
- Railway API: `https://ux-swarm-private-production.up.railway.app` (the internal URL in `api/.env`; the public-facing URL may differ)
- Stripe: live keys already configured in `api/.env`
- Domain target: `ux-swarm.com` / `www.ux-swarm.com`
