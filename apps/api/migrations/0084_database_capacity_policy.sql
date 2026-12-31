CREATE TABLE IF NOT EXISTS database_capacity_policy (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  limit_bytes bigint,
  warn_threshold_pct integer NOT NULL DEFAULT 80 CHECK (warn_threshold_pct BETWEEN 1 AND 100),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
INSERT INTO database_capacity_policy (id, limit_bytes, warn_threshold_pct)
VALUES (1, NULL, 80) ON CONFLICT (id) DO NOTHING;--> statement-breakpoint
