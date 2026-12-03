-- ─────────────────────────────────────────────
-- #2 — Schema migration applied?
-- Checks for new columns, personas table, and indexes.
-- ─────────────────────────────────────────────
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'users' AND column_name IN ('free_runs_used', 'has_purchased', 'is_onboarded', 'created_at'))
    OR
    (table_name = 'jobs'  AND column_name = 'billed_cents')
    OR
    (table_name = 'personas')
  )
ORDER BY table_name, column_name;

-- Expected: 4 users rows + 1 jobs row + all personas columns


-- ─────────────────────────────────────────────
-- #3 — All three RPCs exist?
-- ─────────────────────────────────────────────
SELECT routine_name
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN ('deduct_balance', 'add_balance', 'refund_balance')
ORDER BY routine_name;

-- Expected: 3 rows


-- ─────────────────────────────────────────────
-- #7 + #8 — must be verified manually
-- Supabase dashboard → Authentication → URL Configuration
--   Site URL:     https://ux-swarm.com
--   Redirect URL: https://www.ux-swarm.com/auth/callback
-- ─────────────────────────────────────────────
