import { z } from 'zod';
import {
  account, authenticate, changePassword, createDemo, credentials, currentUser, endSession,
  managedUsers, newPassword, profile, registerUser, registration, revokeAnalyst, startSession, updateProfile,
} from './accounts';
import {
  activity, addAccountActivity, campaign, indicators, intake, receipt, status, submissions,
  submitIndicator, summary, warnings,
} from './intelligence';

function json(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return Response.json(data, { status, headers });
}
const error = (message: string, status: number) => json({ error: message }, status);
const joinRequest = registration.omit({ role: true }).extend({ organization: z.string().trim().min(2).max(120) }).strict();
const pending = new Map<string, z.infer<typeof joinRequest>>();
const attempts = new Map<string, { signature: string; result: NonNullable<ReturnType<typeof submitIndicator>> }>();

async function body<T>(request: Request, schema: z.ZodType<T>) {
  try {
    return schema.safeParse(await request.json());
  } catch (cause) {
    if (cause instanceof SyntaxError || cause instanceof TypeError) return schema.safeParse(undefined);
    throw cause;
  }
}

async function accountRoute(path: string, request: Request) {
  const user = currentUser(request);
  if (path === 'POST /demo') {
    const data = await body(request, z.object({ role: z.enum(['admin', 'analyst']) }).strict());
    if (!data.success) return error('Select a demo workspace.', 400);
    const demo = createDemo(data.data.role);
    return json(account(demo), 200, startSession(request, demo));
  }
  if (path === 'POST /auth/login') {
    const data = await body(request, credentials);
    const signedIn = data.success && authenticate(data.data);
    if (!signedIn) return error('Check the username, password, and invitation link.', 401);
    addAccountActivity('Account signed in');
    return json(account(signedIn), 200, startSession(request, signedIn));
  }
  if (path === 'POST /auth/logout') {
    if (user) addAccountActivity('Account signed out');
    return json({ ok: true }, 200, endSession(request));
  }
  if (!user) return error('Sign in to continue.', 401);
  if (path === 'GET /account/me') return json(account(user));
  if (path === 'POST /auth/change-password') {
    if (!user.firstLogin) return error('There is no pending first-login password change.', 409);
    const data = await body(request, newPassword);
    if (!data.success) return error('Use a password between 12 and 128 characters.', 400);
    const updated = changePassword(user, data.data.password);
    addAccountActivity('First-login password changed');
    return json(account(updated), 200, startSession(request, updated));
  }
  if (user.firstLogin) return error('Change your initial password to continue.', 403);
  if (path === 'GET /account/midnight-enrollment') {
    return user.role === 'analyst' ? json({ status: 'unavailable' }) : error('Analyst access required.', 403);
  }
  if (path === 'PATCH /account/me') {
    const data = await body(request, profile);
    if (!data.success) return error('Enter a valid name and email address.', 400);
    addAccountActivity('Profile updated');
    return json(account(updateProfile(user, data.data)));
  }
  if (path === 'POST /auth/register' || path === 'POST /admin/invitations') {
    if (user.role !== 'admin') return error('Administrator access required.', 403);
    const data = await body(request, registration);
    if (!data.success) return error('Check the username, email, display name, role, and sector.', 400);
    const invitation = registerUser(data.data);
    if (!invitation) return error('That username is already registered.', 409);
    addAccountActivity('Mock first-login invitation prepared');
    return json(invitation, 201);
  }
  return error('Unknown account route.', 404);
}

