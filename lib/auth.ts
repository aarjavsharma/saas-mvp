import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { pool } from './db';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');
export const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 86400 };

export async function createSession(userId: string) {
  const token = newToken();
  await pool.query("INSERT INTO sessions VALUES ($1,$2,now() + interval '7 days')", [sha256(token), userId]);
  (await cookies()).set('session', token, cookieOptions);
}
export async function destroySession() {
  const jar = await cookies();
  const token = jar.get('session')?.value;
  if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
  jar.delete('session');
  jar.delete('org');
}
export async function requireUser(): Promise<{ id: string; email: string }> {
  const token = (await cookies()).get('session')?.value;
  if (token) {
    const { rows } = await pool.query<{ id: string; email: string }>(
      'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()', [sha256(token)]);
    if (rows[0]) return rows[0];
  }
  redirect('/login');
}
