# API Service — Implementation Plan

## What we're building

A lightweight FastAPI service (`src/api/`) that sits between the Next.js frontend and the already-deployed worker. It owns four responsibilities: JWT verification, credit gating, job creation, and Stripe webhook processing. The worker (`src/worker/`) is not touched.

---

## Prerequisites

- **Worker deployed** — `ux-swarm-private.railway.internal` is live (Phase 4 complete)
- **Supabase project** — `users` and `jobs` tables exist with RLS enabled
- **Stripe account** — products + webhooks configured (or ready to configure)
- Two new Postgres functions must be created in Supabase SQL editor (Step 0 below)

---

## Directory layout

```
src/
  api/
    __init__.py
    app/
      __init__.py
      main.py                   FastAPI app, lifespan, router registration
      api/
        __init__.py
        health.py               GET /health
        estimate.py             POST /estimate — cost before submission
        jobs.py                 POST /jobs, GET /jobs/{id}
        webhooks.py             POST /webhooks/stripe
      core/
        __init__.py
        config.py               ApiSettings(BaseSettings) — env vars
        logging.py              setup_logging()
      models/
        __init__.py
        job.py                  CreateJobRequest, CreateJobResponse
      services/
        __init__.py
        auth.py                 get_current_user — JWT → user_id
        credits.py              deduct_balance(), add_balance(), calculate_cost_cents()
        supabase.py             Async Supabase client singleton
        worker.py               forward_to_worker() — httpx fire-and-forget
api/
  Dockerfile                    Railway deployment (no Playwright)
```

All `__init__.py` files are empty. Mirrors the worker package structure exactly.

---

## Pricing model

**Wallet model with dollar-denominated balance.** Users load $X via Stripe; the frontend shows the estimated dollar cost before submission; on job creation the API deducts that estimated amount from the user's balance. No credits, no mental math.

Schema change from the credit design: rename `credits` → `balance_cents` (integer cents, avoids floating-point). All SQL functions, service code, and Stripe webhook handling are updated accordingly.

**Cost estimation** — before a user submits a job, the frontend (or a `GET /estimate` endpoint) computes the estimated cost from a pricing formula based on model, mode, agent count, and max steps. The API runs the same formula server-side before deducting. For v1, the deducted amount equals the estimate — no post-run reconciliation. The formula uses a conservative upper-bound estimate so users are never surprised mid-job.

**Top-up amounts:** $10 (1000¢), $25 (2500¢), $50 (5000¢), $100 (10000¢). The $100 tier carries a 10% bonus ($110 of balance) — "Get $10 free with $100 top-up" is legible in a way that bonus credits never are.

**Why not memberships?** Browser and screenshot runs differ by an order of magnitude in cost (browser = multi-step Playwright + LLM loop per agent; screenshot = single LLM call). A flat monthly seat would either under-charge heavy browser users or over-charge light screenshot users. The wallet model prices exactly what was consumed and lets users stay in control.

**v2 reconciliation (not in this plan):** After the worker completes a job, `SwarmResult.total_cost` holds the actual LLM API cost. A future step can refund `deducted_cents - actual_cents` to the user's balance for precision billing. For v1, the estimate is the charge.

---

## Step 0 — Supabase SQL setup

Run all three functions in the Supabase SQL editor before writing any API code. These are the only Supabase changes required. The schema column to add is `balance_cents integer not null default 0` on the `users` table (replaces any existing `credits` column).

### Function 1: `deduct_balance`

Atomically decrements the user's balance by `p_amount_cents`. Returns `true` if the update succeeded (balance was sufficient), empty result if balance was too low. The `WHERE balance_cents >= p_amount_cents` condition means the check and decrement happen in a single SQL statement — Postgres row-level locking guarantees no double-spend under concurrency.

```sql
create or replace function public.deduct_balance(p_user_id uuid, p_amount_cents int)
returns boolean
language sql
security definer
as $$
  update public.users
  set balance_cents = balance_cents - p_amount_cents
  where id = p_user_id and balance_cents >= p_amount_cents
  returning true;
$$;
```

`security definer` means the function runs with table owner privileges and bypasses RLS. Safe here because it's called by server-side trusted code with the service role key.

### Function 2: `add_balance`

Increments balance by `p_amount_cents`. Called by the Stripe webhook on successful top-up. The `balance_cents + p_amount_cents` expression is not expressible via the supabase-py `.update()` API, so a function is required.

```sql
create or replace function public.add_balance(p_customer_id text, p_amount_cents int)
returns void
language sql
security definer
as $$
  update public.users
  set balance_cents = balance_cents + p_amount_cents
  where stripe_customer_id = p_customer_id
    and p_amount_cents > 0;
$$;
```

### Function 3: `refund_balance`

Returns `p_amount_cents` to the user by `user_id`. Used when a job fails after the balance was already deducted — lookup key is the UUID, not `stripe_customer_id`, so a separate function is needed.

```sql
create or replace function public.refund_balance(p_user_id uuid, p_amount_cents int)
returns void
language sql
security definer
as $$
  update public.users
  set balance_cents = balance_cents + p_amount_cents
  where id = p_user_id
    and p_amount_cents > 0;
$$;
```

