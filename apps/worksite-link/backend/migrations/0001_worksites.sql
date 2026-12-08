CREATE TABLE worksites (
  id TEXT PRIMARY KEY,
  edit_key_hash TEXT NOT NULL,
  details TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
