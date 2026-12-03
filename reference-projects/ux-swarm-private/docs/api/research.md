# UX Swarm — API Service Research

_Full codebase read: `src/ux_swarm/`, `src/worker/`, `tests/`, `pyproject.toml`, `worker/Dockerfile`, `railway.json`, `.swarm/config.json`, and all docs in `docs/`._

---

## 1. What This Codebase Is

**ux-swarm** is a synthetic UX testing tool. It runs a configurable swarm of LLM agents — each embodying a distinct user persona — against either a static screenshot or a live URL. The result is a statistically meaningful completion rate, a deduplicated friction-point list, and a per-persona breakdown. The tool is currently a working CLI, and the goal is to wrap it in a web service without modifying the core swarm engine.

The repo currently has three distinct layers:

| Layer | Location | Status |
|---|---|---|
| CLI core / swarm engine | `src/ux_swarm/` | Complete, tested, production-quality |
| Worker service | `src/worker/` | Complete, deployed to Railway |
| API service | (not yet built) | Next to build |
| Frontend | (not yet built) | After API |

---

## 2. The CLI Core — Deep Architecture

### Entry Point & Command Structure

Registered as both `swarm` and `ux-swarm` via `pyproject.toml`:

```
[project.scripts]
ux-swarm = "ux_swarm.cli:cli"
swarm = "ux_swarm.cli:cli"
```

