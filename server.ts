import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';
import type { PoolClient } from 'pg';
import {
  ALL_PERIOD_IDS,
  AVAILABLE_TRAINING_YEARS,
  getDefaultTrainingAvailability,
  getOfficialPeriodDates,
  getSlotKey,
  PERIOD_BY_ID,
  SPECIALTY_BY_ID,
  YEAR1_SPECIALTIES,
  YEAR2_SPECIALTIES,
} from './src/data/specialties.ts';
import { registerAdminDbRoutes } from './src/server/adminDbRoutes.ts';
import {
  generateSecureId,
  hashPassword,
  signSessionToken,
  timingSafeEqualString,
  verifyPassword,
  verifySessionToken,
  type SessionTokenPayload,
} from './src/server/auth.ts';
import {
  DatabaseNotConfiguredError,
  dbQuery,
  ensureSchema,
  isDatabaseConfigured,
  isTransientConnectionError,
  withTransaction,
} from './src/server/db.ts';
import { isEmailDeliveryConfigured } from './src/server/mailer.ts';
import {
  buildAuthUserFromRow,
  createPermissionGuard,
  registerUserAccountRoutes,
  type DbUserRow,
} from './src/server/userAccountsRoutes.ts';
import {
  FULL_ADMIN_PERMISSIONS,
  VALIDATION_LIMITS,
  type ApplicationStatus,
  type DocumentCategory,
  type DocumentReviewState,
  type InternshipApplication,
  type PortalSettings,
  type RequestedTrainingEntry,
  type TrainingAvailabilityConfig,
} from './src/types/portal.ts';

interface AuthedRequest extends Request {
  user?: SessionTokenPayload;
}

const DEFAULT_PORTAL_SETTINGS: PortalSettings = {
  isOpen: true,
  closeAt: '',
  closedMessageAr:
    'تم إغلاق باب التقديم للتدريب الإلزامي بمستشفيات جامعة المنصورة حالياً. يرجى المتابعة عند فتح الدورة القادمة.',
  closedMessageEn:
    'Applications for mandatory internship training at Mansoura University Hospitals are currently closed. Please check back for the next cycle.',
  coverPhotoUrl: '',
  availableTraining: getDefaultTrainingAvailability(),
  updatedBy: 'system',
};

const VALID_PERIOD_ID_SET = new Set<string>(ALL_PERIOD_IDS);
const VALID_YEAR_SET = new Set<number>(AVAILABLE_TRAINING_YEARS);
const YEAR1_SPECIALTY_ID_SET = new Set<string>(YEAR1_SPECIALTIES.map((s) => s.id));
const YEAR2_SPECIALTY_ID_SET = new Set<string>(YEAR2_SPECIALTIES.map((s) => s.id));

function sanitizeAvailableTraining(raw: unknown): TrainingAvailabilityConfig {
  if (!raw || typeof raw !== 'object') {
    return getDefaultTrainingAvailability();
  }
  const obj = raw as Record<string, unknown>;
  const configured = Boolean(obj.configured);
  const rawYears = Array.isArray(obj.enabledYears) ? obj.enabledYears : [];
  const enabledYears = Array.from(
    new Set(
      rawYears
        .map((y) => parseInt(String(y), 10))
        .filter((y) => VALID_YEAR_SET.has(y)),
    ),
  ).sort((a, b) => a - b);

  const rawByYear =
    obj.enabledPeriodsByYear && typeof obj.enabledPeriodsByYear === 'object'
      ? (obj.enabledPeriodsByYear as Record<string, unknown>)
      : {};
  const enabledPeriodsByYear: Record<string, string[]> = {};
  for (const yr of AVAILABLE_TRAINING_YEARS) {
    const list = rawByYear[String(yr)];
    if (Array.isArray(list)) {
      enabledPeriodsByYear[String(yr)] = Array.from(
        new Set(list.map(String).filter((pid) => VALID_PERIOD_ID_SET.has(pid))),
      );
    } else if (!configured) {
      enabledPeriodsByYear[String(yr)] = [...ALL_PERIOD_IDS];
    } else {
      enabledPeriodsByYear[String(yr)] = [];
    }
  }

  return {
    configured,
    enabledYears: configured ? enabledYears : [...AVAILABLE_TRAINING_YEARS],
    enabledPeriodsByYear,
  };
}

const VALID_STATUSES = new Set<ApplicationStatus>([
  'under_review',
  'accepted',
  'rejected',
  'incomplete_documents',
  'applicant_revision_required',
]);

const VALID_DOC_CATEGORIES = new Set<DocumentCategory>([
  'graduationCertificate',
  'personalPhoto',
  'nationalIdFront',
  'nationalIdBack',
  'previousInternshipStatement',
  'noteAttachment',
]);

const SAFE_IMAGE_DATA_URL_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
  'data:image/gif;base64,',
  'data:image/avif;base64,',
  'data:image/bmp;base64,',
];

const SAFE_DATA_URL_PREFIXES = [
  ...SAFE_IMAGE_DATA_URL_PREFIXES,
  'data:application/pdf;base64,',
];

function isSafeImageDataUrl(url: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  return SAFE_IMAGE_DATA_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function isSafeDataUrl(url: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  return SAFE_DATA_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

const storageBucket = process.env.NEON_STORAGE_BUCKET || 'assets';
let storageClient: S3Client | null = null;
function getStorageClient(): S3Client {
  if (!process.env.AWS_ENDPOINT_URL_S3 || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    throw new Error('NEON_OBJECT_STORAGE_NOT_CONFIGURED');
  }
  if (!storageClient) storageClient = new S3Client({
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    region: process.env.AWS_REGION || 'eu-central-1',
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
  });
  return storageClient;
}
async function storeDocumentDataUrl(dataUrl: string, appId: string, docId: string, mimeType: string): Promise<string> {
  const comma = dataUrl.indexOf(',');
  if (comma < 0 || !isSafeDataUrl(dataUrl)) throw new Error('INVALID_DOCUMENT_DATA');
  const header = dataUrl.slice(0, comma).toLowerCase();
  const bytes = Buffer.from(dataUrl.slice(comma + 1), 'base64');
  const isPdf = mimeType === 'application/pdf';
  if ((isPdf && !header.startsWith('data:application/pdf;')) || (!isPdf && !header.startsWith('data:image/'))) throw new Error('FILE_MIME_MISMATCH');
  const maxBytes = isPdf ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
  if (!bytes.length || bytes.length > maxBytes) throw new Error(isPdf ? 'PDF_FILE_TOO_LARGE' : 'IMAGE_FILE_TOO_LARGE');
  const key = `applications/${appId}/${docId}`;
  await getStorageClient().send(new PutObjectCommand({ Bucket: storageBucket, Key: key, Body: bytes, ContentType: mimeType }));
  return key;
}
async function getDocumentAccessUrl(key: string): Promise<string> {
  return getSignedUrl(getStorageClient(), new GetObjectCommand({ Bucket: storageBucket, Key: key }), { expiresIn: 900 });
}
async function deleteStoredDocument(key: string): Promise<void> {
  if (!key) return;
  await getStorageClient().send(new DeleteObjectCommand({ Bucket: storageBucket, Key: key }));
}

function mapApplicationRow(row: Record<string, unknown>): InternshipApplication {
  return {
    id: String(row.id),
    applicantUid: String(row.applicant_uid),
    applicantEmail: String(row.applicant_email),
    referenceCode: String(row.reference_code),
    status: row.status as ApplicationStatus,
    fullName: String(row.full_name),
    idType: row.id_type as InternshipApplication['idType'],
    nationalIdOrPassport: String(row.national_id_or_passport),
    residenceAddress: String(row.residence_address),
    hasLocation: Boolean(row.has_location),
    locationLat: Number(row.location_lat ?? 0),
    locationLng: Number(row.location_lng ?? 0),
    mobilePhone: String(row.mobile_phone),
    universityLocation:
      row.university_location as InternshipApplication['universityLocation'],
    universityType:
      row.university_type as InternshipApplication['universityType'],
    universityName: String(row.university_name),
    graduationYear: String(row.graduation_year),
    grade: row.grade as InternshipApplication['grade'],
    cumulativeTotal: String(row.cumulative_total),
    internshipSystem:
      row.internship_system as InternshipApplication['internshipSystem'],
    trainingYear: row.training_year as InternshipApplication['trainingYear'],
    cumulativePercentage: String(row.cumulative_percentage),
    declarationAccepted: Boolean(row.declaration_accepted),
    notes: String(row.notes ?? ''),
    photoPreviewUrl: String(row.photo_preview_url ?? ''),
    previousMajorSpecialties: Array.isArray(row.previous_major_specialties)
      ? row.previous_major_specialties
      : [],
    previousOtherSpecialties: Array.isArray(row.previous_other_specialties)
      ? row.previous_other_specialties
      : [],
    requestedSpecialties: Array.isArray(row.requested_specialties)
      ? row.requested_specialties
      : [],
    totalRequestedMonths: Number(row.total_requested_months ?? 0),
    documentReview: (row.document_review as DocumentReviewState) || {
      graduationCertificate: false,
      personalPhoto: false,
      nationalIdFront: false,
      nationalIdBack: false,
      previousInternshipStatement: false,
      noteAttachments: false,
    },
    allDocumentsVerified: Boolean(row.all_documents_verified),
    uploadedDocCount:
      row.uploaded_doc_count !== undefined && row.uploaded_doc_count !== null
        ? Number(row.uploaded_doc_count)
        : undefined,
    uploadedDocCategories: Array.isArray(row.uploaded_doc_categories)
      ? (row.uploaded_doc_categories.filter(Boolean) as InternshipApplication['uploadedDocCategories'])
      : undefined,
    adminNotes: String(row.admin_notes ?? ''),
    reviewedBy: String(row.reviewed_by ?? ''),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : undefined,
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : undefined,
  };
}

function handleRouteError(res: Response, err: unknown, label: string) {
  if (err instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({
      error: 'DATABASE_NOT_CONFIGURED',
      message: 'DATABASE_URL secret is not configured.',
    });
  }
  console.error(`[API Error] ${label}:`, err instanceof Error ? err.message : err);
  if (isTransientConnectionError(err)) {
    return res.status(503).json({
      error: 'DATABASE_TEMPORARILY_UNAVAILABLE',
      message: 'Database connection timed out while waking up. Please try again in a moment.',
    });
  }
  return res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: 'Unable to process request right now.',
  });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sign-in required.' });
    return;
  }
  req.user = payload;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Administrator access required.' });
      return;
    }
    next();
  });
}

