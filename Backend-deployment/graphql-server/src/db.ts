import { Pool } from 'pg';

let pool: Pool | undefined;

/** ECS injects the whole Secrets Manager JSON into the DB_SECRET env var (see 04-ecs.yaml). */
export async function getPool(): Promise<Pool> {
  if (pool) return pool;
  const s = JSON.parse(process.env.DB_SECRET ?? '{}');

  const p = new Pool({
    host: s.host,
    port: Number(s.port ?? 5432),
    user: s.username,
    password: s.password,
    database: s.dbname,
    max: 5,
    connectionTimeoutMillis: 5000,
    // RDS enforces TLS. For production, bundle the RDS CA and set rejectUnauthorized: true
    ssl: { rejectUnauthorized: false },
  });

  await p.query(`
    CREATE TABLE IF NOT EXISTS employees (
      id          SERIAL PRIMARY KEY,
      name        TEXT NOT NULL,
      email       TEXT NOT NULL UNIQUE,
      department  TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

  pool = p;
  return p;
}

export async function closePool(): Promise<void> {
  await pool?.end();
}