The root Click group is `SmartGroup` (`cli.py:135`) — a `click.Group` subclass that intercepts bare invocations. When the first argument looks like a URL (starts with `http://`/`https://`, matches `_BARE_URL_RE`, or resolves via `Path().exists()`) or an image extension (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`), `parse_args` automatically prepends `run` so `swarm example.com "task"` works without typing `run`.

#### Commands

| Command | Purpose |
|---|---|
| `run <target> <task> [options]` | Core command — runs the swarm |
| `config` | 4-step interactive setup wizard |
| `users [--edit]` | List personas; `--edit` writes `users.json` to disk |
| `results [-n N]` | Reverse-chronological table of saved runs |
| `expand` | Per-agent breakdown of the most recent result |
| `help [command]` | Show help |

#### Help Formatting System

Two custom Click subclasses: `SwarmCommand` (for subcommands) and `SmartGroup` (for the root group). Both override `format_help` to produce a unified single-column aligned layout — sorting options alphabetically, stripping `[OPTIONS]` metavar, replacing all-caps words with angle-bracket metavars (`TARGET` → `<target>`). The `SmartGroup.format_help` merges `run`'s options directly into the root help page so the shortcut form (`swarm <url> <task>`) is fully self-documenting.

### Configuration System (`config.py`)

Two config file locations, loaded in order with local overriding global:

```
~/.config/ux-swarm/config.json   ← global defaults
.swarm/config.json               ← project-level overrides (wins)
```

Config keys: `provider`, `api_key`, `model`.

`load_config()` merges both files via `dict.update()` — global first, then local overwrites. Raises `ValueError` on malformed JSON (not silently ignored).

`save_config(data, *, local=True)` defaults to local. The global path is available for the wizard but is unused in the current flow.

Three supported providers (`PROVIDERS` list in `config.py`):

| Name | Key | Env var |
|---|---|---|
| OpenAI | `openai` | `OPENAI_API_KEY` |
| Anthropic | `anthropic` | `ANTHROPIC_API_KEY` |
| Google Gemini | `gemini` | `GEMINI_API_KEY` |

`fetch_provider_models(provider_key, api_key)` makes a live HTTP call to each provider's models endpoint and filters to chat-capable models only (OpenAI: `gpt-*` / `chatgpt-*` / `o[0-9]*`, no `:`, no fine-tunes; Anthropic: all; Gemini: `gemini-*` excluding `embedding`). Returns `provider/model-id` format strings. Raises `ProviderAuthError` on HTTP 401/403.

`playwright_state()` returns `(playwright_installed: bool, chromium_installed: bool)` by importing `sync_playwright` and checking whether the Chromium executable path exists. Returns `(False, False)` if Playwright is not importable.

### Personas / User Types (`users.py`)

`UserType` Pydantic model: `label: str`, `weight: float`, `description: str`, `accessibility: str | None`.

Five default personas hardcoded in `DEFAULT_USERS`:

| Label | Weight | Note |
|---|---|---|
| Default User | 0.8 | Satisficing scanner, low friction tolerance |
| First-Time Visitor | 0.0 | Inactive by default |
| Power User | 0.0 | Inactive by default |
| Mobile User | 0.0 | Inactive by default |
| Blind User | 0.2 | `accessibility="screen_reader"` — keyboard-only navigation |

Weights don't need to sum to 1 — they are normalized at distribution time.

`distribute_users(users, n)` assigns exactly `n` slots proportional to weights. Rounding overshoot is trimmed from the tail; undershoot pads by repeating `users[0]`. Every user with weight > 0 gets at least one slot after rounding.

`load_users()` reads `.swarm/users.json` if it exists; falls back to `DEFAULT_USERS` on missing file or empty list. Raises `CliError` on invalid JSON or schema violations. Users can override via `swarm users --edit` which writes the defaults to disk as a starting point.

### The Swarm Engine (`swarm.py`)

Two public async functions:

#### `run_screenshot_swarm(...) -> SwarmResult`

```python
async def run_screenshot_swarm(
    target: str,          # local file path to image
    task: str,
    users: list[UserType],
    num_agents: int,
    model: str,           # "provider/model-id" format
    max_concurrent: int,
    on_agent_done: Callable[[int, int, AgentResult | None], None] | None = None,
) -> SwarmResult
```

1. `distribute_users(users, num_agents)` → weighted agent assignment
2. `asyncio.Semaphore(max_concurrent)` — caps concurrent LLM calls
3. `asyncio.TaskGroup` fans out N `_run_agent` coroutines; each acquires the semaphore, calls `run_screenshot_agent`, constructs `AgentResult`
4. On completion (or failure), calls `on_agent_done(done_count, num_agents, result_or_None)`
5. Staggered launch: first `max_concurrent` tasks are created with 0.3s delays between them
6. `_consolidate_friction_points(raw_friction, model)` — one LLM deduplication call
7. `_aggregate(...)` → `SwarmResult`

#### `run_browser_swarm(...) -> SwarmResult`

```python
async def run_browser_swarm(
    url: str,
    task: str,
    users: list[UserType],
    num_agents: int,
    model: str,
    max_concurrent: int,
    max_steps: int,
    viewport: int = 1280,
    headed: bool = False,
    on_agent_done: Callable[[int, int, AgentResult | None], None] | None = None,
    on_agent_step: Callable[[int, str, str, int], None] | None = None,
) -> SwarmResult
```

1. Distributes users across agents
2. Two semaphores: `browser_sem` (caps concurrent Playwright contexts) and `llm_sem` (caps concurrent LLM calls) — both size `max_concurrent`
3. `async with async_playwright()` → `browser = chromium.launch(headless=not headed)` — one browser, N contexts
4. `asyncio.TaskGroup` fans out N `_run_agent` coroutines
5. Each agent: `browser.new_context(viewport, user_agent)` → navigate → step loop
6. `on_agent_step(agent_id, status, detail, step)` fires on every step change
7. After all agents: browser.close, consolidate friction, aggregate

**Critical detail**: `on_agent_done` and `on_agent_step` are synchronous callables (`Callable[..., None]`), not coroutines. They fire from inside async code, so async work must be scheduled via `asyncio.get_running_loop().create_task(coro)`.

#### `_consolidate_friction_points(raw, model)`

An LLM call that deduplicates all friction strings into canonical phrases. Input: flat list of strings from all agents and steps. Output: list of same length where identical root problems have byte-for-byte identical strings. Uses `json_object` response format, extracts `"canonical"` key. Silently returns original list on failure. Cost tracked separately and added to `extra_cost` in `_aggregate`.

#### `_aggregate(...) -> SwarmResult`

Pure function, no I/O. Computes:
- `completion_rate` = completed agents / total attempted agents
- `margin_of_error` = 1.96 × √(p(1−p)/n) — 95% confidence interval half-width
- `user_breakdown` = per-label completion rates
- `avg_steps_to_completion` (browser only) = mean steps for successful agents
- `total_cost` = sum of all agent costs + consolidation cost

Raises `CliError` if zero agents produced results ("All N agents failed. Check your API key…").

### The Agent Layer (`agents.py`)

#### Screenshot Agent: `run_screenshot_agent(...)`

```python
async def run_screenshot_agent(
    target: str,
    task: str,
    user_type: UserType,
    model: str,
) -> tuple[ScreenshotDecision, int, int, float]
```

1. `_load_image(target)` — reads local file, base64-encodes it, detects MIME type from extension
2. `_build_system_prompt(user_type)` — embeds persona label+description + full `ScreenshotDecision` JSON schema
3. `_call_with_retry(model, messages)` — LLM call with exponential backoff (60→120→240s + 50% jitter) on `RateLimitError`; fails after 4 total attempts
4. Parse response into `ScreenshotDecision` via `model_validate_json` — hard fallback on parse failure (abandoned=True, parse_failure reason)
5. Returns `(decision, input_tokens, output_tokens, cost)`

#### Browser Agent: `run_browser_agent(...)`

```python
async def run_browser_agent(
    browser: Browser,
    url: str,
    task: str,
    user_type: UserType,
    model: str,
    llm_semaphore: asyncio.Semaphore | None,
    max_steps: int,
    agent_index: int,
    viewport: int = 1280,
    on_step: Callable[[str, str, int], None] | None = None,
) -> tuple[AgentResult, int, int, float]
```

Per-agent state initialized: `status="timeout"`, `steps_taken=0`, empty lists for friction/actions/urls.

Screen-reader mode: if `user_type.accessibility == "screen_reader"`, `allowed_actions` becomes `SCREEN_READER_ACTIONS = ("press_key", "type", "done", "give_up")` and screenshots are NOT taken (no visual context for blind users). The system prompt is augmented with `_SCREEN_READER_NOTE`.

Browser context setup:
- `browser.new_context(viewport={width, height=720}, user_agent=_USER_AGENT)`
- `add_init_script(_WEBDRIVER_MASK)` — hides `navigator.webdriver` from JS
- `page.goto(url, wait_until="domcontentloaded", timeout=30s)`
- Then `wait_for_load_state("networkidle", timeout=2s)` with exception swallowed — optional JS-settle

Step loop (up to `max_steps`):
1. Screenshot the viewport (`full_page=False`) unless screen reader mode
2. `_extract_interactive_elements(page)` — JS evaluation enumerating visible interactive elements (links, buttons, inputs, ARIA roles), capped at `ELEMENT_CAP=50`
3. Build user prompt: `Step N/M. URL: ... \n Interactive elements:\n[0] BUTTON "Sign Up"\n...\n Recent actions:\n  click: [0] ...\n What do you do next?`
4. Call LLM (with `llm_semaphore` if provided), parse `BrowserStep`
5. Collect `step_data.friction_observed` into `all_friction`
6. Dispatch action: click (with new-tab follow via `_click_and_follow`), type (`.fill()`), scroll (JS `window.scrollBy`), hover, select_option, press_key (with new-tab follow for Enter/Space)
7. Terminal actions: `done` → `status="completed"`, `give_up` → `status="abandoned"`

Element index safety: validates `element_index` is non-null for ELEMENT_ACTIONS and in range; skips action on validation failure (continues to next step).

`_extract_interactive_elements`: maps `raw_index` (DOM order including invisible elements) to `logical_index` (visible-only counter) so the LLM's element index always maps to the correct locator in the parallel `locators` list.

Finally block: always `await browser_context.close()`. `CancelledError` is re-raised.

### Data Models (`models.py`)

```python
class UserType(BaseModel):
    label: str
    weight: float       # relative sampling weight
    description: str    # injected verbatim into LLM system prompt
    accessibility: str | None = None  # "screen_reader" → keyboard-only

class ScreenshotDecision(BaseModel):
    target_element: str
    reasoning: str
    comment: str        # first-person one-sentence summary
    friction_observed: list[str]
    completed: bool
    abandoned: bool
    abandonment_reason: str | None

class BrowserStep(BaseModel):
    thinking: str
    action: str         # click | type | scroll | hover | press_key | select_option | done | give_up
    element_index: int | None
    text: str
    friction_observed: list[str]
    success: bool | None  # True=done, False=give_up; None for other actions

class AgentResult(BaseModel):
    agent_index: int
    user_type: str
    status: Literal["completed", "abandoned", "timeout", "error"]
    abandonment_reason: str | None
    friction_points: list[str]
    comment: str
    target_element: str | None = None   # screenshot mode only
    reasoning: str | None = None        # screenshot mode only
    steps_taken: int                    # always 1 in screenshot mode
    input_tokens: int
    output_tokens: int
    cost: float
    actions_taken: list[str] | None = None   # browser mode
    urls_visited: list[str] | None = None    # browser mode
    duration: float | None = None            # browser mode, wall-clock seconds

class SwarmResult(BaseModel):
    timestamp: str          # ISO 8601 UTC
    mode: Literal["screenshot", "browser"]
    target: str
    task: str
    model: str              # model ID without provider prefix
    users: int              # total agents that produced results
    completion_rate: float
    margin_of_error: float
    user_breakdown: dict[str, float]    # label → completion rate
    friction_points: list[str]          # canonical deduplicated phrases
    total_cost: float
    individual_results: list[AgentResult]
    avg_steps_to_completion: float = 0.0
```

`SwarmResult.model_dump()` serializes directly into the `jobs.result` JSONB column in Supabase. This is the contract between the swarm engine and the database.

### CLI Run Flow

```
swarm https://example.com "sign up"
  → SmartGroup.parse_args: detects URL, prepends "run"
  → cli.run(): _resolve_target() → (is_url=True, target)
  → load_config() → {provider, api_key, model}
  → _inject_api_key() → os.environ[ANTHROPIC_API_KEY] = api_key
  → is_url → _run_browser()
    → playwright_state() → check chromium installed
    → load_users() → user_types
    → _make_agent_labels() → {agent_id: label_markup}
    → Live(_LiveRenderable()) → starts Rich live display
    → asyncio.run(run_browser_swarm(...))
    → _save_result(result) → appends to .swarm/results.json
    → _print_swarm_result(result)
```

Result persistence: `_save_result` appends `result.model_dump()` to a JSON array in `.swarm/results.json`. Silently warns on I/O failure (never raises).

### Error Handling

`CliError(click.ClickException)` — overrides `show()` to print in red with two trailing blank lines. Raised for: missing model/API key config, image not found, all agents failed, invalid config/results JSON.

The `--verbose` flag passes exceptions through instead of wrapping in `CliError` — shows full tracebacks for debugging.

`_call_with_retry` exponential backoff: `_RETRY_DELAYS = (60, 120, 240)` seconds + 50% jitter. After 4 total attempts: raises `CliError("Rate limited after 4 attempts...")`. The sentinel pattern `(*_RETRY_DELAYS, None)` ensures the last iteration raises rather than sleeping.

`CancelledError` is explicitly re-raised everywhere (never swallowed) — critical for `asyncio.TaskGroup` to propagate cancellation correctly.

### Menu System (`menu.py`)

Arrow-key terminal select widget. `GoBack` sentinel exception raised on Escape key. `SystemExit(130)` on Ctrl-C (POSIX convention). Used in wizard steps and the config command.

### Config Wizard (`wizard.py`)

Four linear steps, supports back-navigation via `GoBack`:

1. `_wizard_step_provider` — select provider name, writes `provider_key`/`provider_name`
2. `_wizard_step_api_key` — hidden input, validates against provider API, retries on auth failure, fetches model list, writes `api_key`/`model_options`
3. `_wizard_step_model` — select from fetched model list, writes `model`
4. `_wizard_step_playwright` — offer to install Playwright/Chromium via subprocess; skippable

`_Spinner` — thread-based context manager spinner using `sys.stdout` directly (not Rich Console, to avoid cursor-tracking conflicts with the surrounding prompt loop).

### Display System (`display.py`)

`_build_display(agent_labels, agent_states, done_count, num_agents, start_time, max_steps)` returns a Rich `Group` containing a per-agent status table + elapsed timer + completion counter. Columns: label (20ch), status (10ch), optional step progress (12ch, browser only), detail (variable).

`_print_swarm_result(result)` renders: total agents with margin of error, completion rate (+ avg steps for browser), per-persona breakdown (if > 1 type), top-5 friction points with mention counts, link to results.json.

`_expand_result(result)` renders full per-agent breakdown: status, comment, abandonment reason, friction bullets, then aggregated pain points with counts.

`ASCII_ART` banner — includes version number interpolated from package metadata. Per memory, shown on first run or version change only.

---

## 3. The Worker Service — Complete Implementation

The worker is fully built and deployed. This is the reference implementation for the API service.

### Directory Structure

```
src/worker/
  app/
    main.py              FastAPI app, lifespan, API key injection, semaphore init
    api/
      run.py             POST /run → 202 Accepted + BackgroundTasks
      health.py          GET /health → {"status":"ok"}
    models/
      job.py             JobPayload, JobConfig Pydantic schemas
    services/
      executor.py        execute_swarm() — bridges swarm engine to Supabase
      supabase.py        Async Supabase client + write helpers
    core/
      config.py          WorkerSettings(BaseSettings) — reads env vars
      logging.py         basicConfig setup
      state.py           Global semaphore init/getter (avoids circular import)
worker/
  Dockerfile             Railway deployment
```

### JobPayload / JobConfig (locked schema)

```python
class JobConfig(BaseModel):
    users: int = 20
    model: str              # "anthropic/claude-sonnet-4-5"
    max_steps: int = 8      # browser only
    viewport: int = 1280    # browser only
    max_concurrent: int = 5

class JobPayload(BaseModel):
    job_id: str
    mode: Literal["browser", "screenshot"]
    target: str             # URL (browser) or Supabase Storage signed URL (screenshot)
    task: str
    config: JobConfig
```

This schema is locked and matches what the API service must POST.

### Executor (`executor.py`)

Key pattern — sync callback scheduling async Supabase writes:

```python
def on_agent_done(done: int, _total: int, _result: AgentResult | None) -> None:
    asyncio.get_running_loop().create_task(write_progress(job_id, done))
```

Safe because `on_agent_done` is always called from inside `_run_agent` in the `TaskGroup` — the event loop is guaranteed to be running.

Screenshot mode downloads the Supabase Storage signed URL to a temp file, passes the local path to `run_screenshot_swarm`, then cleans up in `finally`:

```python
async def _fetch_screenshot(url: str) -> Path:
    async with httpx.AsyncClient() as client:
        resp = await client.get(url, timeout=30.0)
        resp.raise_for_status()
    suffix = Path(url.split("?")[0]).suffix or ".png"
    fd, tmp_name = tempfile.mkstemp(suffix=suffix)
    os.write(fd, resp.content); os.close(fd)
    return Path(tmp_name)
```

Error handling: catches `CliError` (from `_aggregate` when all agents fail) and bare `Exception`; both write `status: failed` to Supabase. Without this, the frontend would hang waiting for a Realtime update that never comes.

### Supabase Client (`supabase.py`)

Lazy singleton `AsyncClient` initialized on first call. Uses `supabase_secret_key` (service role) — bypasses RLS, allowing worker writes to any job row.

Four write helpers (all `UPDATE jobs WHERE id = job_id`):
- `write_running(job_id, total)` — sets `status="running"`, `total=N`
- `write_progress(job_id, progress)` — updates `progress=N`
- `write_result(job_id, result_dict)` — sets `status="complete"`, `result=...`, `completed_at=now()`
- `write_failure(job_id, error)` — sets `status="failed"`, `result={"error": error}`

**Note**: There was a race condition discovered during Phase 2 testing where `write_progress` was overwriting `status: complete` back to `status: running`. The current implementation avoids this by only writing `progress` in `write_progress` (not also setting status).

### WorkerSettings

```python
class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file="worker/.env", env_file_encoding="utf-8")
    supabase_url: str
    supabase_secret_key: str
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    max_concurrent_browsers: int = 3
```

Note: The plan doc specified `supabase_service_role_key` but the implementation uses `supabase_secret_key`. This field name is what the API service must use when constructing `JobPayload`.

### Global Semaphore (state.py)

```python
_browser_sem: asyncio.Semaphore | None = None

