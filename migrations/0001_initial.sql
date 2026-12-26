PRAGMA foreign_keys = ON;

-- Better Auth compatible account and session storage.
CREATE TABLE user (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0 CHECK (emailVerified IN (0, 1)),
  image TEXT,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE session (
  id TEXT PRIMARY KEY NOT NULL,
  expiresAt INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX session_userId_idx ON session(userId);
CREATE INDEX session_expiresAt_idx ON session(expiresAt);

CREATE TABLE account (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt INTEGER,
  refreshTokenExpiresAt INTEGER,
  scope TEXT,
  password TEXT,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  UNIQUE(providerId, accountId)
);
CREATE INDEX account_userId_idx ON account(userId);

CREATE TABLE verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  createdAt INTEGER,
  updatedAt INTEGER
);
CREATE INDEX verification_identifier_idx ON verification(identifier);

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 48),
  color TEXT NOT NULL DEFAULT '#87998a',
  icon TEXT NOT NULL DEFAULT 'circle',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at TEXT,
  UNIQUE (id, user_id),
  UNIQUE (user_id, name)
);
CREATE INDEX categories_user_idx ON categories(user_id, archived_at);

CREATE TABLE activities (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  description TEXT,
  unit TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id) ON DELETE CASCADE,
  UNIQUE (id, user_id)
);
CREATE INDEX activities_user_category_idx ON activities(user_id, category_id, archived_at);

CREATE TABLE timer_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  activity_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'paused', 'stopped')),
  started_at TEXT NOT NULL,
  current_started_at TEXT,
  accumulated_seconds INTEGER NOT NULL DEFAULT 0 CHECK (accumulated_seconds >= 0),
  stopped_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (activity_id, user_id) REFERENCES activities(id, user_id) ON DELETE CASCADE,
  UNIQUE (id, user_id),
  CHECK ((status = 'running' AND current_started_at IS NOT NULL) OR
         (status != 'running' AND current_started_at IS NULL))
);
CREATE UNIQUE INDEX one_active_timer_per_user_idx
  ON timer_sessions(user_id) WHERE status IN ('running', 'paused');
CREATE INDEX timer_sessions_user_started_idx ON timer_sessions(user_id, started_at DESC);

CREATE TABLE activity_entries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  activity_id TEXT NOT NULL,
  timer_session_id TEXT UNIQUE,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  note TEXT CHECK (note IS NULL OR length(note) <= 2000),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'timer')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (activity_id, user_id) REFERENCES activities(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (timer_session_id, user_id) REFERENCES timer_sessions(id, user_id) ON DELETE CASCADE,
  CHECK (ended_at IS NULL OR ended_at >= started_at),
  CHECK ((source = 'manual' AND timer_session_id IS NULL) OR
         (source = 'timer' AND timer_session_id IS NOT NULL))
);
CREATE INDEX activity_entries_user_date_idx ON activity_entries(user_id, started_at DESC);
CREATE INDEX activity_entries_user_activity_idx ON activity_entries(user_id, activity_id, started_at DESC);

CREATE TABLE goals (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  metric TEXT NOT NULL CHECK (metric IN ('duration_seconds', 'frequency', 'quantity')),
  target_value REAL NOT NULL CHECK (target_value > 0),
  period TEXT NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly', 'custom')),
  activity_id TEXT,
  category_id TEXT,
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (activity_id, user_id) REFERENCES activities(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id) ON DELETE CASCADE,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX goals_user_active_idx ON goals(user_id, is_active, starts_on, ends_on);

CREATE TABLE daily_checkins (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  checkin_date TEXT NOT NULL,
  energy INTEGER CHECK (energy IS NULL OR energy BETWEEN 1 AND 10),
  mood INTEGER CHECK (mood IS NULL OR mood BETWEEN 1 AND 10),
  focus INTEGER CHECK (focus IS NULL OR focus BETWEEN 1 AND 10),
  sleep_hours REAL CHECK (sleep_hours IS NULL OR sleep_hours BETWEEN 0 AND 24),
  sleep_quality INTEGER CHECK (sleep_quality IS NULL OR sleep_quality BETWEEN 1 AND 10),
  stress INTEGER CHECK (stress IS NULL OR stress BETWEEN 1 AND 10),
  social_connection INTEGER CHECK (social_connection IS NULL OR social_connection BETWEEN 1 AND 10),
  satisfaction INTEGER CHECK (satisfaction IS NULL OR satisfaction BETWEEN 1 AND 10),
  positive_note TEXT CHECK (positive_note IS NULL OR length(positive_note) <= 2000),
  improvement_note TEXT CHECK (improvement_note IS NULL OR length(improvement_note) <= 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, checkin_date)
);
CREATE INDEX daily_checkins_user_date_idx ON daily_checkins(user_id, checkin_date DESC);
