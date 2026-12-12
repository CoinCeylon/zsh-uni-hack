import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import { z } from 'zod';
import type { MidnightVerifier } from '../adapters/midnight.js';
import type { IntelligenceRepository } from '../db/repositories.js';
import { runImmediateTransaction } from '../db/database.js';
import { registrationSchema } from '../schemas/http-schemas.js';
import { AuthError, type AuthService } from '../services/auth-service.js';
import { deliverInvitation } from '../services/invitation-mail.js';
import { requireActiveSession, requireAdmin, type RequestContext } from './middleware.js';

const requestSchema = registrationSchema.omit({ role: true }).extend({
  organization: z.string().trim().min(2).max(120),
}).strict();
const enrollmentSchema = z.object({ commitment: z.string().regex(/^[a-f0-9]{64}$/).refine((value) => !/^0+$/.test(value)) }).strict();
type JoinRequest = z.infer<typeof requestSchema> & { id: string };

export function createOnboardingRouter(
  db: DatabaseSync, auth: AuthService, repo: IntelligenceRepository, midnight: MidnightVerifier
) {
  const router = Router();
  let changingMembership = false;

  router.post('/join-requests', (req, res) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter valid organization and analyst details.' });
    const input = parsed.data;
    const id = randomUUID();
    const existing = db.prepare('SELECT id FROM organization_join_requests WHERE username = ?').get(input.username);
    if (existing || db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(input.username)) {
      return res.status(409).json({ error: 'This username already has an account or request.' });
    }
    db.prepare('INSERT INTO organization_join_requests VALUES (?, ?, ?, ?, ?, ?, ?, NULL)')
      .run(id, input.organization, input.username, input.displayName, input.email, input.sector, new Date().toISOString());
    return res.status(202).json({ id, status: 'pending' });
  });

  router.get('/admin/join-requests', requireAdmin, (_req, res) => {
    res.json(db.prepare('SELECT id, organization, username, display_name AS displayName, email, sector FROM organization_join_requests WHERE approved_at IS NULL ORDER BY created_at LIMIT 200').all());
  });

  router.post('/admin/join-requests/:id/approve', requireAdmin, async (req, res) => {
    const pending = db.prepare('SELECT id, organization, username, display_name AS displayName, email, sector FROM organization_join_requests WHERE id = ? AND approved_at IS NULL')
      .get(req.params.id) as JoinRequest | undefined;
    if (!pending) return res.status(404).json({ error: 'Pending request unavailable.' });
    try {
      const invitation = runImmediateTransaction(db, () => {
        const result = auth.registerUser({ ...pending, role: 'analyst' });
        db.prepare('UPDATE organization_join_requests SET approved_at = ? WHERE id = ?').run(new Date().toISOString(), pending.id);
        return result;
      });
      const delivery = await deliverInvitation(invitation);
      return res.status(201).json(delivery === 'sent' ? { delivery } : { ...invitation, delivery });
    } catch (error) {
      if (error instanceof AuthError) return res.status(error.statusCode).json({ error: error.message });
      throw error;
    }
  });

  router.get('/admin/users', requireAdmin, (_req, res) => {
    const accounts = db.prepare(`SELECT a.username, a.display_name AS displayName, a.email, a.role, a.sector,
      r.revoked_at AS revokedAt, (e.username IS NOT NULL) AS enrolled
      FROM accounts a LEFT JOIN revoked_accounts r USING(username)
      LEFT JOIN account_member_enrollments e USING(username) WHERE a.demo = 0 ORDER BY a.username`).all();
    res.json(accounts.map((account) => ({ ...account, enrolled: Boolean(account.enrolled) })));
  });

  router.get('/midnight/membership', (_req, res) => {
    const state = repo.getMidnightState();
    if (!state || !midnight.prepareMembership) return res.status(503).json({ error: 'Live membership is unavailable.' });
    return res.json({ merkleRoot: state.merkleRoot, leaves: state.memberLeaves, epoch: state.activeEpoch });
  });

  router.get('/account/midnight-enrollment', requireActiveSession, (req: RequestContext, res) => {
    const user = req.user!;
    if (user.role !== 'analyst') return res.status(403).json({ error: 'Analyst access required.' });
    if (user.demo || !midnight.prepareMembership || !repo.getMidnightState()) {
      return res.json({ status: 'unavailable' });
    }
    const enrollment = db.prepare('SELECT commitment FROM account_member_enrollments WHERE username = ?').get(user.username);
    return res.json(enrollment ? { status: 'enrolled', commitment: enrollment.commitment } : { status: 'available' });
  });

  router.post('/account/midnight-enrollment', requireActiveSession, async (req: RequestContext, res) => {
    const user = req.user!;
    if (user.role !== 'analyst' || user.demo) return res.status(403).json({ error: 'An approved analyst account is required.' });
    const parsed = enrollmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid device commitment.' });
    const state = repo.getMidnightState();
    if (!state || !midnight.prepareMembership) return res.status(503).json({ error: 'Live enrollment is unavailable.' });
    if (changingMembership) return res.status(409).json({ error: 'Membership is being updated. Try again shortly.' });

    const { commitment } = parsed.data;
    const previous = db.prepare('SELECT commitment FROM account_member_enrollments WHERE username = ?').get(user.username);
    if (previous?.commitment === commitment) return res.json({ enrolled: true });
    if (previous || state.memberLeaves.includes(commitment)) {
      return res.status(409).json({ error: 'This account or device already has a membership credential.' });
    }
    if (state.memberLeaves.length >= 16) return res.status(409).json({ error: 'The consortium membership tree is full.' });
    changingMembership = true;
    try {
      const leaves = [...state.memberLeaves, commitment];
      const update = await midnight.prepareMembership(leaves);
      runImmediateTransaction(db, () => {
        repo.saveMidnightState({ merkleRoot: update.root, memberLeaves: leaves, activeEpoch: state.activeEpoch + 1, updatedAt: new Date().toISOString() });
        db.prepare('INSERT INTO account_member_enrollments VALUES (?, ?)').run(user.username, commitment);
      });
      update.activate();
      return res.status(201).json({ enrolled: true });
    } finally {
      changingMembership = false;
    }
  });

  router.post('/admin/users/:username/revoke', requireAdmin, async (req, res) => {
    const username = String(req.params.username).toLowerCase();
    if (!db.prepare("SELECT 1 FROM accounts WHERE username = ? AND role = 'analyst' AND demo = 0").get(username)) {
      return res.status(404).json({ error: 'Analyst unavailable.' });
    }
    if (changingMembership) return res.status(409).json({ error: 'Membership is being updated. Try again shortly.' });
    changingMembership = true;
    try {
      const entry = db.prepare('SELECT commitment FROM account_member_enrollments WHERE username = ?').get(username);
      const state = repo.getMidnightState();
      if (entry && (!state || !midnight.prepareMembership)) return res.status(503).json({ error: 'Live revocation is unavailable.' });
      const leaves = state?.memberLeaves.filter((leaf) => leaf !== entry?.commitment) ?? [];
      const update = entry && midnight.prepareMembership ? await midnight.prepareMembership(leaves) : undefined;
      runImmediateTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('INSERT OR IGNORE INTO revoked_accounts VALUES (?, ?)').run(username, now);
        db.prepare('DELETE FROM sessions WHERE username = ?').run(username);
        db.prepare('DELETE FROM account_member_enrollments WHERE username = ?').run(username);
        if (state && update) repo.saveMidnightState({ merkleRoot: update.root, memberLeaves: leaves, activeEpoch: state.activeEpoch + 1, updatedAt: now });
      });
      update?.activate();
      return res.json({ revoked: true });
    } finally {
      changingMembership = false;
    }
  });
  return router;
}