def init_semaphore(max_concurrent: int) -> None:
    global _browser_sem
    _browser_sem = asyncio.Semaphore(max_concurrent)

def get_browser_semaphore() -> asyncio.Semaphore:
    assert _browser_sem is not None
    return _browser_sem
```

Initialized in lifespan, exposed via getter to avoid circular import between `main.py` and `executor.py`.

### Main App (`main.py`)

```python
@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    setup_logging()
    for value, name in _API_KEY_ENV_VARS:
        if value:
            os.environ[name] = value    # inject provider keys from settings into env
    init_semaphore(settings.max_concurrent_browsers)
    yield

app = FastAPI(title="ux-swarm-worker", lifespan=lifespan)
app.include_router(health.router)
app.include_router(run.router)
```

LiteLLM reads API keys from env vars automatically — the lifespan injects them from Railway env vars.

### Dockerfile

```dockerfile
FROM python:3.11-slim-bookworm
# System deps for Chromium (libnss3, libatk1.0-0, etc.)
COPY pyproject.toml . && COPY README.md . && COPY src/ src/
RUN pip install --no-cache-dir -e ".[worker]"
RUN playwright install chromium --with-deps
EXPOSE 8000
CMD uvicorn worker.app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

Uses `${PORT:-8000}` to pick up Railway's dynamic `PORT` env var. Builder: Dockerfile (not Nixpacks — Playwright needs system deps). `railway.json` configures `dockerfilePath: "worker/Dockerfile"` and `healthcheckPath: "/health"`.