async function recalculateAndSyncOccupied(
  client: PoolClient,
  updatedBy: string,
): Promise<void> {
  const acceptedRows = await client.query<{
    requested_specialties: RequestedTrainingEntry[];
  }>(`SELECT requested_specialties FROM applications WHERE status = 'accepted'`);

  const occupiedByYear: Record<number, Record<string, number>> = {};
  for (const row of acceptedRows.rows) {
    const reqs = Array.isArray(row.requested_specialties)
      ? row.requested_specialties
      : [];
    for (const r of reqs) {
      if (!r.periodId || r.periodId === 'custom') continue;
      const yr = Number(r.year) || new Date().getFullYear();
      if (!occupiedByYear[yr]) occupiedByYear[yr] = {};
      const key = getSlotKey(r.specialtyId, r.periodId);
      occupiedByYear[yr][key] = (occupiedByYear[yr][key] || 0) + 1;
    }
  }

  const existingYearsRes = await client.query<{ year: number }>(
    `SELECT year FROM capacity_configs`,
  );
  const yearsSet = new Set<number>([
    2026,
    2027,
    ...existingYearsRes.rows.map((r) => r.year),
    ...Object.keys(occupiedByYear).map(Number),
  ]);

  for (const yr of yearsSet) {
    const occ = occupiedByYear[yr] || {};
    await client.query(
      `INSERT INTO capacity_configs (year, slots, occupied, updated_by, updated_at)
       VALUES ($1, '{}'::jsonb, $2::jsonb, $3, NOW())
       ON CONFLICT (year) DO UPDATE
       SET occupied = EXCLUDED.occupied, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [yr, JSON.stringify(occ), updatedBy.slice(0, 128)],
    );
  }
}

async function createApp(options: { serveFrontend?: boolean } = {}) {
  const serveFrontend = options.serveFrontend ?? true;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '45mb' }));

  // Health & DB Status
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      databaseConfigured: isDatabaseConfigured(),
    });
  });

  // Auth Status (checks if DB & admin are configured without leaking secrets)
  app.get('/api/auth/status', async (_req, res) => {
    const dbConfigured = isDatabaseConfigured();
    const hasEnvAdminPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const emailDeliveryConfigured = isEmailDeliveryConfigured();
    if (!dbConfigured) {
      return res.json({
        databaseConfigured: false,
        adminConfigured: hasEnvAdminPasscode,
        hasEnvAdminPasscode,
        emailDeliveryConfigured,
      });
    }
    try {
      const cfg = await dbQuery<{ id: string }>(
        `SELECT id FROM admin_config WHERE id = 'primary'`,
      );
      const adminUsers = await dbQuery<{ id: string }>(
        `SELECT id FROM users WHERE role = 'admin' LIMIT 1`,
      );
      return res.json({
        databaseConfigured: true,
        adminConfigured:
          hasEnvAdminPasscode || cfg.rows.length > 0 || adminUsers.rows.length > 0,
        hasEnvAdminPasscode,
        emailDeliveryConfigured,
      });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/auth/status');
    }
  });

  // One-Time First-Run Admin Claim (locks permanently once claimed or when ADMIN_PASSCODE is set)
  app.post('/api/auth/admin/claim', async (req, res) => {
    try {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim() || '';
      if (envPasscode) {
        return res.status(409).json({
          error: 'ADMIN_ALREADY_CONFIGURED',
          message: 'Administrator access is already configured via server secrets.',
        });
      }

      const email = String(req.body?.email || '').trim().toLowerCase();
      const fullName = String(req.body?.fullName || '').trim();
      const password = String(req.body?.password || '');

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Valid email is required.' });
      }
      if (fullName.length < 2 || fullName.length > 120) {
        return res.status(400).json({ error: 'INVALID_NAME', message: 'Valid name is required.' });
      }
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'Password must be at least 8 characters.',
        });
      }

      const passwordHash = hashPassword(password);
      const userId = generateSecureId('adm');

      const result = await withTransaction(async (client) => {
        const insertCfg = await client.query(
          `INSERT INTO admin_config (id, admin_email, passcode_hash, claimed_at)
           VALUES ('primary', $1, $2, NOW())
           ON CONFLICT (id) DO NOTHING
           RETURNING id`,
          [email, passwordHash],
        );
        if (insertCfg.rows.length === 0) {
          return null;
        }

        const userRow = await client.query<DbUserRow>(
          `INSERT INTO users (id, email, username, full_name, password_hash, role, job_title, email_verified, permissions, is_super_admin)
           VALUES ($1, $2, $2, $3, $4, 'admin', 'مدير النظام', TRUE, $5::jsonb, TRUE)
           ON CONFLICT (email) DO UPDATE
           SET username = EXCLUDED.username,
               full_name = EXCLUDED.full_name,
               password_hash = EXCLUDED.password_hash,
               role = 'admin',
               job_title = COALESCE(NULLIF(users.job_title, ''), 'مدير النظام'),
               email_verified = TRUE,
               permissions = $5::jsonb,
               is_super_admin = TRUE,
               updated_at = NOW()
           RETURNING *`,
          [userId, email, fullName, passwordHash, JSON.stringify(FULL_ADMIN_PERMISSIONS)],
        );
        return userRow.rows[0];
      });

      if (!result) {
        return res.status(409).json({
          error: 'ADMIN_ALREADY_CONFIGURED',
          message: 'Administrator account has already been set up.',
        });
      }

      const authUser = buildAuthUserFromRow(result);
      const token = signSessionToken({
        uid: authUser.uid,
        email: authUser.email,
        username: authUser.username,
        fullName: authUser.fullName,
        role: 'admin',
        isSuperAdmin: true,
        permissions: authUser.permissions,
      });

      return res.status(201).json({
        token,
        user: authUser,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/admin/claim');
    }
  });

  // Applicant Registration (Requires Quadruple Name, National ID/Passport in English, Email+Confirm, Password+Confirm, University -> active immediately)
  app.post('/api/auth/register', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const confirmEmail = String(req.body?.confirmEmail || '').trim().toLowerCase();
      const fullName = String(req.body?.fullName || '').trim().replace(/\s+/g, ' ');
      const idType = req.body?.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(req.body?.nationalIdOrPassport || '').trim();
      const universityName = String(req.body?.universityName || '').trim();
      const password = String(req.body?.password || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Valid email is required.' });
      }
      if (!confirmEmail || confirmEmail !== email) {
        return res.status(400).json({
          error: 'EMAIL_MISMATCH',
          message: 'Email and confirm email do not match.',
        });
      }
      const nameParts = fullName.split(' ').filter((p) => p.length >= 2);
      if (fullName.length < 6 || fullName.length > 150 || nameParts.length < 4) {
        return res.status(400).json({
          error: 'INVALID_QUADRUPLE_NAME',
          message: 'Please enter your full quadruple name (4 names).',
        });
      }
      if (
        idType === 'national_id' &&
        !VALIDATION_LIMITS.NATIONAL_ID_REGEX.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({
          error: 'INVALID_NATIONAL_ID',
          message: 'National ID must be exactly 14 English digits (0-9).',
        });
      }
      if (
        idType === 'passport' &&
        !/^[A-Za-z0-9\-/]{5,30}$/.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({
          error: 'INVALID_PASSPORT',
          message: 'Passport number must use English letters and digits only (5-30 chars).',
        });
      }
      if (universityName.length < 2 || universityName.length > 150) {
        return res.status(400).json({
          error: 'INVALID_UNIVERSITY',
          message: 'University name is required.',
        });
      }
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'Password must be at least 8 characters.',
        });
      }
      if (confirmPassword !== password) {
        return res.status(400).json({
          error: 'PASSWORD_MISMATCH',
          message: 'Passwords do not match.',
        });
      }

      const existing = await dbQuery<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`,
        [email],
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({
          error: 'EMAIL_EXISTS',
          message: 'An account with this email already exists.',
        });
      }

      const existingIdInUsers = await dbQuery<{ id: string }>(
        `SELECT id FROM users
         WHERE TRIM(national_id_or_passport) <> ''
           AND LOWER(TRIM(national_id_or_passport)) = LOWER($1)
         LIMIT 1`,
        [nationalIdOrPassport],
      );
      if (existingIdInUsers.rows.length > 0) {
        return res.status(409).json({
          error: 'NATIONAL_ID_EXISTS',
          message: 'This National ID / Passport is already registered.',
        });
      }

      const passwordHash = hashPassword(password);
      const uid = generateSecureId('usr');

      const inserted = await dbQuery<DbUserRow>(
        `INSERT INTO users (
          id, email, username, full_name, password_hash, role,
          id_type, national_id_or_passport, university_name, email_verified
         )
         VALUES ($1, $2, $2, $3, $4, 'applicant', $5, $6, $7, TRUE)
         RETURNING *`,
        [uid, email, fullName, passwordHash, idType, nationalIdOrPassport, universityName],
      );

      const authUser = buildAuthUserFromRow(inserted.rows[0]);
      const token = signSessionToken({
        uid: authUser.uid,
        email: authUser.email,
        username: authUser.username,
        fullName: authUser.fullName,
        role: authUser.role,
        isSuperAdmin: authUser.isSuperAdmin,
        permissions: authUser.permissions,
      });

      return res.status(201).json({
        token,
        user: authUser,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/register');
    }
  });

  // Real-time registration availability check (rate-limited per IP, returns booleans only)
  const availabilityRateMap = new Map<string, number[]>();
  app.post('/api/auth/check-availability', async (req, res) => {
    try {
      const clientIp = String(
        req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      )
        .split(',')[0]
        .trim();
      const now = Date.now();
      const windowMs = 60_000;
      const recent = (availabilityRateMap.get(clientIp) || []).filter(
        (ts) => now - ts < windowMs,
      );
      if (recent.length >= 60) {
        return res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Too many availability checks. Please wait a moment.',
        });
      }
      recent.push(now);
      availabilityRateMap.set(clientIp, recent);
      if (availabilityRateMap.size > 2000) {
        for (const [k, v] of availabilityRateMap.entries()) {
          if (v.every((ts) => now - ts >= windowMs)) {
            availabilityRateMap.delete(k);
          }
        }
      }

      const rawEmail =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawId =
        typeof req.body?.nationalIdOrPassport === 'string'
          ? req.body.nationalIdOrPassport.trim()
          : '';

      let emailExists = false;
      let nationalIdExists = false;

      if (rawEmail && rawEmail.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        const emailCheck = await dbQuery<{ id: string }>(
          `SELECT id FROM users
           WHERE LOWER(email) = $1 OR LOWER(username) = $1
           LIMIT 1`,
          [rawEmail],
        );
        emailExists = emailCheck.rows.length > 0;
      }

      if (rawId && rawId.length >= 5 && rawId.length <= 30) {
        const userIdCheck = await dbQuery<{ id: string }>(
          `SELECT id FROM users
           WHERE TRIM(national_id_or_passport) <> ''
             AND LOWER(TRIM(national_id_or_passport)) = LOWER($1)
           LIMIT 1`,
          [rawId],
        );
        nationalIdExists = userIdCheck.rows.length > 0;
      }

      return res.json({ emailExists, nationalIdExists });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/check-availability');
    }
  });

  // Login (Applicant by Email, Admin by Username or Email; ADMIN_PASSCODE secret overrides fallback hash)
  app.post('/api/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.identifier || req.body?.email || '')
        .trim()
        .toLowerCase();
      const password = String(req.body?.password || '');
      const asAdmin = Boolean(req.body?.asAdmin);

      if (!identifier || !password) {
        return res.status(400).json({
          error: 'MISSING_CREDENTIALS',
          message: 'Username/Email and password are required.',
        });
      }

      const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim() || '';

      // If ADMIN_PASSCODE is configured in Secrets and matches, authenticate as Super Admin
      if (asAdmin && envAdminPasscode && timingSafeEqualString(password, envAdminPasscode)) {
        const uid = generateSecureId('adm');
        const emailVal = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier) ? identifier : null;
        const foundExisting = await dbQuery<DbUserRow>(
          `SELECT * FROM users WHERE LOWER(username) = $1 OR ($2::text IS NOT NULL AND LOWER(email) = $2) LIMIT 1`,
          [identifier, emailVal],
        );
        let adminRow: DbUserRow;
        if (foundExisting.rows.length > 0) {
          const upd = await dbQuery<DbUserRow>(
            `UPDATE users
             SET role = 'admin',
                 is_super_admin = TRUE,
                 permissions = $1::jsonb,
                 email_verified = TRUE,
                 updated_at = NOW()
             WHERE id = $2
             RETURNING *`,
            [JSON.stringify(FULL_ADMIN_PERMISSIONS), foundExisting.rows[0].id],
          );
          adminRow = upd.rows[0];
        } else {
          const ins = await dbQuery<DbUserRow>(
            `INSERT INTO users (id, email, username, full_name, password_hash, role, job_title, email_verified, permissions, is_super_admin)
             VALUES ($1, $2, $3, $4, $5, 'admin', 'مدير النظام', TRUE, $6::jsonb, TRUE)
             RETURNING *`,
            [
              uid,
              emailVal,
              identifier,
              identifier.split('@')[0],
              hashPassword(envAdminPasscode),
              JSON.stringify(FULL_ADMIN_PERMISSIONS),
            ],
          );
          adminRow = ins.rows[0];
        }
        const authUser = buildAuthUserFromRow(adminRow);
        const token = signSessionToken({
          uid: authUser.uid,
          email: authUser.email,
          username: authUser.username,
          fullName: authUser.fullName,
          role: 'admin',
          isSuperAdmin: true,
          permissions: authUser.permissions,
        });
        return res.json({ token, user: authUser });
      }

      const found = await dbQuery<DbUserRow>(
        `SELECT * FROM users
         WHERE LOWER(username) = $1 OR LOWER(email) = $1
         LIMIT 1`,
        [identifier],
      );

      if (found.rows.length === 0) {
        return res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Invalid username/email or password.',
        });
      }

      const record = found.rows[0];
      if (!verifyPassword(password, record.password_hash)) {
        return res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Invalid username/email or password.',
        });
      }

      if (asAdmin && record.role !== 'admin') {
        return res.status(403).json({
          error: 'NOT_ADMIN',
          message: 'This account does not have administrator privileges.',
        });
      }

      const authUser = buildAuthUserFromRow(record);
      const token = signSessionToken({
        uid: authUser.uid,
        email: authUser.email,
        username: authUser.username,
        fullName: authUser.fullName,
        role: authUser.role,
        isSuperAdmin: authUser.isSuperAdmin,
        permissions: authUser.permissions,
      });

      return res.json({
        token,
        user: authUser,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/login');
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const found = await dbQuery<DbUserRow>(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [
        req.user!.uid,
      ]);
      if (found.rows.length === 0) {
        return res.status(401).json({ error: 'UNAUTHORIZED' });
      }
      return res.json({ user: buildAuthUserFromRow(found.rows[0]) });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/auth/me');
    }
  });

  // Mount OTP verification, Password Reset, Change Password, and Admin User Accounts Management routes
  registerUserAccountRoutes(app, {
    requireAuth,
    handleRouteError,
    mapApplicationRow,
  });

  // Granular Admin RBAC Guards
  const requireSettingsPerm = createPermissionGuard(requireAuth, [
    'manageWindowSettings',
    'manageAvailability',
  ]);
  const requireCapacityPerm = createPermissionGuard(requireAuth, 'manageCapacity');
  const requireTraineesOrKpisPerm = createPermissionGuard(requireAuth, [
    'manageTrainees',
    'viewKpis',
  ]);
  const requireTraineesPerm = createPermissionGuard(requireAuth, 'manageTrainees');
  const requireDbPerm = createPermissionGuard(requireAuth, 'manageDatabase');
  const requireDemoPerm = createPermissionGuard(requireAuth, 'manageDemoData');
  const requireDbOrDemoPerm = createPermissionGuard(requireAuth, [
    'manageDatabase',
    'manageDemoData',
  ]);

  // Portal Settings
  app.get('/api/settings', async (_req, res) => {
    if (!isDatabaseConfigured()) {
      return res.json(DEFAULT_PORTAL_SETTINGS);
    }
    try {
      const result = await dbQuery<{
        is_open: boolean;
        close_at: string;
        closed_message_ar: string;
        closed_message_en: string;
        cover_photo_url: string;
        available_training: unknown;
        updated_by: string;
        updated_at: string;
      }>(
        `SELECT is_open, close_at, closed_message_ar, closed_message_en, cover_photo_url, available_training, updated_by, updated_at FROM portal_settings WHERE id = 'portal'`,
      );
      if (result.rows.length === 0) {
        return res.json(DEFAULT_PORTAL_SETTINGS);
      }
      const r = result.rows[0];
      return res.json({
        isOpen: r.is_open,
        closeAt: r.close_at,
        closedMessageAr: r.closed_message_ar,
        closedMessageEn: r.closed_message_en,
        coverPhotoUrl: r.cover_photo_url || '',
        availableTraining: sanitizeAvailableTraining(r.available_training),
        updatedBy: r.updated_by,
        updatedAt: new Date(r.updated_at).toISOString(),
      });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/settings');
    }
  });

  app.put('/api/settings', requireSettingsPerm, async (req: AuthedRequest, res) => {
    try {
      const isOpen = Boolean(req.body?.isOpen);
      const closeAt = String(req.body?.closeAt || '').slice(0, 40);
      const closedMessageAr = String(req.body?.closedMessageAr || '').slice(0, 500);
      const closedMessageEn = String(req.body?.closedMessageEn || '').slice(0, 500);
      const coverPhotoUrl = String(req.body?.coverPhotoUrl || '').trim();
      if (coverPhotoUrl.length > 1_200_000 || !isSafeImageDataUrl(coverPhotoUrl)) {
        return res.status(400).json({
          error: 'INVALID_COVER_PHOTO',
          message: 'Cover photo must be a valid raster image under 900 KB.',
        });
      }
      const availableTraining = sanitizeAvailableTraining(
        req.body?.availableTraining,
      );
      const updatedBy = (req.user?.email || req.user?.uid || 'admin').slice(0, 128);

      await dbQuery(
        `INSERT INTO portal_settings (id, is_open, close_at, closed_message_ar, closed_message_en, cover_photo_url, available_training, updated_by, updated_at)
         VALUES ('portal', $1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
         ON CONFLICT (id) DO UPDATE
         SET is_open = EXCLUDED.is_open,
             close_at = EXCLUDED.close_at,
             closed_message_ar = EXCLUDED.closed_message_ar,
             closed_message_en = EXCLUDED.closed_message_en,
             cover_photo_url = EXCLUDED.cover_photo_url,
             available_training = EXCLUDED.available_training,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
        [
          isOpen,
          closeAt,
          closedMessageAr,
          closedMessageEn,
          coverPhotoUrl,
          JSON.stringify(availableTraining),
          updatedBy,
        ],
      );

      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'PUT /api/settings');
    }
  });

  // Training Capacities per Year
  app.get('/api/capacities/:year', async (req, res) => {
    const year = parseInt(String(req.params.year), 10);
    if (Number.isNaN(year) || year < 2024 || year > 2035) {
      return res.status(400).json({ error: 'INVALID_YEAR' });
    }
    if (!isDatabaseConfigured()) {
      return res.json({ year, slots: {}, occupied: {}, updatedBy: 'system' });
    }
    try {
      const result = await dbQuery<{
        year: number;
        slots: Record<string, number>;
        occupied: Record<string, number>;
        updated_by: string;
        updated_at: string;
      }>(`SELECT year, slots, occupied, updated_by, updated_at FROM capacity_configs WHERE year = $1`, [
        year,
      ]);
      if (result.rows.length === 0) {
        return res.json({ year, slots: {}, occupied: {}, updatedBy: 'system' });
      }
      const r = result.rows[0];
      return res.json({
        year: r.year,
        slots: r.slots || {},
        occupied: r.occupied || {},
        updatedBy: r.updated_by,
        updatedAt: new Date(r.updated_at).toISOString(),
      });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/capacities/:year');
    }
  });

  app.put('/api/capacities/:year', requireCapacityPerm, async (req: AuthedRequest, res) => {
    const year = parseInt(String(req.params.year), 10);
    if (Number.isNaN(year) || year < 2024 || year > 2035) {
      return res.status(400).json({ error: 'INVALID_YEAR' });
    }
    try {
      const rawSlots = req.body?.slots && typeof req.body.slots === 'object' ? req.body.slots : {};
      const cleanSlots: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawSlots).slice(0, 200)) {
        if (/^[a-z0-9_]+$/.test(k)) {
          const num = parseInt(String(v), 10);
          if (!Number.isNaN(num) && num >= 0 && num <= 500) {
            cleanSlots[k] = num;
          }
        }
      }

      const updatedBy = (req.user?.email || req.user?.uid || 'admin').slice(0, 128);

      await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO capacity_configs (year, slots, occupied, updated_by, updated_at)
           VALUES ($1, $2::jsonb, '{}'::jsonb, $3, NOW())
           ON CONFLICT (year) DO UPDATE
           SET slots = EXCLUDED.slots, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [year, JSON.stringify(cleanSlots), updatedBy],
        );
        await recalculateAndSyncOccupied(client, updatedBy);
      });

      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'PUT /api/capacities/:year');
    }
  });

  // Submit New Application
  app.post('/api/applications', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = req.user!;
      const body = req.body?.application;
      const files = Array.isArray(req.body?.files) ? req.body.files : [];

      if (!body || typeof body !== 'object') {
        return res.status(400).json({ error: 'INVALID_PAYLOAD' });
      }

      // Load portal settings to enforce open window & configured available training years/periods
      const sRes = await dbQuery<{
        is_open: boolean;
        close_at: string;
        available_training: unknown;
      }>(`SELECT is_open, close_at, available_training FROM portal_settings WHERE id = 'portal'`);
      const activeAvailability =
        sRes.rows.length > 0
          ? sanitizeAvailableTraining(sRes.rows[0].available_training)
          : getDefaultTrainingAvailability();

      if (user.role !== 'admin' && sRes.rows.length > 0) {
        const st = sRes.rows[0];
        const closedByTime =
          st.close_at &&
          !Number.isNaN(new Date(st.close_at).getTime()) &&
          Date.now() >= new Date(st.close_at).getTime();
        if (!st.is_open || closedByTime) {
          return res.status(403).json({
            error: 'PORTAL_CLOSED',
            message: 'Applications are currently closed.',
          });
        }
      }

      // Single Application Limit: applicants may submit only ONE application unless their previous one was rejected
      if (user.role !== 'admin') {
        const existingApp = await dbQuery<{
          id: string;
          reference_code: string;
          status: string;
        }>(
          `SELECT id, reference_code, status
           FROM applications
           WHERE applicant_uid = $1
             AND status <> 'rejected'
           ORDER BY created_at DESC
           LIMIT 1`,
          [user.uid],
        );
        if (existingApp.rows.length > 0) {
          return res.status(409).json({
            error: 'APPLICATION_ALREADY_EXISTS',
            existingReferenceCode: existingApp.rows[0].reference_code,
            existingStatus: existingApp.rows[0].status,
            message:
              'You have already submitted an application. A new application is only permitted if your previous application was rejected.',
          });
        }
      }

      // Strict Server-Side Validation
      const fullName = String(body.fullName || '').trim();
      const idType = body.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(body.nationalIdOrPassport || '').trim();
      const residenceAddress = String(body.residenceAddress || '').trim();
      const mobilePhone = String(body.mobilePhone || '').trim();
      const universityName = String(body.universityName || '').trim();
      const graduationYear = String(body.graduationYear || '').trim();
      const cumulativeTotal = String(body.cumulativeTotal || '').trim();
      const cumulativePercentage = String(body.cumulativePercentage || '').trim();
      const internshipSystem = body.internshipSystem === '6+1' ? '6+1' : '5+2';
      let trainingYear: 'none' | 'year1' | 'year2' = 'none';
      if (internshipSystem === '5+2') {
        if (body.trainingYear !== 'year1' && body.trainingYear !== 'year2') {
          return res.status(400).json({
            error: 'INVALID_TRAINING_YEAR',
            message: 'For the (5+2) system, you must choose either Year 1 or Year 2.',
          });
        }
        trainingYear = body.trainingYear;
      }

      if (fullName.length < 3 || fullName.length > VALIDATION_LIMITS.FULL_NAME_MAX) {
        return res.status(400).json({ error: 'INVALID_FULL_NAME' });
      }
      if (
        idType === 'national_id' &&
        !VALIDATION_LIMITS.NATIONAL_ID_REGEX.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({
          error: 'INVALID_NATIONAL_ID',
          message: 'National ID must be 14 English digits only (0-9).',
        });
      }
      if (
        idType === 'passport' &&
        !/^[A-Za-z0-9-]{5,30}$/.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({
          error: 'INVALID_PASSPORT',
          message: 'Passport number must use English letters and digits only (A-Z, 0-9).',
        });
      }
      if (!VALIDATION_LIMITS.PHONE_REGEX.test(mobilePhone)) {
        return res.status(400).json({
          error: 'INVALID_PHONE',
          message: 'Mobile phone must contain English digits only (0-9).',
        });
      }
      const gradYearNum = Number(graduationYear);
      if (
        !/^\d{4}$/.test(graduationYear) ||
        gradYearNum < 1970 ||
        gradYearNum > 2035
      ) {
        return res.status(400).json({
          error: 'INVALID_GRADUATION_YEAR',
          message: 'Graduation year must be 4 English digits only (e.g. 2025).',
        });
      }
      if (!/^(?=.*\d)[0-9./\s]{1,40}$/.test(cumulativeTotal)) {
        return res.status(400).json({
          error: 'INVALID_CUMULATIVE_TOTAL',
          message: 'Cumulative total must use English digits only (0-9).',
        });
      }
      const pctNum = Number.parseFloat(cumulativePercentage.replace('%', ''));
      if (
        !/^\d{1,3}(\.\d{1,2})?%?$/.test(cumulativePercentage) ||
        !Number.isFinite(pctNum) ||
        pctNum <= 0 ||
        pctNum > 100
      ) {
        return res.status(400).json({
          error: 'INVALID_CUMULATIVE_PERCENTAGE',
          message: 'Cumulative percentage must use English digits only (0-9).',
        });
      }
      if (body.declarationAccepted !== true) {
        return res.status(400).json({ error: 'DECLARATION_REQUIRED' });
      }

      const requestedSpecialties = Array.isArray(body.requestedSpecialties)
        ? (body.requestedSpecialties as RequestedTrainingEntry[])
        : [];
      if (requestedSpecialties.length < 1 || requestedSpecialties.length > 3) {
        return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
      }

      const previousMajorList = Array.isArray(body.previousMajorSpecialties)
        ? (body.previousMajorSpecialties as Array<{ specialtyId?: string }>)
        : [];
      const previousOtherList = Array.isArray(body.previousOtherSpecialties)
        ? (body.previousOtherSpecialties as Array<{ specialtyId?: string }>)
        : [];
      const previouslyTrainedIds = new Set<string>(
        [...previousMajorList, ...previousOtherList]
          .map((item) => String(item?.specialtyId || '').trim())
          .filter(Boolean),
      );

      // Compute canonical total duration & verify specialty IDs, uniqueness, and non-overlap with previous training
      const seenSpecialtyIds = new Set<string>();
      let computedMonths = 0;
      for (const reqItem of requestedSpecialties) {
        const spec = SPECIALTY_BY_ID[String(reqItem?.specialtyId || '')];
        if (!spec || seenSpecialtyIds.has(spec.id)) {
          return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
        }
        if (previouslyTrainedIds.has(spec.id)) {
          return res.status(400).json({
            error: 'ALREADY_TRAINED_SPECIALTY',
            message: `Cannot request specialty "${spec.nameAr}" because it is already listed under previously completed training.`,
          });
        }
        seenSpecialtyIds.add(spec.id);
        computedMonths += spec.durationMonths;
      }

      if (computedMonths < 1 || computedMonths > 6) {
        return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
      }
      const totalRequestedMonths = computedMonths;

      // Enforce strict 5+2 single-year exclusivity (Year 1 ONLY or Year 2 ONLY, never both)
      if (internshipSystem === '5+2') {
        const hasYear1 = requestedSpecialties.some((r) =>
          YEAR1_SPECIALTY_ID_SET.has(r.specialtyId),
        );
        const hasYear2 = requestedSpecialties.some((r) =>
          YEAR2_SPECIALTY_ID_SET.has(r.specialtyId),
        );
        if (
          (hasYear1 && hasYear2) ||
          (trainingYear === 'year1' && (!hasYear1 || hasYear2 || requestedSpecialties.length > 2)) ||
          (trainingYear === 'year2' && (!hasYear2 || hasYear1 || requestedSpecialties.length > 3))
        ) {
          return res.status(400).json({
            error: 'MIXED_OR_INVALID_YEAR_SPECIALTIES',
            message:
              'Under the (5+2) system, applicants may choose ONLY Year 1 specialties OR ONLY Year 2 specialties, not both.',
          });
        }
      }

      // Enforce configured available years & periods AND prevent duplicate/overlapping periods on server
      const seenPeriodSlots = new Set<string>();
      const canonicalRanges: Array<{ startDate: string; endDate: string }> = [];
      for (const reqItem of requestedSpecialties) {
        const spec = SPECIALTY_BY_ID[String(reqItem?.specialtyId || '')];
        const reqYear = Number(reqItem?.year);
        const reqPeriodId = String(reqItem?.periodId || '');
        const periodDef = PERIOD_BY_ID[reqPeriodId];
        if (
          !spec ||
          !periodDef ||
          !VALID_YEAR_SET.has(reqYear) ||
          periodDef.durationMonths !== spec.durationMonths
        ) {
          return res.status(400).json({
            error: 'INVALID_PERIOD',
            message: 'One or more selected training periods are invalid.',
          });
        }

        if (activeAvailability.configured) {
          const allowedForYear =
            activeAvailability.enabledPeriodsByYear[String(reqYear)] || [];
          if (
            !activeAvailability.enabledYears.includes(reqYear) ||
            !allowedForYear.includes(reqPeriodId)
          ) {
            return res.status(400).json({
              error: 'PERIOD_NOT_AVAILABLE',
              message:
                'One or more selected training years or periods are not currently available.',
            });
          }
        }

        const slotKey = `${reqYear}__${reqPeriodId}`;
        const { startDate, endDate } = getOfficialPeriodDates(reqPeriodId, reqYear);
        const overlapsExisting = canonicalRanges.some(
          (r) => r.startDate <= endDate && startDate <= r.endDate,
        );
        if (seenPeriodSlots.has(slotKey) || overlapsExisting) {
          return res.status(400).json({
            error: 'DUPLICATE_OR_OVERLAPPING_PERIOD',
            message:
              'Applicants cannot select the same or overlapping training period more than once.',
          });
        }
        seenPeriodSlots.add(slotKey);
        canonicalRanges.push({ startDate, endDate });
      }

      const photoPreviewUrl = String(body.photoPreviewUrl || '').slice(0, 120_000);
      if (!isSafeDataUrl(photoPreviewUrl)) {
        return res.status(400).json({ error: 'INVALID_PHOTO_URL' });
      }

      if (files.length > 10) {
        return res.status(400).json({ error: 'TOO_MANY_FILES' });
      }

      const applicationId = generateSecureId('app');
      const referenceCode = `MUH-${new Date().getFullYear()}-${generateSecureId('')
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(-6)
        .toUpperCase()}`;

      const duplicateCheckError = await withTransaction(async (client) => {
        if (user.role !== 'admin') {
          // Lock the applicant user row to serialize concurrent submit attempts
          await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [user.uid]);
          const activeByUid = await client.query<{
            id: string;
            reference_code: string;
            status: string;
          }>(
            `SELECT id, reference_code, status
             FROM applications
             WHERE applicant_uid = $1
               AND status <> 'rejected'
             LIMIT 1`,
            [user.uid],
          );
          if (activeByUid.rows.length > 0) {
            return {
              error: 'APPLICATION_ALREADY_EXISTS',
              existingReferenceCode: activeByUid.rows[0].reference_code,
              existingStatus: activeByUid.rows[0].status,
              message:
                'You have already submitted an application. A new application is only permitted if your previous application was rejected.',
            };
          }

          const activeByNationalId = await client.query<{ id: string }>(
            `SELECT id
             FROM applications
             WHERE is_demo = FALSE
               AND applicant_uid <> $1
               AND TRIM(national_id_or_passport) <> ''
               AND LOWER(TRIM(national_id_or_passport)) = LOWER($2)
               AND status <> 'rejected'
             LIMIT 1`,
            [user.uid, nationalIdOrPassport],
          );
          if (activeByNationalId.rows.length > 0) {
            return {
              error: 'NATIONAL_ID_APPLICATION_EXISTS',
              message:
                'An active application already exists for this National ID / Passport.',
            };
          }
        }

        await client.query(
          `INSERT INTO applications (
            id, applicant_uid, applicant_email, reference_code, status,
            full_name, id_type, national_id_or_passport, residence_address,
            has_location, location_lat, location_lng, mobile_phone,
            university_location, university_type, university_name,
            graduation_year, grade, cumulative_total, internship_system,
            training_year, cumulative_percentage, declaration_accepted,
            notes, photo_preview_url, previous_major_specialties,
            previous_other_specialties, requested_specialties, total_requested_months
          ) VALUES (
            $1, $2, $3, $4, 'under_review',
            $5, $6, $7, $8,
            $9, $10, $11, $12,
            $13, $14, $15,
            $16, $17, $18, $19,
            $20, $21, TRUE,
            $22, $23, $24::jsonb,
            $25::jsonb, $26::jsonb, $27
          )`,
          [
            applicationId,
            user.uid,
            user.email.slice(0, 160),
            referenceCode,
            fullName,
            idType,
            nationalIdOrPassport,
            residenceAddress.slice(0, 300),
            Boolean(body.hasLocation),
            Number(body.locationLat) || 0,
            Number(body.locationLng) || 0,
            mobilePhone,
            body.universityLocation === 'outside_egypt' ? 'outside_egypt' : 'inside_egypt',
            ['public', 'private', 'national'].includes(body.universityType)
              ? body.universityType
              : 'public',
            universityName.slice(0, 150),
            graduationYear.slice(0, 10),
            ['excellent', 'very_good', 'good', 'pass'].includes(body.grade)
              ? body.grade
              : 'good',
            cumulativeTotal.slice(0, 40),
            internshipSystem,
            trainingYear,
            cumulativePercentage.slice(0, 20),
            String(body.notes || '').slice(0, 2000),
            photoPreviewUrl,
            JSON.stringify(
              Array.isArray(body.previousMajorSpecialties)
                ? body.previousMajorSpecialties.slice(0, 8)
                : [],
            ),
            JSON.stringify(
              Array.isArray(body.previousOtherSpecialties)
                ? body.previousOtherSpecialties.slice(0, 15)
                : [],
            ),
            JSON.stringify(requestedSpecialties.slice(0, 3)),
            totalRequestedMonths,
          ],
        );

        for (let i = 0; i < files.length; i += 1) {
          const f = files[i];
          const category = f?.category as DocumentCategory;
          if (!VALID_DOC_CATEGORIES.has(category)) continue;
          const dataUrl = String(f?.dataUrl || '');
          if (!dataUrl || !isSafeDataUrl(dataUrl)) continue;
          const docId = generateSecureId(`doc_${i}`);
          const mimeType = String(f?.mimeType || 'application/octet-stream').slice(0, 100);
          const storageKey = await storeDocumentDataUrl(dataUrl, applicationId, docId, mimeType);
          await client.query(
            `INSERT INTO application_documents (
              id, application_id, applicant_uid, category, file_name,
              mime_type, file_size_bytes, data_url, storage_key, is_preview_only
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, '', $8, FALSE)`,
            [docId, applicationId, user.uid, category, String(f?.fileName || 'document').slice(0, 200), mimeType,
              Math.max(1, Math.min(Number(f?.fileSizeBytes) || 1, 5_242_880)), storageKey],
          );
        }
        return null;
      });

      if (duplicateCheckError) {
        return res.status(409).json(duplicateCheckError);
      }

      return res.status(201).json({ applicationId, referenceCode });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/applications');
    }
  });

  // Applicant Revision: ONLY allowed when owner AND status === 'applicant_revision_required'
  app.put('/api/applications/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = req.user!;
      const appId = String(req.params.id);
      const body = req.body?.application;
      const files = Array.isArray(req.body?.files) ? req.body.files : [];

      if (!body || typeof body !== 'object') {
        return res.status(400).json({ error: 'INVALID_PAYLOAD' });
      }

      const existingRes = await dbQuery<{
        id: string;
        applicant_uid: string;
        status: ApplicationStatus;
        reference_code: string;
        photo_preview_url: string;
      }>(
        `SELECT id, applicant_uid, status, reference_code, photo_preview_url FROM applications WHERE id = $1`,
        [appId],
      );
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: 'NOT_FOUND' });
      }
      const existingApp = existingRes.rows[0];
      if (existingApp.applicant_uid !== user.uid) {
        return res.status(403).json({ error: 'FORBIDDEN' });
      }
      if (existingApp.status !== 'applicant_revision_required') {
        return res.status(403).json({
          error: 'APPLICATION_LOCKED',
          message:
            'Applications cannot be edited after submission unless Administration opens them for revision.',
        });
      }

      const sRes = await dbQuery<{ available_training: unknown }>(
        `SELECT available_training FROM portal_settings WHERE id = 'portal'`,
      );
      const activeAvailability =
        sRes.rows.length > 0
          ? sanitizeAvailableTraining(sRes.rows[0].available_training)
          : getDefaultTrainingAvailability();

      const fullName = String(body.fullName || '').trim();
      const idType = body.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(body.nationalIdOrPassport || '').trim();
      const residenceAddress = String(body.residenceAddress || '').trim();
      const mobilePhone = String(body.mobilePhone || '').trim();
      const universityName = String(body.universityName || '').trim();
      const graduationYear = String(body.graduationYear || '').trim();
      const cumulativeTotal = String(body.cumulativeTotal || '').trim();
      const cumulativePercentage = String(body.cumulativePercentage || '').trim();
      const internshipSystem = body.internshipSystem === '6+1' ? '6+1' : '5+2';
      let trainingYear: 'none' | 'year1' | 'year2' = 'none';
      if (internshipSystem === '5+2') {
        if (body.trainingYear !== 'year1' && body.trainingYear !== 'year2') {
          return res.status(400).json({ error: 'INVALID_TRAINING_YEAR' });
        }
        trainingYear = body.trainingYear;
      }

      if (fullName.length < 3 || fullName.length > VALIDATION_LIMITS.FULL_NAME_MAX) {
        return res.status(400).json({ error: 'INVALID_FULL_NAME' });
      }
      if (
        idType === 'national_id' &&
        !VALIDATION_LIMITS.NATIONAL_ID_REGEX.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({ error: 'INVALID_NATIONAL_ID' });
      }
      if (
        idType === 'passport' &&
        !/^[A-Za-z0-9-]{5,30}$/.test(nationalIdOrPassport)
      ) {
        return res.status(400).json({ error: 'INVALID_PASSPORT' });
      }
      if (!VALIDATION_LIMITS.PHONE_REGEX.test(mobilePhone)) {
        return res.status(400).json({ error: 'INVALID_PHONE' });
      }
      const gradYearNum = Number(graduationYear);
      if (!/^\d{4}$/.test(graduationYear) || gradYearNum < 1970 || gradYearNum > 2035) {
        return res.status(400).json({ error: 'INVALID_GRADUATION_YEAR' });
      }
      if (!/^(?=.*\d)[0-9./\s]{1,40}$/.test(cumulativeTotal)) {
        return res.status(400).json({ error: 'INVALID_CUMULATIVE_TOTAL' });
      }
      const pctNum = Number.parseFloat(cumulativePercentage.replace('%', ''));
      if (
        !/^\d{1,3}(\.\d{1,2})?%?$/.test(cumulativePercentage) ||
        !Number.isFinite(pctNum) ||
        pctNum <= 0 ||
        pctNum > 100
      ) {
        return res.status(400).json({ error: 'INVALID_CUMULATIVE_PERCENTAGE' });
      }
      if (body.declarationAccepted !== true) {
        return res.status(400).json({ error: 'DECLARATION_REQUIRED' });
      }

      const requestedSpecialties = Array.isArray(body.requestedSpecialties)
        ? (body.requestedSpecialties as RequestedTrainingEntry[])
        : [];
      if (requestedSpecialties.length < 1 || requestedSpecialties.length > 3) {
        return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
      }

      const previousMajorList = Array.isArray(body.previousMajorSpecialties)
        ? (body.previousMajorSpecialties as Array<{ specialtyId?: string }>)
        : [];
      const previousOtherList = Array.isArray(body.previousOtherSpecialties)
        ? (body.previousOtherSpecialties as Array<{ specialtyId?: string }>)
        : [];
      const previouslyTrainedIds = new Set<string>(
        [...previousMajorList, ...previousOtherList]
          .map((item) => String(item?.specialtyId || '').trim())
          .filter(Boolean),
      );

      const seenSpecialtyIds = new Set<string>();
      let computedMonths = 0;
      for (const reqItem of requestedSpecialties) {
        const spec = SPECIALTY_BY_ID[String(reqItem?.specialtyId || '')];
        if (!spec || seenSpecialtyIds.has(spec.id)) {
          return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
        }
        if (previouslyTrainedIds.has(spec.id)) {
          return res.status(400).json({
            error: 'ALREADY_TRAINED_SPECIALTY',
            message: `Cannot request specialty "${spec.nameAr}" because it is already listed under previously completed training.`,
          });
        }
        seenSpecialtyIds.add(spec.id);
        computedMonths += spec.durationMonths;
      }
      if (computedMonths < 1 || computedMonths > 6) {
        return res.status(400).json({ error: 'INVALID_REQUESTED_SPECIALTIES' });
      }

      if (internshipSystem === '5+2') {
        const hasYear1 = requestedSpecialties.some((r) =>
          YEAR1_SPECIALTY_ID_SET.has(r.specialtyId),
        );
        const hasYear2 = requestedSpecialties.some((r) =>
          YEAR2_SPECIALTY_ID_SET.has(r.specialtyId),
        );
        if (
          (hasYear1 && hasYear2) ||
          (trainingYear === 'year1' && (!hasYear1 || hasYear2 || requestedSpecialties.length > 2)) ||
          (trainingYear === 'year2' && (!hasYear2 || hasYear1 || requestedSpecialties.length > 3))
        ) {
          return res.status(400).json({ error: 'MIXED_OR_INVALID_YEAR_SPECIALTIES' });
        }
      }

      const seenPeriodSlots = new Set<string>();
      const canonicalRanges: Array<{ startDate: string; endDate: string }> = [];
      for (const reqItem of requestedSpecialties) {
        const spec = SPECIALTY_BY_ID[String(reqItem?.specialtyId || '')];
        const reqYear = Number(reqItem?.year);
        const reqPeriodId = String(reqItem?.periodId || '');
        const periodDef = PERIOD_BY_ID[reqPeriodId];
        if (
          !spec ||
          !periodDef ||
          !VALID_YEAR_SET.has(reqYear) ||
          periodDef.durationMonths !== spec.durationMonths
        ) {
          return res.status(400).json({ error: 'INVALID_PERIOD' });
        }
        if (activeAvailability.configured) {
          const allowedForYear =
            activeAvailability.enabledPeriodsByYear[String(reqYear)] || [];
          if (
            !activeAvailability.enabledYears.includes(reqYear) ||
            !allowedForYear.includes(reqPeriodId)
          ) {
            return res.status(400).json({ error: 'PERIOD_NOT_AVAILABLE' });
          }
        }
        const slotKey = `${reqYear}__${reqPeriodId}`;
        const { startDate, endDate } = getOfficialPeriodDates(reqPeriodId, reqYear);
        const overlapsExisting = canonicalRanges.some(
          (r) => r.startDate <= endDate && startDate <= r.endDate,
        );
        if (seenPeriodSlots.has(slotKey) || overlapsExisting) {
          return res.status(400).json({ error: 'DUPLICATE_OR_OVERLAPPING_PERIOD' });
        }
        seenPeriodSlots.add(slotKey);
        canonicalRanges.push({ startDate, endDate });
      }

      const incomingPhoto = String(body.photoPreviewUrl || '').slice(0, 120_000);
      const photoPreviewUrl = incomingPhoto || existingApp.photo_preview_url || '';
      if (photoPreviewUrl && !isSafeDataUrl(photoPreviewUrl)) {
        return res.status(400).json({ error: 'INVALID_PHOTO_URL' });
      }
      if (files.length > 10) {
        return res.status(400).json({ error: 'TOO_MANY_FILES' });
      }

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE applications
           SET status = 'under_review',
               full_name = $1,
               id_type = $2,
               national_id_or_passport = $3,
               residence_address = $4,
               has_location = $5,
               location_lat = $6,
               location_lng = $7,
               mobile_phone = $8,
               university_location = $9,
               university_type = $10,
               university_name = $11,
               graduation_year = $12,
               grade = $13,
               cumulative_total = $14,
               internship_system = $15,
               training_year = $16,
               cumulative_percentage = $17,
               declaration_accepted = TRUE,
               notes = $18,
               photo_preview_url = $19,
               previous_major_specialties = $20::jsonb,
               previous_other_specialties = $21::jsonb,
               requested_specialties = $22::jsonb,
               total_requested_months = $23,
               updated_at = NOW()
           WHERE id = $24 AND applicant_uid = $25`,
          [
            fullName,
            idType,
            nationalIdOrPassport,
            residenceAddress.slice(0, 300),
            Boolean(body.hasLocation),
            Number(body.locationLat) || 0,
            Number(body.locationLng) || 0,
            mobilePhone,
            body.universityLocation === 'outside_egypt' ? 'outside_egypt' : 'inside_egypt',
            ['public', 'private', 'national'].includes(body.universityType)
              ? body.universityType
              : 'public',
            universityName.slice(0, 150),
            graduationYear.slice(0, 10),
            ['excellent', 'very_good', 'good', 'pass'].includes(body.grade)
              ? body.grade
              : 'good',
            cumulativeTotal.slice(0, 40),
            internshipSystem,
            trainingYear,
            cumulativePercentage.slice(0, 20),
            String(body.notes || '').slice(0, 2000),
            photoPreviewUrl,
            JSON.stringify(
              Array.isArray(body.previousMajorSpecialties)
                ? body.previousMajorSpecialties.slice(0, 8)
                : [],
            ),
            JSON.stringify(
              Array.isArray(body.previousOtherSpecialties)
                ? body.previousOtherSpecialties.slice(0, 15)
                : [],
            ),
            JSON.stringify(requestedSpecialties.slice(0, 3)),
            computedMonths,
            appId,
            user.uid,
          ],
        );

        // Replace only document categories that the applicant newly uploaded during revision
        const replacedSingleCats = new Set<DocumentCategory>();
        let replacedNotes = false;
        for (let i = 0; i < files.length; i += 1) {
          const f = files[i];
          const category = f?.category as DocumentCategory;
          if (!VALID_DOC_CATEGORIES.has(category)) continue;
          const dataUrl = String(f?.dataUrl || '');
          if (!dataUrl || !isSafeDataUrl(dataUrl)) continue;

          if (category === 'noteAttachment') {
            if (!replacedNotes) {
              await client.query(
                `DELETE FROM application_documents WHERE application_id = $1 AND category = 'noteAttachment'`,
                [appId],
              );
              replacedNotes = true;
            }
          } else if (!replacedSingleCats.has(category)) {
            await client.query(
              `DELETE FROM application_documents WHERE application_id = $1 AND category = $2`,
              [appId, category],
            );
            replacedSingleCats.add(category);
          }

          const docId = generateSecureId(`doc_rev_${i}`);
          const mimeType = String(f?.mimeType || 'application/octet-stream').slice(0, 100);
          const storageKey = await storeDocumentDataUrl(dataUrl, appId, docId, mimeType);
          await client.query(
            `INSERT INTO application_documents (
              id, application_id, applicant_uid, category, file_name,
              mime_type, file_size_bytes, data_url, storage_key, is_preview_only
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, '', $8, FALSE)`,
            [docId, appId, user.uid, category, String(f?.fileName || 'document').slice(0, 200), mimeType,
              Math.max(1, Math.min(Number(f?.fileSizeBytes) || 1, 5_242_880)), storageKey],
          );
        }
      });

      return res.json({
        applicationId: appId,
        referenceCode: existingApp.reference_code,
      });
    } catch (err) {
      return handleRouteError(res, err, 'PUT /api/applications/:id');
    }
  });

  // Applicant's Own Applications (Strict Owner Scoping)
  app.get('/api/applications/mine', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const result = await dbQuery(
        `SELECT a.*,
                COALESCE(d.doc_count, 0)::int AS uploaded_doc_count,
                COALESCE(d.doc_categories, ARRAY[]::text[]) AS uploaded_doc_categories
         FROM applications a
         LEFT JOIN (
           SELECT application_id,
                  COUNT(*)::int AS doc_count,
                  ARRAY_AGG(DISTINCT category) AS doc_categories
           FROM application_documents
           GROUP BY application_id
         ) d ON d.application_id = a.id
         WHERE a.applicant_uid = $1
         ORDER BY a.created_at DESC
         LIMIT 50`,
        [req.user!.uid],
      );
      return res.json({ applications: result.rows.map(mapApplicationRow) });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/applications/mine');
    }
  });

  // Admin: All Applications
  app.get('/api/applications', requireTraineesOrKpisPerm, async (_req, res) => {
    try {
      const result = await dbQuery(
        `SELECT a.*,
                COALESCE(d.doc_count, 0)::int AS uploaded_doc_count,
                COALESCE(d.doc_categories, ARRAY[]::text[]) AS uploaded_doc_categories
         FROM applications a
         LEFT JOIN (
           SELECT application_id,
                  COUNT(*)::int AS doc_count,
                  ARRAY_AGG(DISTINCT category) AS doc_categories
           FROM application_documents
           GROUP BY application_id
         ) d ON d.application_id = a.id
         ORDER BY a.created_at DESC
         LIMIT 250`,
      );
      return res.json({ applications: result.rows.map(mapApplicationRow) });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/applications');
    }
  });

  // Uploaded Documents for an Application (Owner or Admin Only)
  app.get(
    '/api/applications/:id/documents',
    requireAuth,
    async (req: AuthedRequest, res) => {
      try {
        const appId = String(req.params.id);
        const parent = await dbQuery<{ applicant_uid: string }>(
          `SELECT applicant_uid FROM applications WHERE id = $1`,
          [appId],
        );
        if (parent.rows.length === 0) {
          return res.status(404).json({ error: 'NOT_FOUND' });
        }
        if (
          parent.rows[0].applicant_uid !== req.user!.uid &&
          req.user!.role !== 'admin'
        ) {
          return res.status(403).json({ error: 'FORBIDDEN' });
        }

        const docs = await dbQuery(
          `SELECT id, application_id, applicant_uid, category, file_name, mime_type, file_size_bytes, data_url, storage_key, is_preview_only, created_at
           FROM application_documents
           WHERE application_id = $1
           ORDER BY created_at ASC`,
          [appId],
        );

        const documents = await Promise.all(docs.rows.map(async (d) => ({
          id: String(d.id),
          applicationId: String(d.application_id),
          applicantUid: String(d.applicant_uid),
          category: d.category,
          fileName: String(d.file_name),
          mimeType: String(d.mime_type),
          fileSizeBytes: Number(d.file_size_bytes),
          dataUrl: d.storage_key ? await getDocumentAccessUrl(String(d.storage_key)) : String(d.data_url || ''),
          storageKey: String(d.storage_key || ''),
          isPreviewOnly: Boolean(d.is_preview_only),
          createdAt: d.created_at ? new Date(String(d.created_at)).toISOString() : undefined,
        })));
        return res.json({ documents });
      } catch (err) {
        return handleRouteError(res, err, 'GET /api/applications/:id/documents');
      }
    },
  );

  // Admin: Review Status & Document Verification
  app.patch(
    '/api/applications/:id/review',
    requireTraineesPerm,
    async (req: AuthedRequest, res) => {
      try {
        const appId = String(req.params.id);
        const status = req.body?.status as ApplicationStatus;
        if (!VALID_STATUSES.has(status)) {
          return res.status(400).json({ error: 'INVALID_STATUS' });
        }

        const dr = req.body?.documentReview || {};
        const cleanDocReview: DocumentReviewState = {
          graduationCertificate: Boolean(dr.graduationCertificate),
          personalPhoto: Boolean(dr.personalPhoto),
          nationalIdFront: Boolean(dr.nationalIdFront),
          nationalIdBack: Boolean(dr.nationalIdBack),
          previousInternshipStatement: Boolean(dr.previousInternshipStatement),
          noteAttachments: Boolean(dr.noteAttachments),
        };
        const allVerified = Boolean(req.body?.allDocumentsVerified);
        const adminNotes = String(req.body?.adminNotes || '').slice(0, 3000);
        const reviewedBy = (req.user!.email || req.user!.uid).slice(0, 128);

        await withTransaction(async (client) => {
          const updated = await client.query(
            `UPDATE applications
             SET status = $1,
                 document_review = $2::jsonb,
                 all_documents_verified = $3,
                 admin_notes = $4,
                 reviewed_by = $5,
                 updated_at = NOW()
             WHERE id = $6
             RETURNING id`,
            [
              status,
              JSON.stringify(cleanDocReview),
              allVerified,
              adminNotes,
              reviewedBy,
              appId,
            ],
          );
          if (updated.rows.length === 0) {
            throw new Error('APP_NOT_FOUND');
          }
          await recalculateAndSyncOccupied(client, reviewedBy);
        });

        return res.json({ ok: true });
      } catch (err) {
        if (err instanceof Error && err.message === 'APP_NOT_FOUND') {
          return res.status(404).json({ error: 'NOT_FOUND' });
        }
        return handleRouteError(res, err, 'PATCH /api/applications/:id/review');
      }
    },
  );

  // Admin: Delete Application
  app.delete(
    '/api/applications/:id',
    requireTraineesPerm,
    async (req: AuthedRequest, res) => {
      try {
        const appId = String(req.params.id);
        const actor = (req.user!.email || req.user!.uid).slice(0, 128);
        await withTransaction(async (client) => {
          const delRes = await client.query<{ applicant_uid: string }>(
            `DELETE FROM applications WHERE id = $1 RETURNING applicant_uid`,
            [appId],
          );
          const applicantUid = delRes.rows[0]?.applicant_uid;
          if (applicantUid) {
            await client.query(
              `DELETE FROM users
               WHERE id = $1
                 AND role = 'applicant'
                 AND NOT EXISTS (SELECT 1 FROM applications WHERE applicant_uid = $1)`,
              [applicantUid],
            );
          }
          await recalculateAndSyncOccupied(client, actor);
        });
        return res.json({ ok: true });
      } catch (err) {
        return handleRouteError(res, err, 'DELETE /api/applications/:id');
      }
    },
  );

  // Admin: Seed 6 Sample External Medical Intern Records
  app.post('/api/admin/seed', requireDemoPerm, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const samples = [
        {
          id: 'sample_intern_01',
          referenceCode: 'MUH-2026-A101',
          status: 'accepted',
          fullName: 'د. أحمد محمد عبد الرحمن السعيد',
          idType: 'national_id',
          nationalIdOrPassport: '30105141201945',
          residenceAddress: 'الدقهلية — طلخا — شارع صلاح سالم',
          hasLocation: true,
          locationLat: 31.0539,
          locationLng: 31.3779,
          mobilePhone: '01012457890',
          universityLocation: 'inside_egypt',
          universityType: 'public',
          universityName: 'جامعة الزقازيق — كلية الطب',
          graduationYear: '2025',
          grade: 'excellent',
          cumulativeTotal: '5680 / 6000',
          internshipSystem: '5+2',
          trainingYear: 'year1',
          cumulativePercentage: '94.6%',
          notes: 'أرغب في الالتحاق بقسم الجراحة العامة والباطنة بمستشفى المنصورة الجامعي.',
          previousMajorSpecialties: [
            {
              specialtyId: 'pediatrics',
              startDate: '2025-12-01',
              endDate: '2026-02-28',
              hospitalName: 'مستشفى الزقازيق الجامعي',
            },
          ],
          previousOtherSpecialties: [],
          requestedSpecialties: [
            {
              specialtyId: 'general_surgery',
              durationMonths: 3,
              year: 2026,
              periodId: '3m_mar_may',
              ...getOfficialPeriodDates('3m_mar_may', 2026),
            },
            {
              specialtyId: 'internal_medicine',
              durationMonths: 3,
              year: 2026,
              periodId: '3m_jun_aug',
              ...getOfficialPeriodDates('3m_jun_aug', 2026),
            },
          ],
          totalRequestedMonths: 6,
          allDocumentsVerified: true,
          adminNotes: 'تمت مراجعة جميع الأوراق والقبول ضمن السعة المحددة.',
        },
        {
          id: 'sample_intern_02',
          referenceCode: 'MUH-2026-B204',
          status: 'under_review',
          fullName: 'د. سارة خالد محمود الشناوي',
          idType: 'national_id',
          nationalIdOrPassport: '30111221402288',
          residenceAddress: 'القاهرة — مدينة نصر — الحي السابع',
          hasLocation: true,
          locationLat: 30.0561,
          locationLng: 31.3301,
          mobilePhone: '01145896321',
          universityLocation: 'inside_egypt',
          universityType: 'private',
          universityName: 'جامعة الدلتا للعلوم والتكنولوجيا',
          graduationYear: '2025',
          grade: 'very_good',
          cumulativeTotal: '5190 / 6000',
          internshipSystem: '5+2',
          trainingYear: 'year2',
          cumulativePercentage: '86.5%',
          notes: '',
          previousMajorSpecialties: [
            {
              specialtyId: 'general_surgery',
              startDate: '2025-03-01',
              endDate: '2025-05-31',
              hospitalName: 'مستشفى دمياط الجامعي',
            },
          ],
          previousOtherSpecialties: [
            {
              specialtyId: 'dermatology',
              startDate: '2025-11-01',
              endDate: '2025-12-31',
              hospitalName: 'مستشفى دمياط الجامعي',
            },
          ],
          requestedSpecialties: [
            {
              specialtyId: 'anesthesia_icu',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_mar_apr',
              ...getOfficialPeriodDates('2m_mar_apr', 2026),
            },
            {
              specialtyId: 'ophthalmology',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_may_jun',
              ...getOfficialPeriodDates('2m_may_jun', 2026),
            },
            {
              specialtyId: 'urology',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_jul_aug',
              ...getOfficialPeriodDates('2m_jul_aug', 2026),
            },
          ],
          totalRequestedMonths: 6,
          allDocumentsVerified: false,
          adminNotes: '',
        },
        {
          id: 'sample_intern_03',
          referenceCode: 'MUH-2026-C309',
          status: 'accepted',
          fullName: 'Dr. Omar Tariq Al-Harbi',
          idType: 'passport',
          nationalIdOrPassport: 'P88492014KSA',
          residenceAddress: 'Mansoura — El Gomhouria St, Apt 14',
          hasLocation: true,
          locationLat: 31.0446,
          locationLng: 31.3563,
          mobilePhone: '01287451230',
          universityLocation: 'outside_egypt',
          universityType: 'public',
          universityName: 'Jordan University of Science and Technology',
          graduationYear: '2024',
          grade: 'excellent',
          cumulativeTotal: '3.82 / 4.00',
          internshipSystem: '6+1',
          trainingYear: 'none',
          cumulativePercentage: '92.0%',
          notes: 'Interested in Urology and General Surgery rotations.',
          previousMajorSpecialties: [
            {
              specialtyId: 'internal_medicine',
              startDate: '2025-09-01',
              endDate: '2025-11-30',
              hospitalName: 'King Abdullah University Hospital',
            },
          ],
          previousOtherSpecialties: [],
          requestedSpecialties: [
            {
              specialtyId: 'general_surgery',
              durationMonths: 3,
              year: 2026,
              periodId: '3m_mar_may',
              ...getOfficialPeriodDates('3m_mar_may', 2026),
            },
            {
              specialtyId: 'urology',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_jul_aug',
              ...getOfficialPeriodDates('2m_jul_aug', 2026),
            },
          ],
          totalRequestedMonths: 5,
          allDocumentsVerified: true,
          adminNotes: 'Passport & equivalency verified. Accepted.',
        },
        {
          id: 'sample_intern_04',
          referenceCode: 'MUH-2026-D412',
          status: 'incomplete_documents',
          fullName: 'د. يوسف إبراهيم حسن العطار',
          idType: 'national_id',
          nationalIdOrPassport: '30008191204411',
          residenceAddress: 'الغربية — طنطا — شارع البحر',
          hasLocation: false,
          locationLat: 0,
          locationLng: 0,
          mobilePhone: '01099812345',
          universityLocation: 'inside_egypt',
          universityType: 'national',
          universityName: 'جامعة المنصورة الأهلية — كلية الطب',
          graduationYear: '2025',
          grade: 'very_good',
          cumulativeTotal: '5010 / 6000',
          internshipSystem: '5+2',
          trainingYear: 'year1',
          cumulativePercentage: '83.5%',
          notes: 'تم رفع الشهادة المؤقتة لحين استلام الشهادة الأصلية.',
          previousMajorSpecialties: [],
          previousOtherSpecialties: [],
          requestedSpecialties: [
            {
              specialtyId: 'pediatrics',
              durationMonths: 3,
              year: 2026,
              periodId: '3m_mar_may',
              ...getOfficialPeriodDates('3m_mar_may', 2026),
            },
            {
              specialtyId: 'obs_gyn',
              durationMonths: 3,
              year: 2026,
              periodId: '3m_jun_aug',
              ...getOfficialPeriodDates('3m_jun_aug', 2026),
            },
          ],
          totalRequestedMonths: 6,
          allDocumentsVerified: false,
          adminNotes: 'صورة بيان الدورات السابقة غير واضحة — يرجى إعادة الرفع بوضوح.',
        },
        {
          id: 'sample_intern_05',
          referenceCode: 'MUH-2026-E518',
          status: 'under_review',
          fullName: 'د. مريم أشرف نبيل منصور',
          idType: 'national_id',
          nationalIdOrPassport: '30203091603122',
          residenceAddress: 'دمياط — دمياط الجديدة — الحي الثاني',
          hasLocation: true,
          locationLat: 31.4366,
          locationLng: 31.6761,
          mobilePhone: '01552314987',
          universityLocation: 'inside_egypt',
          universityType: 'public',
          universityName: 'جامعة طنطا — كلية الطب',
          graduationYear: '2025',
          grade: 'good',
          cumulativeTotal: '4560 / 6000',
          internshipSystem: '5+2',
          trainingYear: 'year2',
          cumulativePercentage: '76.0%',
          notes: '',
          previousMajorSpecialties: [],
          previousOtherSpecialties: [],
          requestedSpecialties: [
            {
              specialtyId: 'emergency_medicine',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_mar_apr',
              ...getOfficialPeriodDates('2m_mar_apr', 2026),
            },
            {
              specialtyId: 'neurology',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_may_jun',
              ...getOfficialPeriodDates('2m_may_jun', 2026),
            },
          ],
          totalRequestedMonths: 4,
          allDocumentsVerified: false,
          adminNotes: '',
        },
        {
          id: 'sample_intern_06',
          referenceCode: 'MUH-2026-F622',
          status: 'rejected',
          fullName: 'د. كريم وليد فتحي عبد العزيز',
          idType: 'national_id',
          nationalIdOrPassport: '29912011209876',
          residenceAddress: 'بورسعيد — حي الشرق',
          hasLocation: false,
          locationLat: 0,
          locationLng: 0,
          mobilePhone: '01066543219',
          universityLocation: 'outside_egypt',
          universityType: 'private',
          universityName: 'جامعة السادس من أكتوبر — فرع خارجي',
          graduationYear: '2024',
          grade: 'pass',
          cumulativeTotal: '3890 / 6000',
          internshipSystem: '6+1',
          trainingYear: 'none',
          cumulativePercentage: '64.8%',
          notes: '',
          previousMajorSpecialties: [],
          previousOtherSpecialties: [],
          requestedSpecialties: [
            {
              specialtyId: 'orthopedic_surgery',
              durationMonths: 2,
              year: 2026,
              periodId: '2m_mar_apr',
              ...getOfficialPeriodDates('2m_mar_apr', 2026),
            },
          ],
          totalRequestedMonths: 2,
          allDocumentsVerified: true,
          adminNotes: 'اكتمال السعة التدريبية للفترة المطلوبة.',
        },
      ];

      let inserted = 0;
      await withTransaction(async (client) => {
        for (const s of samples) {
          const docReview = {
            graduationCertificate: s.allDocumentsVerified,
            personalPhoto: s.allDocumentsVerified,
            nationalIdFront: s.allDocumentsVerified,
            nationalIdBack: s.allDocumentsVerified,
            previousInternshipStatement: s.allDocumentsVerified,
            noteAttachments: s.allDocumentsVerified,
          };
          const r = await client.query(
            `INSERT INTO applications (
              id, applicant_uid, applicant_email, reference_code, status,
              full_name, id_type, national_id_or_passport, residence_address,
              has_location, location_lat, location_lng, mobile_phone,
              university_location, university_type, university_name,
              graduation_year, grade, cumulative_total, internship_system,
              training_year, cumulative_percentage, declaration_accepted,
              notes, photo_preview_url, previous_major_specialties,
              previous_other_specialties, requested_specialties, total_requested_months,
              document_review, all_documents_verified, admin_notes, reviewed_by, is_demo
            ) VALUES (
              $1, $2, $3, $4, $5,
              $6, $7, $8, $9,
              $10, $11, $12, $13,
              $14, $15, $16,
              $17, $18, $19, $20,
              $21, $22, TRUE,
              $23, '', $24::jsonb,
              $25::jsonb, $26::jsonb, $27,
              $28::jsonb, $29, $30, $31, TRUE
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING id`,
            [
              s.id,
              admin.uid,
              admin.email,
              s.referenceCode,
              s.status,
              s.fullName,
              s.idType,
              s.nationalIdOrPassport,
              s.residenceAddress,
              s.hasLocation,
              s.locationLat,
              s.locationLng,
              s.mobilePhone,
              s.universityLocation,
              s.universityType,
              s.universityName,
              s.graduationYear,
              s.grade,
              s.cumulativeTotal,
              s.internshipSystem,
              s.trainingYear,
              s.cumulativePercentage,
              s.notes,
              JSON.stringify(s.previousMajorSpecialties),
              JSON.stringify(s.previousOtherSpecialties),
              JSON.stringify(s.requestedSpecialties),
              s.totalRequestedMonths,
              JSON.stringify(docReview),
              s.allDocumentsVerified,
              s.adminNotes,
              s.status === 'under_review' ? '' : admin.email,
            ],
          );
          if (r.rows.length > 0) inserted += 1;
        }

        const defaultSlots: Record<string, number> = {
          [getSlotKey('general_surgery', '3m_mar_may')]: 15,
          [getSlotKey('general_surgery', '3m_jun_aug')]: 15,
          [getSlotKey('internal_medicine', '3m_mar_may')]: 18,
          [getSlotKey('internal_medicine', '3m_jun_aug')]: 18,
          [getSlotKey('obs_gyn', '3m_mar_may')]: 12,
          [getSlotKey('obs_gyn', '3m_jun_aug')]: 12,
          [getSlotKey('pediatrics', '3m_mar_may')]: 14,
          [getSlotKey('anesthesia_icu', '2m_mar_apr')]: 10,
          [getSlotKey('emergency_medicine', '2m_mar_apr')]: 12,
          [getSlotKey('urology', '2m_jul_aug')]: 8,
          [getSlotKey('ophthalmology', '2m_may_jun')]: 8,
          [getSlotKey('orthopedic_surgery', '2m_mar_apr')]: 10,
        };
        await client.query(
          `INSERT INTO capacity_configs (year, slots, occupied, updated_by, updated_at)
           VALUES (2026, $1::jsonb, '{}'::jsonb, $2, NOW())
           ON CONFLICT (year) DO NOTHING`,
          [JSON.stringify(defaultSlots), admin.email],
        );
        await recalculateAndSyncOccupied(client, admin.email);
      });

      return res.json({ inserted });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/admin/seed');
    }
  });

  // Mount Admin Database Diagnostics, CRUD, Backup/Import & Capacity-Aware Demo Data Routes
  registerAdminDbRoutes(app, {
    requireAdmin,
    requireDbAdmin: requireDbPerm,
    requireDemoAdmin: requireDemoPerm,
    requireDbOrDemoAdmin: requireDbOrDemoPerm,
    mapApplicationRow,
    sanitizeAvailableTraining,
    recalculateAndSyncOccupied,
    handleRouteError,
  });

  // In Vercel, the frontend is served by Vercel's static output and this
  // Express app handles API requests only. Locally, keep the existing Vite / dist
  // frontend behavior so `npm run dev` and `npm start` continue to work.
  if (serveFrontend) {
    const isProd = process.env.NODE_ENV === 'production';
    const distPath = path.resolve(process.cwd(), 'dist');

    if (!isProd || !fs.existsSync(distPath)) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  if (isDatabaseConfigured()) {
    void ensureSchema().catch((err) => {
      console.warn('[DB] Startup warm-up failed (will retry on first request):', err instanceof Error ? err.message : err);
    });
  }

  return app;
}

// Reuse one initialized Express app per serverless instance. Vercel sets VERCEL=1;
// local development keeps the traditional listening HTTP server.
export const appPromise = createApp({ serveFrontend: process.env.VERCEL !== '1' });

if (process.env.VERCEL !== '1') {
  void appPromise.then((app) => {
    const PORT = Number(process.env.PORT) || 3000;
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server listening on http://0.0.0.0:${PORT}`);
    });
  });
}
