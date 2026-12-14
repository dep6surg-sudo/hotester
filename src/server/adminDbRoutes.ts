import { buildXlsxWorkbook, parseXlsxWorkbook } from './xlsxCodec.js';
import type { Express, NextFunction, Request, Response } from 'express';
import type { PoolClient } from 'pg';
import {
  AVAILABLE_TRAINING_YEARS,
  getAllowedPeriodsForSpecialtyAndYear,
  getAllowedYearsForSpecialty,
  getDefaultTrainingAvailability,
  getOfficialPeriodDates,
  getSlotKey,
  PERIOD_BY_ID,
  SPECIALTIES,
  SPECIALTY_BY_ID,
  YEAR1_SPECIALTIES,
  YEAR2_SPECIALTIES,
} from '../data/specialties.ts';
import type {
  ApplicationStatus,
  DatabaseColumnInfo,
  DatabaseOverviewMetrics,
  DatabaseTableMetric,
  DemoGenerationCapacitySummary,
  GradeType,
  InternshipApplication,
  InternshipSystem,
  RequestedTrainingEntry,
  TrainingAvailabilityConfig,
  TrainingYear,
  UniversityLocation,
  UniversityType,
} from '../types/portal.ts';
import { generateSecureId, type SessionTokenPayload } from './auth.ts';
import {
  dbQuery,
  getPoolDiagnostics,
  isDatabaseConfigured,
  withTransaction,
} from './db.ts';

interface AuthedRequest extends Request {
  user?: SessionTokenPayload;
}

export interface AdminDbRouteDeps {
  requireAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireDbAdmin?: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireDemoAdmin?: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireDbOrDemoAdmin?: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  mapApplicationRow: (row: Record<string, unknown>) => InternshipApplication;
  sanitizeAvailableTraining: (raw: unknown) => TrainingAvailabilityConfig;
  recalculateAndSyncOccupied: (client: PoolClient, updatedBy: string) => Promise<void>;
  handleRouteError: (res: Response, err: unknown, label: string) => Response;
}

const ALLOWED_TABLES = [
  'applications',
  'application_documents',
  'capacity_configs',
  'portal_settings',
  'users',
] as const;

