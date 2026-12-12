-- CyberShield Exchange Backend SQLite Schema

CREATE TABLE IF NOT EXISTS accounts (
  username TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'analyst')),
  sector TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  first_login INTEGER NOT NULL DEFAULT 1,
  invitation_token_hash TEXT,
  invitation_expires_at INTEGER,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_username ON sessions(username);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Strictly separated from anonymous intelligence submissions
CREATE TABLE IF NOT EXISTS account_activity (
  id TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_activity_at ON account_activity(at DESC);

CREATE TABLE IF NOT EXISTS midnight_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  merkle_root TEXT NOT NULL,
  active_epoch INTEGER NOT NULL,
  member_leaves_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS midnight_contract_address (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  address TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nullifiers (
  zk_nullifier TEXT PRIMARY KEY,
  ioc_hash TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS iocs (
  ioc_hash TEXT PRIMARY KEY,
  ioc_type TEXT NOT NULL,
  canonical_value TEXT NOT NULL,
  category TEXT NOT NULL,
  target_sector TEXT,
  mitre_techniques_json TEXT NOT NULL,
  confidence_state TEXT NOT NULL,
  corroboration_count INTEGER NOT NULL DEFAULT 1,
  first_detected_at TEXT NOT NULL,
  last_detected_at TEXT NOT NULL,
  ai_replay_payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_iocs_first_detected ON iocs(first_detected_at ASC);

CREATE TABLE IF NOT EXISTS submissions (
  submission_id TEXT PRIMARY KEY,
  tracking_token_hash TEXT NOT NULL UNIQUE,
  ioc_hash TEXT NOT NULL REFERENCES iocs(ioc_hash),
  zk_proof TEXT NOT NULL,
  zk_nullifier TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN (
    'RECEIVED', 'VALIDATED', 'PRIVACY_VERIFIED', 'CORRELATED', 'ANCHORED', 'PUBLISHED', 'REJECTED'
  )),
  failure_reason TEXT,
  retrying INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  time_window TEXT NOT NULL,
  original_timestamp TEXT NOT NULL,
  campaign_id TEXT,
  receipt_id TEXT,
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_submissions_submitted ON submissions(submitted_at DESC);

-- Durable Cardano relayer anchor store (contracts-cardano/BACKEND_INTEGRATION.md)
CREATE TABLE IF NOT EXISTS cardano_anchors (
  submission_id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  commitment_json TEXT NOT NULL,
  tx_hash TEXT NOT NULL UNIQUE,
  signed_cbor TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Enforce single pending anchor per relayer at the database boundary
CREATE UNIQUE INDEX IF NOT EXISTS idx_cardano_single_pending
  ON cardano_anchors(status)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS receipts (
  receipt_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL UNIQUE REFERENCES submissions(submission_id),
  ioc_commitment TEXT NOT NULL,
  category TEXT NOT NULL,
  time_window TEXT NOT NULL,
  zk_nullifier TEXT NOT NULL,
  tx_hash TEXT NOT NULL UNIQUE,
  explorer_url TEXT,
  anchored_at TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS campaigns (
  campaign_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  primary_category TEXT NOT NULL,
  summary TEXT NOT NULL,
  confidence_score REAL NOT NULL,
  gnn_experimental_score REAL,
  confidence_state TEXT NOT NULL,
  status TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  display_sector TEXT NOT NULL,
  ioc_hashes_json TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  targeted_sectors_json TEXT NOT NULL,
  mitre_techniques_json TEXT NOT NULL,
  graph_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS warnings (
  warning_id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(campaign_id),
  severity TEXT NOT NULL,
  confidence_state TEXT NOT NULL,
  target_sector TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  ioc_hashes_json TEXT NOT NULL,
  mitigations_json TEXT NOT NULL,
  cardano_tx_hashes_json TEXT NOT NULL,
  zk_verified INTEGER,
  receipt_id TEXT,
  issued_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_warnings_issued_at ON warnings(issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_warnings_campaign ON warnings(campaign_id);

CREATE TABLE IF NOT EXISTS organization_join_requests (
  id TEXT PRIMARY KEY,
  organization TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  sector TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_at TEXT
);
CREATE TABLE IF NOT EXISTS revoked_accounts (
  username TEXT PRIMARY KEY REFERENCES accounts(username),
  revoked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS account_member_enrollments (
  username TEXT PRIMARY KEY REFERENCES accounts(username),
  commitment TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS submission_attempts (
  token_hash TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  submission_id TEXT NOT NULL REFERENCES submissions(submission_id)
);
