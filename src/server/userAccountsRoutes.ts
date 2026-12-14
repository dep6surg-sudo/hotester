import type { Express, NextFunction, Request, Response } from 'express';
import {
  generateOtpCode,
  generateSecureId,
  hashOtpCode,
  hashPassword,
  signSessionToken,
  verifyOtpCode,
  verifyPassword,
  type SessionTokenPayload,
} from './auth.ts';
import { dbQuery, withTransaction } from './db.ts';
import { sendOtpEmail } from './mailer.ts';
import {
  FULL_ADMIN_PERMISSIONS,
  VALIDATION_LIMITS,
  type AdminPermissions,
  type AuthUser,
  type IdType,
  type InternshipApplication,
} from '../types/portal.ts';

export interface AuthedRequest extends Request {
  user?: SessionTokenPayload;
}

export interface DbUserRow {
  id: string;
  email: string | null;
  username: string | null;
  full_name: string;
  password_hash: string;
  role: 'admin' | 'applicant';
  job_title: string | null;
  phone: string | null;
  id_type: string | null;
  national_id_or_passport: string | null;
  university_name: string | null;
  email_verified: boolean | null;
  permissions: unknown;
  is_super_admin: boolean | null;
  created_at: string;
  updated_at: string | null;
}

export function normalizeAdminPermissions(
  raw: unknown,
  isSuperAdmin: boolean,
): AdminPermissions {
  if (isSuperAdmin) {
    return { ...FULL_ADMIN_PERMISSIONS };
  }
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  // Legacy admins created prior to RBAC have empty `{}` permissions -> grant full permissions
  if (Object.keys(obj).length === 0) {
    return { ...FULL_ADMIN_PERMISSIONS };
  }
  return {
    manageWindowSettings: Boolean(obj.manageWindowSettings),
    manageAvailability: Boolean(obj.manageAvailability),
    manageCapacity: Boolean(obj.manageCapacity),
    manageAccounts: Boolean(obj.manageAccounts),
    manageTrainees: Boolean(obj.manageTrainees),
    viewKpis: Boolean(obj.viewKpis),
    manageDatabase: Boolean(obj.manageDatabase),
    manageDemoData: Boolean(obj.manageDemoData),
  };
}

export function buildAuthUserFromRow(row: DbUserRow): AuthUser {
  const isSuper = Boolean(row.is_super_admin);
  const perms =
    row.role === 'admin'
      ? normalizeAdminPermissions(row.permissions, isSuper)
      : undefined;
  return {
    uid: String(row.id),
    email: String(row.email || ''),
    username: String(row.username || row.email || ''),
    fullName: String(row.full_name || ''),
    role: row.role,
    jobTitle: String(row.job_title || ''),
    phone: String(row.phone || ''),
    idType: (row.id_type === 'passport' ? 'passport' : 'national_id') as IdType,
    nationalIdOrPassport: String(row.national_id_or_passport || ''),
    universityName: String(row.university_name || ''),
    emailVerified: row.email_verified !== false,
    isSuperAdmin: isSuper,
    permissions: perms,
  };
}