## Step 1 — Dependencies (`pyproject.toml`)

Add the `api` optional group alongside the existing `worker` group. The worker's deps are a subset — both share FastAPI, uvicorn, supabase, httpx, and pydantic-settings. The API adds JWT and Stripe libraries.

```toml
[project.optional-dependencies]
worker = [
    "fastapi>=0.116",
    "uvicorn>=0.35",
    "supabase>=2.10",
    "httpx>=0.28",
    "pydantic-settings>=2.10",
    "python-dotenv>=1.1",
]
api = [
    "fastapi>=0.116",
    "uvicorn>=0.35",
    "supabase>=2.10",
    "httpx>=0.28",
    "pydantic-settings>=2.10",
    "python-dotenv>=1.1",
    "python-jose[cryptography]>=3.3",
    "stripe>=7.0",
]
```

Install locally: `pip install -e ".[api]"`

---

## Step 2 — Config (`src/api/app/core/config.py`)

Pydantic Settings reads all values from Railway env vars (or a local `api/.env` for development). The `type: ignore[call-arg]` suppresses the false-positive about required fields without defaults — same pattern as the worker.

```python
from pydantic_settings import BaseSettings, SettingsConfigDict


class ApiSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file="api/.env",
        env_file_encoding="utf-8",
    )

    supabase_url: str
    supabase_secret_key: str       # service role — bypasses RLS
    supabase_jwt_secret: str       # from Supabase Project Settings → API → JWT Secret

    worker_url: str                # "http://ux-swarm-private.railway.internal"

    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""


settings = ApiSettings()  # type: ignore[call-arg]
```

**Railway env vars to set:**

| Variable                | Where to find it                                 |
| ----------------------- | ------------------------------------------------ |
| `SUPABASE_URL`          | Supabase → Project Settings → API                |
| `SUPABASE_SECRET_KEY`   | Supabase → Project Settings → API → service_role |
| `SUPABASE_JWT_SECRET`   | Supabase → Project Settings → API → JWT Settings |
| `WORKER_URL`            | `http://ux-swarm-private.railway.internal`       |
| `STRIPE_SECRET_KEY`     | Stripe → Developers → API keys                   |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Developers → Webhooks → signing secret  |

---

## Step 3 — Logging (`src/api/app/core/logging.py`)

Identical to the worker. Single function, called from lifespan.

```python
import logging


def setup_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
```

---

## Step 4 — Supabase client (`src/api/app/services/supabase.py`)

Lazy async singleton using the **service role key**. The API is trusted server-side code — bypassing RLS is correct here. We verify user ownership in application code (filtering by `user_id`), not by RLS.

```python
from supabase import AsyncClient, acreate_client

from api.app.core.config import settings

_client: AsyncClient | None = None


async def get_client() -> AsyncClient:
    global _client
    if _client is None:
        _client = await acreate_client(
            settings.supabase_url,
            settings.supabase_secret_key,
        )
    return _client
```

---

## Step 5 — Auth (`src/api/app/services/auth.py`)

Verifies the Supabase JWT and extracts the user UUID. Used as a FastAPI dependency via `Depends(get_current_user)`.

**How Supabase JWTs work:** Supabase signs JWTs with HS256 using the project's JWT secret. The `sub` claim is the user's UUID. The `aud` claim is always `"authenticated"` for signed-in users.

```python
from typing import Annotated

from fastapi import Depends, Header, HTTPException
from jose import JWTError, jwt

from api.app.core.config import settings


def get_current_user(authorization: Annotated[str, Header()] = "") -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    token = authorization.removeprefix("Bearer ")
    try:
        payload = jwt.decode(
            token,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user_id: str | None = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token missing sub claim")
    return user_id


CurrentUser = Annotated[str, Depends(get_current_user)]
```

The `CurrentUser` type alias makes endpoint signatures clean:

```python
@router.post("/jobs")
async def create_job(body: CreateJobRequest, user_id: CurrentUser) -> CreateJobResponse:
    ...
```

---

## Step 6 — Balance & cost estimation (`src/api/app/services/credits.py`)

Three functions wrapping the Supabase RPCs from Step 0, plus a pure cost-estimation helper. `deduct_balance` returns `True` if the balance was sufficient and was decremented, `False` if the user lacked funds — the caller raises HTTP 402 on `False`.

The `calculate_cost_cents` function uses hardcoded Claude Sonnet 4.5 pricing ($3/M input, $15/M output) to estimate the total LLM cost for a run. It uses conservative upper-bound per-agent token estimates so the user is never surprised. For v1, this estimated amount is the amount deducted — no post-run adjustment.

