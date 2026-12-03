# ux-swarm website

## What it is

Ux srawm is a syhtnetic user testing tool, users can log in, submit a screenshot or a url, have a swarm of synthetic users parse through the screenshot or url to compelte a task, then return results. the cli tool si fully realized, adn teh system shoudl emulate what the cli tool is cabaable of plus auth and payments. this app is synthetic user testing for:

- **Instant testing** - simulate 20 users in under a minute; no scheduling, no interviews
- **Repeatable** - run before and after a deploy to track whether completion rate improved
- **Real signal** - not a replacement for user testing, but genuine findings at a fraction of the cost and time
- **Customizable personas** - define your own user types and weight the swarm to match your real audience
- **Accessibility included** - screen reader personas ship out of the box

## Who uses in

The primary user create accounts and are abel to start submitting tasks, and then view their results. Every user needs to create an account, and they get three free runs (max 10 users on their free runs, can be screenshot or browser.) after that they need to pay for credits to use the web app.

Once they log in, they are brought ot a screen with a sidebar of all their previous runs, a personas button for the perosnas screen, accoutn settings.

When they go to create an account, they dont need to do any of the config wizard because we do all the LLM configuration for them. so really from teh cli we just need to worry about results/expand (which they see when they click one of their old runs from teh sidebar) , the users whcih they can click, and then maybe a "new runs" button. they also need account options and payment options for their credits.

Users are bale to compelte three runs, then they are prompted to buy more credits or whaetver to continue using it. thye can still se etheir old results, they jsut cant do any new runs

## User flows

**creating an account**

use rmust create an account step one before they get started. the landing screen shoudl say "get started" and whent hey click it, a popup shoudl be there fro their email. onc ethey enter their email, a OTP shoudl popup, they will ahev recieved it via email. they enter the OTP and then they go tot ehri create an accoutn screen where they have an option for a free trial or to start to buy credits. if they buy credits they go to the buy credits screen, if they select a free trial they go to their runs screen

**starting a run**

users click "new run" fromt eh sidebar, 

other than the panel, there are two sidebars, the first is where the configuration and results happen, teh second is where you can click one fo the agents and see hwo they are interactign with the browser/image in a canvas or something

When you click start a run, on the first panel you see the configuration options, and a simple "inset screenshot or url" bar and then a task bar, then teh configuration: (max-steps, users, widsth) the brwoser option sis alwasytrue, and is shown on teh right of the panel in the browser panel

when you execut ethe run, a section pops up beleow the configurationa nd inputs which shows the progress and the step by step "thinking" - below that screen whent he "thinking" is done - the thinking will "compact" (you can expand it again alter), it the panel will show show the granular results

if you want to do a new run, you click teh new run, each screen can only do one run each

**buying credits**

**Wallet model with dollar-denominated balance.** Users load $X via Stripe; the frontend shows the estimated dollar cost before submission; on job creation the API deducts that estimated amount from the user's balance. No credits, no mental math.

Schema change from the credit design: rename `credits` → `balance_cents` (integer cents, avoids floating-point). All SQL functions, service code, and Stripe webhook handling are updated accordingly.

**Cost estimation** — before a user submits a job, the frontend (or a `GET /estimate` endpoint) computes the estimated cost from a pricing formula based on model, mode, agent count, and max steps. The API runs the same formula server-side before deducting. For v1, the deducted amount equals the estimate — no post-run reconciliation. The formula uses a conservative upper-bound estimate so users are never surprised mid-job.

**Top-up amounts:** $10 (1000¢), $25 (2500¢), $50 (5000¢), $100 (10000¢). The $100 tier carries a 10% bonus ($110 of balance) — "Get $10 free with $100 top-up" is legible in a way that bonus credits never are.

**Why not memberships?** Browser and screenshot runs differ by an order of magnitude in cost (browser = multi-step Playwright + LLM loop per agent; screenshot = single LLM call). A flat monthly seat would either under-charge heavy browser users or over-charge light screenshot users. The wallet model prices exactly what was consumed and lets users stay in control.

use toekns, not credits or cents when displaying ont eh frotnend

## Screens

homepage - similar to what we see now, just turn it intoa  get started button
run page - described above
users apge - edit the user eprosnas, toggle them on and off

## Success States

users can execute runs, see results, configure the settings, and access old ones all form the site. they can see the chromium windo/screenshot theat they uplaoded ont eh side of the apge

## Dev notes

