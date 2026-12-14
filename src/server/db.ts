import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super('DATABASE_NOT_CONFIGURED');
    this.name = 'DatabaseNotConfiguredError';
  }
}

let poolInstance: Pool | null = null;
let lastConnectionString = '';
let schemaInitPromise: Promise<void> | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

const TRANSIENT_PG_CODES = new Set([
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (starting up)
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
  'XX000', // internal_error (often Neon compute wake-up)
]);

export function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  if (TRANSIENT_PG_CODES.has(code)) return true;

  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    msg.includes('connection terminated') ||
    msg.includes('connection timeout') ||
    msg.includes('timeout expired') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('epipe') ||
    msg.includes('econnrefused') ||
    msg.includes('enetunreach') ||
    msg.includes('ehostunreach') ||
    msg.includes('socket hang up') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('server closed the connection unexpectedly') ||
    msg.includes('terminating connection due to administrator command') ||
    msg.includes('the database system is starting up') ||
    msg.includes('cannot use a pool after calling end')
  );
}

function resetPool(): void {
  const oldPool = poolInstance;
  poolInstance = null;
  if (oldPool) {
    void oldPool.end().catch(() => {});
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getPool(): Pool {
  const connStr = process.env.DATABASE_URL?.trim() || '';
  if (!connStr) {
    throw new DatabaseNotConfiguredError();
  }

  if (!poolInstance || lastConnectionString !== connStr) {
    if (poolInstance) {
      void poolInstance.end().catch(() => {});
    }
    lastConnectionString = connStr;
    schemaInitPromise = null;
    poolInstance = new Pool({
      connectionString: connStr,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 25_000,
      query_timeout: 30_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      allowExitOnIdle: true,
    });
    poolInstance.on('error', (err) => {
      console.error('Neon PostgreSQL pool error:', err.message);
      if (isTransientConnectionError(err)) {
        resetPool();
      }
    });
  }

  return poolInstance;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  username TEXT,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'applicant',
  job_title TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  id_type TEXT NOT NULL DEFAULT 'national_id',
  national_id_or_passport TEXT NOT NULL DEFAULT '',
  university_name TEXT NOT NULL DEFAULT '',
  email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS id_type TEXT NOT NULL DEFAULT 'national_id';
ALTER TABLE users ADD COLUMN IF NOT EXISTS national_id_or_passport TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS university_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE users SET username = LOWER(email) WHERE (username IS NULL OR username = '') AND email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username))
  WHERE username IS NOT NULL AND username <> '';

CREATE TABLE IF NOT EXISTS verification_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_codes_lookup
  ON verification_codes (user_id, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_config (
  id TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  passcode_hash TEXT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_settings (
  id TEXT PRIMARY KEY,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  close_at TEXT NOT NULL DEFAULT '',
  closed_message_ar TEXT NOT NULL DEFAULT '',
  closed_message_en TEXT NOT NULL DEFAULT '',
  cover_photo_url TEXT NOT NULL DEFAULT '',
  available_training JSONB NOT NULL DEFAULT '{"configured":false,"enabledYears":[2026,2027,2028],"enabledPeriodsByYear":{}}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE portal_settings
  ADD COLUMN IF NOT EXISTS cover_photo_url TEXT NOT NULL DEFAULT '';

ALTER TABLE portal_settings
  ADD COLUMN IF NOT EXISTS available_training JSONB NOT NULL DEFAULT '{"configured":false,"enabledYears":[2026,2027,2028],"enabledPeriodsByYear":{}}'::jsonb;

CREATE TABLE IF NOT EXISTS capacity_configs (
  year INTEGER PRIMARY KEY,
  slots JSONB NOT NULL DEFAULT '{}'::jsonb,
  occupied JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  applicant_uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  applicant_email TEXT NOT NULL,
  reference_code TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'under_review',
  full_name TEXT NOT NULL,
  id_type TEXT NOT NULL,
  national_id_or_passport TEXT NOT NULL,
  residence_address TEXT NOT NULL,
  has_location BOOLEAN NOT NULL DEFAULT FALSE,
  location_lat DOUBLE PRECISION NOT NULL DEFAULT 0,
  location_lng DOUBLE PRECISION NOT NULL DEFAULT 0,
  mobile_phone TEXT NOT NULL,
  university_location TEXT NOT NULL,
  university_type TEXT NOT NULL,
  university_name TEXT NOT NULL,
  graduation_year TEXT NOT NULL,
  grade TEXT NOT NULL,
  cumulative_total TEXT NOT NULL,
  internship_system TEXT NOT NULL,
  training_year TEXT NOT NULL DEFAULT 'none',
  cumulative_percentage TEXT NOT NULL,
  declaration_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  photo_preview_url TEXT NOT NULL DEFAULT '',
  previous_major_specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
  previous_other_specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_requested_months INTEGER NOT NULL DEFAULT 0,
  document_review JSONB NOT NULL DEFAULT '{"graduationCertificate":false,"personalPhoto":false,"nationalIdFront":false,"nationalIdBack":false,"previousInternshipStatement":false,"noteAttachments":false}'::jsonb,
  all_documents_verified BOOLEAN NOT NULL DEFAULT FALSE,
  admin_notes TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE applications
  SET is_demo = TRUE
  WHERE id LIKE 'sample_intern_%' AND is_demo = FALSE;

CREATE TABLE IF NOT EXISTS application_documents (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  applicant_uid TEXT NOT NULL,
  category TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  data_url TEXT NOT NULL DEFAULT '',
  storage_key TEXT NOT NULL DEFAULT '',
  is_preview_only BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_applications_applicant_uid ON applications(applicant_uid);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_created_at ON applications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_is_demo ON applications(is_demo);
ALTER TABLE application_documents ADD COLUMN IF NOT EXISTS storage_key TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_application_documents_app_id ON application_documents(application_id);
CREATE INDEX IF NOT EXISTS idx_users_national_id_lower ON users (LOWER(national_id_or_passport)) WHERE national_id_or_passport <> '';
CREATE INDEX IF NOT EXISTS idx_applications_national_id_lower ON applications (LOWER(national_id_or_passport)) WHERE is_demo = FALSE AND national_id_or_passport <> '';
`;

export async function ensureSchema(): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const pool = getPool();
          await pool.query(SCHEMA_SQL);
          return;
        } catch (err) {
          if (attempt < maxAttempts && isTransientConnectionError(err)) {
            console.warn(
              `[DB] Transient connection error during schema init (attempt ${attempt}/${maxAttempts}), resetting pool and retrying...`,
            );
            resetPool();
            await sleep(400 * attempt);
            continue;
          }
          throw err;
        }
      }
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}

export function getPoolDiagnostics(): {
  configured: boolean;
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  hostHint: string;
  sslEnabled: boolean;
} {
  const connStr = process.env.DATABASE_URL?.trim() || '';
  let hostHint = '';
  if (connStr) {
    try {
      const parsed = new URL(connStr);
      hostHint = parsed.hostname;
    } catch {
      hostHint = 'configured';
    }
  }
  return {
    configured: Boolean(connStr),
    totalCount: poolInstance?.totalCount ?? 0,
    idleCount: poolInstance?.idleCount ?? 0,
    waitingCount: poolInstance?.waitingCount ?? 0,
    hostHint,
    sslEnabled: Boolean(connStr),
  };
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  await ensureSchema();
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const pool = getPool();
      return await pool.query<T>(text, params);
    } catch (err) {
      if (attempt < maxAttempts && isTransientConnectionError(err)) {
        console.warn(
          `[DB] Transient connection error during query (attempt ${attempt}/${maxAttempts}), resetting pool and retrying...`,
        );
        resetPool();
        await sleep(300 * attempt);
        continue;
      }
      throw err;
    }
  }
  throw new Error('Database query failed after maximum retry attempts.');
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  await ensureSchema();
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let client: PoolClient | null = null;
    let releaseWithError = false;
    try {
      const pool = getPool();
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      if (client) {
        if (isTransientConnectionError(err)) {
          releaseWithError = true;
        } else {
          await client.query('ROLLBACK').catch(() => {});
        }
      }
      if (attempt < maxAttempts && isTransientConnectionError(err)) {
        console.warn(
          `[DB] Transient connection error during transaction (attempt ${attempt}/${maxAttempts}), resetting pool and retrying...`,
        );
        if (client) {
          client.release(true);
          client = null;
        }
        resetPool();
        await sleep(350 * attempt);
        continue;
      }
      throw err;
    } finally {
      if (client) {
        client.release(releaseWithError);
      }
    }
  }
  throw new Error('Database transaction failed after maximum retry attempts.');
}
