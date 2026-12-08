# Project facts for agents

<!-- EDIT PER PROJECT. Keep this file short and factual: it is loaded on every local-model run.
     Its presence also stops OpenCode from loading CLAUDE.md, whose rules are written for Claude, not the local model.
     How to do a task card lives in ~/.config/opencode/AGENTS.md, not here. -->

## Stack
- <e.g. Expo + TypeScript, Supabase (Postgres, auth, storage), pnpm workspaces>

## Commands
Run these from the repo root. Use only the ones that exist.
- Install: `<pnpm install --frozen-lockfile>`
- Typecheck: `<pnpm -s typecheck>`
- Lint: `<pnpm -s lint>`
- Test one file: `<pnpm -s test path/to/file.test.ts>`
- Test all: `<pnpm -s test>`
- Native build (only when native files change): `<command, or none>`

## Layout
- `<apps/mobile/>`: <what lives here>
- `<packages/core/>`: <shared logic; has tests>
- `docs/`: planning docs. Read only the plan file a task card names.

## Conventions
- TypeScript: no `any`. Use `unknown` only at system boundaries, and narrow it right away.
- Validate only at system boundaries: user input and external APIs.
- Don't add comments or docstrings to code you didn't change.
- <project-specific rules, e.g. "writes that touch several tables go through a Postgres function called by RPC">

## No test setup
- <folders with no tests, e.g. apps/mobile/app/. Use the typecheck and the named screen as the check.>
