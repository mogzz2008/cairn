-- Cairn schema for YugabyteDB (Postgres API) or PostgreSQL + pgvector.
-- Vector columns use vector(256) when the extension is available;
-- embedding_json is the portable fallback used by the load script.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS datapacks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  color TEXT,
  human BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  cluster TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  assignee TEXT,
  resolved_by TEXT,
  entity TEXT,
  fix TEXT,
  memory_id TEXT,
  linked_ticket TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  title TEXT,
  body TEXT NOT NULL,
  agent_id TEXT,
  ticket_id TEXT,
  entity TEXT,
  claim_key TEXT,
  cluster TEXT,
  status TEXT NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT FALSE,
  confidence DOUBLE PRECISION NOT NULL,
  reuse_count INTEGER NOT NULL DEFAULT 0,
  corroboration INTEGER NOT NULL DEFAULT 0,
  knowledge_id TEXT,
  superseded_by TEXT,
  embedding_json JSONB,
  embedding vector(256),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  title TEXT NOT NULL,
  kind TEXT,
  body TEXT NOT NULL,
  ticket_id TEXT,
  memory_id TEXT,
  artifact_id TEXT,
  embedding_json JSONB,
  embedding vector(256),
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  ticket_id TEXT,
  agent_id TEXT,
  title TEXT,
  body TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_turns (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL,
  agent_id TEXT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  filename TEXT NOT NULL,
  content_type TEXT,
  content_hash TEXT,
  body TEXT,
  agent_id TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  agent_id TEXT,
  conversation_id TEXT,
  ticket_id TEXT,
  input TEXT,
  reasoning TEXT,
  outcome TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  datapack_tokens INTEGER,
  saved_tokens INTEGER,
  latency_ms INTEGER,
  retrievals JSONB,
  tool_calls JSONB,
  gaps JSONB,
  rejected JSONB,
  conflicts JSONB,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS graph_edges (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  source TEXT NOT NULL,
  target TEXT NOT NULL,
  type TEXT NOT NULL,
  weight DOUBLE PRECISION NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS gaps (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  label TEXT NOT NULL,
  action TEXT,
  triggers TEXT,
  ticket_id TEXT,
  status TEXT NOT NULL,
  filled_by TEXT
);

CREATE TABLE IF NOT EXISTS learnings (
  id TEXT PRIMARY KEY,
  datapack_id TEXT NOT NULL REFERENCES datapacks(id),
  memory_id TEXT NOT NULL,
  ticket_id TEXT,
  title TEXT,
  body TEXT,
  proposed_by TEXT,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- YugabyteDB / Postgres hybrid retrieval helpers
CREATE INDEX IF NOT EXISTS memories_fts ON memories USING gin (to_tsvector('english', body));
CREATE INDEX IF NOT EXISTS knowledge_fts ON knowledge_documents USING gin (to_tsvector('english', body));
CREATE INDEX IF NOT EXISTS conversations_fts ON conversations USING gin (to_tsvector('english', coalesce(body, '')));
