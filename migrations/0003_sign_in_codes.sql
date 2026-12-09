-- id is the SHA-256 hex of the browser's sign-in cookie. code_hash covers that cookie and the code,
-- so a leaked table can't be searched for a 6-digit code.
CREATE TABLE sign_in_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer')
);
CREATE INDEX sign_in_codes_email ON sign_in_codes(email);
