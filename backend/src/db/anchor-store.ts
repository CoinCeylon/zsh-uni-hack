import type { DatabaseSync } from 'node:sqlite';
import {
  CardanoError,
  type AnchorRecord,
  type AnchorStore,
  type PreparedCommitment,
} from '@cybershield/cardano-settlement';
import { runImmediateTransaction } from './database.js';

interface AnchorRow {
  readonly submission_id: string;
  readonly fingerprint: string;
  readonly salt: string;
  readonly commitment_json: string;
  readonly tx_hash: string;
  readonly signed_cbor: string;
  readonly status: string;
}

/**
 * Durable SQLite-backed AnchorStore satisfying contracts-cardano/BACKEND_INTEGRATION.md:
 * - Serializes all relayer operations via exclusive() without wrapping network I/O in a DB txn.
 * - Commits the prepared signed transaction atomically in save() before returning.
 * - Enforces at most one pending anchor per relayer via a DB partial unique index.
 */
export class SqliteAnchorStore implements AnchorStore {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly db: DatabaseSync) {}

  async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.tail.then(operation);
    this.tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async get(submissionId: string): Promise<AnchorRecord | undefined> {
    const stmt = this.db.prepare(
      `SELECT submission_id, fingerprint, salt, commitment_json, tx_hash, signed_cbor, status
       FROM cardano_anchors
       WHERE submission_id = ?`
    );
    const row = stmt.get(submissionId) as AnchorRow | undefined;
    if (!row) {
      return undefined;
    }
    const commitment = JSON.parse(row.commitment_json) as PreparedCommitment;
    return structuredClone({
      fingerprint: row.fingerprint,
      salt: row.salt,
      commitment,
      signed: {
        txHash: row.tx_hash,
        cbor: row.signed_cbor,
      },
    });
  }

  async save(submissionId: string, record: AnchorRecord): Promise<void> {
    const now = new Date().toISOString();
    try {
      runImmediateTransaction(this.db, () => {
        const existing = this.db
          .prepare('SELECT submission_id FROM cardano_anchors WHERE submission_id = ?')
          .get(submissionId) as { submission_id: string } | undefined;
        if (existing) {
          throw new CardanoError('CONFLICT', 'Anchor record already exists');
        }
        const pending = this.db
          .prepare("SELECT submission_id FROM cardano_anchors WHERE status = 'pending' LIMIT 1")
          .get() as { submission_id: string } | undefined;
        if (pending) {
          throw new CardanoError('CONFLICT', 'Another anchor submission is currently pending');
        }

        this.db
          .prepare(
            `INSERT INTO cardano_anchors (
              submission_id, fingerprint, salt, commitment_json, tx_hash, signed_cbor, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
          )
          .run(
            submissionId,
            record.fingerprint,
            record.salt,
            JSON.stringify(record.commitment),
            record.signed.txHash,
            record.signed.cbor,
            now,
            now
          );
      });
    } catch (error: unknown) {
      if (error instanceof CardanoError) {
        throw error;
      }
      throw new CardanoError('CONFLICT', 'Failed to persist anchor record durably', {
        cause: error,
      });
    }
  }

  async pendingSubmissionId(): Promise<string | undefined> {
    const row = this.db
      .prepare("SELECT submission_id FROM cardano_anchors WHERE status = 'pending' LIMIT 1")
      .get() as { submission_id: string } | undefined;
    return row?.submission_id;
  }

  async markConfirmed(submissionId: string): Promise<void> {
    const now = new Date().toISOString();
    runImmediateTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE cardano_anchors
           SET status = 'confirmed', updated_at = ?
           WHERE submission_id = ? AND status = 'pending'`
        )
        .run(now, submissionId);
    });
  }
}