### Deployment Status

Worker is live on Railway. Private network URL: `ux-swarm-private.railway.internal`. Phase 4 handoff complete: `JobPayload`/`JobConfig` schema is locked, Supabase Realtime is enabled on `jobs` table.

---

## 4. Supabase Schema

```sql
-- users table (mirrors Supabase Auth)
create table public.users (
  id                  uuid primary key references auth.users on delete cascade,
  email               text,
  credits             int default 0,
  stripe_customer_id  text
);

-- jobs table
create table public.jobs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.users,
  status        text not null default 'queued',   -- queued | running | complete | failed
  mode          text not null,                     -- screenshot | browser
  target        text not null,                     -- URL or Supabase Storage signed URL
  task          text not null,
  config        jsonb not null default '{}',       -- { users, model, max_steps, viewport }
  progress      int default 0,
  total         int default 0,
  result        jsonb,                             -- SwarmResult (written on completion)
  created_at    timestamptz default now(),
  completed_at  timestamptz
);

-- RLS: users can only read their own jobs
alter table public.jobs enable row level security;
create policy "users read own jobs"
  on public.jobs for select
  using (auth.uid() = user_id);
```

The worker uses the service role key (bypasses RLS for writes). The API service uses the anon key + JWT (subject to RLS for reads).

---