export async function handleMockRequest(request: Request) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').slice(2);
  const path = request.method + ' /' + parts.join('/');
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') ?? url.host;
  const fetchSite = request.headers.get('sec-fetch-site');
  // Next.js can normalize the Request URL to localhost even when the browser used 127.0.0.1.
  if (request.method !== 'GET' && (
    (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') ||
    (origin && origin !== 'http://' + host && origin !== 'https://' + host)
  )) return error('Invalid request origin.', 403);
  if (path === 'POST /join-requests') {
    const input = await body(request, joinRequest);
    if (!input.success) return error('Enter valid organization and analyst details.', 400);
    if ([...pending.values(), ...managedUsers()].some((item) => item.username === input.data.username)) {
      return error('This username already has an account or request.', 409);
    }
    const id = crypto.randomUUID();
    pending.set(id, input.data);
    return json({ id, status: 'pending' }, 202);
  }

  const isAccessRoute = parts[0] === 'admin' && ['join-requests', 'users'].includes(parts[1]);
  if (isAccessRoute) {
    const user = currentUser(request);
    if (!user) return error('Sign in to continue.', 401);
    if (user.role !== 'admin' || user.firstLogin) return error('Administrator access required.', 403);
    if (path === 'GET /admin/join-requests') return json([...pending].map(([id, item]) => ({ id, ...item })));
    if (path === 'GET /admin/users') return json(managedUsers());
    if (request.method === 'POST' && parts[1] === 'join-requests' && parts[3] === 'approve') {
      const item = pending.get(parts[2]);
      if (!item) return error('Pending request unavailable.', 404);
      const invitation = registerUser({ ...item, role: 'analyst' });
      if (!invitation) return error('That username is already registered.', 409);
      pending.delete(parts[2]);
      return json({ ...invitation, delivery: 'manual' }, 201);
    }
    if (request.method === 'POST' && parts[1] === 'users' && parts[3] === 'revoke') {
      return revokeAnalyst(decodeURIComponent(parts[2])) ? json({ revoked: true }) : error('Analyst unavailable.', 404);
    }
  }

  if (['auth', 'account', 'demo'].includes(parts[0]) || path === 'POST /admin/invitations') {
    return accountRoute(path, request);
  }
  if (path === 'GET /health') return json({ status: 'available', mode: 'mock' });
  if (path === 'POST /threats/submit') {
    const data = await body(request, intake);
    if (!data.success) return error('Provide the required indicator fields and a demo proof.', 400);
    const key = request.headers.get('idempotency-key');
    if (key && !/^[A-Za-z0-9_-]{32,96}$/.test(key)) return error('Invalid submission attempt key.', 400);
    const signature = JSON.stringify(data.data);
    const previous = key ? attempts.get(key) : undefined;
    if (previous) return previous.signature === signature ? json(previous.result, 202) : error('Submission attempt key conflict.', 409);
    const accepted = submitIndicator(data.data);
    if (key && accepted) attempts.set(key, { signature, result: accepted });
    return accepted ? json(accepted, 202) : error('This demo proof was already used.', 409);
  }

  const user = currentUser(request);
  const tracking = request.headers.get('authorization')?.match(/^Bearer ([\w-]+)$/)?.[1];
  if (user?.firstLogin) return error('Change your initial password to continue.', 403);
  if (!user && !tracking) return error('Sign in or provide the submission tracking credential.', 401);
  if (request.method !== 'GET') return error('Method not supported.', 405);

  const [resource, id] = parts;
  if (resource === 'submissions' && id) {
    const item = status(id, tracking, user);
    return item ? json(item) : error('Submission unavailable.', 404);
  }
  if (resource === 'campaigns' && id) {
    const item = campaign(id, user, tracking);
    return item ? json(item) : error('Campaign unavailable.', 404);
  }
  if (resource === 'receipts' && id) {
    const item = receipt(id, user, tracking);
    return item ? json(item) : error('Receipt unavailable.', 404);
  }
  if (!user) return error('Sign in to continue.', 401);
  if (resource === 'warnings' && id) {
    const item = warnings(user).find((warning) => warning.id === id);
    return item ? json(item) : error('Warning unavailable.', 404);
  }
  if (path === 'GET /warnings') return json(warnings(user));
  if (path === 'GET /workspace') return json(summary(user));
  if (resource === 'admin' || path === 'GET /threats/feed') {
    if (user.role !== 'admin') return error('Administrator access required.', 403);
    if (path === 'GET /admin/activity') return json(activity(user));
    if (path === 'GET /admin/submissions') return json(submissions());
    if (path === 'GET /threats/feed') return json(indicators());
  }
  return error('Resource unavailable.', 404);
}