export async function createAndSendOtp(params: {
  userId: string;
  email: string;
  fullName: string;
  purpose: 'email_verify' | 'password_reset';
}): Promise<{
  delivered: boolean;
  mode: 'smtp' | 'resend' | 'preview';
  fallbackReason?: 'not_configured' | 'resend_domain_unverified' | 'provider_error';
  previewOtp?: string;
  cooldownRemainingSec?: number;
}> {
  // 30-second anti-spam resend cooldown
  const recent = await dbQuery<{ created_at: string }>(
    `SELECT created_at FROM verification_codes
     WHERE user_id = $1 AND purpose = $2
     ORDER BY created_at DESC LIMIT 1`,
    [params.userId, params.purpose],
  );
  if (recent.rows.length > 0) {
    const elapsedSec = Math.floor(
      (Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000,
    );
    if (elapsedSec < 30) {
      return {
        delivered: false,
        mode: 'preview',
        cooldownRemainingSec: 30 - elapsedSec,
      };
    }
  }

  const otpCode = generateOtpCode();
  const codeHash = hashOtpCode(otpCode, params.userId, params.purpose);
  const codeId = generateSecureId('otp');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE verification_codes
       SET used_at = NOW()
       WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
      [params.userId, params.purpose],
    );
    await client.query(
      `INSERT INTO verification_codes (id, user_id, email, purpose, code_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '15 minutes')`,
      [codeId, params.userId, params.email, params.purpose, codeHash],
    );
  });

  const mailResult = await sendOtpEmail({
    to: params.email,
    fullName: params.fullName,
    otpCode,
    purpose: params.purpose,
  });

  return {
    delivered: mailResult.delivered,
    mode: mailResult.mode,
    fallbackReason: mailResult.fallbackReason,
    previewOtp: mailResult.mode === 'preview' ? otpCode : undefined,
  };
}

export function createPermissionGuard(
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void,
  perm: keyof AdminPermissions | Array<keyof AdminPermissions>,
) {
  const requiredList = Array.isArray(perm) ? perm : [perm];
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (req.user?.role !== 'admin') {
        res.status(403).json({
          error: 'FORBIDDEN',
          message: 'Administrator access required.',
        });
        return;
      }
      void dbQuery<{
        role: string;
        is_super_admin: boolean | null;
        permissions: unknown;
      }>(`SELECT role, is_super_admin, permissions FROM users WHERE id = $1`, [
        req.user.uid,
      ])
        .then((resDb) => {
          if (resDb.rows.length === 0 || resDb.rows[0].role !== 'admin') {
            res.status(403).json({
              error: 'FORBIDDEN',
              message: 'Administrator account not found.',
            });
            return;
          }
          const row = resDb.rows[0];
          const perms = normalizeAdminPermissions(
            row.permissions,
            Boolean(row.is_super_admin),
          );
          const allowed = requiredList.some((p) => Boolean(perms[p]));
          if (!allowed) {
            res.status(403).json({
              error: 'PERMISSION_DENIED',
              message: 'You do not have permission to perform this action.',
            });
            return;
          }
          next();
        })
        .catch((err) => {
          console.error('[Permission Check Error]:', err);
          res.status(500).json({ error: 'INTERNAL_ERROR' });
        });
    });
  };
}

