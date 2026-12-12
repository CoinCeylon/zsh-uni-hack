import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { BackendConfig } from '../config/env.js';
import type { AccountRepository } from '../db/repositories.js';
import type {
  AccountDto,
  AccountRecord,
  DisplaySector,
  InvitationPreviewDto,
  Role,
} from '../types/domain.js';
import { projectAccount } from './projections.js';

function randomToken(): string {
  return randomBytes(24).toString('base64url');
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashPassword(password: string, salt = randomToken()): { salt: string; passwordHash: string } {
  return {
    salt,
    passwordHash: scryptSync(password, salt, 64).toString('hex'),
  };
}

function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt).passwordHash, 'hex');
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export class AuthService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly config: BackendConfig
  ) {}

  bootstrapAdminIfNeeded(): void {
    if (!this.config.adminBootstrap) return;
    if (this.accounts.countAdmins() > 0) return;

    const { username, password, email } = this.config.adminBootstrap;
    if (this.accounts.findByUsername(username)) return;

    const now = new Date().toISOString();
    const { salt, passwordHash } = hashPassword(password);
    this.accounts.createAccount({
      username: username.toLowerCase(),
      displayName: 'Consortium Administrator',
      email,
      role: 'admin',
      sector: 'Enterprise',
      passwordHash,
      salt,
      firstLogin: false,
      createdAt: now,
      updatedAt: now,
    });
    this.accounts.addAccountActivity('Bootstrap administrator provisioned', now);
  }

  buildSessionCookie(sessionToken: string, isHttps: boolean): string {
    const secure = isHttps ? '; Secure' : '';
    return `shield_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${this.config.sessionTtlSeconds}${secure}`;
  }

  buildExpiredCookie(): string {
    return 'shield_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
  }

  getUserFromSessionToken(sessionToken: string | undefined): AccountRecord | undefined {
    if (!sessionToken) return undefined;
    const idHash = sha256Hex(sessionToken);
    const session = this.accounts.findSession(idHash);
    if (!session) return undefined;
    if (session.expiresAt <= Date.now()) {
      this.accounts.deleteSession(idHash);
      return undefined;
    }
    const user = this.accounts.findByUsername(session.username);
    return user?.demo && !this.config.enableDemoAuth ? undefined : user;
  }

  startSession(
    username: string,
    previousToken: string | undefined,
    isHttps: boolean
  ): { readonly cookie: string } {
    if (previousToken) {
      this.accounts.deleteSession(sha256Hex(previousToken));
    }
    const token = randomToken();
    const expiresAt = Date.now() + this.config.sessionTtlSeconds * 1000;
    this.accounts.createSession(sha256Hex(token), username, expiresAt);
    return { cookie: this.buildSessionCookie(token, isHttps) };
  }

  endSession(sessionToken: string | undefined): { readonly cookie: string } {
    if (sessionToken) {
      const user = this.getUserFromSessionToken(sessionToken);
      this.accounts.deleteSession(sha256Hex(sessionToken));
      if (user) {
        this.accounts.addAccountActivity('Account signed out');
      }
    }
    return { cookie: this.buildExpiredCookie() };
  }

  createDemoSession(
    role: Role,
    previousToken: string | undefined,
    isHttps: boolean
  ): { readonly account: AccountDto; readonly cookie: string } {
    if (!this.config.enableDemoAuth) {
      throw new AuthError('Demo authentication is disabled.', 404);
    }
    const username = `demo-${randomToken().toLowerCase()}`;
    const now = new Date().toISOString();
    const { salt, passwordHash } = hashPassword(randomToken());
    const record: AccountRecord = {
      username,
      displayName: role === 'admin' ? 'Morgan Chen' : 'Alex Morgan',
      email: role === 'admin' ? 'morgan@example.test' : 'alex@example.test',
      role,
      sector: 'Healthcare',
      passwordHash,
      salt,
      firstLogin: false,
      demo: true,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.createAccount(record);
    const { cookie } = this.startSession(record.username, previousToken, isHttps);
    return { account: projectAccount(record), cookie };
  }

  login(
    input: { readonly username: string; readonly password: string; readonly invitation?: string },
    previousToken: string | undefined,
    isHttps: boolean
  ): { readonly account: AccountDto; readonly cookie: string } {
    const user = this.accounts.findByUsername(input.username.toLowerCase());
    if (!user || !verifyPassword(input.password, user.salt, user.passwordHash)) {
      throw new AuthError('Check the username, password, and invitation link.', 401);
    }

    if (user.firstLogin) {
      const tokenHash = input.invitation ? sha256Hex(input.invitation) : undefined;
      const validToken =
        Boolean(tokenHash) &&
        Boolean(user.invitationTokenHash) &&
        tokenHash === user.invitationTokenHash &&
        (user.invitationExpiresAt ?? 0) >= Date.now();
      if (!validToken) {
        throw new AuthError('Check the username, password, and invitation link.', 401);
      }
    }

    this.accounts.addAccountActivity('Account signed in');
    const { cookie } = this.startSession(user.username, previousToken, isHttps);
    return { account: projectAccount(user), cookie };
  }

  registerUser(input: {
    readonly username: string;
    readonly displayName: string;
    readonly email: string;
    readonly role: 'analyst';
    readonly sector: DisplaySector;
  }): InvitationPreviewDto {
    if (this.accounts.usernameExists(input.username)) {
      throw new AuthError('That username is already registered.', 409);
    }

    const initialPassword = randomToken();
    const invitation = randomToken();
    const now = new Date().toISOString();
    const { salt, passwordHash } = hashPassword(initialPassword);

    const record: AccountRecord = {
      username: input.username.toLowerCase(),
      displayName: input.displayName,
      email: input.email,
      role: input.role,
      sector: input.sector,
      passwordHash,
      salt,
      firstLogin: true,
      invitationTokenHash: sha256Hex(invitation),
      invitationExpiresAt: Date.now() + 24 * 3_600_000,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.createAccount(record);
    this.accounts.addAccountActivity('First-login invitation prepared');

    return {
      invitation,
      initialPassword,
      username: record.username,
      email: record.email,
    };
  }

  changeFirstLoginPassword(
    user: Readonly<AccountRecord>,
    newPassword: string,
    isHttps: boolean
  ): { readonly account: AccountDto; readonly cookie: string } {
    if (!user.firstLogin) {
      throw new AuthError('There is no pending first-login password change.', 409);
    }
    const { salt, passwordHash } = hashPassword(newPassword);
    const updated: AccountRecord = {
      ...user,
      passwordHash,
      salt,
      firstLogin: false,
      invitationTokenHash: undefined,
      invitationExpiresAt: undefined,
      updatedAt: new Date().toISOString(),
    };
    this.accounts.updateAccount(updated);
    this.accounts.deleteSessionsForUser(user.username);
    this.accounts.addAccountActivity('First-login password changed');
    const { cookie } = this.startSession(updated.username, undefined, isHttps);
    return { account: projectAccount(updated), cookie };
  }

  updateProfile(
    user: Readonly<AccountRecord>,
    patch: { readonly displayName: string; readonly email: string }
  ): AccountDto {
    const updated: AccountRecord = {
      ...user,
      displayName: patch.displayName,
      email: patch.email,
      updatedAt: new Date().toISOString(),
    };
    this.accounts.updateAccount(updated);
    this.accounts.addAccountActivity('Profile updated');
    return projectAccount(updated);
  }
}
