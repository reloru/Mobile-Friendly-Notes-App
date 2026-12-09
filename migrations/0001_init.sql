-- One row per note. `data` holds the full note as JSON; the other columns
-- exist for sync bookkeeping. `seq` increases on every accepted write and is
-- the cursor clients pull from.
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL
);

CREATE UNIQUE INDEX notes_seq ON notes (seq);
