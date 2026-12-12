import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { runImmediateTransaction } from './database.js';
import type {
  AccountRecord,
  ActivityDto,
  AiReplayPayload,
  CampaignEvidenceItem,
  CampaignGraphEdge,
  CampaignGraphNode,
  CampaignRecord,
  ConfidenceState,
  DisplaySector,
  IndicatorType,
  InternalSector,
  IocRecord,
  Role,
  Severity,
  StoredReceipt,
  StoredSubmission,
  StoredWarning,
  SubmissionStatus,
  ThreatCategory,
  WarningSectorInternal,
} from '../types/domain.js';

interface AccountRow {
  readonly username: string;
  readonly display_name: string;
  readonly email: string;
  readonly role: Role;
  readonly sector: DisplaySector;
  readonly password_hash: string;
  readonly salt: string;
  readonly first_login: number;
  readonly invitation_token_hash: string | null;
  readonly invitation_expires_at: number | null;
  readonly demo: number;
  readonly created_at: string;
  readonly updated_at: string;
}

function mapAccountRow(row: AccountRow): AccountRecord {
  return {
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    role: row.role,
    sector: row.sector,
    passwordHash: row.password_hash,
    salt: row.salt,
    firstLogin: row.first_login === 1,
    invitationTokenHash: row.invitation_token_hash ?? undefined,
    invitationExpiresAt: row.invitation_expires_at ?? undefined,
    demo: row.demo === 1 ? true : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class AccountRepository {
  constructor(private readonly db: DatabaseSync) {}

  countAdmins(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM accounts WHERE role = 'admin' AND demo = 0")
      .get() as { count: number };
    return row.count;
  }

  usernameExists(username: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username.toLowerCase()));
  }

  findByUsername(username: string): AccountRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE username = ? AND NOT EXISTS (SELECT 1 FROM revoked_accounts WHERE revoked_accounts.username = accounts.username)')
      .get(username.toLowerCase()) as AccountRow | undefined;
    return row ? mapAccountRow(row) : undefined;
  }

  createAccount(account: Readonly<AccountRecord>): void {
    this.db
      .prepare(
        `INSERT INTO accounts (
          username, display_name, email, role, sector, password_hash, salt,
          first_login, invitation_token_hash, invitation_expires_at, demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        account.username.toLowerCase(),
        account.displayName,
        account.email,
        account.role,
        account.sector,
        account.passwordHash,
        account.salt,
        account.firstLogin ? 1 : 0,
        account.invitationTokenHash ?? null,
        account.invitationExpiresAt ?? null,
        account.demo ? 1 : 0,
        account.createdAt,
        account.updatedAt
      );
  }

  updateAccount(account: Readonly<AccountRecord>): void {
    this.db
      .prepare(
        `UPDATE accounts
         SET display_name = ?, email = ?, password_hash = ?, salt = ?,
             first_login = ?, invitation_token_hash = ?, invitation_expires_at = ?, updated_at = ?
         WHERE username = ?`
      )
      .run(
        account.displayName,
        account.email,
        account.passwordHash,
        account.salt,
        account.firstLogin ? 1 : 0,
        account.invitationTokenHash ?? null,
        account.invitationExpiresAt ?? null,
        account.updatedAt,
        account.username
      );
  }

  createSession(idHash: string, username: string, expiresAt: number): void {
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO sessions (id_hash, username, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(idHash, username, expiresAt, now);
  }

  findSession(idHash: string): { readonly username: string; readonly expiresAt: number } | undefined {
    const row = this.db
      .prepare('SELECT username, expires_at FROM sessions WHERE id_hash = ?')
      .get(idHash) as { username: string; expires_at: number } | undefined;
    if (!row) return undefined;
    return { username: row.username, expiresAt: row.expires_at };
  }

  deleteSession(idHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
  }

  deleteSessionsForUser(username: string): void {
    this.db.prepare('DELETE FROM sessions WHERE username = ?').run(username);
  }

  addAccountActivity(description: string, at = new Date().toISOString()): void {
    this.db
      .prepare('INSERT INTO account_activity (id, description, at) VALUES (?, ?, ?)')
      .run(randomUUID(), description, at);
  }

  listAccountActivity(): ActivityDto[] {
    const rows = this.db
      .prepare('SELECT id, description, at FROM account_activity ORDER BY at DESC LIMIT 200')
      .all() as { id: string; description: string; at: string }[];
    return rows.map((row) => ({
      id: row.id,
      kind: 'Account',
      description: row.description,
      at: row.at,
    }));
  }
}

export interface MidnightPersistedState {
  readonly merkleRoot: string;
  readonly activeEpoch: number;
  readonly memberLeaves: string[];
  readonly updatedAt: string;
}

export interface StoredCampaign extends CampaignRecord {
  readonly summary: string;
  readonly displaySector: DisplaySector | 'All sectors';
  readonly updatedAt: string;
}

interface IocRow {
  readonly ioc_hash: string;
  readonly ioc_type: IndicatorType;
  readonly canonical_value: string;
  readonly category: ThreatCategory;
  readonly target_sector: InternalSector | null;
  readonly mitre_techniques_json: string;
  readonly confidence_state: ConfidenceState;
  readonly corroboration_count: number;
  readonly first_detected_at: string;
  readonly last_detected_at: string;
  readonly ai_replay_payload_json: string;
}

interface SubmissionRow {
  readonly submission_id: string;
  readonly tracking_token_hash: string;
  readonly ioc_hash: string;
  readonly zk_proof: string;
  readonly zk_nullifier: string;
  readonly merkle_root: string;
  readonly verified: number;
  readonly status: SubmissionStatus;
  readonly failure_reason: string | null;
  readonly retrying: number;
  readonly retry_count: number;
  readonly next_retry_at: string | null;
  readonly time_window: string;
  readonly original_timestamp: string;
  readonly campaign_id: string | null;
  readonly receipt_id: string | null;
  readonly submitted_at: string;
  readonly updated_at: string;
}

interface ReceiptRow {
  readonly receipt_id: string;
  readonly submission_id: string;
  readonly ioc_commitment: string;
  readonly category: ThreatCategory;
  readonly time_window: string;
  readonly zk_nullifier: string;
  readonly tx_hash: string;
  readonly explorer_url: string | null;
  readonly anchored_at: string;
  readonly is_demo: number;
}

interface CampaignRow {
  readonly campaign_id: string;
  readonly name: string;
  readonly primary_category: ThreatCategory;
  readonly summary: string;
  readonly confidence_score: number;
  readonly gnn_experimental_score: number | null;
  readonly confidence_state: ConfidenceState;
  readonly status: 'emerging' | 'active' | 'monitoring' | 'mitigated';
  readonly first_seen: string;
  readonly last_seen: string;
  readonly display_sector: DisplaySector | 'All sectors';
  readonly ioc_hashes_json: string;
  readonly evidence_json: string;
  readonly targeted_sectors_json: string;
  readonly mitre_techniques_json: string;
  readonly graph_json: string | null;
  readonly updated_at: string;
}

interface WarningRow {
  readonly warning_id: string;
  readonly campaign_id: string;
  readonly severity: Severity;
  readonly confidence_state: ConfidenceState;
  readonly target_sector: WarningSectorInternal;
  readonly title: string;
  readonly summary: string;
  readonly ioc_hashes_json: string;
  readonly mitigations_json: string;
  readonly cardano_tx_hashes_json: string;
  readonly zk_verified: number | null;
  readonly receipt_id: string | null;
  readonly issued_at: string;
  readonly expires_at: string | null;
}

function mapSubmissionRow(row: SubmissionRow): StoredSubmission {
  return {
    submissionId: row.submission_id,
    trackingTokenHash: row.tracking_token_hash,
    iocHash: row.ioc_hash,
    zkProof: row.zk_proof,
    zkNullifier: row.zk_nullifier,
    merkleRoot: row.merkle_root,
    verified: row.verified === 1,
    status: row.status,
    failureReason: row.failure_reason ?? undefined,
    retrying: row.retrying === 1,
    retryCount: row.retry_count,
    nextRetryAt: row.next_retry_at ?? undefined,
    timeWindow: row.time_window,
    originalTimestamp: row.original_timestamp,
    campaignId: row.campaign_id ?? undefined,
    receiptId: row.receipt_id ?? undefined,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

function mapIocRow(row: IocRow): IocRecord & { readonly campaignId?: string } {
  return {
    iocHash: row.ioc_hash,
    iocType: row.ioc_type,
    canonicalValue: row.canonical_value,
    category: row.category,
    targetSector: row.target_sector ?? undefined,
    mitreTechniques: JSON.parse(row.mitre_techniques_json) as string[],
    confidenceState: row.confidence_state,
    corroborationCount: row.corroboration_count,
    timestamp: row.last_detected_at,
  };
}

function mapReceiptRow(row: ReceiptRow): StoredReceipt {
  return {
    receiptId: row.receipt_id,
    submissionId: row.submission_id,
    iocCommitment: row.ioc_commitment,
    category: row.category,
    timeWindow: row.time_window,
    zkNullifier: row.zk_nullifier,
    txHash: row.tx_hash,
    explorerUrl: row.explorer_url ?? undefined,
    anchoredAt: row.anchored_at,
    isDemo: row.is_demo === 1,
  };
}

function mapCampaignRow(row: CampaignRow): StoredCampaign {
  return {
    campaignId: row.campaign_id,
    name: row.name,
    primaryCategory: row.primary_category,
    summary: row.summary,
    confidenceScore: row.confidence_score,
    gnnExperimentalScore: row.gnn_experimental_score ?? undefined,
    confidenceState: row.confidence_state,
    status: row.status,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
    displaySector: row.display_sector,
    iocHashes: JSON.parse(row.ioc_hashes_json) as string[],
    evidence: JSON.parse(row.evidence_json) as CampaignEvidenceItem[],
    targetedSectors: JSON.parse(row.targeted_sectors_json) as InternalSector[],
    mitreTechniques: JSON.parse(row.mitre_techniques_json) as string[],
    graph: row.graph_json
      ? (JSON.parse(row.graph_json) as { nodes: CampaignGraphNode[]; edges: CampaignGraphEdge[] })
      : undefined,
    updatedAt: row.updated_at,
  };
}

function mapWarningRow(row: WarningRow): StoredWarning {
  return {
    warningId: row.warning_id,
    campaignId: row.campaign_id,
    severity: row.severity,
    confidenceState: row.confidence_state,
    targetSector: row.target_sector,
    title: row.title,
    summary: row.summary,
    iocHashes: JSON.parse(row.ioc_hashes_json) as string[],
    recommendedMitigations: JSON.parse(row.mitigations_json) as string[],
    cardanoTxHashes: JSON.parse(row.cardano_tx_hashes_json) as string[],
    zkVerified: row.zk_verified === null ? undefined : row.zk_verified === 1,
    receiptId: row.receipt_id ?? undefined,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at ?? undefined,
  };
}

export class IntelligenceRepository {
  constructor(private readonly db: DatabaseSync) {}

  getMidnightContractAddress(): string | undefined {
    return this.db.prepare('SELECT address FROM midnight_contract_address WHERE id = 1').get()?.address as string | undefined;
  }

  saveMidnightContractAddress(address: string): void {
    this.db.prepare('INSERT OR IGNORE INTO midnight_contract_address (id, address) VALUES (1, ?)').run(address);
  }

  getMidnightState(): MidnightPersistedState | undefined {
    const row = this.db
      .prepare('SELECT merkle_root, active_epoch, member_leaves_json, updated_at FROM midnight_state WHERE id = 1')
      .get() as
      | { merkle_root: string; active_epoch: number; member_leaves_json: string; updated_at: string }
      | undefined;
    if (!row) return undefined;
    return {
      merkleRoot: row.merkle_root,
      activeEpoch: row.active_epoch,
      memberLeaves: JSON.parse(row.member_leaves_json) as string[],
      updatedAt: row.updated_at,
    };
  }

  saveMidnightState(state: Readonly<MidnightPersistedState>): void {
    this.db
      .prepare(
        `INSERT INTO midnight_state (id, merkle_root, active_epoch, member_leaves_json, updated_at)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           merkle_root = excluded.merkle_root,
           active_epoch = excluded.active_epoch,
           member_leaves_json = excluded.member_leaves_json,
           updated_at = excluded.updated_at`
      )
      .run(state.merkleRoot, state.activeEpoch, JSON.stringify(state.memberLeaves), state.updatedAt);
  }

  hasNullifier(zkNullifier: string): boolean {
    const row = this.db
      .prepare('SELECT 1 AS found FROM nullifiers WHERE zk_nullifier = ?')
      .get(zkNullifier) as { found: number } | undefined;
    return row !== undefined;
  }

  recordNullifier(zkNullifier: string, iocHash: string, merkleRoot: string): boolean {
    return runImmediateTransaction(this.db, () => {
      const existing = this.db
        .prepare('SELECT 1 AS found FROM nullifiers WHERE zk_nullifier = ?')
        .get(zkNullifier) as { found: number } | undefined;
      if (existing) {
        return false;
      }
      this.db
        .prepare(
          'INSERT INTO nullifiers (zk_nullifier, ioc_hash, merkle_root, recorded_at) VALUES (?, ?, ?, ?)'
        )
        .run(zkNullifier, iocHash, merkleRoot, new Date().toISOString());
      return true;
    });
  }

  findIoc(iocHash: string): IocRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM iocs WHERE ioc_hash = ?')
      .get(iocHash) as IocRow | undefined;
    return row ? mapIocRow(row) : undefined;
  }

  listIocs(): IocRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM iocs ORDER BY last_detected_at DESC')
      .all() as unknown as IocRow[];
    return rows.map(mapIocRow);
  }

  countHistoricalIocs(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM iocs').get() as { count: number };
    return row.count;
  }

  listIocReplayPayloads(): AiReplayPayload[] {
    const rows = this.db
      .prepare('SELECT ai_replay_payload_json FROM iocs ORDER BY first_detected_at ASC')
      .all() as { ai_replay_payload_json: string }[];
    return rows.map((row) => JSON.parse(row.ai_replay_payload_json) as AiReplayPayload);
  }

  upsertIoc(ioc: Readonly<IocRecord>, replayPayload: Readonly<AiReplayPayload>): IocRecord {
    const upsert = () => {
      const existing = this.findIoc(ioc.iocHash);
      const nextCount = existing
        ? Math.max(existing.corroborationCount, ioc.corroborationCount)
        : ioc.corroborationCount;
      const mergedTechniques = Array.from(
        new Set([...(existing?.mitreTechniques ?? []), ...(ioc.mitreTechniques ?? [])])
      );
      const nextConfidence =
        ioc.confidenceState === 'validated' || existing?.confidenceState === 'validated'
          ? 'validated'
          : ioc.confidenceState === 'corroborated' || nextCount > 1
            ? 'corroborated'
            : ioc.confidenceState;

      this.db
        .prepare(
          `INSERT INTO iocs (
            ioc_hash, ioc_type, canonical_value, category, target_sector,
            mitre_techniques_json, confidence_state, corroboration_count,
            first_detected_at, last_detected_at, ai_replay_payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(ioc_hash) DO UPDATE SET
            target_sector = COALESCE(excluded.target_sector, iocs.target_sector),
            mitre_techniques_json = excluded.mitre_techniques_json,
            confidence_state = excluded.confidence_state,
            corroboration_count = excluded.corroboration_count,
            last_detected_at = excluded.last_detected_at,
            ai_replay_payload_json = excluded.ai_replay_payload_json`
        )
        .run(
          ioc.iocHash,
          ioc.iocType,
          ioc.canonicalValue,
          ioc.category,
          ioc.targetSector ?? null,
          JSON.stringify(mergedTechniques),
          nextConfidence,
          nextCount,
          ioc.timestamp,
          ioc.timestamp,
          JSON.stringify(replayPayload)
        );
      return this.findIoc(ioc.iocHash)!;
    };
    return this.db.isTransaction ? upsert() : runImmediateTransaction(this.db, upsert);
  }

  incrementIocCorroboration(iocHash: string): void {
    runImmediateTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE iocs
           SET corroboration_count = corroboration_count + 1,
               confidence_state = CASE WHEN confidence_state = 'unverified' THEN 'corroborated' ELSE confidence_state END
           WHERE ioc_hash = ?`
        )
        .run(iocHash);
    });
  }

  createSubmission(submission: Readonly<StoredSubmission>): void {
    this.db
      .prepare(
        `INSERT INTO submissions (
          submission_id, tracking_token_hash, ioc_hash, zk_proof, zk_nullifier, merkle_root,
          verified, status, failure_reason, retrying, retry_count, next_retry_at,
          time_window, original_timestamp, campaign_id, receipt_id, submitted_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        submission.submissionId,
        submission.trackingTokenHash,
        submission.iocHash,
        submission.zkProof,
        submission.zkNullifier,
        submission.merkleRoot,
        submission.verified ? 1 : 0,
        submission.status,
        submission.failureReason ?? null,
        submission.retrying ? 1 : 0,
        submission.retryCount,
        submission.nextRetryAt ?? null,
        submission.timeWindow,
        submission.originalTimestamp,
        submission.campaignId ?? null,
        submission.receiptId ?? null,
        submission.submittedAt,
        submission.updatedAt
      );
  }

  findSubmissionAttempt(tokenHash: string) {
    return this.db.prepare('SELECT request_hash, submission_id FROM submission_attempts WHERE token_hash = ?')
      .get(tokenHash) as { request_hash: string; submission_id: string } | undefined;
  }

  rememberSubmissionAttempt(tokenHash: string, requestHash: string, submissionId: string) {
    this.db.prepare('INSERT INTO submission_attempts VALUES (?, ?, ?)').run(tokenHash, requestHash, submissionId);
  }

  transaction<T>(operation: () => T): T {
    return runImmediateTransaction(this.db, operation);
  }

  findSubmissionById(submissionId: string): StoredSubmission | undefined {
    const row = this.db
      .prepare('SELECT * FROM submissions WHERE submission_id = ?')
      .get(submissionId) as SubmissionRow | undefined;
    return row ? mapSubmissionRow(row) : undefined;
  }

  findSubmissionByNullifier(zkNullifier: string): StoredSubmission | undefined {
    const row = this.db
      .prepare('SELECT * FROM submissions WHERE zk_nullifier = ? LIMIT 1')
      .get(zkNullifier) as SubmissionRow | undefined;
    return row ? mapSubmissionRow(row) : undefined;
  }

  findTrackedSubmissionByCampaign(campaignId: string, trackingTokenHash: string): StoredSubmission | undefined {
    const row = this.db
      .prepare(
        'SELECT * FROM submissions WHERE campaign_id = ? AND tracking_token_hash = ? LIMIT 1'
      )
      .get(campaignId, trackingTokenHash) as SubmissionRow | undefined;
    return row ? mapSubmissionRow(row) : undefined;
  }

  updateSubmission(
    submissionId: string,
    patch: Partial<{
      readonly verified: boolean;
      readonly zkNullifier: string;
      readonly merkleRoot: string;
      readonly status: SubmissionStatus;
      readonly failureReason: string | null;
      readonly retrying: boolean;
      readonly retryCount: number;
      readonly nextRetryAt: string | null;
      readonly campaignId: string | null;
      readonly receiptId: string | null;
    }>
  ): StoredSubmission {
    const current = this.findSubmissionById(submissionId);
    if (!current) {
      throw new Error(`Submission not found: ${submissionId}`);
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE submissions SET
          verified = ?, zk_nullifier = ?, merkle_root = ?, status = ?, failure_reason = ?,
          retrying = ?, retry_count = ?, next_retry_at = ?, campaign_id = ?, receipt_id = ?, updated_at = ?
         WHERE submission_id = ?`
      )
      .run(
        (patch.verified ?? current.verified) ? 1 : 0,
        patch.zkNullifier ?? current.zkNullifier,
        patch.merkleRoot ?? current.merkleRoot,
        patch.status ?? current.status,
        patch.failureReason === undefined ? (current.failureReason ?? null) : patch.failureReason,
        (patch.retrying ?? current.retrying) ? 1 : 0,
        patch.retryCount ?? current.retryCount,
        patch.nextRetryAt === undefined ? (current.nextRetryAt ?? null) : patch.nextRetryAt,
        patch.campaignId === undefined ? (current.campaignId ?? null) : patch.campaignId,
        patch.receiptId === undefined ? (current.receiptId ?? null) : patch.receiptId,
        now,
        submissionId
      );
    return this.findSubmissionById(submissionId)!;
  }

  listSubmissions(): StoredSubmission[] {
    const rows = this.db
      .prepare('SELECT * FROM submissions ORDER BY submitted_at DESC')
      .all() as unknown as SubmissionRow[];
    return rows.map(mapSubmissionRow);
  }

  listIncompleteSubmissions(): StoredSubmission[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM submissions WHERE status NOT IN ('PUBLISHED', 'REJECTED') ORDER BY submitted_at ASC"
      )
      .all() as unknown as SubmissionRow[];
    return rows.map(mapSubmissionRow);
  }

  listPublishedSubmissionsForCampaign(campaignId: string): StoredSubmission[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM submissions WHERE campaign_id = ? AND status = 'PUBLISHED' ORDER BY submitted_at ASC"
      )
      .all(campaignId) as unknown as SubmissionRow[];
    return rows.map(mapSubmissionRow);
  }

  upsertReceipt(receipt: Readonly<StoredReceipt>): void {
    this.db
      .prepare(
        `INSERT INTO receipts (
          receipt_id, submission_id, ioc_commitment, category, time_window,
          zk_nullifier, tx_hash, explorer_url, anchored_at, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(receipt_id) DO UPDATE SET
          explorer_url = excluded.explorer_url,
          anchored_at = excluded.anchored_at,
          is_demo = excluded.is_demo`
      )
      .run(
        receipt.receiptId,
        receipt.submissionId,
        receipt.iocCommitment,
        receipt.category,
        receipt.timeWindow,
        receipt.zkNullifier,
        receipt.txHash,
        receipt.explorerUrl ?? null,
        receipt.anchoredAt,
        receipt.isDemo ? 1 : 0
      );
  }

  findReceiptById(receiptId: string): StoredReceipt | undefined {
    const row = this.db
      .prepare('SELECT * FROM receipts WHERE receipt_id = ?')
      .get(receiptId) as ReceiptRow | undefined;
    return row ? mapReceiptRow(row) : undefined;
  }

  upsertCampaign(campaign: Readonly<StoredCampaign>): void {
    this.db
      .prepare(
        `INSERT INTO campaigns (
          campaign_id, name, primary_category, summary, confidence_score, gnn_experimental_score,
          confidence_state, status, first_seen, last_seen, display_sector,
          ioc_hashes_json, evidence_json, targeted_sectors_json, mitre_techniques_json, graph_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(campaign_id) DO UPDATE SET
          name = excluded.name,
          primary_category = excluded.primary_category,
          summary = excluded.summary,
          confidence_score = excluded.confidence_score,
          gnn_experimental_score = excluded.gnn_experimental_score,
          confidence_state = excluded.confidence_state,
          status = excluded.status,
          first_seen = excluded.first_seen,
          last_seen = excluded.last_seen,
          display_sector = excluded.display_sector,
          ioc_hashes_json = excluded.ioc_hashes_json,
          evidence_json = excluded.evidence_json,
          targeted_sectors_json = excluded.targeted_sectors_json,
          mitre_techniques_json = excluded.mitre_techniques_json,
          graph_json = excluded.graph_json,
          updated_at = excluded.updated_at`
      )
      .run(
        campaign.campaignId,
        campaign.name,
        campaign.primaryCategory,
        campaign.summary,
        campaign.confidenceScore,
        campaign.gnnExperimentalScore ?? null,
        campaign.confidenceState,
        campaign.status,
        campaign.firstSeen,
        campaign.lastSeen,
        campaign.displaySector,
        JSON.stringify(campaign.iocHashes),
        JSON.stringify(campaign.evidence),
        JSON.stringify(campaign.targetedSectors ?? []),
        JSON.stringify(campaign.mitreTechniques ?? []),
        campaign.graph ? JSON.stringify(campaign.graph) : null,
        campaign.updatedAt
      );
  }

  findCampaignById(campaignId: string): StoredCampaign | undefined {
    const row = this.db
      .prepare('SELECT * FROM campaigns WHERE campaign_id = ?')
      .get(campaignId) as CampaignRow | undefined;
    return row ? mapCampaignRow(row) : undefined;
  }

  listCampaigns(): StoredCampaign[] {
    const rows = this.db
      .prepare('SELECT * FROM campaigns ORDER BY last_seen DESC')
      .all() as unknown as CampaignRow[];
    return rows.map(mapCampaignRow);
  }

  upsertWarning(warning: Readonly<StoredWarning>): void {
    this.db
      .prepare(
        `INSERT INTO warnings (
          warning_id, campaign_id, severity, confidence_state, target_sector,
          title, summary, ioc_hashes_json, mitigations_json, cardano_tx_hashes_json,
          zk_verified, receipt_id, issued_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(warning_id) DO UPDATE SET
          severity = excluded.severity,
          confidence_state = excluded.confidence_state,
          target_sector = excluded.target_sector,
          title = excluded.title,
          summary = excluded.summary,
          ioc_hashes_json = excluded.ioc_hashes_json,
          mitigations_json = excluded.mitigations_json,
          cardano_tx_hashes_json = excluded.cardano_tx_hashes_json,
          zk_verified = excluded.zk_verified,
          receipt_id = COALESCE(excluded.receipt_id, warnings.receipt_id),
          issued_at = excluded.issued_at,
          expires_at = excluded.expires_at`
      )
      .run(
        warning.warningId,
        warning.campaignId,
        warning.severity,
        warning.confidenceState,
        warning.targetSector,
        warning.title,
        warning.summary,
        JSON.stringify(warning.iocHashes),
        JSON.stringify(warning.recommendedMitigations),
        JSON.stringify(warning.cardanoTxHashes ?? []),
        warning.zkVerified === undefined ? null : warning.zkVerified ? 1 : 0,
        warning.receiptId ?? null,
        warning.issuedAt,
        warning.expiresAt ?? null
      );
  }

  findWarningById(warningId: string): StoredWarning | undefined {
    const row = this.db
      .prepare('SELECT * FROM warnings WHERE warning_id = ?')
      .get(warningId) as WarningRow | undefined;
    return row ? mapWarningRow(row) : undefined;
  }

  listWarnings(): StoredWarning[] {
    const rows = this.db
      .prepare('SELECT * FROM warnings ORDER BY issued_at DESC')
      .all() as unknown as WarningRow[];
    return rows.map(mapWarningRow);
  }
}
