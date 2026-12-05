// SQLite storage using Node's built-in node:sqlite (no native dependencies).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.FTB_DATA_DIR || join(__dirname, 'data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, 'findthisbase.db'));
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS bases (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL DEFAULT 'video',      -- 'video' (3-star) | 'baselink'
  baseImage     TEXT,                               -- served image path / URL of the matching frame or base image
  phash         TEXT,                               -- 16-hex-char dHash(64) for matching
  dateTimeAdded TEXT,                               -- ISO date
  matchRating   REAL DEFAULT 0,
  url           TEXT,                               -- video URL (kind=video); original "url" field
  baselinkUrl   TEXT,                               -- Clash of Clans copy-link (kind=baselink)
  providedBy    TEXT,                               -- channel / creator name
  providedByUrl TEXT,                               -- link to channel / source page
  usedArmyImage INTEGER DEFAULT 0,
  rotationAngle INTEGER DEFAULT 0,
  extraInfo     TEXT,
  th            INTEGER,                            -- town hall level (if known)
  title         TEXT,
  sourceVideoId TEXT,
  timestampSec  REAL,                               -- exact moment in the video where the base is shown
  fingerprint   TEXT,                               -- JSON fused fingerprint {dhash,ahash,phash,hist} (stronger matching)
  createdAt     TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bases_kind ON bases(kind);
CREATE INDEX IF NOT EXISTS idx_bases_video ON bases(sourceVideoId);
`);
// migration for pre-existing DBs
try { db.exec('ALTER TABLE bases ADD COLUMN fingerprint TEXT;'); } catch {}
db.exec(`

CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  email        TEXT UNIQUE NOT NULL,
  passwordHash TEXT NOT NULL,
  salt         TEXT NOT NULL,
  tokens       INTEGER DEFAULT 999999,             -- clan mode: effectively unlimited
  tokensExpired INTEGER DEFAULT 0,
  validUntil   TEXT,
  createdAt    TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token     TEXT PRIMARY KEY,
  userId    INTEGER NOT NULL,
  createdAt TEXT DEFAULT (datetime('now'))
);
`);
