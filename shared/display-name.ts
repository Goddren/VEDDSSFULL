// Leaderboard display names (Dec 17, 2026): username is sometimes the
// member's full email — never render that publicly. Mask email-shaped
// usernames server-side on every leaderboard surface.
export function safeDisplayName(username: unknown, fullName?: unknown): string {
  const full = typeof fullName === 'string' ? fullName.trim() : '';
  if (full && !full.includes('@')) return full;
  const u = typeof username === 'string' ? username.trim() : '';
  if (!u) return 'VEDD Member';
  if (u.includes('@')) {
    const local = u.split('@')[0];
    return `${local.slice(0, 2)}***`;
  }
  return u;
}
