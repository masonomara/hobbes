# Phase 3 — Local Smoke Tests

**Before starting:** Set `WORKER_URL` in `api/.env` to your Railway worker URL (or keep `http://localhost:8001` and run the worker locally in a second terminal).

---

## Step 1 — Startup

Start the API (if not already running):

```bash
uvicorn api.app.main:app --port 8000 --reload
```

Watch the logs — confirm you see:
- `Application startup complete.`
- No errors about missing env vars

---

## Step 2 — Health

```bash
curl -s http://localhost:8000/health | python3 -m json.tool
```

Expected: `{"status": "ok"}`

---

## Step 3 — Estimate endpoint

```bash
# Screenshot estimate
curl -s -X POST http://localhost:8000/estimate \
  -H "Content-Type: application/json" \
  -d '{"mode":"screenshot","users":5,"max_steps":8}' | python3 -m json.tool
```

```bash
# Browser estimate (expect ~6x higher than screenshot)
curl -s -X POST http://localhost:8000/estimate \
  -H "Content-Type: application/json" \
  -d '{"mode":"browser","users":5,"max_steps":8}' | python3 -m json.tool
```

---

## Step 4 — Get a fresh access token

Run this whenever your token expires (tokens last 1 hour):

```bash
curl -s -X POST "https://lupogvnooutmnemepsuc.supabase.co/auth/v1/token?grant_type=password" \
  -H "apikey: sb_publishable_z7jwYBQgOCzOYlX8oX2n2w_4nW_moip" \
  -H "Content-Type: application/json" \
  -d '{"email":"mason@omaratechnology.com","password":"OmXnf7g9!uxswarm"}' \
  | python3 -m json.tool
```

Copy the `access_token` value. Substitute it for `<TOKEN>` in every command below.

---

## Step 5 — Auth gate

```bash
# No Authorization header → 401 Missing bearer token
curl -s -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -d '{}' | python3 -m json.tool
```

```bash
# Invalid token → 401 Invalid or expired token
curl -s -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer invalidtoken" \
  -d '{}' | python3 -m json.tool
```

---

## Step 6 — Credit gate (402)

First zero out the balance in Supabase → SQL Editor:

```sql
update public.users set balance_cents = 0 where id = '5bd9d6c5-08bf-4ea6-b3a2-ade8afcbc885';
```

Then:

```bash
# Zero balance → 402 Insufficient balance
curl -s -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  -d '{"mode":"screenshot","target":"https://httpbin.org/image/png","task":"find usability issues","config":{"users":1,"max_steps":4,"model":"anthropic/claude-sonnet-4-6"}}' \
  | python3 -m json.tool
```

Expected: `{"detail": "Insufficient balance"}`

---

## Step 7 — Job creation

Set balance to 1000 in Supabase → SQL Editor:

```sql
update public.users set balance_cents = 1000 where id = '5bd9d6c5-08bf-4ea6-b3a2-ade8afcbc885';
```

Submit the job:

```bash
# Submit job → 201 {"job_id":"<uuid>"}
curl -s -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  -d '{"mode":"screenshot","target":"https://httpbin.org/image/png","task":"find usability issues","config":{"users":1,"max_steps":4,"model":"anthropic/claude-sonnet-4-6"}}' \
  | python3 -m json.tool
```

Copy the `job_id` from the response. Substitute it for `<JOB_ID>` below.

Poll until status is `complete`:

```bash
# Poll job status
curl -s http://localhost:8000/jobs/1f5248ec-34e1-4227-9f8f-1f90deb11e90 \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  | python3 -m json.tool
```

Verify in Supabase → SQL Editor:

```sql
-- Confirm billed_cents is set and balance decreased
select id, status, billed_cents from jobs where id = '1f5248ec-34e1-4227-9f8f-1f90deb11e90';
select balance_cents from users where id = '5bd9d6c5-08bf-4ea6-b3a2-ade8afcbc885';
```

---

## Step 8 — Job read (ownership enforcement)

```bash
# Your job → returns job status
curl -s http://localhost:8000/jobs/1f5248ec-34e1-4227-9f8f-1f90deb11e90 \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  | python3 -m json.tool
```

```bash
# Random UUID (not your job) → 404 Job not found
curl -s http://localhost:8000/jobs/00000000-0000-0000-0000-000000000000 \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  | python3 -m json.tool
```

---

## Step 9 — Worker failure path

Update `api/.env` — change `WORKER_URL` to a dead port:

```
WORKER_URL=http://127.0.0.1:9999
```

Restart the API:

```bash
uvicorn api.app.main:app --port 8000 --reload
```

Note the current balance first:

```sql
select balance_cents from users where id = '5bd9d6c5-08bf-4ea6-b3a2-ade8afcbc885';
```

Submit a job:

```bash
# Worker unreachable → 503 Worker unavailable
curl -s -X POST http://localhost:8000/jobs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiIsImtpZCI6ImJkMTk2MjcwLWY4MjctNDk5ZC1iODYwLWJiNzU2ZDk2Y2MyYSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2x1cG9ndm5vb3V0bW5lbWVwc3VjLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiI1YmQ5ZDZjNS0wOGJmLTRlYTYtYjNhMi1hZGU4YWZjYmM4ODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzc3NjAzMTM0LCJpYXQiOjE3Nzc1OTk1MzQsImVtYWlsIjoibWFzb25Ab21hcmF0ZWNobm9sb2d5LmNvbSIsInBob25lIjoiIiwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiZW1haWwiLCJwcm92aWRlcnMiOlsiZW1haWwiXX0sInVzZXJfbWV0YWRhdGEiOnsiZW1haWxfdmVyaWZpZWQiOnRydWV9LCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImFhbCI6ImFhbDEiLCJhbXIiOlt7Im1ldGhvZCI6InBhc3N3b3JkIiwidGltZXN0YW1wIjoxNzc3NTk5NTM0fV0sInNlc3Npb25faWQiOiJlNzZhYTdkNy1hMjhkLTQ2ZTMtYTlhYy1mYmFmMmYxMTA4YWEiLCJpc19hbm9ueW1vdXMiOmZhbHNlfQ.rphi_dFh6imI_H3GGw0SZ5NLAwzQZUoDhjbS2-UTup0-pJ5QjO_zvFDFTZcsg3RKn-7bcRXGBqoeGA5sev78tw" \
  -d '{"mode":"screenshot","target":"https://httpbin.org/image/png","task":"find usability issues","config":{"users":1,"max_steps":4,"model":"anthropic/claude-sonnet-4-6"}}' \
  | python3 -m json.tool
```

Expected: `{"detail": "Worker unavailable, please try again"}`

Verify balance was refunded and job marked failed:

```sql
-- Balance should be back to pre-request value
select balance_cents from users where id = '5bd9d6c5-08bf-4ea6-b3a2-ade8afcbc885';

-- Most recent job should show status: failed
select id, status, result from jobs order by created_at desc limit 1;
```

Restore `WORKER_URL` in `api/.env`:

```
WORKER_URL=http://localhost:8001
```

Restart:

```bash
uvicorn api.app.main:app --port 8000 --reload
```