## 5. What the API Service Must Do

The API service (`ux-swarm-api`) is a lightweight FastAPI app with no Playwright dependency. It sits between the Next.js frontend and the worker.

### Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/jobs` | Create job, check/deduct credits, forward to worker, return job_id |
| `GET` | `/jobs/{id}` | Direct Supabase read (Realtime fallback) |
| `POST` | `/webhooks/stripe` | Top up credits on successful payment |
| `GET` | `/health` | Railway health check |

### Full Request Lifecycle

```
1. Frontend POSTs to /jobs with:
   - Authorization: Bearer <supabase_jwt>
   - Body: { mode, target, task, config: { users, model, max_steps, viewport } }

2. API verifies JWT → extracts user_id (UUID)

3. API reads users.credits from Supabase
   - If credits == 0 → 402 Payment Required

4. API atomically decrements credits (UPDATE WHERE credits > 0, check RETURNING)
   - If no row updated → 402 (race condition protection)

5. API INSERTs job row: { user_id, status: "queued", mode, target, task, config }
   - Returns job UUID

6. API POSTs to Worker (private network):
   POST http://ux-swarm-private.railway.internal/run
   { job_id, mode, target, task, config }
   Timeout: 5s (fire-and-forget — only waiting for 202 Accepted)

7. API returns { job_id } to frontend

8. Frontend subscribes to Supabase Realtime on jobs row

9. Worker runs swarm, writes progress + result to Supabase

10. Realtime pushes updates to frontend
```