```python
import math

from api.app.services.supabase import get_client

# (input_price_per_M_tokens, output_price_per_M_tokens) in USD
_MODEL_PRICING: dict[str, tuple[float, float]] = {
    "claude-haiku":  (0.25,  1.25),
    "claude-sonnet": (3.0,  15.0),
    "claude-opus":   (15.0, 75.0),
    "gpt-4o-mini":   (0.15,  0.60),
    "gpt-4o":        (2.5,  10.0),
    "gemini-flash":  (0.075, 0.30),
    "gemini-pro":    (1.25,  5.0),
}
_DEFAULT_PRICING = _MODEL_PRICING["claude-sonnet"]


def _model_pricing(model: str) -> tuple[float, float]:
    model_lower = model.lower()
    for key, price in _MODEL_PRICING.items():
        if key in model_lower:
            return price
    return _DEFAULT_PRICING


def calculate_cost_cents(mode: str, users: int, max_steps: int) -> int:
    """
    Estimate the total LLM cost for a run in cents. Used both by GET /estimate
    and by POST /jobs before deducting from the user's balance.
    Uses upper-bound per-agent token estimates. Minimum charge: 1¢.
    """
    input_per_m, output_per_m = _model_pricing(model)

    if mode == "screenshot":
        # 1 LLM call per agent: ~1800 input tokens (system + base64 image) + ~300 output
        input_tokens = users * 1800
        output_tokens = users * 300
    else:  # browser
        # Multi-step loop: ~1500 input tokens per step (growing context) + ~200 output
        # 20% overhead for consolidation pass; assume all agents run all steps (upper bound)
        input_tokens = users * max_steps * 1500
        output_tokens = users * max_steps * 200

    # 20% overhead for the friction-consolidation LLM call
    total_input = input_tokens * 1.2
    total_output = output_tokens * 1.2

    cost_usd = (total_input / 1_000_000 * input_per_m) + (total_output / 1_000_000 * output_per_m)
    return max(1, math.ceil(cost_usd * 100))


async def deduct_balance(user_id: str, amount_cents: int) -> bool:
    """Atomically deduct amount_cents. Returns False if balance was insufficient."""
    client = await get_client()
    result = await client.rpc(
        "deduct_balance", {"p_user_id": user_id, "p_amount_cents": amount_cents}
    ).execute()
    return bool(result.data)


async def add_balance(stripe_customer_id: str, amount_cents: int) -> None:
    """Increment balance by amount_cents. Called from the Stripe webhook handler."""
    if amount_cents <= 0:
        return
    client = await get_client()
    await client.rpc(
        "add_balance",
        {"p_customer_id": stripe_customer_id, "p_amount_cents": amount_cents},
    ).execute()


async def refund_balance(user_id: str, amount_cents: int) -> None:
    """Return amount_cents to the user after a failed job."""
    if amount_cents <= 0:
        return
    client = await get_client()
    await client.rpc(
        "refund_balance", {"p_user_id": user_id, "p_amount_cents": amount_cents}
    ).execute()
```

**Why this is safe:** `deduct_balance` wraps `UPDATE ... WHERE balance_cents >= p_amount_cents`. Under concurrent requests, Postgres row-level locking ensures only one UPDATE wins per row. The second gets an empty result set, `bool([])` is `False`, and the endpoint returns 402. No double-spend regardless of concurrency.

---

## Step 7 — Worker forwarding (`src/api/app/services/worker.py`)

Posts the job payload to the worker's `/run` endpoint. The worker returns 202 immediately — the API doesn't wait for the swarm to finish. If the worker is unreachable, the job row already exists with `status: queued`; we update it to `failed` and return 503.

```python
import logging

import httpx

from api.app.core.config import settings
from api.app.services.supabase import get_client

logger = logging.getLogger(__name__)


async def forward_to_worker(payload: dict) -> None:
    """
    Fire-and-forget POST to the worker. Raises HTTPException 503 if unreachable.
    The caller must already have created the job row before calling this.
    """
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{settings.worker_url}/run",
                json=payload,
                timeout=5.0,
            )
            resp.raise_for_status()
    except Exception as exc:
        logger.error("Worker unreachable: %s", exc)
        raise
```

The caller (the jobs endpoint) catches this exception and marks the job row failed before raising HTTPException 503 to the client.

---

## Step 8 — Job schemas (`src/api/app/models/job.py`)

`CreateJobRequest` is what the frontend sends. `JobConfig` is imported directly from the worker — it's the locked schema the worker expects, and there's no value in duplicating it. `CreateJobResponse` is what the API returns.

```python
from typing import Literal

from pydantic import BaseModel

from worker.app.models.job import JobConfig  # reuse locked schema


class CreateJobRequest(BaseModel):
    mode: Literal["browser", "screenshot"]
    target: str    # URL (browser mode) or Supabase Storage signed URL (screenshot mode)
    task: str
    config: JobConfig


class CreateJobResponse(BaseModel):
    job_id: str


class JobStatusResponse(BaseModel):
    id: str
    status: str        # queued | running | complete | failed
    progress: int
    total: int
    result: dict | None = None
    created_at: str
    completed_at: str | None = None
```

---

## Step 9 — Health endpoint (`src/api/app/api/health.py`)

```python
from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
```

---

## Step 9.5 — Estimate endpoint (`src/api/app/api/estimate.py`)