export function registerUserAccountRoutes(
  app: Express,
  deps: {
    requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
    handleRouteError: (res: Response, err: unknown, label: string) => unknown;
    mapApplicationRow: (row: Record<string, unknown>) => InternshipApplication;
  },
) {
  const { requireAuth, handleRouteError, mapApplicationRow } = deps;
  const requireManageAccounts = createPermissionGuard(requireAuth, 'manageAccounts');

  // ================= 1. VERIFY APPLICANT EMAIL OTP =================
  app.post('/api/auth/verify-email', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const otpCode = String(req.body?.otpCode || '').trim();

      if (!email || !/^[0-9]{6}$/.test(otpCode)) {
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Please enter a valid 6-digit verification code.',
        });
      }

      const userRes = await dbQuery<DbUserRow>(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email],
      );
      if (userRes.rows.length === 0) {
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Invalid or expired verification code.',
        });
      }

      const userRow = userRes.rows[0];
      const codeRes = await dbQuery<{
        id: string;
        code_hash: string;
        expires_at: string;
        attempts: number;
      }>(
        `SELECT id, code_hash, expires_at, attempts
         FROM verification_codes
         WHERE user_id = $1 AND purpose = 'email_verify' AND used_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [userRow.id],
      );

      if (codeRes.rows.length === 0) {
        return res.status(400).json({
          error: 'OTP_EXPIRED',
          message: 'No active verification code found. Please request a new code.',
        });
      }

      const codeRow = codeRes.rows[0];
      if (new Date(codeRow.expires_at).getTime() < Date.now()) {
        return res.status(400).json({
          error: 'OTP_EXPIRED',
          message: 'Verification code has expired. Please request a new code.',
        });
      }
      if (codeRow.attempts >= 5) {
        return res.status(429).json({
          error: 'TOO_MANY_ATTEMPTS',
          message: 'Too many failed attempts. Please request a new verification code.',
        });
      }

      const valid = verifyOtpCode(
        otpCode,
        userRow.id,
        'email_verify',
        codeRow.code_hash,
      );
      if (!valid) {
        await dbQuery(
          `UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1`,
          [codeRow.id],
        );
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Incorrect verification code.',
        });
      }

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE verification_codes SET used_at = NOW() WHERE id = $1`,
          [codeRow.id],
        );
        await client.query(
          `UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1`,
          [userRow.id],
        );
      });

      const activatedRow: DbUserRow = { ...userRow, email_verified: true };
      const authUser = buildAuthUserFromRow(activatedRow);
      const token = signSessionToken({
        uid: authUser.uid,
        email: authUser.email,
        username: authUser.username,
        fullName: authUser.fullName,
        role: authUser.role,
        isSuperAdmin: authUser.isSuperAdmin,
        permissions: authUser.permissions,
      });

      return res.json({ token, user: authUser });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/verify-email');
    }
  });

  // ================= 2. RESEND VERIFICATION OTP =================
  app.post('/api/auth/resend-verification', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'INVALID_EMAIL' });
      }
      const userRes = await dbQuery<DbUserRow>(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email],
      );
      if (userRes.rows.length === 0) {
        return res.json({ ok: true, emailDelivered: true });
      }
      const u = userRes.rows[0];
      if (u.email_verified !== false) {
        return res.status(409).json({
          error: 'ALREADY_VERIFIED',
          message: 'This account is already verified. Please sign in.',
        });
      }
      const otpRes = await createAndSendOtp({
        userId: u.id,
        email,
        fullName: u.full_name,
        purpose: 'email_verify',
      });
      if (otpRes.cooldownRemainingSec) {
        return res.status(429).json({
          error: 'OTP_COOLDOWN',
          message: `Please wait ${otpRes.cooldownRemainingSec} seconds before requesting a new code.`,
        });
      }
      return res.json({
        ok: true,
        emailDelivered: otpRes.delivered,
        deliveryMode: otpRes.mode,
        fallbackReason: otpRes.fallbackReason,
        previewOtp: otpRes.previewOtp,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/resend-verification');
    }
  });

  // ================= 3. FORGOT PASSWORD (SEND RESET OTP) =================
  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
          error: 'INVALID_EMAIL',
          message: 'Please enter a valid email address.',
        });
      }

      const userRes = await dbQuery<DbUserRow>(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email],
      );

      // Avoid leaking whether an account exists when real email delivery is configured
      if (userRes.rows.length === 0) {
        return res.json({
          ok: true,
          emailDelivered: true,
          deliveryMode: 'smtp',
        });
      }

      const u = userRes.rows[0];
      const otpRes = await createAndSendOtp({
        userId: u.id,
        email,
        fullName: u.full_name,
        purpose: 'password_reset',
      });
      if (otpRes.cooldownRemainingSec) {
        return res.status(429).json({
          error: 'OTP_COOLDOWN',
          message: `Please wait ${otpRes.cooldownRemainingSec} seconds before requesting another code.`,
        });
      }

      return res.json({
        ok: true,
        emailDelivered: otpRes.delivered,
        deliveryMode: otpRes.mode,
        fallbackReason: otpRes.fallbackReason,
        previewOtp: otpRes.previewOtp,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/forgot-password');
    }
  });

  // ================= 4. RESET PASSWORD WITH OTP =================
  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const otpCode = String(req.body?.otpCode || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      if (!email || !/^[0-9]{6}$/.test(otpCode)) {
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Please enter a valid 6-digit verification code.',
        });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'New password must be at least 8 characters.',
        });
      }
      if (confirmPassword && newPassword !== confirmPassword) {
        return res.status(400).json({
          error: 'PASSWORD_MISMATCH',
          message: 'Passwords do not match.',
        });
      }

      const userRes = await dbQuery<DbUserRow>(
        `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email],
      );
      if (userRes.rows.length === 0) {
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Invalid or expired reset code.',
        });
      }

      const userRow = userRes.rows[0];
      const codeRes = await dbQuery<{
        id: string;
        code_hash: string;
        expires_at: string;
        attempts: number;
      }>(
        `SELECT id, code_hash, expires_at, attempts
         FROM verification_codes
         WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [userRow.id],
      );

      if (codeRes.rows.length === 0) {
        return res.status(400).json({
          error: 'OTP_EXPIRED',
          message: 'Reset code expired or already used.',
        });
      }

      const codeRow = codeRes.rows[0];
      if (new Date(codeRow.expires_at).getTime() < Date.now()) {
        return res.status(400).json({
          error: 'OTP_EXPIRED',
          message: 'Reset code has expired. Please request a new one.',
        });
      }
      if (codeRow.attempts >= 5) {
        return res.status(429).json({
          error: 'TOO_MANY_ATTEMPTS',
          message: 'Too many failed attempts. Please request a new reset code.',
        });
      }

      const valid = verifyOtpCode(
        otpCode,
        userRow.id,
        'password_reset',
        codeRow.code_hash,
      );
      if (!valid) {
        await dbQuery(
          `UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1`,
          [codeRow.id],
        );
        return res.status(400).json({
          error: 'INVALID_OTP',
          message: 'Incorrect reset code.',
        });
      }

      const newHash = hashPassword(newPassword);
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE verification_codes SET used_at = NOW() WHERE id = $1`,
          [codeRow.id],
        );
        await client.query(
          `UPDATE users
           SET password_hash = $1, email_verified = TRUE, updated_at = NOW()
           WHERE id = $2`,
          [newHash, userRow.id],
        );
      });

      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/reset-password');
    }
  });

  // ================= 5. CHANGE OWN PASSWORD (AUTHENTICATED) =================
  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          error: 'MISSING_FIELDS',
          message: 'Current password and new password are required.',
        });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'New password must be at least 8 characters.',
        });
      }
      if (confirmPassword && newPassword !== confirmPassword) {
        return res.status(400).json({
          error: 'PASSWORD_MISMATCH',
          message: 'Passwords do not match.',
        });
      }

      const userRes = await dbQuery<{ id: string; password_hash: string }>(
        `SELECT id, password_hash FROM users WHERE id = $1`,
        [req.user!.uid],
      );
      if (userRes.rows.length === 0) {
        return res.status(404).json({ error: 'USER_NOT_FOUND' });
      }
      if (!verifyPassword(currentPassword, userRes.rows[0].password_hash)) {
        return res.status(401).json({
          error: 'INVALID_CURRENT_PASSWORD',
          message: 'Current password is incorrect.',
        });
      }

      const nextHash = hashPassword(newPassword);
      await dbQuery(
        `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
        [nextHash, req.user!.uid],
      );

      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/auth/change-password');
    }
  });

  // ================= 6. ADMIN: LIST ALL ADMIN & APPLICANT ACCOUNTS =================
  app.get('/api/admin/users', requireManageAccounts, async (_req, res) => {
    try {
      const [usersRes, appsRes] = await Promise.all([
        dbQuery<DbUserRow>(`SELECT * FROM users ORDER BY created_at DESC LIMIT 500`),
        dbQuery(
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
           ORDER BY a.created_at DESC`,
        ),
      ]);

      const appsByUid = new Map<string, InternshipApplication[]>();
      for (const row of appsRes.rows) {
        const mapped = mapApplicationRow(row);
        const list = appsByUid.get(mapped.applicantUid) || [];
        list.push(mapped);
        appsByUid.set(mapped.applicantUid, list);
      }

      const admins = [];
      const applicants = [];

      for (const u of usersRes.rows) {
        if (u.role === 'admin') {
          const isSuper = Boolean(u.is_super_admin);
          admins.push({
            id: String(u.id),
            fullName: String(u.full_name || ''),
            jobTitle: String(u.job_title || ''),
            phone: String(u.phone || ''),
            email: String(u.email || ''),
            username: String(u.username || u.email || ''),
            isSuperAdmin: isSuper,
            permissions: normalizeAdminPermissions(u.permissions, isSuper),
            createdAt: u.created_at ? new Date(u.created_at).toISOString() : undefined,
            updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : undefined,
          });
        } else {
          const userApps = appsByUid.get(String(u.id)) || [];
          applicants.push({
            id: String(u.id),
            fullName: String(u.full_name || ''),
            email: String(u.email || ''),
            username: String(u.email || u.username || ''),
            idType: (u.id_type === 'passport' ? 'passport' : 'national_id') as IdType,
            nationalIdOrPassport: String(u.national_id_or_passport || ''),
            universityName: String(u.university_name || ''),
            phone: String(u.phone || ''),
            emailVerified: u.email_verified !== false,
            createdAt: u.created_at ? new Date(u.created_at).toISOString() : undefined,
            updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : undefined,
            applicationsCount: userApps.length,
            latestApplication: userApps[0] || null,
          });
        }
      }

      return res.json({ admins, applicants });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/admin/users');
    }
  });

  // ================= 7. ADMIN: CREATE ADMIN ACCOUNT =================
  app.post('/api/admin/users/admin', requireManageAccounts, async (req, res) => {
    try {
      const fullName = String(req.body?.fullName || '').trim();
      const jobTitle = String(req.body?.jobTitle || '').trim();
      const phone = String(req.body?.phone || '').trim();
      const emailRaw = String(req.body?.email || '').trim().toLowerCase();
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (fullName.length < 2 || fullName.length > 150) {
        return res.status(400).json({ error: 'INVALID_NAME', message: 'Full name is required.' });
      }
      if (jobTitle.length < 2 || jobTitle.length > 150) {
        return res.status(400).json({ error: 'INVALID_JOB_TITLE', message: 'Job title is required.' });
      }
      if (phone && !/^[0-9+\-\s()]{6,25}$/.test(phone)) {
        return res.status(400).json({ error: 'INVALID_PHONE', message: 'Invalid phone number.' });
      }
      if (emailRaw && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) || emailRaw.length > 160)) {
        return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Invalid email address.' });
      }
      if (!username || !/^[a-z0-9._@-]{3,64}$/.test(username)) {
        return res.status(400).json({
          error: 'INVALID_USERNAME',
          message: 'Username must be 3-64 English letters, digits, or . _ @ -.',
        });
      }
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'Password must be at least 8 characters.',
        });
      }

      const dupCheck = await dbQuery<{ id: string }>(
        `SELECT id FROM users
         WHERE LOWER(username) = $1
            OR ($2 <> '' AND LOWER(email) = $2)
         LIMIT 1`,
        [username, emailRaw],
      );
      if (dupCheck.rows.length > 0) {
        return res.status(409).json({
          error: 'ACCOUNT_EXISTS',
          message: 'Username or email is already in use.',
        });
      }

      const permissions = normalizeAdminPermissions(req.body?.permissions, false);
      const id = generateSecureId('adm');
      const passwordHash = hashPassword(password);

      const inserted = await dbQuery<DbUserRow>(
        `INSERT INTO users
         (id, email, username, full_name, password_hash, role, job_title, phone, email_verified, permissions, is_super_admin)
         VALUES ($1, $2, $3, $4, $5, 'admin', $6, $7, TRUE, $8::jsonb, FALSE)
         RETURNING *`,
        [
          id,
          emailRaw || null,
          username,
          fullName,
          passwordHash,
          jobTitle,
          phone,
          JSON.stringify(permissions),
        ],
      );

      const row = inserted.rows[0];
      return res.status(201).json({
        account: {
          id: row.id,
          fullName: row.full_name,
          jobTitle: row.job_title || '',
          phone: row.phone || '',
          email: row.email || '',
          username: row.username || '',
          isSuperAdmin: Boolean(row.is_super_admin),
          permissions,
          createdAt: new Date(row.created_at).toISOString(),
        },
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/admin/users/admin');
    }
  });

  // ================= 8. ADMIN: UPDATE ADMIN OR APPLICANT ACCOUNT =================
  app.put('/api/admin/users/:id', requireManageAccounts, async (req: AuthedRequest, res) => {
    try {
      const targetId = String(req.params.id);
      const existingRes = await dbQuery<DbUserRow>(
        `SELECT * FROM users WHERE id = $1`,
        [targetId],
      );
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: 'USER_NOT_FOUND' });
      }
      const existing = existingRes.rows[0];
      const newPassword = String(req.body?.password || '');
      if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) {
        return res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'Password must be at least 8 characters.',
        });
      }

      if (existing.role === 'admin') {
        const fullName = String(req.body?.fullName ?? existing.full_name).trim();
        const jobTitle = String(req.body?.jobTitle ?? existing.job_title ?? '').trim();
        const phone = String(req.body?.phone ?? existing.phone ?? '').trim();
        const emailRaw = String(req.body?.email ?? existing.email ?? '')
          .trim()
          .toLowerCase();
        const username = String(req.body?.username ?? existing.username ?? existing.email ?? '')
          .trim()
          .toLowerCase();

        if (fullName.length < 2 || fullName.length > 150) {
          return res.status(400).json({ error: 'INVALID_NAME' });
        }
        if (jobTitle.length < 2 || jobTitle.length > 150) {
          return res.status(400).json({ error: 'INVALID_JOB_TITLE' });
        }
        if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
          return res.status(400).json({ error: 'INVALID_EMAIL' });
        }
        if (!username || !/^[a-z0-9._@-]{3,64}$/.test(username)) {
          return res.status(400).json({ error: 'INVALID_USERNAME' });
        }

        const dup = await dbQuery<{ id: string }>(
          `SELECT id FROM users
           WHERE id <> $1
             AND (LOWER(username) = $2 OR ($3 <> '' AND LOWER(email) = $3))
           LIMIT 1`,
          [targetId, username, emailRaw],
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({
            error: 'ACCOUNT_EXISTS',
            message: 'Username or email is already used by another account.',
          });
        }

        const nextPerms = req.body?.permissions
          ? normalizeAdminPermissions(req.body.permissions, Boolean(existing.is_super_admin))
          : normalizeAdminPermissions(existing.permissions, Boolean(existing.is_super_admin));

        // Prevent current admin from revoking their own manageAccounts permission
        if (targetId === req.user!.uid && !nextPerms.manageAccounts) {
          nextPerms.manageAccounts = true;
        }

        const nextHash = newPassword ? hashPassword(newPassword) : existing.password_hash;

        await dbQuery(
          `UPDATE users
           SET full_name = $1,
               job_title = $2,
               phone = $3,
               email = $4,
               username = $5,
               permissions = $6::jsonb,
               password_hash = $7,
               updated_at = NOW()
           WHERE id = $8`,
          [
            fullName,
            jobTitle,
            phone,
            emailRaw || null,
            username,
            JSON.stringify(nextPerms),
            nextHash,
            targetId,
          ],
        );

        return res.json({ ok: true });
      }

      // Applicant Account Update (username MUST be a valid email!)
      const fullName = String(req.body?.fullName ?? existing.full_name).trim();
      const email = String(req.body?.email ?? existing.email ?? '')
        .trim()
        .toLowerCase();
      const idType: IdType =
        req.body?.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(
        req.body?.nationalIdOrPassport ?? existing.national_id_or_passport ?? '',
      ).trim();
      const universityName = String(
        req.body?.universityName ?? existing.university_name ?? '',
      ).trim();
      const phone = String(req.body?.phone ?? existing.phone ?? '').trim();
      const emailVerified =
        req.body?.emailVerified !== undefined
          ? Boolean(req.body.emailVerified)
          : existing.email_verified !== false;

      if (fullName.length < 2 || fullName.length > 150) {
        return res.status(400).json({ error: 'INVALID_NAME' });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        return res.status(400).json({
          error: 'INVALID_EMAIL',
          message: 'Applicant username must be a valid email address.',
        });
      }
      if (nationalIdOrPassport) {
        if (
          idType === 'national_id' &&
          !VALIDATION_LIMITS.NATIONAL_ID_REGEX.test(nationalIdOrPassport)
        ) {
          return res.status(400).json({
            error: 'INVALID_NATIONAL_ID',
            message: 'National ID must be exactly 14 English digits.',
          });
        }
        if (
          idType === 'passport' &&
          !/^[A-Za-z0-9\-/]{5,30}$/.test(nationalIdOrPassport)
        ) {
          return res.status(400).json({
            error: 'INVALID_PASSPORT',
            message: 'Passport number must use English letters/digits (5-30 chars).',
          });
        }
      }

      const dup = await dbQuery<{ id: string }>(
        `SELECT id FROM users
         WHERE id <> $1 AND (LOWER(email) = $2 OR LOWER(username) = $2)
         LIMIT 1`,
        [targetId, email],
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({
          error: 'EMAIL_EXISTS',
          message: 'Email is already registered to another user.',
        });
      }

      const nextHash = newPassword ? hashPassword(newPassword) : existing.password_hash;

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE users
           SET full_name = $1,
               email = $2,
               username = $2,
               id_type = $3,
               national_id_or_passport = $4,
               university_name = $5,
               phone = $6,
               email_verified = $7,
               password_hash = $8,
               updated_at = NOW()
           WHERE id = $9`,
          [
            fullName,
            email,
            idType,
            nationalIdOrPassport,
            universityName,
            phone,
            emailVerified,
            nextHash,
            targetId,
          ],
        );
        if (email !== (existing.email || '').toLowerCase()) {
          await client.query(
            `UPDATE applications SET applicant_email = $1 WHERE applicant_uid = $2`,
            [email, targetId],
          );
        }
      });

      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'PUT /api/admin/users/:id');
    }
  });

  // ================= 9. ADMIN: DELETE ACCOUNT =================
  app.delete('/api/admin/users/:id', requireManageAccounts, async (req: AuthedRequest, res) => {
    try {
      const targetId = String(req.params.id);
      if (targetId === req.user!.uid) {
        return res.status(400).json({
          error: 'CANNOT_DELETE_SELF',
          message: 'You cannot delete your own currently signed-in account.',
        });
      }
      const targetRes = await dbQuery<{ id: string; role: string; is_super_admin: boolean }>(
        `SELECT id, role, is_super_admin FROM users WHERE id = $1`,
        [targetId],
      );
      if (targetRes.rows.length === 0) {
        return res.status(404).json({ error: 'USER_NOT_FOUND' });
      }
      if (targetRes.rows[0].is_super_admin) {
        const superCount = await dbQuery<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'admin' AND is_super_admin = TRUE`,
        );
        if (Number(superCount.rows[0]?.cnt || 0) <= 1) {
          return res.status(400).json({
            error: 'CANNOT_DELETE_PRIMARY_ADMIN',
            message: 'Cannot delete the last primary administrator account.',
          });
        }
      }

      await dbQuery(`DELETE FROM users WHERE id = $1`, [targetId]);
      return res.json({ ok: true });
    } catch (err) {
      return handleRouteError(res, err, 'DELETE /api/admin/users/:id');
    }
  });
}
