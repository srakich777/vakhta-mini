-- Additive migration for the existing vakhta-stats D1 database.
CREATE TABLE IF NOT EXISTS aggregate_daily (
 day TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('open','view','apply')),
 n INTEGER NOT NULL DEFAULT 0 CHECK(n>=0),
 PRIMARY KEY(day,kind)
);
CREATE TABLE IF NOT EXISTS aggregate_employer (
 day TEXT NOT NULL,
 company TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('view','apply')),
 n INTEGER NOT NULL DEFAULT 0 CHECK(n>=0),
 PRIMARY KEY(day,company,kind)
);