A public (no auth required) endpoint that lets the frontend show the estimated cost before the user submits a job. Uses the same `calculate_cost_cents` formula the jobs endpoint applies at deduction time — the two values will always match.

```python
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from api.app.services.credits import calculate_cost_cents

router = APIRouter()


class EstimateRequest(BaseModel):
    mode: Literal["browser", "screenshot"]
    users: int
    max_steps: int = 8


class EstimateResponse(BaseModel):
    cost_cents: int
    cost_display: str   # "$4.50" — formatted for the UI


@router.post("/estimate")
async def estimate(body: EstimateRequest) -> EstimateResponse:
    cents = calculate_cost_cents(body.mode, body.users, body.max_steps)
    dollars = cents / 100
    cost_display = f"${dollars:.2f}"
    return EstimateResponse(cost_cents=cents, cost_display=cost_display)
```

Register in `main.py` alongside the other routers.

---

## Step 10 — Jobs endpoints (`src/api/app/api/jobs.py`)

The core of the API service. `POST /jobs` runs the full pipeline: verify JWT → estimate cost → deduct balance → insert job → forward to worker → return `job_id`. `GET /jobs/{id}` is a fallback read for when Supabase Realtime is unavailable.

```python
import logging

from fastapi import APIRouter, HTTPException

from worker.app.models.job import JobPayload

from api.app.models.job import CreateJobRequest, CreateJobResponse, JobStatusResponse
from api.app.services.auth import CurrentUser
from api.app.services.credits import calculate_cost_cents, deduct_balance, refund_balance
from api.app.services.supabase import get_client
from api.app.services.worker import forward_to_worker

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/jobs", status_code=201)
async def create_job(
    body: CreateJobRequest,
    user_id: CurrentUser,
) -> CreateJobResponse:
    # 1. Compute estimated cost in cents
    cost_cents = calculate_cost_cents(body.mode, body.config.users, body.config.max_steps)

    # 2. Gate on balance — atomic deduct
    sufficient = await deduct_balance(user_id, cost_cents)
    if not sufficient:
        raise HTTPException(status_code=402, detail="Insufficient balance")

    # 3. Insert job row with status: queued
    client = await get_client()
    try:
        insert_result = await client.table("jobs").insert({
            "user_id": user_id,
            "status": "queued",
            "mode": body.mode,
            "target": body.target,
            "task": body.task,
            "config": body.config.model_dump(),
            "billed_cents": cost_cents,
        }).execute()
    except Exception as exc:
        logger.error("Job insert failed for user %s: %s", user_id, exc)
        await refund_balance(user_id, cost_cents)
        raise HTTPException(status_code=500, detail="Failed to create job")

    job_id: str = insert_result.data[0]["id"]  # type: ignore[index]

    # 4. Forward to worker — fire and forget
    worker_payload = JobPayload(
        job_id=job_id,
        mode=body.mode,
        target=body.target,
        task=body.task,
        config=body.config,
    ).model_dump()

    try:
        await forward_to_worker(worker_payload)
    except Exception:
        await _mark_failed(job_id, "Worker unreachable at job creation")
        await refund_balance(user_id, cost_cents)
        raise HTTPException(status_code=503, detail="Worker unavailable, please try again")

    return CreateJobResponse(job_id=job_id)


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, user_id: CurrentUser) -> JobStatusResponse:
    client = await get_client()
    result = await client.table("jobs").select(
        "id, status, progress, total, result, created_at, completed_at"
    ).eq("id", job_id).eq("user_id", user_id).execute()

    if not result.data:
        raise HTTPException(status_code=404, detail="Job not found")

    return JobStatusResponse(**result.data[0])  # type: ignore[arg-type]


async def _mark_failed(job_id: str, reason: str) -> None:
    try:
        client = await get_client()
        await client.table("jobs").update(
            {"status": "failed", "result": {"error": reason}}
        ).eq("id", job_id).execute()
    except Exception as exc:
        logger.error("Failed to mark job %s as failed: %s", job_id, exc)
```

Note: the `jobs` table needs a `billed_cents integer` column to record what was charged. This enables the v2 reconciliation pass.

---

## Step 11 — Stripe webhook (`src/api/app/api/webhooks.py`)

Stripe posts to this endpoint on every payment event. We verify the signature (HMAC-SHA256), check the event type, and call `add_balance`. The top-up amount in cents must be stored in the Stripe Checkout session's `metadata.amount_cents` field (set when creating the session in Next.js). This is an integer string — Stripe metadata values are always strings.

```python
import logging

import stripe
import stripe.error
from fastapi import APIRouter, HTTPException, Request

from api.app.core.config import settings
from api.app.services.credits import add_balance

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/webhooks/stripe", status_code=200)
async def stripe_webhook(request: Request) -> dict[str, bool]:
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    try:
        event = stripe.Webhook.construct_event(
            payload, sig_header, settings.stripe_webhook_secret
        )
    except stripe.error.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid payload")

    if event["type"] == "checkout.session.completed":
        session = event["data"]["object"]
        await _handle_checkout_completed(session)

    return {"received": True}


async def _handle_checkout_completed(session: dict) -> None:
    customer_id: str | None = session.get("customer")
    metadata: dict = session.get("metadata") or {}
    amount_str = metadata.get("amount_cents", "0")

    try:
        amount_cents = int(amount_str)
    except (ValueError, TypeError):
        logger.warning("Stripe session missing valid amount_cents metadata: %s", session.get("id"))
        return

    if not customer_id or amount_cents <= 0:
        logger.warning("Stripe session has no customer or zero amount: %s", session.get("id"))
        return

    await add_balance(customer_id, amount_cents)
    logger.info("Added %d cents for Stripe customer %s", amount_cents, customer_id)
```

