import { createHash, randomBytes } from 'node:crypto';
import type { AppContext } from '../../context.js';
import type { DateFormatId, SessionUser } from '../../types/api.js';
import { hashPassword, verifyPassword } from '../../lib/passwords.js';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Verified against when the username doesn't exist, so login takes the same
// time either way (no username enumeration via response timing).
const DUMMY_HASH = hashPassword('dummy-timing-equalizer');

export interface LoginResult {
  user: SessionUser;
  token: string;
  expiresAt: string;
}

export function login(ctx: AppContext, username: string, password: string): LoginResult | null {
  const row = ctx.db
    .prepare(
      `SELECT u.id, u.username, u.password_hash, u.display_name,
              COALESCE(s.currency, 'USD') AS currency, s.birth_year,
              COALESCE(s.date_format, 'US') AS date_format
       FROM users u LEFT JOIN settings s ON s.user_id = u.id
       WHERE u.username = ?`,
    )
    .get(username.toLowerCase()) as
    | { id: number; username: string; password_hash: string; display_name: string;
        currency: string; birth_year: number | null; date_format: DateFormatId }
    | undefined;
  if (!verifyPassword(password, row?.password_hash ?? DUMMY_HASH) || !row) return null;

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(ctx.now().getTime() + ctx.config.sessionTtlHours * 3_600_000).toISOString();
  ctx.db
    .prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
    .run(row.id, hashToken(token), expiresAt);
  return {
    token,
    expiresAt,
    user: {
      id: row.id, username: row.username, displayName: row.display_name,
      currency: row.currency, birthYear: row.birth_year ?? null, dateFormat: row.date_format,
    },
  };
}

export interface RegisterInput {
  username: string;
  password: string;
  displayName?: string;
}

/**
 * Create an account and log it straight in. Returns null when the username
 * is already taken (case-insensitive).
 */
export function register(ctx: AppContext, input: RegisterInput): LoginResult | null {
  const username = input.username.toLowerCase();
  try {
    const userId = ctx.db
      .prepare('INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)')
      .run(username, hashPassword(input.password), input.displayName?.trim() || input.username)
      .lastInsertRowid as number;
    ctx.db.prepare('INSERT INTO settings (user_id, currency) VALUES (?, ?)').run(userId, 'USD');
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE')) return null;
    throw err;
  }
  return login(ctx, username, input.password);
}

export function logout(ctx: AppContext, token: string): void {
  ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

/** Resolve a session token to its user; slides expiry when past halfway. */
export function resolveSession(ctx: AppContext, token: string): SessionUser | null {
  const nowIso = ctx.now().toISOString();
  const row = ctx.db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.display_name,
              COALESCE(st.currency, 'USD') AS currency, st.birth_year,
              COALESCE(st.date_format, 'US') AS date_format
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN settings st ON st.user_id = u.id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), nowIso) as
    | { session_id: number; expires_at: string; id: number; username: string; display_name: string;
        currency: string; birth_year: number | null; date_format: DateFormatId }
    | undefined;
  if (!row) return null;

  const ttlMs = ctx.config.sessionTtlHours * 3_600_000;
  const remaining = Date.parse(row.expires_at) - ctx.now().getTime();
  if (remaining < ttlMs / 2) {
    ctx.db
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .run(new Date(ctx.now().getTime() + ttlMs).toISOString(), row.session_id);
  }
  return {
    id: row.id, username: row.username, displayName: row.display_name,
    currency: row.currency, birthYear: row.birth_year ?? null, dateFormat: row.date_format,
  };
}

export function purgeExpiredSessions(ctx: AppContext): void {
  ctx.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(ctx.now().toISOString());
}
