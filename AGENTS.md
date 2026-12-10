# Project facts for agents

<!-- Keep this file short and factual: it is loaded on every local-model run.
     Its presence also stops OpenCode from loading CLAUDE.md, whose rules are written for Claude, not the local model.
     How to do a task card lives in ~/.config/opencode/AGENTS.md, not here. -->

## Stack
- Cloudflare Worker in TypeScript (wrangler, D1, `agents` SDK, Workflows), npm, vitest with `@cloudflare/vitest-plugin`
- Measurement container in `measure/`: Python 3 stdlib server + Node (Lighthouse, axe-core, Puppeteer), built with Docker

## Commands
Run these from the repo root.
- Install: `npm ci` (and `npm ci --prefix measure` for the container's Node deps)
- Typecheck: `npm run typecheck`
- Test one file: `npx vitest run test/auth.test.ts`
- Test all: `npm test` (doesn't need Docker)
- Python tests: `python3 -m unittest discover -s measure/tests`
- Container smoke test (needs Docker): `bash measure/tests/smoke.sh`
- Dev server (needs Docker): `npm run dev` (localhost:8790). Open it in Chrome or Firefox, not Safari: Safari won't keep the `Secure` cookies on `http://localhost`.
- Native build: none

## Layout
- `src/`: Worker code: entry (`index.ts`), auth, the site agent, the analysis workflow, the container runner (`measurer.ts`: one job per container, and the container must never get a secret), and the screens (`landing.ts`, `sign-in.ts`, `github.ts`, `sites.ts`, built with `html.ts`)
- `public/`: static files served by the Worker (`style.css`, and `live.js`, which keeps open pages current)
- `test/`: vitest tests for `src/`; D1 migrations are applied in setup
- `migrations/`: D1 SQL migrations
- `measure/`: measurement container (`server.py`, `lab.mjs`, `hobbes/tools/*.py`, `Dockerfile`); tests in `measure/tests/`
- `docs/`: planning docs. Read only the plan file a task card names.

## Conventions
- TypeScript: no `any`. Use `unknown` only at system boundaries, and narrow it right away.
- Validate only at system boundaries: user input and external APIs.
- Don't add comments or docstrings to code you didn't change.
- Python in `measure/` uses the stdlib only; tests use `unittest`.

## No test setup
- `measure/lab.mjs`: no unit tests; only `measure/tests/smoke.sh` covers it (needs Docker).
- `public/live.js`: no tests. Check it in a browser.