**Stripe product setup (Next.js side — for reference):** When creating a Checkout session, store the top-up amount in cents:

```js
// $25 top-up
metadata: {
  amount_cents: "2500";
}

// $100 top-up with 10% bonus ($110 of balance)
metadata: {
  amount_cents: "11000";
}
```

The webhook reads `session["metadata"]["amount_cents"]`, converts to int, and calls `add_balance(customer_id, amount_cents)`. Using cents in metadata avoids float serialization issues.

---

## Step 12 — Main app (`src/api/app/main.py`)

Lifespan registers the Stripe API key from settings, sets up logging, and initializes the Supabase client eagerly (not lazy) so the first request doesn't pay the cold-start cost.

```python
import stripe
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from api.app.api import estimate, health, jobs, webhooks
from api.app.core.config import settings
from api.app.core.logging import setup_logging
from api.app.services.supabase import get_client


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    setup_logging()
    if settings.stripe_secret_key:
        stripe.api_key = settings.stripe_secret_key
    await get_client()  # eager init — avoids cold-start on first request
    yield


app = FastAPI(title="ux-swarm-api", lifespan=lifespan)
app.include_router(health.router)
app.include_router(estimate.router)
app.include_router(jobs.router)
app.include_router(webhooks.router)
```

---

## Step 13 — Dockerfile (`api/Dockerfile`)

No Playwright, no system deps — just Python + the API packages. Significantly lighter than the worker image.

```dockerfile
FROM python:3.11-slim-bookworm

WORKDIR /app

COPY pyproject.toml .
COPY README.md .
COPY src/ src/

RUN pip install --no-cache-dir -e ".[api]"

EXPOSE 8000

CMD uvicorn api.app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

`${PORT:-8000}` picks up Railway's dynamic `PORT` env var, same as the worker.

---

## Step 14 — `__init__.py` files

Create all of these as empty files:

```
src/api/__init__.py
src/api/app/__init__.py
src/api/app/api/__init__.py
src/api/app/core/__init__.py
src/api/app/models/__init__.py
src/api/app/services/__init__.py
```

`uv_build` auto-discovers all packages in `src/`. No changes to `pyproject.toml`'s build section required.

---

## Step 15 — Local development environment (`api/.env`)

Create `api/.env` (git-ignored, never committed):

```
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SECRET_KEY=<service_role_key>
SUPABASE_JWT_SECRET=<jwt_secret>
WORKER_URL=http://localhost:8001   # local worker during dev
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

---

## Build order

The files depend on each other in this exact order — write them sequentially:

1. `api/__init__.py` files (empty)
2. `pyproject.toml` — add `api` optional group
3. `src/api/app/core/config.py` — `ApiSettings`
4. `src/api/app/core/logging.py` — `setup_logging`
5. `src/api/app/services/supabase.py` — async client singleton
6. `src/api/app/services/auth.py` — `get_current_user` + `CurrentUser`
7. `src/api/app/services/credits.py` — `calculate_cost_cents`, `deduct_balance`, `add_balance`, `refund_balance`
8. `src/api/app/services/worker.py` — `forward_to_worker`
9. `src/api/app/models/job.py` — `CreateJobRequest`, `CreateJobResponse`, `JobStatusResponse`
10. `src/api/app/api/health.py`
11. `src/api/app/api/estimate.py` — `POST /estimate`
12. `src/api/app/api/jobs.py` — `POST /jobs`, `GET /jobs/{id}`
13. `src/api/app/api/webhooks.py` — `POST /webhooks/stripe`
14. `src/api/app/main.py` — app, lifespan, routers
15. `api/Dockerfile`
16. Supabase SQL: run `deduct_balance`, `add_balance`, `refund_balance` functions

---

## Local integration test

After all files are written:

```bash
# Install deps
pip install -e ".[api]"

# Start the already-deployed worker locally (optional — can test job creation without it)
# OR use the deployed Railway worker URL in api/.env

# Start the API
uvicorn api.app.main:app --port 8000 --reload

# Health check
curl http://localhost:8000/health
# Expected: {"status":"ok"}

# Test auth (should 401)
curl -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -d '{"mode":"browser","target":"https://example.com","task":"find pricing","config":{"model":"anthropic/claude-sonnet-4-5"}}'
# Expected: 401 Missing bearer token

# Test with valid JWT (get from Supabase Auth → users table → copy a session token)
curl -X POST http://localhost:8000/jobs \
  -H "Authorization: Bearer <supabase_jwt>" \
  -H "Content-Type: application/json" \
  -d '{"mode":"browser","target":"https://example.com","task":"find pricing","config":{"model":"anthropic/claude-sonnet-4-5"}}'
# Expected: 402 Insufficient balance (if user has 0) or 201 {"job_id":"..."}
```