---

## 6. Key Engineering Decisions for the API Service

### 6.1 JWT Verification

Every endpoint except `/webhooks/stripe` and `/health` must verify the Supabase JWT. Two options:

**Option A — jose library (lightweight)**:
```python
from jose import jwt
async def get_current_user(authorization: str = Header(...)):
    token = authorization.removeprefix("Bearer ")
    payload = jwt.decode(token, SUPABASE_JWT_SECRET, algorithms=["HS256"])
    return payload["sub"]  # user UUID
```
Requires `SUPABASE_JWT_SECRET` env var (from Supabase Project Settings → API → JWT Secret).

**Option B — Supabase Python client with anon key + JWT**:
```python
client = await acreate_client(SUPABASE_URL, SUPABASE_ANON_KEY)
user = await client.auth.get_user(jwt_token)
```
Verifies against Supabase's JWKS endpoint. Slightly more network overhead per request but doesn't require storing the JWT secret separately.

**Recommendation**: Option A for simplicity and zero additional round-trips. Store `SUPABASE_JWT_SECRET` as Railway env var.

### 6.2 Credit Deduction — Atomicity

Must be a single atomic SQL operation to prevent double-spend under concurrent requests:

```sql
UPDATE public.users
SET credits = credits - 1
WHERE id = $user_id AND credits > 0
RETURNING credits;
```

If `RETURNING` returns no rows: credits were zero (or became zero between check and update). Return 402.

Use a Supabase RPC (Postgres function) to make this a single round-trip instead of a read + conditional write:

```sql
CREATE OR REPLACE FUNCTION deduct_credit(p_user_id uuid)
RETURNS int LANGUAGE sql AS $$
  UPDATE public.users
  SET credits = credits - 1
  WHERE id = p_user_id AND credits > 0
  RETURNING credits;
$$;
```

Call via: `await client.rpc("deduct_credit", {"p_user_id": user_id}).execute()`. If result is empty: return 402.

### 6.3 Fire-and-Forget to Worker

The API must not block on the worker completing. The worker returns 202 Accepted immediately.

```python
async with httpx.AsyncClient() as client:
    try:
        resp = await client.post(
            f"{settings.worker_internal_url}/run",
            json=payload.model_dump(),
            timeout=5.0,
        )
        resp.raise_for_status()
    except Exception:
        # Worker not reachable — mark job failed immediately
        await mark_job_failed(job_id, "Worker unreachable")
        raise HTTPException(status_code=503, detail="Worker unavailable")
```

`WORKER_INTERNAL_URL` = `http://ux-swarm-private.railway.internal` (Railway private network).

### 6.4 Stripe Webhook

```python
@router.post("/webhooks/stripe")
async def stripe_webhook(request: Request):
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig, settings.stripe_webhook_secret)
    except stripe.error.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")

    if event.type == "checkout.session.completed":
        session = event.data.object
        customer_id = session.customer
        credits_to_add = session.metadata.get("credits", 0)  # set in Checkout session creation
        # UPDATE users SET credits = credits + N WHERE stripe_customer_id = customer_id
    return {"received": True}
```

**Always verify Stripe signature.** Never trust raw payload without verification.

### 6.5 ApiSettings (Pydantic Settings)

```python
class ApiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file="api/.env")

    supabase_url: str
    supabase_anon_key: str
    supabase_jwt_secret: str          # for JWT verification
    supabase_secret_key: str          # service role — for direct DB ops (credit deduction)
    worker_internal_url: str          # "http://ux-swarm-private.railway.internal"
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
```

Railway env vars required: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`, `SUPABASE_SECRET_KEY`, `WORKER_INTERNAL_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

### 6.6 Supabase Client Strategy in API

