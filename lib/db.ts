import { Pool, type PoolClient } from 'pg';

const globals = globalThis as unknown as { pool?: Pool };
export const pool = (globals.pool ??= new Pool({ connectionString: process.env.DATABASE_URL }));
export type Db = PoolClient;

export async function withTenantContext<T>(orgId: string | null, userId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // Transaction-local settings, so nothing leaks to the next pool user.
    await db.query("SELECT set_config('app.current_org_id',$1,true), set_config('app.current_user_id',$2,true)", [orgId ?? '', userId]);
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

export async function audit(db: Db, orgId: string, actorId: string | null, action: string, details: object = {}) {
  await db.query('INSERT INTO audit_logs (org_id,actor_id,action,details) VALUES ($1,$2,$3,$4)', [orgId, actorId, action, JSON.stringify(details)]);
}