**Check estimated cost before submitting:**

```bash
curl -X POST http://localhost:8000/estimate \
  -H "Content-Type: application/json" \
  -d '{"mode":"browser","model":"anthropic/claude-sonnet-4-5","users":5,"max_steps":8}'
# Expected: {"cost_cents":<N>,"cost_display":"$X.XX"}
```

**Manual balance grant for testing:**

```sql
update public.users set balance_cents = 1000 where id = '<your-test-user-uuid>';
-- Grants $10.00 of balance
```

---

## Railway deployment

1. In Railway dashboard, add a second service to the existing project
2. Set the builder to **Dockerfile**, dockerfile path: `api/Dockerfile`
3. Set all env vars from the table in Step 2
4. Set health check path: `/health`
5. Deploy and watch logs — startup should show `INFO` from `setup_logging`
6. Note the Railway public URL (e.g., `ux-swarm-api.railway.app`) — this is what Next.js will POST to

---

## Todo

### Phase 0 — Supabase schema & SQL functions

> Everything here must be done before any API code can be tested against a real database.

**Schema changes (run in Supabase SQL editor → SQL)**

- [x] **[You]** Add `balance_cents integer not null default 0` to the `users` table
- [x] **[You]** Add `billed_cents integer` to the `jobs` table (records what was charged; used for future reconciliation)
- [x] **[You]** Confirm `users` table has a `stripe_customer_id text` column — `add_balance` looks up by this field; add it if missing

**SQL functions (run each block in Supabase SQL editor)**

- [x] **[You]** Create `deduct_balance(p_user_id uuid, p_amount_cents int) returns boolean` — see Step 0
- [x] **[You]** Create `add_balance(p_customer_id text, p_amount_cents int) returns void` — see Step 0
- [x] **[You]** Create `refund_balance(p_user_id uuid, p_amount_cents int) returns void` — see Step 0

**Verification (run in SQL editor)**

- [x] **[You]** Smoke-test `deduct_balance`: set a test user to 100 cents, call the function, confirm it returns `true` and balance drops to 0; call again, confirm it returns nothing (empty result = insufficient funds)
- [x] **[You]** Smoke-test `refund_balance`: call on the same user, confirm balance goes back to 100
- [x] **[You]** Smoke-test `add_balance`: set `stripe_customer_id` on test user, call function, confirm balance increases

**Test data**

- [x] **[You]** Grant yourself $10.00 of test balance: `update public.users set balance_cents = 1000 where id = '<your-uuid>';`

---

### Phase 1 — Dependencies & package setup

- [x] **[Claude]** Add `api` optional group to `pyproject.toml` (see Step 1)
- [x] **[You]** Run `uv pip install -e ".[api]"` (or `pip install -e ".[api]"`) — confirm no dependency conflicts
- [x] **[You]** Confirm `python-jose`, `stripe`, `fastapi`, `supabase`, `httpx`, `pydantic-settings` are all importable

---

### Phase 2 — Code scaffold (all files)

> Write in dependency order — each file only imports things already written above it.

**Package skeleton**

- [x] **[Claude]** Create empty `__init__.py` in: `src/api/`, `src/api/app/`, `src/api/app/api/`, `src/api/app/core/`, `src/api/app/models/`, `src/api/app/services/`

**Core layer**

- [x] **[Claude]** Write `src/api/app/core/config.py` — `ApiSettings` with 6 env vars
- [x] **[Claude]** Write `src/api/app/core/logging.py` — `setup_logging()`

**Service layer**

- [x] **[Claude]** Write `src/api/app/services/supabase.py` — lazy async singleton
- [x] **[Claude]** Write `src/api/app/services/auth.py` — `get_current_user`, `CurrentUser` alias
- [x] **[Claude]** Write `src/api/app/services/credits.py` — `calculate_cost_cents`, `deduct_balance`, `add_balance`, `refund_balance`
- [x] **[Claude]** Write `src/api/app/services/worker.py` — `forward_to_worker` with 5s timeout

**Models**

- [x] **[Claude]** Write `src/api/app/models/job.py` — `CreateJobRequest`, `CreateJobResponse`, `JobStatusResponse`

**API endpoints**

- [x] **[Claude]** Write `src/api/app/api/health.py` — `GET /health`
- [x] **[Claude]** Write `src/api/app/api/estimate.py` — `POST /estimate`
- [x] **[Claude]** Write `src/api/app/api/jobs.py` — `POST /jobs`, `GET /jobs/{job_id}`
- [x] **[Claude]** Write `src/api/app/api/webhooks.py` — `POST /webhooks/stripe`

**App wiring**

- [x] **[Claude]** Write `src/api/app/main.py` — `FastAPI` app, lifespan (logging + Stripe key + eager Supabase init), all routers registered
- [x] **[Claude]** Add CORS middleware to `main.py` — allow the Next.js origin (and `localhost:3000` for dev); without this the browser will block all requests from the frontend

