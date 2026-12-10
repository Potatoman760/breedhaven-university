-- The community listing: who signed in, what they listed, and what others thought of it.

-- A player, by their Discord id.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- A game signed in: only the token's hash is kept.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- A sign-in under way: the game's challenge, Discord's state, and the token once there is one, until the game takes it.
CREATE TABLE logins (
  challenge TEXT PRIMARY KEY,
  state TEXT NOT NULL UNIQUE,
  token TEXT,
  expires_at INTEGER NOT NULL
);

CREATE TABLE listings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  card TEXT NOT NULL,
  -- What a search looks in: the pack's name, its characters' names and its tags, in lower case.
  search TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL,
  -- Tags between commas, ",goth,teacher,", so that one can be looked for whole.
  tags TEXT NOT NULL,
  language TEXT NOT NULL,
  cover TEXT NOT NULL,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 3,
  downloads INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX listings_owner ON listings(owner_id, created_at);
CREATE INDEX listings_new ON listings(removed, hidden, created_at);
CREATE INDEX listings_top ON listings(removed, hidden, score);
CREATE INDEX listings_downloads ON listings(removed, hidden, downloads);

CREATE TABLE ratings (
  listing_id TEXT NOT NULL REFERENCES listings(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  stars INTEGER NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);

CREATE TABLE reports (
  listing_id TEXT NOT NULL REFERENCES listings(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);
