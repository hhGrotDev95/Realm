ALTER TABLE festivals ADD COLUMN map_revision INTEGER NOT NULL DEFAULT 0;

CREATE TABLE map_drafts (
  festival_id TEXT NOT NULL REFERENCES festivals(id) ON DELETE CASCADE,
  admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  base_revision INTEGER NOT NULL,
  content TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (festival_id, admin_id)
);

CREATE INDEX map_drafts_updated ON map_drafts(updated_at);
