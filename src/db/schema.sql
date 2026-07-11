-- DecisionIQ database schema.
-- NOTE: every column here is written by db/queries.ts. If you add an INSERT
-- column, add it here first (this file caused a fresh-DB crash previously —
-- keep schema and queries.ts in lockstep).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

CREATE TABLE IF NOT EXISTS decisions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id        TEXT NOT NULL,
  channel_id     TEXT NOT NULL,
  thread_ts      TEXT,
  message_ts     TEXT,
  summary        TEXT NOT NULL,
  full_context   TEXT,
  reason         TEXT,
  participants   TEXT[] NOT NULL DEFAULT '{}',
  decided_by     TEXT,
  category       TEXT NOT NULL DEFAULT 'Uncategorized',
  tags           TEXT[] NOT NULL DEFAULT '{}',
  confidence     REAL,
  status         TEXT NOT NULL DEFAULT 'confirmed', -- confirmed | dismissed | edited
  embedding      vector(1536),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_decisions_channel ON decisions (channel_id);
CREATE INDEX IF NOT EXISTS idx_decisions_team ON decisions (team_id);
CREATE INDEX IF NOT EXISTS idx_decisions_created_at ON decisions (created_at);
CREATE INDEX IF NOT EXISTS idx_decisions_summary_trgm ON decisions USING gin (summary gin_trgm_ops);
-- Cosine-distance ANN index; only useful once embeddings are populated.
CREATE INDEX IF NOT EXISTS idx_decisions_embedding ON decisions USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

CREATE TABLE IF NOT EXISTS decision_links (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id    UUID NOT NULL REFERENCES decisions (id) ON DELETE CASCADE,
  external_tool  TEXT NOT NULL, -- notion | linear | jira | github
  external_id    TEXT NOT NULL,
  url            TEXT,
  status         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_decision_links_decision ON decision_links (decision_id);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id               TEXT PRIMARY KEY,
  team_id               TEXT NOT NULL,
  timezone              TEXT NOT NULL DEFAULT 'UTC',
  watched_channels      TEXT[] NOT NULL DEFAULT '{}',
  digest_frequency      TEXT NOT NULL DEFAULT 'daily', -- off | daily | weekly
  digest_hour_local     SMALLINT NOT NULL DEFAULT 8,
  notify_on_proactive   BOOLEAN NOT NULL DEFAULT true,
  muted_channels        TEXT[] NOT NULL DEFAULT '{}',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS digest_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     TEXT NOT NULL,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decision_ids UUID[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS proactive_throttle (
  channel_id   TEXT PRIMARY KEY,
  last_sent_at TIMESTAMPTZ NOT NULL
);