**Deployment**

- [x] **[Claude]** Write `api/Dockerfile` — no Playwright, `pip install -e ".[api]"`, `CMD uvicorn api.app.main:app --host 0.0.0.0 --port ${PORT:-8000}`
- [x] **[You]** Add `api/.env` to `.gitignore` (this file will hold real secrets)
- [x] **[You]** Create `api/.env` from the template in Step 15 — fill in real Supabase URL, service role key, JWT secret; set `WORKER_URL` to the Railway worker URL or `http://localhost:8001` for local dev

---

### Phase 3 — Local smoke tests

> Run with `WORKER_URL` pointing at the already-deployed Railway worker so you don't need a local worker running.

**Startup**

- [x] **[You]** Start the API: `uvicorn api.app.main:app --port 8000 --reload`
- [x] **[You]** Confirm no startup errors in logs (Supabase client initializes, Stripe key set)

**Health**

- [x] **[You]** `curl http://localhost:8000/health` → `{"status":"ok"}`

**Estimate endpoint**

- [x] **[You]** `POST /estimate` screenshot → `$0.06` ✓
- [x] **[You]** `POST /estimate` browser → `$0.36` (~6x higher) ✓
- [x] **[You]** model field not part of EstimateRequest — cost is mode/users/steps only

**Auth gate**

- [x] **[You]** `POST /jobs` with no `Authorization` header → `401 Missing bearer token`
- [x] **[You]** `POST /jobs` with `Authorization: Bearer invalidtoken` → `401 Invalid or expired token`

**Credit gate**

- [x] **[You]** Got valid Supabase JWT via password auth (ES256 — updated auth.py to use JWKS)
- [x] **[You]** Set balance to 0 → `402 Insufficient balance`

**Job creation**

- [x] **[You]** Set balance to 1000 → `201 {"job_id":"..."}` ✓
- [x] **[You]** Job transitions queued → running → complete ✓
- [x] **[You]** `balance_cents` decreased by cost ✓
- [x] **[You]** `billed_cents` set on jobs row ✓
- [ ] **[Note]** Agent JSON parse fixed (code fence stripping + max_tokens 4096) — pending Railway redeploy

**Job read**

- [x] **[You]** `GET /jobs/<job_id>` → returns job status ✓
- [x] **[You]** `GET /jobs/00000000-...` → `404 Job not found` ✓

**Worker failure path**

- [x] **[You]** `503 Worker unavailable` confirmed (localhost:8001 with no worker running)
- [x] **[You]** Balance refunded ✓
- [x] **[You]** Job marked `status: failed` ✓
- [x] **[You]** `WORKER_URL` restored to Railway URL

---

### Phase 4 — Stripe setup

> Complete before testing the webhook. The Stripe secret key should already be in `api/.env`.

**Products & prices**

- [x] **[You]** In Stripe dashboard, create 4 one-time payment products:
  - `$10 top-up` — price $10.00, metadata `amount_cents: "1000"`
  - `$25 top-up` — price $25.00, metadata `amount_cents: "2500"`
  - `$50 top-up` — price $50.00, metadata `amount_cents: "5000"`
  - `$100 top-up` — price $100.00, metadata `amount_cents: "11000"` (10% bonus)
- [x] **[You]** For each product, confirm the Checkout session will include the `metadata` field — this must be set when creating the session from Next.js, not on the product directly

**Webhook (local test)**

- [x] **[You]** Install Stripe CLI: `brew install stripe/stripe-cli/stripe`
- [x] **[You]** Login: `stripe login`
- [x] **[You]** Forward events to local API: `stripe listen --forward-to localhost:8000/webhooks/stripe`
- [x] **[You]** Copy the signing secret printed by `stripe listen` into `api/.env` as `STRIPE_WEBHOOK_SECRET`
- [x] **[You]** Trigger a test event: `stripe trigger checkout.session.completed`
- [x] **[You]** All events returned 200. Synthetic event has no `amount_cents` so no balance credited (expected). Also fixed: Stripe SDK returns `StripeObject`, not `dict` — webhook now parses session from raw JSON payload. Full Supabase e2e deferred until Next.js Checkout flow is wired up.

---

### Phase 5 — Railway deployment

**Service creation**

- [x] **[You]** In Railway dashboard, open the existing project (where the worker is deployed)
- [x] **[You]** Add a new service → select "GitHub repo" or "Empty service" with a Dockerfile
- [x] **[You]** Set builder to **Dockerfile**, dockerfile path: `api/Dockerfile`
- [x] **[You]** Set health check path: `/health`

**Environment variables**

- [x] **[You]** Set `SUPABASE_URL`
- [x] **[You]** Set `SUPABASE_SECRET_KEY` (service role key)
- [x] **[You]** Set `WORKER_URL` to `http://ux-swarm-private.railway.internal` (Railway private network — no HTTPS, no port)
- [x] **[You]** Set `STRIPE_SECRET_KEY`
- [x] **[You]** Set `STRIPE_WEBHOOK_SECRET` (production webhook secret, different from the local `stripe listen` secret)
- [x] **[You]** Set `ALLOWED_ORIGINS` (the Next.js production URL, e.g. `https://yourapp.vercel.app`) — used by CORS middleware

