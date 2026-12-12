import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterUsers } from '../lib/user-search.ts';

const users = [
  { username: 'a.ng', displayName: 'Alex Ng', sector: 'Banking', revokedAt: null, enrolled: false },
  { username: 'sam42', displayName: 'Sam Silva', sector: 'Healthcare', revokedAt: null, enrolled: true },
  { username: 'alex.s', displayName: 'Alex Silva', sector: 'Healthcare', revokedAt: '2026-12-01', enrolled: true },
];

test('user search matches partial display names and usernames regardless of case', () => {
  assert.deepEqual(filterUsers(users, '  ALEX NG  '), [users[0]]);
  assert.deepEqual(filterUsers(users, 'AM42'), [users[1]]);
});

test('blank user searches show all users and unmatched searches return no users', () => {
  assert.deepEqual(filterUsers(users, '   '), users);
  assert.deepEqual(filterUsers(users, 'missing'), []);
});

test('sector and status filters work alone and intersect with user search', () => {
  assert.deepEqual(filterUsers(users, '', { sector: 'Healthcare' }), users.slice(1));
  assert.deepEqual(filterUsers(users, '', { status: 'Midnight enrolled' }), [users[1]]);
  assert.deepEqual(filterUsers(users, '', { status: 'Active' }), [users[0]]);
  assert.deepEqual(filterUsers(users, 'alex', { sector: 'Healthcare', status: 'Revoked' }), [users[2]]);
  assert.deepEqual(filterUsers(users, 'sam', { sector: 'Healthcare', status: 'Revoked' }), []);
});
