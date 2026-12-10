-- A download counts once per player per listing, and only from a signed-in game.
CREATE TABLE downloads (
  listing_id TEXT NOT NULL REFERENCES listings(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);

-- What each account did, for its daily allowances (edits, ratings, reports).
CREATE TABLE actions (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX actions_user ON actions(user_id, kind, created_at);
CREATE INDEX actions_age ON actions(created_at);

-- Only reports from established accounts with a clean record count toward hiding a listing.
ALTER TABLE reports ADD COLUMN credible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE listings ADD COLUMN credible_reports INTEGER NOT NULL DEFAULT 0;
UPDATE listings SET credible_reports = reports;
-- Reports an admin looked at and dismissed: a reporter with several stops counting.
ALTER TABLE users ADD COLUMN dismissed_reports INTEGER NOT NULL DEFAULT 0;

-- What admins did, and to what.
CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX moderation_log_target ON moderation_log(target, created_at);
