-- expires_at becomes epoch milliseconds, compared as a number. A text date in another format would
-- compare wrongly against ISO strings, so the CHECK refuses anything but an integer.
-- No real sessions exist before sign-in ships, so the table is recreated rather than copied.
DROP TABLE sessions;

-- id is the SHA-256 hex of the cookie token, so a leaked table can't be replayed.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL CHECK (typeof(expires_at) = 'integer'),
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