Two client instances:
- **Anon key + JWT**: for operations that should respect RLS (reading a user's jobs via `GET /jobs/{id}`)
- **Service role key**: for privileged writes (credit deduction, job insertion that needs to bypass constraints, or reading users table)

For simplicity in v1, use the service role key for all server-side operations (API is already server-trusted code). Never expose the service role key to the frontend.

### 6.7 Job Insertion

```python
result = await client.table("jobs").insert({
    "user_id": user_id,
    "status": "queued",
    "mode": payload.mode,
    "target": payload.target,
    "task": payload.task,
    "config": payload.config.model_dump(),
}).execute()
job_id = result.data[0]["id"]
```

Then POST to worker with the returned `job_id`.

### 6.8 GET /jobs/{id}

Direct Supabase read — fallback in case Realtime fails or the frontend needs to poll:

```python
@router.get("/jobs/{job_id}")
async def get_job(job_id: str, user_id: str = Depends(get_current_user)):
    result = await client.table("jobs").select("*").eq("id", job_id).eq("user_id", user_id).execute()
    if not result.data:
        raise HTTPException(status_code=404)
    return result.data[0]
```

The `user_id` check ensures users can only read their own jobs (belt-and-suspenders alongside RLS).

---

## 7. Proposed Directory Structure

```
src/
  ux_swarm/          ← existing, unchanged
  worker/            ← existing, unchanged
  api/               ← to build
    app/
      main.py        FastAPI app, lifespan, router registration
      api/
        jobs.py      POST /jobs, GET /jobs/{id}
        webhooks.py  POST /webhooks/stripe
        health.py    GET /health
      services/
        auth.py      JWT verification → Depends(get_current_user)
        credits.py   deduct_credit() + read_credits()
        supabase.py  Supabase client getter
        worker.py    forward_to_worker() — httpx fire-and-forget
      models/
        job.py       CreateJobRequest, JobResponse Pydantic schemas
      core/
        config.py    ApiSettings(BaseSettings)
        logging.py   setup_logging()
      main.py
api/
  Dockerfile         (parallel to worker/Dockerfile)
```

---

## 8. Request/Response Schemas (API Service)

### POST /jobs

**Request body**:
```python
class CreateJobRequest(BaseModel):
    mode: Literal["browser", "screenshot"]
    target: str          # URL (browser) or Supabase Storage signed URL (screenshot)
    task: str
    config: JobConfig    # reuse from worker.app.models.job — same schema
```

**Response** (201 Created):
```python
class CreateJobResponse(BaseModel):
    job_id: str
```

**Error codes**:
- `401` — missing or invalid JWT
- `402` — insufficient credits
- `422` — invalid request body
- `503` — worker unreachable

### GET /jobs/{id}

**Response** (200 OK): raw `jobs` row as dict.

### POST /webhooks/stripe

**Request**: raw body + `stripe-signature` header.
**Response** (200): `{"received": True}`.

---

## 9. Dependencies to Add

```toml
[project.optional-dependencies]
api = [
    "fastapi>=0.116",
    "uvicorn>=0.35",
    "supabase>=2.10",
    "httpx>=0.28",
    "pydantic-settings>=2.10",
    "python-dotenv>=1.1",
    "python-jose[cryptography]>=3.3",   # JWT verification
    "stripe>=7.0",                       # Stripe webhook
]
```

---

## 10. Dockerfile

```dockerfile
FROM python:3.11-slim-bookworm
WORKDIR /app
COPY pyproject.toml . && COPY README.md . && COPY src/ src/
RUN pip install --no-cache-dir -e ".[api]"
EXPOSE 8000
CMD uvicorn api.app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

No Playwright, no system deps. Much lighter than worker image (~150MB vs ~900MB).

---

## 11. Important Non-Obvious Details

### Worker uses `supabase_secret_key` not `supabase_service_role_key`

The plan doc used `supabase_service_role_key` but the actual implementation uses `supabase_secret_key`. Keep consistent: API service should use `supabase_secret_key` for the service role field name.

### `run_screenshot_swarm` takes a local file path, not a URL

`_load_image(target)` in `agents.py` does `Path(target).read_bytes()` — it only works with local paths. For the web product, the frontend uploads screenshots directly to Supabase Storage, and `target` in the job payload is a signed URL. The worker downloads it to a temp file. The API service doesn't need to handle this — it just passes the signed URL through to the worker.

### `on_agent_done` callback is synchronous

The swarm engine's `on_agent_done: Callable[[int, int, AgentResult | None], None]` is a sync callable. The worker bridges this to async Supabase writes via `asyncio.get_running_loop().create_task(coro)`. The API service does not call these functions — only the worker does.

### Config layering in worker vs CLI

The CLI reads `~/.config/ux-swarm/config.json` and `.swarm/config.json`. The worker has no config files — it reads everything from env vars via Pydantic Settings. The API service will be the same: env vars only, no file-based config.

### Model string format: `"provider/model-id"`

LiteLLM routing uses `"anthropic/claude-sonnet-4-5"` format. The CLI stores and reads this format. The worker receives it in `JobConfig.model`. The API service must pass through whatever the frontend sends — it does not validate or transform model strings.

### `workers.py` vs `cli.py` — CliError import

The executor imports `from ux_swarm.cli import CliError`. `CliError` is defined in `errors.py` but re-exported from `cli.py`. The worker plan refers to catching `CliError` — this is the `click.ClickException` subclass raised by `_aggregate` when all agents fail. The API service does not call swarm functions directly, so it doesn't need to import `CliError`.

### Persona distribution in worker

The worker calls `load_users()` which reads `.swarm/users.json` relative to the working directory. In the Railway container, this file doesn't exist — `load_users()` falls back to `DEFAULT_USERS`. For v1 this is fine. For v2, add `personas: list[dict] | None` to `JobConfig` so the frontend can pass custom personas.

### Race condition in progress writes (resolved)

During Phase 2 testing, a race was discovered: `write_progress` was updating both `status` and `progress`, so a late-arriving progress write after `write_result` would overwrite `status: complete` back to `status: running`. Fixed: `write_progress` now only updates `progress`, not `status`. `write_running` sets `status: running` + `total` at job start. `write_result` sets `status: complete` + `result` + `completed_at`. `write_failure` sets `status: failed`. No other function touches `status`.

### Railway private network

The worker is reachable internally as `http://ux-swarm-private.railway.internal`. This URL is only accessible from other Railway services in the same project. The API service must use this URL (not the public HTTPS URL) for the fire-and-forget POST.

---

## 12. Open Questions / Decisions to Resolve

1. **Credit pricing**: How many credits per run? Does browser mode cost more? (Browser mode makes up to `max_steps × num_agents` LLM calls vs 1 per agent for screenshot.) Suggested: 1 credit = 1 run regardless of mode, with browser mode having a higher credit cost per run (e.g., 3 credits for browser, 1 for screenshot).

2. **Screenshot upload flow in API**: The architecture doc says Next.js generates a presigned URL for Supabase Storage, the client uploads directly, then sends the signed URL in `POST /jobs`. The API service itself doesn't need to generate presigned URLs (that's a Next.js API route, not a Railway API endpoint) — but this should be confirmed.