const VALID_STATUSES = new Set<ApplicationStatus>([
  'under_review',
  'accepted',
  'rejected',
  'incomplete_documents',
  'applicant_revision_required',
]);
const VALID_GRADES = new Set<GradeType>(['excellent', 'very_good', 'good', 'pass']);
const VALID_UNIV_LOC = new Set<UniversityLocation>(['inside_egypt', 'outside_egypt']);
const VALID_UNIV_TYPE = new Set<UniversityType>(['public', 'private', 'national']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatBytesPretty(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function stripLeadingQuoteEscape(v: string): string {
  return v.startsWith("'") && v.length > 1 && /^[=+\-@]/.test(v[1]) ? v.slice(1) : v;
}

const BACKUP_COLUMNS = [
  'id',
  'reference_code',
  'status',
  'full_name',
  'id_type',
  'national_id_or_passport',
  'mobile_phone',
  'residence_address',
  'university_location',
  'university_type',
  'university_name',
  'graduation_year',
  'grade',
  'cumulative_total',
  'cumulative_percentage',
  'internship_system',
  'training_year',
  'total_requested_months',
  'requested_specialties_json',
  'notes',
  'admin_notes',
  'all_documents_verified',
  'is_demo',
  'created_at',
] as const;

function sanitizeRequestedList(raw: unknown): RequestedTrainingEntry[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const clean: RequestedTrainingEntry[] = [];
  const seenSpec = new Set<string>();
  const seenPeriod = new Set<string>();
  let totalMonths = 0;

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const specId = String(obj.specialtyId || '');
    const spec = SPECIALTY_BY_ID[specId];
    if (!spec || seenSpec.has(spec.id)) continue;
    const yr = Number(obj.year) || AVAILABLE_TRAINING_YEARS[0];
    const periodId = String(obj.periodId || '');
    const period = PERIOD_BY_ID[periodId];
    if (!period || period.durationMonths !== spec.durationMonths) continue;
    const pKey = `${yr}__${period.id}`;
    if (seenPeriod.has(pKey)) continue;
    if (totalMonths + spec.durationMonths > 6) continue;
    const { startDate, endDate } = getOfficialPeriodDates(period.id, yr);
    const overlaps = clean.some(
      (c) => c.startDate <= endDate && startDate <= c.endDate,
    );
    if (overlaps) continue;
    seenSpec.add(spec.id);
    seenPeriod.add(pKey);
    totalMonths += spec.durationMonths;
    clean.push({
      specialtyId: spec.id,
      durationMonths: spec.durationMonths,
      year: yr,
      periodId: period.id,
      startDate,
      endDate,
    });
  }
  return clean;
}

// Realistic bilingual demo applicant pools
const DEMO_NAMES_AR = [
  'د. أحمد محمود عبد الله الشافعي',
  'د. سارة إبراهيم محمد الدسوقي',
  'د. عمر خالد حسين المنشاوي',
  'د. نورهان طارق سمير الجمل',
  'د. يوسف هاني فؤاد البنا',
  'د. مريم أشرف نبيل العرابي',
  'د. كريم وليد فتحي أبو العلا',
  'د. هبة الله علاء الدين حسنين',
  'د. مصطفى شريف عادل رضوان',
  'د. آية مجدي عبد العزيز قنديل',
  'د. عبد الرحمن أيمن سعيد غانم',
  'د. رنا حسام الدين محمود زكي',
  'د. زياد تامر محمد عبد الفتاح',
  'د. سلمى ياسر جمال الشرقاوي',
  'د. محمود سامي إبراهيم الكومي',
  'د. دينا عماد فاروق النجار',
  'د. إسلام ناصر كامل بركات',
  'د. يسرا حازم محمد الصاوي',
  'د. طارق وليد عبد المنعم حجازي',
  'د. ندى أمجد مصطفى الطوخي',
  'د. بلال محمد عزت سليمان',
  'د. جهاد عصام لطفي المشد',
  'د. حسن رأفت عبد الحميد علام',
  'د. هاجر أسامة فوزي خليل',
];

const DEMO_NAMES_INTL = [
  'Dr. Omar Tariq Al-Harbi',
  'Dr. Laila Faisal Al-Qahtani',
  'Dr. Zaid Rami Al-Khatib',
  'Dr. Yasmin Nabil Al-Mansoor',
  'Dr. Hamza Adel Al-Otaibi',
  'Dr. Farah Majed Al-Hashimi',
];

const DEMO_UNIVERSITIES: Array<{
  location: UniversityLocation;
  type: UniversityType;
  name: string;
}> = [
  { location: 'inside_egypt', type: 'public', name: 'جامعة الزقازيق — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة طنطا — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة القاهرة — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة عين شمس — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة دمياط — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة كفر الشيخ — كلية الطب' },
  { location: 'inside_egypt', type: 'public', name: 'جامعة الإسكندرية — كلية الطب' },
  { location: 'inside_egypt', type: 'national', name: 'جامعة المنصورة الأهلية — كلية الطب' },
  { location: 'inside_egypt', type: 'national', name: 'جامعة الجلالة الأهلية — كلية الطب' },
  { location: 'inside_egypt', type: 'private', name: 'جامعة الدلتا للعلوم والتكنولوجيا' },
  { location: 'inside_egypt', type: 'private', name: 'جامعة مصر للعلوم والتكنولوجيا' },
  { location: 'inside_egypt', type: 'private', name: 'جامعة حورس — كلية الطب' },
  { location: 'outside_egypt', type: 'public', name: 'Jordan University of Science and Technology' },
  { location: 'outside_egypt', type: 'public', name: 'Kazan State Medical University' },
];

const DEMO_RESIDENCES: Array<{ address: string; lat: number; lng: number }> = [
  { address: 'الدقهلية — طلخا — شارع صلاح سالم', lat: 31.0539, lng: 31.3779 },
  { address: 'الدقهلية — ميت غمر — شارع بورسعيد', lat: 30.7192, lng: 31.2628 },
  { address: 'دمياط — دمياط الجديدة — الحي الثاني', lat: 31.4366, lng: 31.6761 },
  { address: 'الغربية — طنطا — شارع البحر', lat: 30.7865, lng: 31.0004 },
  { address: 'الشرقية — الزقازيق — حي القومية', lat: 30.5877, lng: 31.502 },
  { address: 'كفر الشيخ — شارع الخليفة المأمون', lat: 31.1107, lng: 30.9388 },
  { address: 'القاهرة — مدينة نصر — الحي السابع', lat: 30.0561, lng: 31.3301 },
  { address: 'الإسكندرية — سموحة — شارع فوزي معاذ', lat: 31.2156, lng: 29.942 },
  { address: 'بورسعيد — حي الشرق — شارع الجمهورية', lat: 31.2653, lng: 32.3019 },
];

const DEMO_GRADES: Array<{ grade: GradeType; pct: string; total: string }> = [
  { grade: 'excellent', pct: '94.2%', total: '5652 / 6000' },
  { grade: 'excellent', pct: '91.5%', total: '5490 / 6000' },
  { grade: 'very_good', pct: '86.8%', total: '5208 / 6000' },
  { grade: 'very_good', pct: '82.4%', total: '4944 / 6000' },
  { grade: 'good', pct: '76.5%', total: '4590 / 6000' },
  { grade: 'good', pct: '72.1%', total: '4326 / 6000' },
  { grade: 'pass', pct: '66.0%', total: '3960 / 6000' },
];

async function computeDemoCapacityContext(
  sanitizeAvailableTraining: (raw: unknown) => TrainingAvailabilityConfig,
) {
  const settingsRes = await dbQuery<{ available_training: unknown }>(
    `SELECT available_training FROM portal_settings WHERE id = 'portal'`,
  );
  const availability =
    settingsRes.rows.length > 0
      ? sanitizeAvailableTraining(settingsRes.rows[0].available_training)
      : getDefaultTrainingAvailability();

  const capRes = await dbQuery<{
    year: number;
    slots: Record<string, number>;
    occupied: Record<string, number>;
  }>(`SELECT year, slots, occupied FROM capacity_configs`);

  const capByYear = new Map<
    number,
    { slots: Record<string, number>; occupied: Record<string, number> }
  >();
  let hasConfiguredCapacities = false;
  for (const row of capRes.rows) {
    const slots = row.slots || {};
    if (Object.keys(slots).length > 0) hasConfiguredCapacities = true;
    capByYear.set(Number(row.year), { slots, occupied: row.occupied || {} });
  }

  const enabledYears = availability.configured
    ? availability.enabledYears
    : [...AVAILABLE_TRAINING_YEARS];

  let totalOpenSlots = 0;
  let availableCapacityRemaining = 0;

  for (const sp of SPECIALTIES) {
    const yrs = getAllowedYearsForSpecialty(sp.id, availability);
    for (const yr of yrs) {
      const periods = getAllowedPeriodsForSpecialtyAndYear(sp.id, yr, availability);
      const cap = capByYear.get(yr);
      for (const p of periods) {
        const key = getSlotKey(sp.id, p.id);
        const maxCap = cap?.slots?.[key];
        const occ = cap?.occupied?.[key] || 0;
        if (typeof maxCap === 'number') {
          if (maxCap > 0) {
            totalOpenSlots += 1;
            availableCapacityRemaining += Math.max(0, maxCap - occ);
          }
        } else {
          totalOpenSlots += 1;
        }
      }
    }
  }

  const demoCountRes = await dbQuery<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM applications WHERE is_demo = TRUE`,
  );

  const summary: DemoGenerationCapacitySummary = {
    enabledYears,
    totalOpenSlots,
    availableCapacityRemaining,
    hasConfiguredCapacities,
    currentDemoCount: demoCountRes.rows[0]?.cnt ?? 0,
  };

  return { availability, capByYear, summary };
}

export function registerAdminDbRoutes(app: Express, deps: AdminDbRouteDeps): void {
  const {
    requireAdmin,
    mapApplicationRow,
    sanitizeAvailableTraining,
    recalculateAndSyncOccupied,
    handleRouteError,
  } = deps;
  const requireDb = deps.requireDbAdmin || requireAdmin;
  const requireDemo = deps.requireDemoAdmin || requireAdmin;
  const requireDbOrDemo = deps.requireDbOrDemoAdmin || requireAdmin;

  // 1. Database Overview & Live Schema/Size/Latency Metrics
  app.get('/api/admin/db/overview', requireDb, async (_req, res) => {
    try {
      const poolDiag = getPoolDiagnostics();
      if (!isDatabaseConfigured()) {
        return res.status(503).json({
          error: 'DATABASE_NOT_CONFIGURED',
          message: 'DATABASE_URL secret is not configured.',
        });
      }

      const t0 = performance.now();
      const metaRes = await dbQuery<{
        version: string;
        db_name: string;
        db_size: string;
        active_connections: number;
      }>(`
        SELECT
          version() AS version,
          current_database() AS db_name,
          pg_database_size(current_database())::bigint AS db_size,
          (SELECT COUNT(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS active_connections
      `);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));

      const meta = metaRes.rows[0];
      const dbSizeBytes = Number(meta?.db_size ?? 0);

      // Fetch column metadata from information_schema (excluding password/passcode hashes)
      const colsRes = await dbQuery<{
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
        column_default: string | null;
      }>(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = ANY($1::text[])
         ORDER BY table_name, ordinal_position`,
        [ALLOWED_TABLES as unknown as string[]],
      );

      const colsByTable = new Map<string, DatabaseColumnInfo[]>();
      for (const c of colsRes.rows) {
        if (c.column_name === 'password_hash' || c.column_name === 'passcode_hash') {
          continue;
        }
        const arr = colsByTable.get(c.table_name) || [];
        arr.push({
          name: c.column_name,
          dataType: c.data_type,
          nullable: c.is_nullable === 'YES',
          defaultValue: c.column_default,
        });
        colsByTable.set(c.table_name, arr);
      }

      // Fetch exact counts, relation sizes, and latest timestamps via explicit safe queries
      const statsRes = await dbQuery<{
        table_name: string;
        row_count: number;
        size_bytes: string;
        latest_at: string | null;
      }>(`
        SELECT 'applications' AS table_name,
               (SELECT COUNT(*)::int FROM applications) AS row_count,
               pg_total_relation_size('applications')::bigint AS size_bytes,
               (SELECT MAX(updated_at) FROM applications) AS latest_at
        UNION ALL
        SELECT 'application_documents',
               (SELECT COUNT(*)::int FROM application_documents),
               pg_total_relation_size('application_documents')::bigint,
               (SELECT MAX(created_at) FROM application_documents)
        UNION ALL
        SELECT 'capacity_configs',
               (SELECT COUNT(*)::int FROM capacity_configs),
               pg_total_relation_size('capacity_configs')::bigint,
               (SELECT MAX(updated_at) FROM capacity_configs)
        UNION ALL
        SELECT 'portal_settings',
               (SELECT COUNT(*)::int FROM portal_settings),
               pg_total_relation_size('portal_settings')::bigint,
               (SELECT MAX(updated_at) FROM portal_settings)
        UNION ALL
        SELECT 'users',
               (SELECT COUNT(*)::int FROM users),
               pg_total_relation_size('users')::bigint,
               (SELECT MAX(created_at) FROM users)
      `);

      const demoRes = await dbQuery<{ demo_cnt: number; real_cnt: number }>(`
        SELECT
          COUNT(*) FILTER (WHERE is_demo = TRUE)::int AS demo_cnt,
          COUNT(*) FILTER (WHERE is_demo = FALSE)::int AS real_cnt
        FROM applications
      `);

      const tables: DatabaseTableMetric[] = statsRes.rows.map((r) => {
        const sizeBytes = Number(r.size_bytes ?? 0);
        return {
          tableName: r.table_name,
          rowCount: Number(r.row_count ?? 0),
          sizeBytes,
          sizePretty: formatBytesPretty(sizeBytes),
          latestUpdatedAt: r.latest_at ? new Date(r.latest_at).toISOString() : null,
          columns: colsByTable.get(r.table_name) || [],
        };
      });

      const byName = Object.fromEntries(tables.map((t) => [t.tableName, t]));

      const overview: DatabaseOverviewMetrics = {
        connected: true,
        latencyMs,
        serverVersion: String(meta?.version || 'PostgreSQL').split(',')[0],
        databaseName: String(meta?.db_name || ''),
        hostHint: poolDiag.hostHint,
        sslEnabled: poolDiag.sslEnabled,
        databaseSizeBytes: dbSizeBytes,
        databaseSizePretty: formatBytesPretty(dbSizeBytes),
        activeConnections: Number(meta?.active_connections ?? 1),
        pool: {
          totalCount: poolDiag.totalCount,
          idleCount: poolDiag.idleCount,
          waitingCount: poolDiag.waitingCount,
        },
        totals: {
          applications: byName.applications?.rowCount ?? 0,
          demoApplications: demoRes.rows[0]?.demo_cnt ?? 0,
          realApplications: demoRes.rows[0]?.real_cnt ?? 0,
          documents: byName.application_documents?.rowCount ?? 0,
          users: byName.users?.rowCount ?? 0,
          capacityYears: byName.capacity_configs?.rowCount ?? 0,
        },
        tables,
        checkedAt: new Date().toISOString(),
      };

      return res.json(overview);
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/admin/db/overview');
    }
  });

  // 2. Test Live Connection & Speed
  app.post('/api/admin/db/test-connection', requireDb, async (_req, res) => {
    try {
      const p0 = performance.now();
      await dbQuery('SELECT 1');
      const pingLatencyMs = Math.max(1, Math.round(performance.now() - p0));

      const q0 = performance.now();
      const info = await dbQuery<{
        server_time: string;
        server_version: string;
      }>(`SELECT NOW() AS server_time, version() AS server_version`);
      const queryLatencyMs = Math.max(1, Math.round(performance.now() - q0));

      return res.json({
        ok: true,
        pingLatencyMs,
        queryLatencyMs,
        serverTime: info.rows[0]?.server_time
          ? new Date(info.rows[0].server_time).toISOString()
          : new Date().toISOString(),
        serverVersion: String(info.rows[0]?.server_version || 'PostgreSQL').split(',')[0],
      });
    } catch (err) {
      return res.status(200).json({
        ok: false,
        pingLatencyMs: 0,
        queryLatencyMs: 0,
        serverTime: new Date().toISOString(),
        serverVersion: '',
        error: err instanceof Error ? err.message : 'Connection failed',
      });
    }
  });

  // 3. Query Records with Date-Range Filter, Demo Filter, and Search
  app.get('/api/admin/db/records', requireDb, async (req, res) => {
    try {
      const table = String(req.query.table || 'applications');
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const search = String(req.query.search || '').trim();
      const demoFilter = String(req.query.demoFilter || 'all');
      const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 250));

      if (table === 'applications') {
        const clauses: string[] = [];
        const params: unknown[] = [];

        if (from && ISO_DATE_RE.test(from)) {
          params.push(from);
          clauses.push(`created_at >= $${params.length}::date`);
        }
        if (to && ISO_DATE_RE.test(to)) {
          params.push(to);
          clauses.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`);
        }
        if (demoFilter === 'demo') {
          clauses.push(`is_demo = TRUE`);
        } else if (demoFilter === 'real') {
          clauses.push(`is_demo = FALSE`);
        }
        if (search) {
          params.push(`%${search}%`);
          const idx = params.length;
          clauses.push(
            `(full_name ILIKE $${idx} OR reference_code ILIKE $${idx} OR national_id_or_passport ILIKE $${idx} OR university_name ILIKE $${idx} OR mobile_phone ILIKE $${idx})`,
          );
        }

        params.push(limit);
        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const r = await dbQuery(
          `SELECT * FROM applications ${whereSql} ORDER BY created_at DESC LIMIT $${params.length}`,
          params,
        );
        return res.json({
          table: 'applications',
          records: r.rows.map(mapApplicationRow),
        });
      }

      if (table === 'users') {
        const clauses: string[] = [];
        const params: unknown[] = [];
        if (from && ISO_DATE_RE.test(from)) {
          params.push(from);
          clauses.push(`created_at >= $${params.length}::date`);
        }
        if (to && ISO_DATE_RE.test(to)) {
          params.push(to);
          clauses.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`);
        }
        if (search) {
          params.push(`%${search}%`);
          const idx = params.length;
          clauses.push(`(full_name ILIKE $${idx} OR email ILIKE $${idx})`);
        }
        params.push(limit);
        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const r = await dbQuery<{
          id: string;
          email: string;
          full_name: string;
          role: string;
          created_at: string;
        }>(
          `SELECT id, email, full_name, role, created_at FROM users ${whereSql} ORDER BY created_at DESC LIMIT $${params.length}`,
          params,
        );
        return res.json({
          table: 'users',
          records: r.rows.map((u) => ({
            id: u.id,
            email: u.email,
            fullName: u.full_name,
            role: u.role,
            createdAt: new Date(u.created_at).toISOString(),
          })),
        });
      }

      if (table === 'capacity_configs') {
        const r = await dbQuery<{
          year: number;
          slots: Record<string, number>;
          occupied: Record<string, number>;
          updated_by: string;
          updated_at: string;
        }>(`SELECT year, slots, occupied, updated_by, updated_at FROM capacity_configs ORDER BY year ASC`);
        return res.json({
          table: 'capacity_configs',
          records: r.rows.map((c) => ({
            year: c.year,
            slots: c.slots || {},
            occupied: c.occupied || {},
            updatedBy: c.updated_by,
            updatedAt: new Date(c.updated_at).toISOString(),
          })),
        });
      }

      return res.status(400).json({ error: 'INVALID_TABLE' });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/admin/db/records');
    }
  });

  // 4. Admin Create Application Record directly in DB Manager
  app.post('/api/admin/db/applications', requireDbOrDemo, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const b = req.body || {};
      const fullName = String(b.fullName || '').trim().slice(0, 150);
      if (fullName.length < 3) {
        return res.status(400).json({ error: 'INVALID_FULL_NAME', message: 'Full name is required.' });
      }

      const idType = b.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(b.nationalIdOrPassport || '').trim().slice(0, 30);
      const mobilePhone = String(b.mobilePhone || '').replace(/\D/g, '').slice(0, 20) || '01000000000';
      const residenceAddress = String(b.residenceAddress || 'الدقهلية — المنصورة').trim().slice(0, 300);
      const universityLocation: UniversityLocation = VALID_UNIV_LOC.has(b.universityLocation)
        ? b.universityLocation
        : 'inside_egypt';
      const universityType: UniversityType = VALID_UNIV_TYPE.has(b.universityType)
        ? b.universityType
        : 'public';
      const universityName = String(b.universityName || 'جامعة القاهرة — كلية الطب').trim().slice(0, 150);
      const graduationYear = String(b.graduationYear || '2025').trim().slice(0, 10);
      const grade: GradeType = VALID_GRADES.has(b.grade) ? b.grade : 'very_good';
      const cumulativeTotal = String(b.cumulativeTotal || '5100 / 6000').trim().slice(0, 40);
      const cumulativePercentage = String(b.cumulativePercentage || '85.0%').trim().slice(0, 20);
      const internshipSystem: InternshipSystem = b.internshipSystem === '6+1' ? '6+1' : '5+2';
      const trainingYear: TrainingYear =
        internshipSystem === '6+1'
          ? 'none'
          : b.trainingYear === 'year2'
            ? 'year2'
            : 'year1';
      const status: ApplicationStatus = VALID_STATUSES.has(b.status) ? b.status : 'under_review';
      const notes = String(b.notes || '').slice(0, 2000);
      const adminNotes = String(b.adminNotes || '').slice(0, 1500);
      const isDemo = Boolean(b.isDemo);

      let requestedSpecialties = sanitizeRequestedList(b.requestedSpecialties);
      if (requestedSpecialties.length === 0) {
        const defaultSpec = trainingYear === 'year2' ? YEAR2_SPECIALTIES[0] : YEAR1_SPECIALTIES[0];
        const defaultPeriodId = defaultSpec.durationMonths === 3 ? '3m_mar_may' : '2m_mar_apr';
        requestedSpecialties = [
          {
            specialtyId: defaultSpec.id,
            durationMonths: defaultSpec.durationMonths,
            year: AVAILABLE_TRAINING_YEARS[0],
            periodId: defaultPeriodId,
            ...getOfficialPeriodDates(defaultPeriodId, AVAILABLE_TRAINING_YEARS[0]),
          },
        ];
      }
      const totalRequestedMonths = requestedSpecialties.reduce((s, r) => s + r.durationMonths, 0);

      const id = generateSecureId(isDemo ? 'demo' : 'app');
      const referenceCode = `MUH-${new Date().getFullYear()}-${generateSecureId('')
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(-6)
        .toUpperCase()}`;

      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO applications (
            id, applicant_uid, applicant_email, reference_code, status,
            full_name, id_type, national_id_or_passport, residence_address,
            has_location, location_lat, location_lng, mobile_phone,
            university_location, university_type, university_name,
            graduation_year, grade, cumulative_total, internship_system,
            training_year, cumulative_percentage, declaration_accepted,
            notes, photo_preview_url, previous_major_specialties,
            previous_other_specialties, requested_specialties, total_requested_months,
            all_documents_verified, admin_notes, reviewed_by, is_demo
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            FALSE, 0, 0, $10,
            $11, $12, $13,
            $14, $15, $16, $17,
            $18, $19, TRUE,
            $20, '', '[]'::jsonb,
            '[]'::jsonb, $21::jsonb, $22,
            $23, $24, $25, $26
          ) RETURNING *`,
          [
            id,
            admin.uid,
            admin.email.slice(0, 160),
            referenceCode,
            status,
            fullName,
            idType,
            nationalIdOrPassport || `3010101${String(Date.now()).slice(-7)}`,
            residenceAddress,
            mobilePhone,
            universityLocation,
            universityType,
            universityName,
            graduationYear,
            grade,
            cumulativeTotal,
            internshipSystem,
            trainingYear,
            cumulativePercentage,
            notes,
            JSON.stringify(requestedSpecialties),
            totalRequestedMonths,
            Boolean(b.allDocumentsVerified),
            adminNotes,
            status === 'under_review' ? '' : admin.email,
            isDemo,
          ],
        );
        await recalculateAndSyncOccupied(client, admin.email);
        return ins.rows[0];
      });

      return res.status(201).json({ record: mapApplicationRow(created) });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/admin/db/applications');
    }
  });

  // 5. Admin Edit Application Record (DB Manager & Demo Data Editor)
  app.put('/api/admin/db/applications/:id', requireDbOrDemo, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const id = String(req.params.id);
      const b = req.body || {};

      const fullName = String(b.fullName || '').trim().slice(0, 150);
      if (fullName.length < 3) {
        return res.status(400).json({ error: 'INVALID_FULL_NAME', message: 'Full name is required.' });
      }
      const idType = b.idType === 'passport' ? 'passport' : 'national_id';
      const nationalIdOrPassport = String(b.nationalIdOrPassport || '').trim().slice(0, 30);
      const mobilePhone = String(b.mobilePhone || '').replace(/\D/g, '').slice(0, 20);
      const residenceAddress = String(b.residenceAddress || '').trim().slice(0, 300);
      const universityLocation: UniversityLocation = VALID_UNIV_LOC.has(b.universityLocation)
        ? b.universityLocation
        : 'inside_egypt';
      const universityType: UniversityType = VALID_UNIV_TYPE.has(b.universityType)
        ? b.universityType
        : 'public';
      const universityName = String(b.universityName || '').trim().slice(0, 150);
      const graduationYear = String(b.graduationYear || '').trim().slice(0, 10);
      const grade: GradeType = VALID_GRADES.has(b.grade) ? b.grade : 'very_good';
      const cumulativeTotal = String(b.cumulativeTotal || '').trim().slice(0, 40);
      const cumulativePercentage = String(b.cumulativePercentage || '').trim().slice(0, 20);
      const internshipSystem: InternshipSystem = b.internshipSystem === '6+1' ? '6+1' : '5+2';
      const trainingYear: TrainingYear =
        internshipSystem === '6+1'
          ? 'none'
          : b.trainingYear === 'year2'
            ? 'year2'
            : 'year1';
      const status: ApplicationStatus = VALID_STATUSES.has(b.status) ? b.status : 'under_review';
      const notes = String(b.notes || '').slice(0, 2000);
      const adminNotes = String(b.adminNotes || '').slice(0, 1500);
      const allDocumentsVerified = Boolean(b.allDocumentsVerified);
      const hasRequestedUpdate = Array.isArray(b.requestedSpecialties);
      const sanitizedReq = hasRequestedUpdate
        ? sanitizeRequestedList(b.requestedSpecialties)
        : null;

      const updatedRow = await withTransaction(async (client) => {
        const existing = await client.query<{
          requested_specialties: RequestedTrainingEntry[];
          total_requested_months: number;
          is_demo: boolean;
        }>(
          `SELECT requested_specialties, total_requested_months, is_demo FROM applications WHERE id = $1`,
          [id],
        );
        if (existing.rows.length === 0) {
          throw new Error('NOT_FOUND');
        }
        const finalReq =
          sanitizedReq && sanitizedReq.length > 0
            ? sanitizedReq
            : existing.rows[0].requested_specialties;
        const finalMonths = finalReq.reduce((s, r) => s + Number(r.durationMonths || 0), 0);
        const finalIsDemo =
          typeof b.isDemo === 'boolean' ? b.isDemo : Boolean(existing.rows[0].is_demo);

        const upd = await client.query(
          `UPDATE applications
           SET full_name = $1,
               id_type = $2,
               national_id_or_passport = $3,
               mobile_phone = $4,
               residence_address = $5,
               university_location = $6,
               university_type = $7,
               university_name = $8,
               graduation_year = $9,
               grade = $10,
               cumulative_total = $11,
               cumulative_percentage = $12,
               internship_system = $13,
               training_year = $14,
               status = $15,
               notes = $16,
               admin_notes = $17,
               all_documents_verified = $18,
               requested_specialties = $19::jsonb,
               total_requested_months = $20,
               is_demo = $21,
               reviewed_by = $22,
               updated_at = NOW()
           WHERE id = $23
           RETURNING *`,
          [
            fullName,
            idType,
            nationalIdOrPassport,
            mobilePhone,
            residenceAddress,
            universityLocation,
            universityType,
            universityName,
            graduationYear,
            grade,
            cumulativeTotal,
            cumulativePercentage,
            internshipSystem,
            trainingYear,
            status,
            notes,
            adminNotes,
            allDocumentsVerified,
            JSON.stringify(finalReq),
            finalMonths,
            finalIsDemo,
            admin.email,
            id,
          ],
        );
        await recalculateAndSyncOccupied(client, admin.email);
        return upd.rows[0];
      });

      return res.json({ record: mapApplicationRow(updatedRow) });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        return res.status(404).json({ error: 'NOT_FOUND' });
      }
      return handleRouteError(res, err, 'PUT /api/admin/db/applications/:id');
    }
  });

  // 6. Delete Single Record (Allowlisted Tables)
  app.delete(
    '/api/admin/db/records/:table/:id',
    requireDbOrDemo,
    async (req: AuthedRequest, res) => {
      try {
        const admin = req.user!;
        const table = String(req.params.table);
        const id = String(req.params.id);

        if (table === 'applications') {
          await withTransaction(async (client) => {
            const delRes = await client.query<{ applicant_uid: string }>(
              `DELETE FROM applications WHERE id = $1 RETURNING applicant_uid`,
              [id],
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
            await recalculateAndSyncOccupied(client, admin.email);
          });
          return res.json({ ok: true });
        }

        if (table === 'users') {
          if (id === admin.uid) {
            return res.status(400).json({
              error: 'CANNOT_DELETE_SELF',
              message: 'Cannot delete the currently signed-in administrator account.',
            });
          }
          await withTransaction(async (client) => {
            const target = await client.query<{ role: string }>(
              `SELECT role FROM users WHERE id = $1`,
              [id],
            );
            if (target.rows[0]?.role === 'admin') {
              const adminCnt = await client.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin'`,
              );
              if ((adminCnt.rows[0]?.cnt ?? 0) <= 1) {
                throw new Error('LAST_ADMIN');
              }
            }
            await client.query(`DELETE FROM users WHERE id = $1`, [id]);
            await recalculateAndSyncOccupied(client, admin.email);
          });
          return res.json({ ok: true });
        }

        if (table === 'capacity_configs') {
          const yr = Number(id);
          if (!Number.isInteger(yr)) {
            return res.status(400).json({ error: 'INVALID_YEAR' });
          }
          await dbQuery(`DELETE FROM capacity_configs WHERE year = $1`, [yr]);
          return res.json({ ok: true });
        }

        return res.status(400).json({ error: 'INVALID_TABLE' });
      } catch (err) {
        if (err instanceof Error && err.message === 'LAST_ADMIN') {
          return res.status(400).json({
            error: 'LAST_ADMIN',
            message: 'Cannot delete the last remaining administrator account.',
          });
        }
        return handleRouteError(res, err, 'DELETE /api/admin/db/records/:table/:id');
      }
    },
  );

  // 7. Clear All or Date-Range Records (Requires explicit confirmText === 'CLEAR')
  app.delete('/api/admin/db/clear', requireDb, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const confirmText = String(req.body?.confirmText || '').trim();
      const scope = String(req.body?.scope || 'applications_all');
      const from = String(req.body?.from || '').trim();
      const to = String(req.body?.to || '').trim();

      if (confirmText !== 'CLEAR') {
        return res.status(400).json({
          error: 'CONFIRMATION_REQUIRED',
          message: 'Explicit CLEAR confirmation is required.',
        });
      }

      let deleted = 0;
      await withTransaction(async (client) => {
        if (scope === 'demo_only') {
          const r = await client.query<{ applicant_uid: string }>(
            `DELETE FROM applications WHERE is_demo = TRUE RETURNING applicant_uid`,
          );
          deleted = r.rowCount ?? 0;
          const uids = Array.from(new Set(r.rows.map((row) => row.applicant_uid).filter(Boolean)));
          if (uids.length > 0) {
            await client.query(
              `DELETE FROM users
               WHERE id = ANY($1::text[])
                 AND role = 'applicant'
                 AND NOT EXISTS (SELECT 1 FROM applications WHERE applicant_uid = users.id)`,
              [uids],
            );
          }
        } else if (scope === 'applications_range') {
          const clauses: string[] = [];
          const params: unknown[] = [];
          if (from && ISO_DATE_RE.test(from)) {
            params.push(from);
            clauses.push(`created_at >= $${params.length}::date`);
          }
          if (to && ISO_DATE_RE.test(to)) {
            params.push(to);
            clauses.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`);
          }
          if (clauses.length === 0) {
            throw new Error('DATE_RANGE_REQUIRED');
          }
          const r = await client.query<{ applicant_uid: string }>(
            `DELETE FROM applications WHERE ${clauses.join(' AND ')} RETURNING applicant_uid`,
            params,
          );
          deleted = r.rowCount ?? 0;
          const uids = Array.from(new Set(r.rows.map((row) => row.applicant_uid).filter(Boolean)));
          if (uids.length > 0) {
            await client.query(
              `DELETE FROM users
               WHERE id = ANY($1::text[])
                 AND role = 'applicant'
                 AND NOT EXISTS (SELECT 1 FROM applications WHERE applicant_uid = users.id)`,
              [uids],
            );
          }
        } else if (scope === 'capacities_all') {
          const r = await client.query(`DELETE FROM capacity_configs`);
          deleted = r.rowCount ?? 0;
        } else if (scope === 'applications_all') {
          const r = await client.query(`DELETE FROM applications`);
          deleted = r.rowCount ?? 0;
          await client.query(`DELETE FROM users WHERE role = 'applicant'`);
        } else {
          throw new Error('INVALID_SCOPE');
        }
        await recalculateAndSyncOccupied(client, admin.email);
      });

      return res.json({ ok: true, deleted });
    } catch (err) {
      if (err instanceof Error && err.message === 'DATE_RANGE_REQUIRED') {
        return res.status(400).json({
          error: 'DATE_RANGE_REQUIRED',
          message: 'Please provide at least a start or end date.',
        });
      }
      if (err instanceof Error && err.message === 'INVALID_SCOPE') {
        return res.status(400).json({ error: 'INVALID_SCOPE' });
      }
      return handleRouteError(res, err, 'DELETE /api/admin/db/clear');
    }
  });

  // 8. Export Backup in XLSX, CSV, or JSON (Supports Date-Range & Demo Filter)
  app.get('/api/admin/db/export', requireDb, async (req, res) => {
    try {
      const format = String(req.query.format || 'json').toLowerCase();
      const from = String(req.query.from || '').trim();
      const to = String(req.query.to || '').trim();
      const demoFilter = String(req.query.demoFilter || 'all');

      if (!['json', 'csv', 'xlsx'].includes(format)) {
        return res.status(400).json({ error: 'INVALID_FORMAT' });
      }

      const clauses: string[] = [];
      const params: unknown[] = [];
      if (from && ISO_DATE_RE.test(from)) {
        params.push(from);
        clauses.push(`created_at >= $${params.length}::date`);
      }
      if (to && ISO_DATE_RE.test(to)) {
        params.push(to);
        clauses.push(`created_at < ($${params.length}::date + INTERVAL '1 day')`);
      }
      if (demoFilter === 'demo') {
        clauses.push(`is_demo = TRUE`);
      } else if (demoFilter === 'real') {
        clauses.push(`is_demo = FALSE`);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

      const appsRes = await dbQuery(
        `SELECT * FROM applications ${whereSql} ORDER BY created_at DESC LIMIT 2000`,
        params,
      );
      const apps = appsRes.rows.map(mapApplicationRow);

      const capsRes = await dbQuery<{
        year: number;
        slots: Record<string, number>;
        occupied: Record<string, number>;
        updated_by: string;
        updated_at: string;
      }>(`SELECT year, slots, occupied, updated_by, updated_at FROM capacity_configs ORDER BY year ASC`);

      const settingsRes = await dbQuery<{
        is_open: boolean;
        close_at: string;
        closed_message_ar: string;
        closed_message_en: string;
        available_training: unknown;
        updated_by: string;
        updated_at: string;
      }>(
        `SELECT is_open, close_at, closed_message_ar, closed_message_en, available_training, updated_by, updated_at FROM portal_settings WHERE id = 'portal'`,
      );

      const dateTag = new Date().toISOString().slice(0, 10);

      if (format === 'json') {
        const payload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          filters: { from: from || null, to: to || null, demoFilter },
          portalSettings: settingsRes.rows[0]
            ? {
                isOpen: settingsRes.rows[0].is_open,
                closeAt: settingsRes.rows[0].close_at,
                closedMessageAr: settingsRes.rows[0].closed_message_ar,
                closedMessageEn: settingsRes.rows[0].closed_message_en,
                availableTraining: sanitizeAvailableTraining(
                  settingsRes.rows[0].available_training,
                ),
              }
            : null,
          capacityConfigs: capsRes.rows.map((c) => ({
            year: c.year,
            slots: c.slots || {},
            occupied: c.occupied || {},
          })),
          applications: apps,
        };
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="mansoura-internship-backup-${dateTag}.json"`,
        );
        return res.send(JSON.stringify(payload, null, 2));
      }

      if (format === 'csv') {
        const headerRow = BACKUP_COLUMNS.map(escapeCsvCell).join(',');
        const dataRows = apps.map((a) =>
          [
            a.id,
            a.referenceCode,
            a.status,
            a.fullName,
            a.idType,
            a.nationalIdOrPassport,
            a.mobilePhone,
            a.residenceAddress,
            a.universityLocation,
            a.universityType,
            a.universityName,
            a.graduationYear,
            a.grade,
            a.cumulativeTotal,
            a.cumulativePercentage,
            a.internshipSystem,
            a.trainingYear,
            a.totalRequestedMonths,
            JSON.stringify(a.requestedSpecialties),
            a.notes,
            a.adminNotes,
            a.allDocumentsVerified ? 'true' : 'false',
            a.isDemo ? 'true' : 'false',
            a.createdAt || '',
          ]
            .map(escapeCsvCell)
            .join(','),
        );
        const csvContent = `\uFEFF${[headerRow, ...dataRows].join('\r\n')}`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="mansoura-internship-backup-${dateTag}.csv"`,
        );
        return res.send(csvContent);
      }

      // XLSX workbook via zero-dependency hardened OpenXML codec
      const buffer = buildXlsxWorkbook([
        {
          name: 'Applications',
          columns: BACKUP_COLUMNS.map((col) => ({
            header: col,
            key: col,
            width:
              col === 'full_name' ||
              col === 'university_name' ||
              col === 'residence_address'
                ? 28
                : col === 'requested_specialties_json'
                  ? 42
                  : 18,
          })),
          rows: apps.map((a) => ({
            id: a.id,
            reference_code: a.referenceCode,
            status: a.status,
            full_name: a.fullName,
            id_type: a.idType,
            national_id_or_passport: a.nationalIdOrPassport,
            mobile_phone: a.mobilePhone,
            residence_address: a.residenceAddress,
            university_location: a.universityLocation,
            university_type: a.universityType,
            university_name: a.universityName,
            graduation_year: a.graduationYear,
            grade: a.grade,
            cumulative_total: a.cumulativeTotal,
            cumulative_percentage: a.cumulativePercentage,
            internship_system: a.internshipSystem,
            training_year: a.trainingYear,
            total_requested_months: a.totalRequestedMonths,
            requested_specialties_json: JSON.stringify(a.requestedSpecialties),
            notes: a.notes,
            admin_notes: a.adminNotes,
            all_documents_verified: a.allDocumentsVerified ? 'true' : 'false',
            is_demo: a.isDemo ? 'true' : 'false',
            created_at: a.createdAt || '',
          })),
        },
        {
          name: 'Capacities',
          columns: [
            { header: 'year', key: 'year', width: 12 },
            { header: 'slots_json', key: 'slots_json', width: 64 },
          ],
          rows: capsRes.rows.map((c) => ({
            year: c.year,
            slots_json: JSON.stringify(c.slots || {}),
          })),
        },
      ]);

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="mansoura-internship-backup-${dateTag}.xlsx"`,
      );
      return res.send(buffer);
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/admin/db/export');
    }
  });

  // 9. Import Backup from JSON, CSV, or XLSX
  app.post('/api/admin/db/import', requireDb, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const format = String(req.body?.format || '').toLowerCase();
      const content = String(req.body?.content || '');

      if (!['json', 'csv', 'xlsx'].includes(format) || !content) {
        return res.status(400).json({
          error: 'INVALID_IMPORT_PAYLOAD',
          message: 'Please provide a valid JSON, CSV, or XLSX file.',
        });
      }
      if (content.length > 16_000_000) {
        return res.status(413).json({
          error: 'FILE_TOO_LARGE',
          message: 'Backup file exceeds the 12 MB import limit.',
        });
      }

      const parsedApps: Array<Record<string, unknown>> = [];
      const parsedCaps: Array<{ year: number; slots: Record<string, number> }> = [];

      if (format === 'json') {
        let parsed: unknown;
        try {
          parsed = JSON.parse(content);
        } catch {
          return res.status(400).json({ error: 'INVALID_JSON', message: 'Malformed JSON file.' });
        }
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            if (row && typeof row === 'object') {
              parsedApps.push(row as Record<string, unknown>);
            }
          }
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          if (Array.isArray(obj.applications)) {
            for (const row of obj.applications) {
              if (row && typeof row === 'object') {
                parsedApps.push(row as Record<string, unknown>);
              }
            }
          }
          if (Array.isArray(obj.capacityConfigs)) {
            for (const c of obj.capacityConfigs) {
              if (c && typeof c === 'object') {
                const co = c as Record<string, unknown>;
                const yr = Number(co.year);
                if (Number.isInteger(yr) && yr >= 2024 && yr <= 2035 && co.slots && typeof co.slots === 'object') {
                  parsedCaps.push({
                    year: yr,
                    slots: co.slots as Record<string, number>,
                  });
                }
              }
            }
          }
        }
      } else if (format === 'csv') {
        const rows = parseCsvRows(content);
        if (rows.length < 2) {
          return res.status(400).json({ error: 'EMPTY_CSV', message: 'CSV file contains no data rows.' });
        }
        const headers = rows[0].map((h) => h.trim().toLowerCase());
        for (let i = 1; i < rows.length; i += 1) {
          const obj: Record<string, unknown> = {};
          for (let j = 0; j < headers.length; j += 1) {
            obj[headers[j]] = stripLeadingQuoteEscape(rows[i][j] ?? '');
          }
          parsedApps.push(obj);
        }
      } else if (format === 'xlsx') {
        const buf = Buffer.from(content, 'base64');
        let sheets: Array<{ name: string; rows: string[][] }>;
        try {
          sheets = parseXlsxWorkbook(buf);
        } catch (err) {
          return res.status(400).json({
            error: 'INVALID_XLSX',
            message:
              err instanceof Error
                ? err.message
                : 'Malformed or unsupported XLSX file.',
          });
        }

        const appSheet =
          sheets.find((s) => s.name.toLowerCase() === 'applications') ||
          sheets[0];
        if (!appSheet || appSheet.rows.length < 2) {
          return res.status(400).json({
            error: 'EMPTY_XLSX',
            message: 'No data rows found in XLSX file.',
          });
        }
        const headers = appSheet.rows[0].map((h) =>
          String(h ?? '')
            .trim()
            .toLowerCase(),
        );
        for (let r = 1; r < appSheet.rows.length; r += 1) {
          const rowVals = appSheet.rows[r];
          const obj: Record<string, unknown> = {};
          for (let c = 0; c < headers.length; c += 1) {
            const key = headers[c];
            if (!key) continue;
            obj[key] = rowVals[c] ?? '';
          }
          if (Object.keys(obj).length > 0) parsedApps.push(obj);
        }

        const capSheet = sheets.find(
          (s) => s.name.toLowerCase() === 'capacities',
        );
        if (capSheet && capSheet.rows.length >= 2) {
          for (let r = 1; r < capSheet.rows.length; r += 1) {
            const yr = Number(capSheet.rows[r][0]);
            const slotsStr = String(capSheet.rows[r][1] ?? '{}');
            if (Number.isInteger(yr) && yr >= 2024 && yr <= 2035) {
              try {
                const slots = JSON.parse(slotsStr);
                if (slots && typeof slots === 'object') {
                  parsedCaps.push({ year: yr, slots });
                }
              } catch {
                // Skip invalid capacity row
              }
            }
          }
        }
      }

      const cappedApps = parsedApps.slice(0, 500);
      let importedApplications = 0;
      let skippedRows = 0;
      let importedCapacities = 0;

      await withTransaction(async (client) => {
        for (const raw of cappedApps) {
          const fullName = String(raw.fullName ?? raw.full_name ?? '').trim().slice(0, 150);
          if (fullName.length < 2) {
            skippedRows += 1;
            continue;
          }
          const rawId = String(raw.id ?? '').trim().slice(0, 80);
          const id = rawId || generateSecureId('imp');
          const rawRef = String(raw.referenceCode ?? raw.reference_code ?? '').trim().slice(0, 40);
          const referenceCode =
            rawRef ||
            `MUH-IMP-${generateSecureId('').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`;
          const rawStatus = String(raw.status ?? 'under_review') as ApplicationStatus;
          const status: ApplicationStatus = VALID_STATUSES.has(rawStatus)
            ? rawStatus
            : 'under_review';
          const idType =
            String(raw.idType ?? raw.id_type ?? 'national_id') === 'passport'
              ? 'passport'
              : 'national_id';
          const nationalIdOrPassport = String(
            raw.nationalIdOrPassport ?? raw.national_id_or_passport ?? '',
          )
            .trim()
            .slice(0, 30);
          const mobilePhone =
            String(raw.mobilePhone ?? raw.mobile_phone ?? '')
              .replace(/\D/g, '')
              .slice(0, 20) || '01000000000';
          const residenceAddress = String(
            raw.residenceAddress ?? raw.residence_address ?? 'غير محدد',
          )
            .trim()
            .slice(0, 300);
          const rawLoc = String(
            raw.universityLocation ?? raw.university_location ?? 'inside_egypt',
          ) as UniversityLocation;
          const universityLocation: UniversityLocation = VALID_UNIV_LOC.has(rawLoc)
            ? rawLoc
            : 'inside_egypt';
          const rawType = String(
            raw.universityType ?? raw.university_type ?? 'public',
          ) as UniversityType;
          const universityType: UniversityType = VALID_UNIV_TYPE.has(rawType)
            ? rawType
            : 'public';
          const universityName = String(
            raw.universityName ?? raw.university_name ?? 'غير محدد',
          )
            .trim()
            .slice(0, 150);
          const graduationYear = String(
            raw.graduationYear ?? raw.graduation_year ?? '2025',
          )
            .trim()
            .slice(0, 10);
          const rawGrade = String(raw.grade ?? 'very_good') as GradeType;
          const grade: GradeType = VALID_GRADES.has(rawGrade) ? rawGrade : 'very_good';
          const cumulativeTotal = String(
            raw.cumulativeTotal ?? raw.cumulative_total ?? '',
          )
            .trim()
            .slice(0, 40);
          const cumulativePercentage = String(
            raw.cumulativePercentage ?? raw.cumulative_percentage ?? '',
          )
            .trim()
            .slice(0, 20);
          const internshipSystem: InternshipSystem =
            String(raw.internshipSystem ?? raw.internship_system ?? '5+2') === '6+1'
              ? '6+1'
              : '5+2';
          const rawYr = String(raw.trainingYear ?? raw.training_year ?? 'year1');
          const trainingYear: TrainingYear =
            internshipSystem === '6+1'
              ? 'none'
              : rawYr === 'year2'
                ? 'year2'
                : 'year1';

          const requestedSpecialties = sanitizeRequestedList(
            raw.requestedSpecialties ?? raw.requested_specialties_json,
          );
          const totalRequestedMonths = requestedSpecialties.reduce(
            (sum, s) => sum + s.durationMonths,
            0,
          );
          const notes = String(raw.notes ?? '').slice(0, 2000);
          const adminNotes = String(raw.adminNotes ?? raw.admin_notes ?? '').slice(0, 1500);
          const allDocsRaw = raw.allDocumentsVerified ?? raw.all_documents_verified;
          const allDocumentsVerified =
            allDocsRaw === true || String(allDocsRaw).toLowerCase() === 'true';
          const isDemoRaw = raw.isDemo ?? raw.is_demo;
          const isDemo =
            isDemoRaw === true || String(isDemoRaw).toLowerCase() === 'true';

          await client.query(
            `INSERT INTO applications (
              id, applicant_uid, applicant_email, reference_code, status,
              full_name, id_type, national_id_or_passport, residence_address,
              has_location, location_lat, location_lng, mobile_phone,
              university_location, university_type, university_name,
              graduation_year, grade, cumulative_total, internship_system,
              training_year, cumulative_percentage, declaration_accepted,
              notes, photo_preview_url, previous_major_specialties,
              previous_other_specialties, requested_specialties, total_requested_months,
              all_documents_verified, admin_notes, reviewed_by, is_demo
            ) VALUES (
              $1, $2, $3, $4, $5,
              $6, $7, $8, $9,
              FALSE, 0, 0, $10,
              $11, $12, $13,
              $14, $15, $16, $17,
              $18, $19, TRUE,
              $20, '', '[]'::jsonb,
              '[]'::jsonb, $21::jsonb, $22,
              $23, $24, $25, $26
            )
            ON CONFLICT (id) DO UPDATE SET
              status = EXCLUDED.status,
              full_name = EXCLUDED.full_name,
              id_type = EXCLUDED.id_type,
              national_id_or_passport = EXCLUDED.national_id_or_passport,
              residence_address = EXCLUDED.residence_address,
              mobile_phone = EXCLUDED.mobile_phone,
              university_location = EXCLUDED.university_location,
              university_type = EXCLUDED.university_type,
              university_name = EXCLUDED.university_name,
              graduation_year = EXCLUDED.graduation_year,
              grade = EXCLUDED.grade,
              cumulative_total = EXCLUDED.cumulative_total,
              internship_system = EXCLUDED.internship_system,
              training_year = EXCLUDED.training_year,
              cumulative_percentage = EXCLUDED.cumulative_percentage,
              notes = EXCLUDED.notes,
              requested_specialties = EXCLUDED.requested_specialties,
              total_requested_months = EXCLUDED.total_requested_months,
              all_documents_verified = EXCLUDED.all_documents_verified,
              admin_notes = EXCLUDED.admin_notes,
              is_demo = EXCLUDED.is_demo,
              updated_at = NOW()`,
            [
              id,
              admin.uid,
              admin.email.slice(0, 160),
              referenceCode,
              status,
              fullName,
              idType,
              nationalIdOrPassport,
              residenceAddress,
              mobilePhone,
              universityLocation,
              universityType,
              universityName,
              graduationYear,
              grade,
              cumulativeTotal,
              internshipSystem,
              trainingYear,
              cumulativePercentage,
              notes,
              JSON.stringify(requestedSpecialties),
              totalRequestedMonths,
              allDocumentsVerified,
              adminNotes,
              admin.email,
              isDemo,
            ],
          );
          importedApplications += 1;
        }

        for (const cap of parsedCaps) {
          const cleanSlots: Record<string, number> = {};
          for (const [k, v] of Object.entries(cap.slots)) {
            if (k.length <= 120) {
              const num = Math.floor(Number(v));
              if (!Number.isNaN(num) && num >= 0 && num <= 500) {
                cleanSlots[k] = num;
              }
            }
          }
          await client.query(
            `INSERT INTO capacity_configs (year, slots, occupied, updated_by, updated_at)
             VALUES ($1, $2::jsonb, '{}'::jsonb, $3, NOW())
             ON CONFLICT (year) DO UPDATE SET
               slots = EXCLUDED.slots,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW()`,
            [cap.year, JSON.stringify(cleanSlots), admin.email],
          );
          importedCapacities += 1;
        }

        await recalculateAndSyncOccupied(client, admin.email);
      });

      return res.json({
        ok: true,
        importedApplications,
        skippedRows,
        importedCapacities,
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/admin/db/import');
    }
  });

  // 10. Demo Data Summary & Current Demo Records
  app.get('/api/admin/demo/summary', requireDemo, async (_req, res) => {
    try {
      const { summary } = await computeDemoCapacityContext(sanitizeAvailableTraining);
      const demoRows = await dbQuery(
        `SELECT * FROM applications WHERE is_demo = TRUE ORDER BY created_at DESC LIMIT 250`,
      );
      return res.json({
        summary,
        demoApplications: demoRows.rows.map(mapApplicationRow),
      });
    } catch (err) {
      return handleRouteError(res, err, 'GET /api/admin/demo/summary');
    }
  });

  // 11. Generate Capacity-Aware & Availability-Aware Demo Applicants
  app.post('/api/admin/demo/generate', requireDemo, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      const requestedCount = Math.max(1, Math.min(100, Math.floor(Number(req.body?.count) || 6)));
      const systemMode = ['mixed', '5+2', '6+1'].includes(String(req.body?.systemMode))
        ? String(req.body.systemMode)
        : 'mixed';
      const statusMode = ['mixed', 'under_review', 'accepted'].includes(
        String(req.body?.statusMode),
      )
        ? String(req.body.statusMode)
        : 'mixed';
      const respectCapacity = req.body?.respectCapacity !== false;

      const { availability, capByYear } = await computeDemoCapacityContext(
        sanitizeAvailableTraining,
      );

      // Build live slot pool strictly respecting available_training + capacity_configs
      interface LiveSlot {
        specialtyId: string;
        durationMonths: 2 | 3;
        isYear1: boolean;
        year: number;
        periodId: string;
        startDate: string;
        endDate: string;
        remaining: number; // Infinity when capacity is not explicitly limited
      }

      const liveSlots: LiveSlot[] = [];
      for (const sp of SPECIALTIES) {
        const allowedYears = getAllowedYearsForSpecialty(sp.id, availability);
        for (const yr of allowedYears) {
          const allowedPeriods = getAllowedPeriodsForSpecialtyAndYear(
            sp.id,
            yr,
            availability,
          );
          const cap = capByYear.get(yr);
          for (const p of allowedPeriods) {
            const key = getSlotKey(sp.id, p.id);
            const maxCap = cap?.slots?.[key];
            const occ = cap?.occupied?.[key] || 0;
            let remaining = Number.POSITIVE_INFINITY;
            if (typeof maxCap === 'number') {
              if (maxCap <= 0) continue; // Explicitly closed slot
              remaining = respectCapacity ? Math.max(0, maxCap - occ) : Number.POSITIVE_INFINITY;
              if (remaining <= 0) continue;
            }
            const { startDate, endDate } = getOfficialPeriodDates(p.id, yr);
            liveSlots.push({
              specialtyId: sp.id,
              durationMonths: sp.durationMonths,
              isYear1: sp.group === 'core4',
              year: yr,
              periodId: p.id,
              startDate,
              endDate,
              remaining,
            });
          }
        }
      }

      if (liveSlots.length === 0) {
        return res.status(400).json({
          error: 'NO_AVAILABLE_SLOTS',
          message:
            'No open training periods or remaining seats are available under current Settings & Capacity.',
        });
      }

      const pickRandom = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

      let inserted = 0;
      let skippedDueToCapacity = 0;

      await withTransaction(async (client) => {
        for (let i = 0; i < requestedCount; i += 1) {
          const availableNow = liveSlots.filter((s) => s.remaining > 0);
          if (availableNow.length === 0) {
            skippedDueToCapacity += 1;
            continue;
          }

          const hasY1 = availableNow.some((s) => s.isYear1);
          const hasY2 = availableNow.some((s) => !s.isYear1);

          let internshipSystem: InternshipSystem =
            systemMode === '6+1'
              ? '6+1'
              : systemMode === '5+2'
                ? '5+2'
                : i % 4 === 3
                  ? '6+1'
                  : '5+2';

          let trainingYear: TrainingYear = 'none';
          if (internshipSystem === '5+2') {
            if (hasY1 && hasY2) {
              trainingYear = i % 2 === 0 ? 'year1' : 'year2';
            } else if (hasY1) {
              trainingYear = 'year1';
            } else if (hasY2) {
              trainingYear = 'year2';
            } else {
              internshipSystem = '6+1';
              trainingYear = 'none';
            }
          }

          const eligiblePool = availableNow.filter((s) => {
            if (internshipSystem === '6+1') return true;
            return trainingYear === 'year1' ? s.isYear1 : !s.isYear1;
          });

          if (eligiblePool.length === 0) {
            skippedDueToCapacity += 1;
            continue;
          }

          // Pick 1..max non-overlapping, unique specialties within 6 months
          const maxCount =
            internshipSystem === '5+2'
              ? trainingYear === 'year1'
                ? 2
                : 3
              : 3;
          const desiredRotations = Math.min(maxCount, Math.random() < 0.65 ? 2 : 1);
          const chosenSlots: LiveSlot[] = [];
          const usedSpecIds = new Set<string>();
          let monthsUsed = 0;

          // Shuffle a shallow copy of eligiblePool for balanced distribution across specialties & periods
          const shuffled = [...eligiblePool].sort(() => Math.random() - 0.5);
          for (const slot of shuffled) {
            if (chosenSlots.length >= desiredRotations) break;
            if (slot.remaining <= 0) continue;
            if (usedSpecIds.has(slot.specialtyId)) continue;
            if (monthsUsed + slot.durationMonths > 6) continue;
            const overlaps = chosenSlots.some(
              (c) =>
                (c.year === slot.year && c.periodId === slot.periodId) ||
                (c.startDate <= slot.endDate && slot.startDate <= c.endDate),
            );
            if (overlaps) continue;
            chosenSlots.push(slot);
            usedSpecIds.add(slot.specialtyId);
            monthsUsed += slot.durationMonths;
          }

          if (chosenSlots.length === 0) {
            skippedDueToCapacity += 1;
            continue;
          }

          const status: ApplicationStatus =
            statusMode === 'accepted'
              ? 'accepted'
              : statusMode === 'under_review'
                ? 'under_review'
                : (['accepted', 'under_review', 'under_review', 'incomplete_documents', 'rejected'] as ApplicationStatus[])[
                    i % 5
                  ];

          // Reserve seats in our in-memory slot pool when respecting capacity
          for (const s of chosenSlots) {
            if (Number.isFinite(s.remaining)) {
              s.remaining = Math.max(0, s.remaining - 1);
            }
          }

          const isIntl = i % 7 === 6;
          const fullName = isIntl
            ? DEMO_NAMES_INTL[i % DEMO_NAMES_INTL.length]
            : DEMO_NAMES_AR[(i + Math.floor(Math.random() * DEMO_NAMES_AR.length)) % DEMO_NAMES_AR.length];
          const idType = isIntl ? 'passport' : 'national_id';
          const randSuffix = String(100000 + Math.floor(Math.random() * 899999));
          const nationalIdOrPassport = isIntl
            ? `P${randSuffix}INTL`
            : `3010${String(10 + (i % 19))}${String(11 + (i % 18))}${randSuffix}`.slice(0, 14);
          const univPool = isIntl
            ? DEMO_UNIVERSITIES.filter((u) => u.location === 'outside_egypt')
            : DEMO_UNIVERSITIES.filter((u) => u.location === 'inside_egypt');
          const univ = pickRandom(univPool);
          const resLoc = pickRandom(DEMO_RESIDENCES);
          const gradeObj = pickRandom(DEMO_GRADES);
          const phone = `01${(i % 3) === 0 ? '0' : (i % 3) === 1 ? '1' : '2'}${String(10000000 + Math.floor(Math.random() * 89999999))}`;
          const allVerified = status === 'accepted' || status === 'rejected';
          const docReview = {
            graduationCertificate: allVerified,
            personalPhoto: allVerified,
            nationalIdFront: allVerified,
            nationalIdBack: allVerified,
            previousInternshipStatement: allVerified,
            noteAttachments: allVerified,
          };

          const requestedSpecialties: RequestedTrainingEntry[] = chosenSlots.map((s) => ({
            specialtyId: s.specialtyId,
            durationMonths: s.durationMonths,
            year: s.year,
            periodId: s.periodId,
            startDate: s.startDate,
            endDate: s.endDate,
          }));

          const id = generateSecureId('demo');
          const referenceCode = `MUH-DEMO-${generateSecureId('')
            .replace(/[^a-zA-Z0-9]/g, '')
            .slice(-6)
            .toUpperCase()}`;

          await client.query(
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
              TRUE, $10, $11, $12,
              $13, $14, $15,
              $16, $17, $18, $19,
              $20, $21, TRUE,
              $22, '', '[]'::jsonb,
              '[]'::jsonb, $23::jsonb, $24,
              $25::jsonb, $26, $27, $28, TRUE
            )`,
            [
              id,
              admin.uid,
              admin.email.slice(0, 160),
              referenceCode,
              status,
              fullName,
              idType,
              nationalIdOrPassport,
              resLoc.address,
              resLoc.lat,
              resLoc.lng,
              phone,
              univ.location,
              univ.type,
              univ.name,
              i % 3 === 0 ? '2024' : '2025',
              gradeObj.grade,
              gradeObj.total,
              internshipSystem,
              trainingYear,
              gradeObj.pct,
              'بيان متقدم تجريبي مُنشأ تلقائياً وفق الفترات والسعات المتاحة.',
              JSON.stringify(requestedSpecialties),
              monthsUsed,
              JSON.stringify(docReview),
              allVerified,
              status === 'accepted'
                ? 'تم القبول التجريبي ضمن السعة المتاحة.'
                : status === 'incomplete_documents'
                  ? 'يرجى استكمال المستندات.'
                  : '',
              status === 'under_review' ? '' : admin.email,
            ],
          );
          inserted += 1;
        }
        await recalculateAndSyncOccupied(client, admin.email);
      });

      const refreshed = await computeDemoCapacityContext(sanitizeAvailableTraining);
      const demoRows = await dbQuery(
        `SELECT * FROM applications WHERE is_demo = TRUE ORDER BY created_at DESC LIMIT 250`,
      );

      return res.json({
        ok: true,
        inserted,
        requestedCount,
        skippedDueToCapacity,
        summary: refreshed.summary,
        demoApplications: demoRows.rows.map(mapApplicationRow),
      });
    } catch (err) {
      return handleRouteError(res, err, 'POST /api/admin/demo/generate');
    }
  });

  // 12. Clear All Demo Data
  app.delete('/api/admin/demo/clear', requireDemo, async (req: AuthedRequest, res) => {
    try {
      const admin = req.user!;
      let deleted = 0;
      await withTransaction(async (client) => {
        const r = await client.query<{ applicant_uid: string }>(
          `DELETE FROM applications WHERE is_demo = TRUE RETURNING applicant_uid`,
        );
        deleted = r.rowCount ?? 0;
        const uids = Array.from(new Set(r.rows.map((row) => row.applicant_uid).filter(Boolean)));
        if (uids.length > 0) {
          await client.query(
            `DELETE FROM users
             WHERE id = ANY($1::text[])
               AND role = 'applicant'
               AND NOT EXISTS (SELECT 1 FROM applications WHERE applicant_uid = users.id)`,
            [uids],
          );
        }
        await recalculateAndSyncOccupied(client, admin.email);
      });
      const refreshed = await computeDemoCapacityContext(sanitizeAvailableTraining);
      return res.json({
        ok: true,
        deleted,
        summary: refreshed.summary,
        demoApplications: [],
      });
    } catch (err) {
      return handleRouteError(res, err, 'DELETE /api/admin/demo/clear');
    }
  });
}
