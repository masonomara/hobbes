-- ─────────────────────────────────────────────
-- MIGRATION — safe to run on existing database
-- All statements are idempotent or guarded.
-- ─────────────────────────────────────────────


-- ─────────────────────────────────────────────
-- USERS — add missing columns
-- ─────────────────────────────────────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS free_runs_used INT         NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS has_purchased  BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_onboarded   BOOLEAN     NOT NULL DEFAULT false;

-- Fix nullability on existing columns
UPDATE users SET email = '' WHERE email IS NULL;
ALTER TABLE users ALTER COLUMN email SET NOT NULL;

-- Add balance check constraint if not already present
DO $$ BEGIN
  ALTER TABLE users
    ADD CONSTRAINT users_balance_non_negative CHECK (balance_cents >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users: select own row" ON users;
CREATE POLICY "users: select own row"
  ON users FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "users: insert own row" ON users;
CREATE POLICY "users: insert own row"
  ON users FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "users: update own row" ON users;
CREATE POLICY "users: update own row"
  ON users FOR UPDATE USING (auth.uid() = id);


-- ─────────────────────────────────────────────
-- JOBS — fix nullability and defaults
-- ─────────────────────────────────────────────
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS agent_states JSONB NOT NULL DEFAULT '{}';
UPDATE jobs SET billed_cents = 0  WHERE billed_cents IS NULL;
UPDATE jobs SET progress     = 0  WHERE progress     IS NULL;
UPDATE jobs SET total        = 0  WHERE total        IS NULL;
UPDATE jobs SET created_at   = now() WHERE created_at IS NULL;

ALTER TABLE jobs
  ALTER COLUMN billed_cents SET DEFAULT 0,
  ALTER COLUMN billed_cents SET NOT NULL,
  ALTER COLUMN progress     SET DEFAULT 0,
  ALTER COLUMN progress     SET NOT NULL,
  ALTER COLUMN total        SET DEFAULT 0,
  ALTER COLUMN total        SET NOT NULL,
  ALTER COLUMN created_at   SET DEFAULT now(),
  ALTER COLUMN created_at   SET NOT NULL;

-- Add FK on user_id if not already present
DO $$ BEGIN
  ALTER TABLE jobs
    ADD CONSTRAINT jobs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Fix user_id nullability (safe — API always inserts with a user_id)
UPDATE jobs SET user_id = (SELECT id FROM users LIMIT 1) WHERE user_id IS NULL;
ALTER TABLE jobs ALTER COLUMN user_id SET NOT NULL;

-- Add check constraints if not already present
DO $$ BEGIN
  ALTER TABLE jobs
    ADD CONSTRAINT jobs_status_valid
    CHECK (status IN ('queued', 'running', 'complete', 'failed'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE jobs
    ADD CONSTRAINT jobs_mode_valid
    CHECK (mode IN ('screenshot', 'browser'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_jobs_user_id    ON jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status     ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at DESC);

ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "jobs: select own" ON jobs;
CREATE POLICY "jobs: select own"
  ON jobs FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "jobs: insert own" ON jobs;
CREATE POLICY "jobs: insert own"
  ON jobs FOR INSERT WITH CHECK (auth.uid() = user_id);


-- ─────────────────────────────────────────────
-- PERSONAS — create if not exists
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS personas (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label          TEXT        NOT NULL,
  weight         FLOAT       NOT NULL DEFAULT 0.0,
  description    TEXT        NOT NULL,
  accessibility  TEXT,
  is_active      BOOLEAN     NOT NULL DEFAULT true,
  sort_order     INT         NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_personas_user_id ON personas(user_id);

ALTER TABLE personas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "personas: select own" ON personas;
CREATE POLICY "personas: select own"
  ON personas FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "personas: insert own" ON personas;
CREATE POLICY "personas: insert own"
  ON personas FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "personas: update own" ON personas;
CREATE POLICY "personas: update own"
  ON personas FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "personas: delete own" ON personas;
CREATE POLICY "personas: delete own"
  ON personas FOR DELETE USING (auth.uid() = user_id);


-- ─────────────────────────────────────────────
-- RPCs — CREATE OR REPLACE is safe to re-run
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
    SET balance_cents = balance_cents + p_amount_cents,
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
-- STORAGE — screenshots bucket + RLS
-- ─────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('screenshots', 'screenshots', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "screenshots: insert own" ON storage.objects;
CREATE POLICY "screenshots: insert own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'screenshots' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "screenshots: select own" ON storage.objects;
CREATE POLICY "screenshots: select own"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'screenshots' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );


-- ─────────────────────────────────────────────
-- TRIGGER: auto-insert users row on signup
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO users (id, email)
  VALUES (new.id, new.email)
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE handle_new_user();


-- ─────────────────────────────────────────────
-- TRIGGER: increment free_runs_used on job completion
-- Only increments while has_purchased = false.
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

DROP TRIGGER IF EXISTS on_job_completed ON jobs;
CREATE TRIGGER on_job_completed
  AFTER UPDATE ON jobs
  FOR EACH ROW EXECUTE PROCEDURE handle_job_completed();
