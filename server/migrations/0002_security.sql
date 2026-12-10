-- Old sessions could have been claimed by another device.
DELETE FROM sessions;
DROP TABLE logins;
CREATE TABLE logins (state TEXT PRIMARY KEY, challenge TEXT NOT NULL, port INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX logins_expiry ON logins(expires_at);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE grants (code_hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
CREATE INDEX grants_expiry ON grants(expires_at);
CREATE TABLE cover_usage (owner_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX cover_month ON cover_usage(created_at);
CREATE INDEX cover_owner ON cover_usage(owner_id, created_at);
