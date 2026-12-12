type UserStatusFields = { revokedAt: string | null; enrolled: boolean };
type SearchableUser = UserStatusFields & { displayName: string; username: string; sector: string };

export const userStatuses = ['Active', 'Midnight enrolled', 'Revoked'] as const;

export function userStatus(user: UserStatusFields): (typeof userStatuses)[number] {
  if (user.revokedAt) return 'Revoked';
  return user.enrolled ? 'Midnight enrolled' : 'Active';
}

export function filterUsers<User extends SearchableUser>(
  users: readonly User[],
  query: string,
  { sector = '', status = '' }: { sector?: string; status?: string } = {},
): User[] {
  const search = query.trim().toLowerCase();
  return users.filter((user) =>
    (!sector || user.sector === sector) &&
    (!status || userStatus(user) === status) &&
    (user.displayName.toLowerCase().includes(search) || user.username.toLowerCase().includes(search)),
  );
}
