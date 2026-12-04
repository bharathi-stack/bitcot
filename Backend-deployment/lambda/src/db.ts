import { Pool } from 'pg';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const secrets = new SecretsManagerClient({});
let pool: Pool | undefined;

/**
 * Reads credentials from Secrets Manager (via the Lambda's IAM role) once per
 * container, then reuses the connection pool across invocations.
 */
export async function getPool(): Promise<Pool> {
  if (pool) return pool;

  const res = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.DB_SECRET_ARN }));
  const s = JSON.parse(res.SecretString ?? '{}');

  const p = new Pool({
    host: s.host,
    port: Number(s.port ?? 5432),
    user: s.username,
    password: s.password,
    database: s.dbname,
    max: 2, // keep tiny: many Lambda containers x pool size = DB connections
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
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
