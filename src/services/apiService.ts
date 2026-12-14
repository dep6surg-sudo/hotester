import { getDefaultTrainingAvailability } from '../data/specialties';
import type {
  AdminPermissions,
  ApplicationDocumentRecord,
  ApplicationStatus,
  AuthStatusInfo,
  AuthUser,
  CapacityConfig,
  DatabaseConnectionTestResult,
  DatabaseOverviewMetrics,
  DemoGenerationCapacitySummary,
  DocumentReviewState,
  IdType,
  InternshipApplication,
  ManagedAdminAccount,
  ManagedApplicantAccount,
  PortalSettings,
  UploadedFileDraft,
} from '../types/portal';

// Bearer token kept strictly in JS memory (never persisted to localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setAuthToken(token: string | null): void {
  sessionToken = token;
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export const DEFAULT_PORTAL_SETTINGS: PortalSettings = {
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

export function isPortalCurrentlyOpen(settings: PortalSettings): boolean {
  if (!settings.isOpen) return false;
  if (settings.closeAt) {
    const closeDate = new Date(settings.closeAt);
    if (!Number.isNaN(closeDate.getTime()) && Date.now() >= closeDate.getTime()) {
      return false;
    }
  }
  return true;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(parsed.error || 'REQUEST_FAILED'),
      String(parsed.message || `Request failed (${res.status})`),
    );
  }
  return parsed as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusInfo> {
  return apiFetch<AuthStatusInfo>('/api/auth/status');
}

export type MailFallbackReason =
  | 'not_configured'
  | 'resend_domain_unverified'
  | 'provider_error';

