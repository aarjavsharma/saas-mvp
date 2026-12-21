import pg from 'pg';
import { hashPassword } from '../lib/password.ts';

const db = new pg.Client({ connectionString: process.env.ADMIN_DATABASE_URL });
await db.connect();
const acme = '11111111-1111-1111-1111-111111111111';
const globex = '22222222-2222-2222-2222-222222222222';
await db.query('BEGIN');
await db.query(`INSERT INTO organizations (id,name) VALUES ($1,'Acme'), ($2,'Globex')`, [acme, globex]);
const people: [string, [string, string][]][] = [
  ['admin@acme.test', [[acme, 'admin'], [globex, 'viewer']]],
  ['member@acme.test', [[acme, 'member']]],
  ['viewer@acme.test', [[acme, 'viewer']]],
  ['owner@globex.test', [[globex, 'admin']]],
];
for (const [email, roles] of people) {
  const { rows } = await db.query('INSERT INTO users (email,password_hash) VALUES ($1,$2) RETURNING id', [email, hashPassword('password123')]);
  for (const [org, role] of roles) await db.query('INSERT INTO memberships VALUES ($1,$2,$3)', [org, rows[0].id, role]);
}
await db.query(`INSERT INTO projects (org_id,name) VALUES ($1,'Acme website'), ($2,'Globex secret')`, [acme, globex]);
await db.query('COMMIT');
await db.end();
console.log('Seeded. Password for all users: password123');
