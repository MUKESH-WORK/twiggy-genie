-- Twiggy Genie — Migration 004: Genie AI Conversation Sessions & Messages
-- Stores multi-turn chat history, tool-call traces, and token/cost usage strictly scoped per user.

CREATE TABLE IF NOT EXISTS conversation_sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT 'New Genie Chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID NOT NULL REFERENCES conversation_sessions (id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content       TEXT NOT NULL DEFAULT '',
  tool_calls    JSONB NOT NULL DEFAULT '[]'::jsonb,
  input_tokens  INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  model         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conv_sessions_user_updated
  ON conversation_sessions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_conv_messages_session_created
  ON conversation_messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_conv_messages_user_id
  ON conversation_messages (user_id);

-- Grant least-privilege runtime access to twiggy_app if the role exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'twiggy_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE conversation_sessions, conversation_messages TO twiggy_app;
  END IF;
END $$;
