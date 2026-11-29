-- Idempotent schema: safe to run on every deploy.

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Usernames keep the case the user typed but are unique ignoring case,
-- so "Eason" and "eason" cannot both sign up.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON users (lower(username));

CREATE TABLE IF NOT EXISTS sessions (
  -- Only a hash of the cookie token is stored, so a database leak does not
  -- hand out working sessions.
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  persistent boolean NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL,
  -- Books have no release schedule; manga, shows, and most custom tabs do.
  has_schedule boolean NOT NULL,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS categories_user_name_lower_key ON categories (user_id, lower(name));

CREATE TABLE IF NOT EXISTS series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- RESTRICT: the API refuses to delete a tab that still holds series.
  category_id uuid NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  title text NOT NULL,
  url text NOT NULL DEFAULT '',
  schedule jsonb NOT NULL,
  added_at timestamptz NOT NULL,
  last_read_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('reading', 'finished')),
  finished_at timestamptz,
  stale_snoozed_at timestamptz
);

CREATE INDEX IF NOT EXISTS series_user_id_idx ON series (user_id);
