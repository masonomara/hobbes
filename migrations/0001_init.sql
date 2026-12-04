CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  github_user_id INTEGER UNIQUE,
  created_at TEXT NOT NULL
);

-- id is the SHA-256 hex of the cookie token, so a leaked table can't be replayed.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE sites (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  latest_score_json TEXT,
  latest_run_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member', 'operator')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (site_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);