export async function registerApplicant(input: {
  fullName: string;
  idType: IdType;
  nationalIdOrPassport: string;
  universityName: string;
  email: string;
  confirmEmail: string;
  password: string;
  confirmPassword: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  setAuthToken(res.token);
  return res;
}

export async function checkRegistrationAvailability(input: {
  email?: string;
  nationalIdOrPassport?: string;
}): Promise<{ emailExists: boolean; nationalIdExists: boolean }> {
  return apiFetch<{ emailExists: boolean; nationalIdExists: boolean }>(
    '/api/auth/check-availability',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function verifyEmailOtp(input: {
  email: string;
  otpCode: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/verify-email',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  setAuthToken(res.token);
  return res;
}

export async function resendVerificationOtp(email: string): Promise<{
  ok: boolean;
  emailDelivered: boolean;
  deliveryMode?: 'smtp' | 'resend' | 'preview';
  fallbackReason?: MailFallbackReason;
  previewOtp?: string;
}> {
  return apiFetch('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function requestPasswordReset(email: string): Promise<{
  ok: boolean;
  emailDelivered: boolean;
  deliveryMode?: 'smtp' | 'resend' | 'preview';
  fallbackReason?: MailFallbackReason;
  previewOtp?: string;
}> {
  return apiFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function confirmPasswordReset(input: {
  email: string;
  otpCode: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean }> {
  return apiFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function changeOwnPassword(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean }> {
  return apiFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
  return res.user;
}

export async function loginAccount(input: {
  identifier?: string;
  email?: string;
  password: string;
  asAdmin?: boolean;
}): Promise<{ token: string; user: AuthUser }> {
  const idVal = (input.identifier || input.email || '').trim();
  const res = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({
        identifier: idVal,
        email: idVal,
        password: input.password,
        asAdmin: input.asAdmin,
      }),
    },
  );
  setAuthToken(res.token);
  return res;
}

export async function claimFirstAdmin(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/admin/claim',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  setAuthToken(res.token);
  return res;
}

export function logoutAccount(): void {
  setAuthToken(null);
}

export async function fetchPortalSettings(): Promise<PortalSettings> {
  return apiFetch<PortalSettings>('/api/settings');
}

export async function savePortalSettings(
  settings: Omit<PortalSettings, 'updatedAt'>,
): Promise<void> {
  await apiFetch('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function fetchCapacityConfig(year: number): Promise<CapacityConfig> {
  return apiFetch<CapacityConfig>(`/api/capacities/${year}`);
}

export async function saveCapacityConfig(
  year: number,
  slots: Record<string, number>,
): Promise<void> {
  await apiFetch(`/api/capacities/${year}`, {
    method: 'PUT',
    body: JSON.stringify({ slots }),
  });
}

export async function submitInternshipApplication(
  application: Omit<
    InternshipApplication,
    | 'id'
    | 'referenceCode'
    | 'status'
    | 'documentReview'
    | 'allDocumentsVerified'
    | 'adminNotes'
    | 'reviewedBy'
    | 'createdAt'
    | 'updatedAt'
  >,
  files: UploadedFileDraft[],
): Promise<{ applicationId: string; referenceCode: string }> {
  return apiFetch<{ applicationId: string; referenceCode: string }>(
    '/api/applications',
    {
      method: 'POST',
      body: JSON.stringify({ application, files }),
    },
  );
}

export async function updateApplicantRevision(
  applicationId: string,
  application: Omit<
    InternshipApplication,
    | 'id'
    | 'referenceCode'
    | 'status'
    | 'documentReview'
    | 'allDocumentsVerified'
    | 'adminNotes'
    | 'reviewedBy'
    | 'createdAt'
    | 'updatedAt'
  >,
  files: UploadedFileDraft[],
): Promise<{ applicationId: string; referenceCode: string }> {
  return apiFetch<{ applicationId: string; referenceCode: string }>(
    `/api/applications/${encodeURIComponent(applicationId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ application, files }),
    },
  );
}

export async function fetchMyApplications(): Promise<InternshipApplication[]> {
  const res = await apiFetch<{ applications: InternshipApplication[] }>(
    '/api/applications/mine',
  );
  return res.applications;
}

export async function fetchAllApplications(): Promise<InternshipApplication[]> {
  const res = await apiFetch<{ applications: InternshipApplication[] }>(
    '/api/applications',
  );
  return res.applications;
}

export async function fetchApplicationDocuments(
  applicationId: string,
): Promise<ApplicationDocumentRecord[]> {
  const res = await apiFetch<{ documents: ApplicationDocumentRecord[] }>(
    `/api/applications/${encodeURIComponent(applicationId)}/documents`,
  );
  return res.documents;
}

export async function updateApplicationReview(
  applicationId: string,
  reviewData: {
    status: ApplicationStatus;
    documentReview: DocumentReviewState;
    allDocumentsVerified: boolean;
    adminNotes: string;
  },
): Promise<void> {
  await apiFetch(
    `/api/applications/${encodeURIComponent(applicationId)}/review`,
    {
      method: 'PATCH',
      body: JSON.stringify(reviewData),
    },
  );
}

export async function deleteApplicationRecord(applicationId: string): Promise<void> {
  await apiFetch(`/api/applications/${encodeURIComponent(applicationId)}`, {
    method: 'DELETE',
  });
}

export async function seedSampleApplications(): Promise<number> {
  const res = await apiFetch<{ inserted: number }>('/api/admin/seed', {
    method: 'POST',
  });
  return res.inserted;
}

// ===== Admin Database Diagnostics, CRUD, Backup/Import & Demo Data APIs =====

export async function fetchDatabaseOverview(): Promise<DatabaseOverviewMetrics> {
  return apiFetch<DatabaseOverviewMetrics>('/api/admin/db/overview');
}

export async function testDatabaseConnection(): Promise<DatabaseConnectionTestResult> {
  return apiFetch<DatabaseConnectionTestResult>('/api/admin/db/test-connection', {
    method: 'POST',
  });
}

export async function fetchDatabaseRecords<T = unknown>(params: {
  table: 'applications' | 'users' | 'capacity_configs';
  from?: string;
  to?: string;
  search?: string;
  demoFilter?: 'all' | 'real' | 'demo';
  limit?: number;
}): Promise<{ table: string; records: T[] }> {
  const qs = new URLSearchParams();
  qs.set('table', params.table);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.search) qs.set('search', params.search);
  if (params.demoFilter) qs.set('demoFilter', params.demoFilter);
  if (params.limit) qs.set('limit', String(params.limit));
  return apiFetch<{ table: string; records: T[] }>(
    `/api/admin/db/records?${qs.toString()}`,
  );
}

export async function adminCreateApplication(
  payload: Record<string, unknown>,
): Promise<InternshipApplication> {
  const res = await apiFetch<{ record: InternshipApplication }>(
    '/api/admin/db/applications',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function adminUpdateApplication(
  id: string,
  payload: Record<string, unknown>,
): Promise<InternshipApplication> {
  const res = await apiFetch<{ record: InternshipApplication }>(
    `/api/admin/db/applications/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function adminDeleteDatabaseRecord(
  table: 'applications' | 'users' | 'capacity_configs',
  id: string,
): Promise<void> {
  await apiFetch(
    `/api/admin/db/records/${encodeURIComponent(table)}/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export async function adminClearDatabase(payload: {
  scope: 'applications_all' | 'applications_range' | 'demo_only' | 'capacities_all';
  confirmText: string;
  from?: string;
  to?: string;
}): Promise<{ deleted: number }> {
  return apiFetch<{ deleted: number }>('/api/admin/db/clear', {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

export async function exportDatabaseBackup(params: {
  format: 'xlsx' | 'csv' | 'json';
  from?: string;
  to?: string;
  demoFilter?: 'all' | 'real' | 'demo';
}): Promise<{ blob: Blob; filename: string }> {
  const qs = new URLSearchParams();
  qs.set('format', params.format);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.demoFilter) qs.set('demoFilter', params.demoFilter);

  const headers = new Headers();
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  const res = await fetch(`/api/admin/db/export?${qs.toString()}`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => 'Export failed');
    throw new ApiError(res.status, 'EXPORT_FAILED', msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename =
    match?.[1] || `mansoura-internship-backup-${dateTag}.${params.format}`;
  return { blob, filename };
}

export async function importDatabaseBackup(payload: {
  format: 'xlsx' | 'csv' | 'json';
  content: string;
}): Promise<{
  importedApplications: number;
  skippedRows: number;
  importedCapacities: number;
}> {
  return apiFetch<{
    importedApplications: number;
    skippedRows: number;
    importedCapacities: number;
  }>('/api/admin/db/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchDemoDataSummary(): Promise<{
  summary: DemoGenerationCapacitySummary;
  demoApplications: InternshipApplication[];
}> {
  return apiFetch<{
    summary: DemoGenerationCapacitySummary;
    demoApplications: InternshipApplication[];
  }>('/api/admin/demo/summary');
}

export async function generateDemoApplications(payload: {
  count: number;
  systemMode: 'mixed' | '5+2' | '6+1';
  statusMode: 'mixed' | 'under_review' | 'accepted';
  respectCapacity: boolean;
}): Promise<{
  inserted: number;
  requestedCount: number;
  skippedDueToCapacity: number;
  summary: DemoGenerationCapacitySummary;
  demoApplications: InternshipApplication[];
}> {
  return apiFetch('/api/admin/demo/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function clearDemoApplications(): Promise<{
  deleted: number;
  summary: DemoGenerationCapacitySummary;
  demoApplications: InternshipApplication[];
}> {
  return apiFetch('/api/admin/demo/clear', {
    method: 'DELETE',
  });
}

// ===== Admin User Accounts Management (Admins & Applicants) =====

export async function fetchManagedUsers(): Promise<{
  admins: ManagedAdminAccount[];
  applicants: ManagedApplicantAccount[];
}> {
  return apiFetch<{
    admins: ManagedAdminAccount[];
    applicants: ManagedApplicantAccount[];
  }>('/api/admin/users');
}

export async function createAdminUser(payload: {
  fullName: string;
  jobTitle: string;
  phone?: string;
  email?: string;
  username: string;
  password: string;
  permissions: AdminPermissions;
}): Promise<{ account: ManagedAdminAccount }> {
  return apiFetch<{ account: ManagedAdminAccount }>('/api/admin/users/admin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateManagedUser(
  userId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteManagedUser(userId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
    },
  );
}