**Deploy & verify**

- [x] **[You]** Trigger deploy, watch build logs — confirmed `pip install` + `uvicorn` starts on port 8080 (Railway injects `PORT=8080`; networking updated to match)
- [x] **[You]** Hit `https://ux-swarm-api-production.up.railway.app/health` → `{"status":"ok"}` ✓
- [x] **[You]** Public URL: `https://ux-swarm-api-production.up.railway.app`

**Stripe webhook (production)**

- [ ] **[You]** In Stripe dashboard → Developers → Webhooks → Add endpoint
- [ ] **[You]** URL: `https://ux-swarm-api-production.up.railway.app/webhooks/stripe`
- [ ] **[You]** Events to listen for: `checkout.session.completed`
- [ ] **[You]** Copy the signing secret and update `STRIPE_WEBHOOK_SECRET` in Railway env vars; redeploy

---

### Phase 6 — End-to-end production verification

- [x] **[You]** `curl https://ux-swarm-api-production.up.railway.app/health` → `{"status":"ok"}` ✓
- [x] **[You]** `POST /estimate` → `{"cost_cents":4,"cost_display":"$0.04"}` ✓
- [x] **[You]** `POST /jobs` → `201 {"job_id":"03116d00-..."}` ✓
- [x] **[You]** Job reached `complete` in ~10s, `SwarmResult` stored in `jobs.result` ✓
- [ ] **[You]** Confirm `balance_cents` decreased by the billed amount on the `users` row — deferred (need to check Supabase manually)
- [x] **[You]** `SwarmResult` JSON confirmed in job response ✓
- [ ] **[You]** Trigger a real Stripe Checkout session (use test mode), complete payment → confirm `balance_cents` increases in Supabase — deferred until Next.js is wired up
- [ ] **[Claude]** Lock the `CreateJobRequest` and `JobStatusResponse` schemas — these are the frontend contract

---

## Non-obvious decisions

### Why service role key for all DB operations

The API is server-trusted code (never runs client-side). Using the service role key avoids the overhead of setting per-request JWT headers on the Supabase client, and means we can use a single long-lived client instance. User ownership is enforced in application code (`eq("user_id", user_id)` on every query) rather than relying on RLS for correctness.

### Why `deduct_balance` must be a Postgres function

supabase-py's `.update()` method can't express `SET balance_cents = balance_cents - N` — it only accepts a new value, not an expression. Without an atomic function, the safe approach requires a read (SELECT balance_cents) then a conditional write (UPDATE WHERE balance_cents = read_value), which requires a transaction. The Postgres function handles this as a single statement, which is atomic by default in PostgreSQL.

### Why the estimate and deduction use the same formula

`POST /estimate` and `POST /jobs` both call `calculate_cost_cents` with identical arguments. If they used different formulas, the user would see one price and be charged another. Having a single canonical function keeps them in sync and is the only source of truth for pricing.

### Why `forward_to_worker` raises on failure instead of logging and continuing

If the worker is unreachable and we return `job_id` to the frontend, the frontend will subscribe to a job that will never update. The user is stuck. Better to fail fast: refund the balance, mark the job failed, return 503. The user can retry immediately.

### Why `refund_balance` is a separate function from `add_balance`

`add_balance` looks up users by `stripe_customer_id` (for Stripe webhooks). Refunds need to look up by `user_id` (a UUID). These are different lookup keys — having two separate functions keeps each one simple and avoids nullable parameters.

### Why the Stripe webhook returns 200 for unhandled event types

Returning 200 tells Stripe the webhook was received successfully. If we return 4xx for event types we don't handle, Stripe retries the webhook repeatedly. Only return 4xx for actual errors (invalid signature, invalid payload). Ignore unknown event types silently.

### Why `CurrentUser` is a type alias

`Annotated[str, Depends(get_current_user)]` is verbose. The alias `CurrentUser = Annotated[str, Depends(get_current_user)]` reads like a type annotation in endpoint signatures, which is what it is. FastAPI's dependency injection resolves it identically either way.

### `GET /jobs/{id}` filters on `user_id`

Belt-and-suspenders alongside RLS. RLS ensures unauthorized reads can't happen at the DB level (when using anon key). Since we're using the service role key, RLS is bypassed — the explicit `eq("user_id", user_id)` filter is the only protection against one user reading another's job. Never remove it.

---

## What doesn't change

| File                | Why untouched                                                   |
| ------------------- | --------------------------------------------------------------- |
| `src/ux_swarm/`     | Entire swarm engine — imported only by worker                   |
| `src/worker/`       | Deployed, locked — API communicates with it over HTTP only      |
| `worker/Dockerfile` | Worker deployment unchanged                                     |
| `railway.json`      | Already configured for worker; API gets its own Railway service |
| `tests/`            | Existing tests unaffected; API tests are new additions          |