3. **Stripe product/price IDs**: Credit packs need to be created in the Stripe dashboard. The metadata field `credits` on the Checkout session is how the webhook knows how many credits to add. Product structure needs to be decided before building the webhook.

4. **`RETURNING` behavior from Supabase RPC**: The `deduct_credit` RPC function returns the new credit balance. An empty result set means credits were zero. Confirm the supabase-py client correctly surfaces this as an empty `result.data` list.

5. **Job timeout**: What happens if a swarm hangs? The worker has no per-job wall-clock timeout. Long-running jobs hold the global browser semaphore indefinitely. For v1, Railway's service timeout handles this; for v2, add an explicit timeout in the executor.

6. **Result size**: A `SwarmResult` with 20 agents, each with full `actions_taken` and `urls_visited` lists, serializes to ~50–200KB of JSON. The Supabase `result` JSONB column has no practical size limit (Postgres JSONB supports up to 1GB per value), so this is fine for v1.

7. **Error response format**: The API should return consistent error bodies. FastAPI's default `HTTPException` detail is a string. For the frontend to display user-friendly messages, define a standard error schema: `{"error": "message", "code": "INSUFFICIENT_CREDITS"}`.

8. **Auth for GET /jobs/{id}**: Should the API verify the JWT or trust that RLS handles it? For belt-and-suspenders and clearer error messages, verify JWT in the endpoint and check `user_id` explicitly, even though RLS would also block unauthorized reads.

---

## 13. Build Order for API Service

1. `src/api/app/core/config.py` — `ApiSettings(BaseSettings)`
2. `src/api/app/core/logging.py` — `setup_logging()`
3. `src/api/app/services/supabase.py` — async client getter (service role)
4. `src/api/app/services/auth.py` — JWT verification → `get_current_user` dependency
5. `src/api/app/services/credits.py` — `deduct_credit()` + `read_credits()`
6. `src/api/app/services/worker.py` — `forward_to_worker(payload)` httpx fire-and-forget
7. `src/api/app/models/job.py` — `CreateJobRequest`, `CreateJobResponse`
8. `src/api/app/api/health.py` — `GET /health`
9. `src/api/app/api/jobs.py` — `POST /jobs`, `GET /jobs/{id}`
10. `src/api/app/api/webhooks.py` — `POST /webhooks/stripe`
11. `src/api/app/main.py` — FastAPI app, lifespan, router registration
12. `api/Dockerfile`
13. Add `[project.optional-dependencies] api = [...]` to `pyproject.toml`
14. Local test: start server, POST a job (mock worker), verify Supabase row created
15. Deploy to Railway (separate service from worker), set env vars
16. Integration test: full flow with real worker

---

## 14. What Doesn't Change

The entire swarm engine is used as-is by the worker and does not need to be touched for the API service:

| File | Role |
|---|---|
| `src/ux_swarm/swarm.py` | Orchestration — called by worker executor |
| `src/ux_swarm/agents.py` | Agent implementations — called by swarm |
| `src/ux_swarm/models.py` | Pydantic schemas — `SwarmResult` serializes into Supabase `result` JSONB |
| `src/ux_swarm/users.py` | Persona loading — called by executor |
| `src/ux_swarm/cli.py` | CLI commands — not used by API or worker except for `CliError` |
| `src/worker/` | Worker service — deployed, locked, not modified |

The API service only communicates with the worker via HTTP (`POST /run`) and with Supabase via the SDK. It has no direct dependency on the swarm engine code.
