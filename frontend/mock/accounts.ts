import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sectors, type Account, type Role } from '../lib/contracts';

type User = Account & { revokedAt?: string; passwordHash?: string; salt?: string; invitation?: string; invitationExpires?: number };
type Session = { username: string; expires: number };
const state = globalThis as typeof globalThis & { shieldAuth?: { users: Map<string, User>; sessions: Map<string, Session> } };
const { users, sessions } = state.shieldAuth ??= { users: new Map(), sessions: new Map() };
const duration = Number(process.env.MOCK_SESSION_SECONDS);
const seconds = Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : 3600;

export const registration = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9._-]{3,40}$/).transform((value) => value.toLowerCase()),
  displayName: z.string().trim().min(1).max(100),
  email: z.email().max(200),
  role: z.literal('analyst'),
  sector: z.enum(sectors),
}).strict();

export const profile = registration.pick({ displayName: true }).extend({ email: z.email().max(200) }).strict();
export const credentials = z.object({ username: z.string().min(1).max(40), password: z.string().min(1).max(128), invitation: z.string().max(128).optional() }).strict();
export const newPassword = z.object({ password: z.string().min(12).max(128) }).strict();

const token = () => randomBytes(24).toString('base64url');

function hashPassword(password: string, salt = token()) {
  return { salt, passwordHash: scryptSync(password, salt, 64).toString('hex') };
}

export function account(user: User): Account {
  const { username, displayName, role, sector, email, firstLogin, demo } = user;
  return { username, displayName, role, sector, email, firstLogin, demo };
}

function cookieId(request: Request) {
  return request.headers.get('cookie')?.match(/(?:^|;\s*)shield_session=([\w-]+)/)?.[1];
}

export function currentUser(request: Request) {
  const id = cookieId(request);
  const session = id && sessions.get(id);
  if (!session) return undefined;
  if (session.expires <= Date.now()) {
    sessions.delete(id);
    return undefined;
  }
  const user = users.get(session.username);
  return user?.revokedAt ? undefined : user;
}

export function endSession(request: Request) {
  const id = cookieId(request);
  if (id) sessions.delete(id);
  return 'shield_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
}

export function startSession(request: Request, user: User) {
  endSession(request);
  const id = token();
  sessions.set(id, { username: user.username, expires: Date.now() + seconds * 1000 });
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `shield_session=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}`;
}

export function createDemo(role: Role): User {
  const username = 'demo-' + token();
  const user: User = {
    username, role, sector: 'Healthcare', demo: true,
    displayName: role === 'admin' ? 'Morgan Chen' : 'Alex Morgan',
    email: role === 'admin' ? 'morgan@example.test' : 'alex@example.test',
  };
  users.set(username, user);
  return user;
}

export function registerUser(input: z.infer<typeof registration>) {
  if (users.has(input.username)) return null;
  const initialPassword = token();
  const invitation = token();
  const user: User = {
    ...input, ...hashPassword(initialPassword), firstLogin: true,
    invitation, invitationExpires: Date.now() + 24 * 3_600_000,
  };
  users.set(user.username, user);
  return { invitation, initialPassword, username: user.username, email: user.email };
}

export function authenticate(input: z.infer<typeof credentials>) {
  const user = users.get(input.username.toLowerCase());
  if (!user?.salt || !user.passwordHash || user.revokedAt) return undefined;
  const actual = Buffer.from(hashPassword(input.password, user.salt).passwordHash, 'hex');
  if (!timingSafeEqual(actual, Buffer.from(user.passwordHash, 'hex'))) return undefined;
  if (user.firstLogin && (!input.invitation || input.invitation !== user.invitation || (user.invitationExpires ?? 0) < Date.now())) return undefined;
  return user;
}

export function changePassword(user: User, password: string) {
  const updated = { ...user, ...hashPassword(password), firstLogin: false, invitation: undefined, invitationExpires: undefined };
  for (const [id, session] of sessions) {
    if (session.username === user.username) sessions.delete(id);
  }
  users.set(user.username, updated);
  return updated;
}

export function updateProfile(user: User, input: z.infer<typeof profile>) {
  const updated = { ...user, ...input };
  users.set(user.username, updated);
  return updated;
}

export function managedUsers() {
  return [...users.values()].filter((user) => !user.demo).map((user) => ({
    username: user.username, displayName: user.displayName, role: user.role, sector: user.sector,
    revokedAt: user.revokedAt ?? null, enrolled: false,
  }));
}

export function revokeAnalyst(username: string) {
  const user = users.get(username);
  if (!user || user.demo || user.role !== 'analyst') return false;
  users.set(username, { ...user, revokedAt: user.revokedAt ?? new Date().toISOString() });
  for (const [id, session] of sessions) {
    if (session.username === username) sessions.delete(id);
  }
  return true;
}