Middleware has been renamed to Proxy. Read the following documentation: [Renaming Middleware to Proxy](https://nextjs.org/docs/messages/middleware-to-proxy) then address and update the document accordingly. don't implement yet

## Neccesary steps

### Supabase config

i set my site url to `https://ux-swarm.com`, and i set a redirect url to `https://www.ux-swarm.com/auth/callback

**Why:** Without this, Supabase ignores the `redirectTo` param on password reset emails and falls back to the Site URL — sending users to `/?code=...` (the homepage) instead of `/auth/callback?code=...`. This breaks the update-password flow.

**How:**

1. In the [Supabase Dashboard](https://supabase.com/dashboard), open your project
2. Go to **Authentication → URL Configuration**
3. Set **Site URL** to your production domain (e.g. `https://www.yourapp.com`)
4. Under **Redirect URLs**, add: `https://www.yourapp.com/auth/callback`
5. Go to **Authentication → Email Templates → Reset Password**
6. Update the **Confirmation URL** (redirect URL) in the template to:
   ```
   https://www.yourapp.com/auth/callback?next=/update-password
   ```

> Note: The `/auth/callback` route must exist in your app and exchange the code for a session, then redirect to `next`. The `/update-password` page reads the session and lets the user set a new password. Both pages are included in the boilerplate.

### Add `SUPABASE_PROJECT_ID` to `.env.local` and the `types` script to `package.json`

**Why:** Type generation must be a one-command operation. The script reads your project ID from `.env.local` so it works consistently everywhere — protocol, commands, and CI.

**How:**

1. Find your project ID in the Supabase dashboard URL: `https://supabase.com/dashboard/project/[project-id]`
2. Add it to `.env.local`:

```
SUPABASE_PROJECT_ID=your-project-id-here
```

3. Add to the `scripts` object in `package.json`:

```json
"types": "npx --yes supabase gen types typescript --project-id $SUPABASE_PROJECT_ID > app/types/database.ts"
```

4. Confirm it works:

```bash
npm run types
```

`app/types/database.ts` will be empty until you run the schema in Supabase.

### Install Supabase dependencies

**Why:** `@supabase/supabase-js` is the database client and `@supabase/ssr` provides the cookie-based session helpers required for Next.js App Router. Both must be installed before writing any Supabase code. Installing before the plan step means Claude doesn't need to account for it.

**How:**

```bash
npm install @supabase/supabase-js @supabase/ssr
```


**Step 1 needs to be:**

We need to build out the project schema, types, everything. This step is the entire architecture. It needs to be done completely, as queries, server actions, and components all derive from it.

Read `goal.md` in depth, understand the goal and how it should work deeply, what it is supposed to do and all its specificities.

Secondly, study [shiptypes.com](https://shiptypes.com/) in great detail, understand the intricacies of it and how it relates to our project.

When that's done, write out the entire project's Postgres schema to `supabase/schema.sql` that I will run in the Supabase SQL editor. Use Context7 when helpful. Consider the following:

- One table per entity, no exceptions
- UUID primary keys: `DEFAULT gen_random_uuid()`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` on every table
- Every column: explicit type + `NOT NULL` unless null is meaningful
- `UNIQUE` constraints wherever the data model requires it
- Explicit `FOREIGN KEY` constraints on every relationship with `ON DELETE CASCADE` by default — use `SET NULL` or `RESTRICT` only with a comment explaining why
- RLS policies per table with explicit `CREATE POLICY` for SELECT, INSERT, UPDATE, DELETE per table - no permissive catch-alls, `ALTER TABLE [table] ENABLE ROW LEVEL SECURITY;` on every table
- Clearly named Postgres functions that will be called as RPC's from server actions: `CREATE OR REPLACE FUNCTION` for any mutation touching more than one table or requiring atomicity
- Indexes for every foreign key column
- Indexes for columns that appear in frequent `WHERE` or `ORDER BY` clauses per the flows in `docs/01-goal.md`


## Build Order

### Run `/schema` to generate the database schema

**Why:** We need to build out the project schema, types, everything. This step is the entire architecture. It needs to be done completely, as queries, server actions, and components all derive from it.
 The schema is the contract. Everything downstream — queries, server actions, UI — derives from it. `app/types/database.ts` is generated from the schema and is the single source of truth for all types. If code needs a cast, the schema is wrong — fix the schema, not the code. Complete this step before writing any application code.

**How:**


write out the entire project's Postgres schema to `supabase/schema.sql` that I will run in the Supabase SQL editor. Use Context7 when helpful. Consider the following:

- One table per entity, no exceptions
- UUID primary keys: `DEFAULT gen_random_uuid()`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` on every table
- Every column: explicit type + `NOT NULL` unless null is meaningful
- `UNIQUE` constraints wherever the data model requires it
- Explicit `FOREIGN KEY` constraints on every relationship with `ON DELETE CASCADE` by default — use `SET NULL` or `RESTRICT` only with a comment explaining why
- RLS policies per table with explicit `CREATE POLICY` for SELECT, INSERT, UPDATE, DELETE per table - no permissive catch-alls, `ALTER TABLE [table] ENABLE ROW LEVEL SECURITY;` on every table
- Clearly named Postgres functions that will be called as RPC's from server actions: `CREATE OR REPLACE FUNCTION` for any mutation touching more than one table or requiring atomicity
- Indexes for every foreign key column
- Indexes for columns that appear in frequent `WHERE` or `ORDER BY` clauses per the flows in `docs/01-goal.md`

1. Claude generates `supabase/schema.sql`
2. In the [Supabase SQL Editor](https://supabase.com/dashboard), copy, paste, and run `schema.sql`
3. Generate `app/types/database.ts`:

```bash
npm run types
```

**Learn More:** [Supabase Row Level Security](https://supabase.com/docs/guides/auth/row-level-security) · [Supabase Type Generation](https://supabase.com/docs/reference/cli/supabase-gen-types)

### Build order

We need to build an iterative, simple, and concise plan on how to build out the project. The plan must differentiate when something must be done manually (such as Supabase GUI) vs when you (Claude) will do something.


If any step requires a schema change — update `supabase/schema.sql`, re-run in Supabase SQL Editor, then run `npm run types` immediately. Never defer type regeneration. All steps are structural and should be written as shown, with project-specific details (table names, column names, mutation names) inserted where relevant. All content should be specific to this project — drawn from the actual screens, flows, roles, and type names in `docs/01-goal.md` and `app/types/database.ts`.


Start with the project skeleton and auth. Set up `lib/supabase/client.ts` to export `createBrowserClient<Database>()` using `@supabase/ssr` and then set up `lib/supabase/server.ts` to export `createServerClient<Database>()` using `@supabase/ssr` with cookie handling. Keep auth simple — one server action, two fields: email and password, following Supabase SSR best practices. Run `npm run dev` — zero errors — then open `localhost:3000`. At the end of this step, a new user should be able to sign up, the user should appear in the Supabase Auth dashboard, sign in with the same credentials, and the session should persist on page refresh.

Then, build out the main read path as confirmation that Next.js and Supabase are connected and real data is in the browser. Direct Supabase query using `createServerClient` — no client hooks, no abstractions, no loading states. All existing data for the core tables that should be on the home screen should be displayed as a server component that queries Supabase directly, rendering real rows from the database using the types in `app/types/database.ts`. No loading states, client hooks, or abstractions yet. By the end of this step, you should be able to open the app in the browser and see real rows from the seeded database visible on the screen. Do not write the next step until this one shows real data.

Once the main read path is complete, focus on the main write path — build the server actions for the core mutation(s) implemented end-to-end. Use generated types are trusted directly — no Zod for data you own. At this point, you should be able to submit the form, open the Supabase table editor, and confirm the row exists. Then come back to the browser and confirm it renders.

Once the primary write path is complete, focus on the secondary surfaces, features, and mutations . Identify and focus on these features in this phase, and only this phase — use actual screen names and actual type names from `app/types/database.ts`. If a feature such as realtime is required, add it here and only here — in a client component, filtered by a specific ID so you're not subscribing to a useless/stale subscription. Confirm it updates live before moving on.

After the secondary features are created, there should be one styling pass of layout, typography, and one accent color. No component library needed — use CSS modules, implement a simple design system. Goal is to make sure everything is coherent and readable.



> Note: Claude often mixes up the Next.js `middleware` file convention, which has been renamed to `proxy`. I recommend sending Claude the following prompt to make sure everything is correct:
>
> ```
> Middleware has been renamed to Proxy. Read the following documentation: [Renaming Middleware to Proxy](https://nextjs.org/docs/messages/middleware-to-proxy) then address and update the document accordingly. don't implement yet
> ```

### Build out each phase

**Why:** One phase at a time keeps scope tight, creates a natural checkpoint after each phase, and prevents issues from compounding across phases.

**How:** For each phase in `docs/02-plan.md`, send this prompt — replacing the phase number with the one Claude wrote:

```markdown
Implement Phase [N] from docs/02-plan.md. When you finish a task, mark it as completed in the plan. Do not stop until all tasks in this phase are complete. Do not add unnecessary comments or JSDoc. Do not use `any` or `unknown` types. Continuously run typecheck to make sure you're not introducing new type errors.
```

After each phase, verify the confirmation criteria in the plan are met. Fix anything that doesn't work before moving to the next phase. Repeat until all phases are complete.


## Learn More

### Why no separate backend?

Server actions query Supabase directly from the server, so there's no need for a separate API layer. You get type-safe database access, RLS enforcement, and no extra network hop. A dedicated backend only makes sense for complex webhooks, third-party integrations, or logic that doesn't fit as a Postgres function.

### Why server components for reads?

Server components query Supabase directly on the server and stream HTML to the client — no client hooks, no loading states, no extra round trips. Client components are reserved for anything that requires interactivity or a live connection (realtime subscriptions, forms).

### Why RLS instead of app-level auth checks?

Row Level Security enforces access rules at the database layer, where they cannot be bypassed by application bugs. Every table gets its own policies — who can select, insert, update, delete. If a server action has a bug, Supabase still won't return rows the user isn't allowed to see.

### Why Postgres functions for complex mutations?

Postgres functions bundle multiple SQL operations into a single RPC call, keeping logic close to the data and reducing round trips. Use them when a mutation touches multiple tables or must run atomically.

### Why realtime subscriptions must live in client components?

Realtime is a WebSocket connection — it must be established from the browser. A server component renders once and is done. Client components stay mounted, maintain the socket connection, receive pushes from Supabase, and re-render when data changes.

### Why generated types instead of Zod for your own database?

Supabase generates TypeScript types directly from your schema. Those types are the contract. Wrapping them in Zod would duplicate the schema in a second place that can drift. Use Zod only at system boundaries — user-submitted form fields and external API responses — where you don't control the shape of the data.
