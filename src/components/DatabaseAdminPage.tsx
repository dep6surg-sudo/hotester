import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Edit3,
  FileJson,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { SPECIALTY_BY_ID } from '../data/specialties';
import { STATUS_LABELS } from '../data/translations';
import {
  adminClearDatabase,
  adminDeleteDatabaseRecord,
  exportDatabaseBackup,
  fetchDatabaseOverview,
  fetchDatabaseRecords,
  importDatabaseBackup,
  testDatabaseConnection,
} from '../services/apiService';
import type {
  DatabaseConnectionTestResult,
  DatabaseOverviewMetrics,
  InternshipApplication,
  Language,
} from '../types/portal';
import { AdminApplicationEditorModal } from './AdminApplicationEditorModal';

interface DatabaseAdminPageProps {
  lang: Language;
  onDataChanged?: () => void;
}

type BrowseTable = 'applications' | 'users' | 'capacity_configs';

interface SafeUserRow {
  id: string;
  email: string;
  fullName: string;
  role: string;
  createdAt: string;
}

interface CapacityRow {
  year: number;
  slots: Record<string, number>;
  occupied: Record<string, number>;
  updatedBy: string;
  updatedAt: string;
}

export const DatabaseAdminPage: React.FC<DatabaseAdminPageProps> = ({
  lang,
  onDataChanged,
}) => {
  const ar = lang === 'ar';

  const [overview, setOverview] = useState<DatabaseOverviewMetrics | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  // Connection speed test
  const [testingConn, setTestingConn] = useState(false);
  const [connTest, setConnTest] = useState<DatabaseConnectionTestResult | null>(
    null,
  );

  // Expanded schema table inspection
  const [expandedTable, setExpandedTable] = useState<string | null>('applications');

  // Data Explorer state
  const [activeTable, setActiveTable] = useState<BrowseTable>('applications');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [demoFilter, setDemoFilter] = useState<'all' | 'real' | 'demo'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [appRecords, setAppRecords] = useState<InternshipApplication[]>([]);
  const [userRecords, setUserRecords] = useState<SafeUserRow[]>([]);
  const [capRecords, setCapRecords] = useState<CapacityRow[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecord, setEditingRecord] =
    useState<InternshipApplication | null>(null);

  // Backup Export / Import state
  const [exportingFormat, setExportingFormat] = useState<
    'xlsx' | 'csv' | 'json' | null
  >(null);
  const [importing, setImporting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Clear All / Date Range Modal
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearScope, setClearScope] = useState<
    'applications_all' | 'applications_range' | 'demo_only' | 'capacities_all'
  >('applications_all');
  const [clearConfirmInput, setClearConfirmInput] = useState('');
  const [clearing, setClearing] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError('');
    try {
      const data = await fetchDatabaseOverview();
      setOverview(data);
    } catch (err) {
      setOverviewError(
        err instanceof Error
          ? err.message
          : ar
            ? 'تعذر تحميل مؤشرات قاعدة البيانات.'
            : 'Failed to load database overview.',
      );
    } finally {
      setLoadingOverview(false);
    }
  }, [ar]);

  const loadRecords = useCallback(async () => {
    setLoadingRecords(true);
    try {
      if (activeTable === 'applications') {
        const res = await fetchDatabaseRecords<InternshipApplication>({
          table: 'applications',
          from: fromDate || undefined,
          to: toDate || undefined,
          search: searchQuery.trim() || undefined,
          demoFilter,
        });
        setAppRecords(res.records);
      } else if (activeTable === 'users') {
        const res = await fetchDatabaseRecords<SafeUserRow>({
          table: 'users',
          from: fromDate || undefined,
          to: toDate || undefined,
          search: searchQuery.trim() || undefined,
        });
        setUserRecords(res.records);
      } else {
        const res = await fetchDatabaseRecords<CapacityRow>({
          table: 'capacity_configs',
        });
        setCapRecords(res.records);
      }
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر جلب السجلات.'
              : 'Failed to load records.',
      });
    } finally {
      setLoadingRecords(false);
    }
  }, [activeTable, fromDate, toDate, demoFilter, searchQuery, ar]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setFeedbackMsg(null);
    try {
      const result = await testDatabaseConnection();
      setConnTest(result);
      if (result.ok) {
        void loadOverview();
      }
    } catch (err) {
      setConnTest({
        ok: false,
        pingLatencyMs: 0,
        queryLatencyMs: 0,
        serverTime: new Date().toISOString(),
        serverVersion: '',
        error: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const applyDatePreset = (preset: 'all' | '7d' | '30d' | 'month') => {
    const today = new Date();
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === '7d') {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      setFromDate(fmt(start));
      setToDate(fmt(today));
      return;
    }
    if (preset === '30d') {
      const start = new Date(today);
      start.setDate(today.getDate() - 29);
      setFromDate(fmt(start));
      setToDate(fmt(today));
      return;
    }
    const startMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    setFromDate(fmt(startMonth));
    setToDate(fmt(today));
  };

  const handleDeleteRecord = async (table: BrowseTable, id: string) => {
    setFeedbackMsg(null);
    try {
      await adminDeleteDatabaseRecord(table, id);
      setConfirmDeleteId(null);
      setFeedbackMsg({
        type: 'success',
        text: ar ? 'تم حذف السجل بنجاح.' : 'Record deleted successfully.',
      });
      await Promise.all([loadOverview(), loadRecords()]);
      onDataChanged?.();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر حذف السجل.'
              : 'Failed to delete record.',
      });
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv' | 'json') => {
    setExportingFormat(format);
    setFeedbackMsg(null);
    try {
      const { blob, filename } = await exportDatabaseBackup({
        format,
        from: fromDate || undefined,
        to: toDate || undefined,
        demoFilter,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedbackMsg({
        type: 'success',
        text: ar
          ? `تم تصدير النسخة الاحتياطية بصيغة ${format.toUpperCase()} بنجاح.`
          : `Exported ${format.toUpperCase()} backup successfully.`,
      });
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر تصدير النسخة الاحتياطية.'
              : 'Backup export failed.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setFeedbackMsg(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['xlsx', 'csv', 'json'].includes(ext)) {
      setFeedbackMsg({
        type: 'error',
        text: ar
          ? 'الصيغ المدعومة للاستيراد هي XLSX أو CSV أو JSON فقط.'
          : 'Supported import formats are XLSX, CSV, and JSON only.',
      });
      return;
    }

    setImporting(true);
    try {
      let content = '';
      if (ext === 'xlsx') {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]);
        }
        content = btoa(binary);
      } else {
        content = await file.text();
      }

      const res = await importDatabaseBackup({
        format: ext as 'xlsx' | 'csv' | 'json',
        content,
      });
      setFeedbackMsg({
        type: 'success',
        text: ar
          ? `تم الاستيراد بنجاح: ${res.importedApplications} سجل متقدم، ${res.importedCapacities} جدول سعة (تم تخطي ${res.skippedRows} صف غير مكتمل).`
          : `Import completed: ${res.importedApplications} applications, ${res.importedCapacities} capacity tables (${res.skippedRows} skipped).`,
      });
      await Promise.all([loadOverview(), loadRecords()]);
      onDataChanged?.();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر استيراد الملف.'
              : 'Failed to import backup file.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleExecuteClear = async () => {
    if (clearConfirmInput.trim() !== 'CLEAR') return;
    setClearing(true);
    setFeedbackMsg(null);
    try {
      const res = await adminClearDatabase({
        scope: clearScope,
        confirmText: 'CLEAR',
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setClearModalOpen(false);
      setClearConfirmInput('');
      setFeedbackMsg({
        type: 'success',
        text: ar
          ? `تم المسح بنجاح (${res.deleted} سجل).`
          : `Cleared ${res.deleted} record(s) successfully.`,
      });
      await Promise.all([loadOverview(), loadRecords()]);
      onDataChanged?.();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر تنفيذ عملية المسح.'
              : 'Failed to clear records.',
      });
    } finally {
      setClearing(false);
    }
  };

  const tableDisplayName: Record<string, { ar: string; en: string }> = {
    applications: { ar: 'طلبات أطباء الامتياز', en: 'Applications' },
    application_documents: { ar: 'المستندات المرفقة', en: 'Application Documents' },
    capacity_configs: { ar: 'جداول السعة التدريبية', en: 'Capacity Configs' },
    portal_settings: { ar: 'إعدادات البوابة', en: 'Portal Settings' },
    users: { ar: 'حسابات المستخدمين', en: 'User Accounts' },
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 [text-wrap:balance]">
            {ar
              ? 'إعدادات ومؤشرات قاعدة البيانات'
              : 'Database Settings & Live Metrics'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {ar
              ? 'مراقبة الاتصال وسرعة الاستجابة، استعراض الجداول والحقول، تعديل البيانات، والنسخ الاحتياطي (XLSX / CSV / JSON).'
              : 'Monitor Neon PostgreSQL speed & health, inspect tables & fields, manage records, and export/import backups.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testingConn}
            onClick={handleTestConnection}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Zap className="w-4 h-4" />
            <span>
              {testingConn
                ? ar
                  ? 'جاري اختبار الاتصال...'
                  : 'Testing connection...'
                : ar
                  ? 'اختبار الاتصال وسرعته'
                  : 'Test Connection & Speed'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              void loadOverview();
              void loadRecords();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingOverview || loadingRecords ? 'animate-spin' : ''}`}
            />
            <span>{ar ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-xs underline shrink-0"
          >
            {ar ? 'إخفاء' : 'Dismiss'}
          </button>
        </div>
      )}

      {overviewError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900">
          {overviewError}
        </div>
      )}

      {/* Live Connection Test Readout */}
      {connTest && (
        <div
          className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
            connTest.ok
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs">
            {connTest.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span className="font-bold">
              {connTest.ok
                ? ar
                  ? 'اختبار الاتصال ناجح'
                  : 'Connection test succeeded'
                : ar
                  ? 'فشل الاتصال بقاعدة البيانات'
                  : 'Database connection failed'}
            </span>
            {connTest.ok ? (
              <span className="text-slate-600 font-mono-tabular">
                {ar ? 'زمن الاستجابة (Ping):' : 'Ping:'}{' '}
                <strong>{connTest.pingLatencyMs} ms</strong>
                {' · '}
                {ar ? 'زمن الاستعلام:' : 'Query:'}{' '}
                <strong>{connTest.queryLatencyMs} ms</strong>
                {' · '}
                {connTest.serverVersion}
              </span>
            ) : (
              <span className="text-red-800">{connTest.error}</span>
            )}
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-500">
            {new Date(connTest.serverTime).toLocaleTimeString(
              ar ? 'ar-EG' : 'en-GB',
            )}
          </span>
        </div>
      )}

      {/* 4-Column Database KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'حالة وسرعة الاتصال' : 'Connection & Speed'}</span>
            <Activity className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {loadingOverview
              ? '—'
              : overview?.connected
                ? `${overview.latencyMs} ms`
                : ar
                  ? 'غير متصل'
                  : 'Offline'}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {overview
              ? `${overview.connected ? (ar ? 'متصل · SSL مفعّل' : 'Connected · SSL on') : ''} · ${overview.hostHint || 'Neon'}`
              : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'حجم قاعدة البيانات' : 'Database Storage'}</span>
            <HardDrive className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {loadingOverview ? '—' : overview?.databaseSizePretty ?? '0 B'}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {overview
              ? `${overview.databaseName} · ${overview.serverVersion}`
              : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'إجمالي الطلبات' : 'Total Applications'}</span>
            <Database className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {loadingOverview ? '—' : overview?.totals.applications ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 font-mono-tabular">
            {overview
              ? ar
                ? `حقيقي: ${overview.totals.realApplications} · تجريبي: ${overview.totals.demoApplications}`
                : `Real: ${overview.totals.realApplications} · Demo: ${overview.totals.demoApplications}`
              : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'الاتصالات والمرفقات' : 'Connections & Docs'}</span>
            <FileText className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {loadingOverview
              ? '—'
              : `${overview?.activeConnections ?? 0} / ${overview?.totals.documents ?? 0}`}
          </div>
          <div className="text-[11px] text-slate-500 font-mono-tabular">
            {overview
              ? ar
                ? `المستخدمون: ${overview.totals.users} · سنوات السعة: ${overview.totals.capacityYears}`
                : `Users: ${overview.totals.users} · Capacity yrs: ${overview.totals.capacityYears}`
              : '—'}
          </div>
        </div>
      </div>

      {/* Section 1: Tables, Fields & Indicators */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {ar ? 'الجداول والحقول ومؤشراتها' : 'Tables, Schema Fields & Metrics'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {ar
                ? 'اضغط على أي جدول لاستعراض حقوله وأنواع البيانات المخزنة به.'
                : 'Expand any table to inspect its live columns, PostgreSQL types, and defaults.'}
            </p>
          </div>
          {overview && (
            <span className="text-[11px] font-mono-tabular text-slate-500">
              {ar ? 'آخر فحص:' : 'Last checked:'}{' '}
              {new Date(overview.checkedAt).toLocaleTimeString(
                ar ? 'ar-EG' : 'en-GB',
              )}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 text-start font-semibold">
                  {ar ? 'الجدول' : 'Table'}
                </th>
                <th className="py-2.5 px-4 text-start font-semibold">
                  {ar ? 'عدد السجلات' : 'Rows'}
                </th>
                <th className="py-2.5 px-4 text-start font-semibold">
                  {ar ? 'الحجم' : 'Size'}
                </th>
                <th className="py-2.5 px-4 text-start font-semibold">
                  {ar ? 'عدد الحقول' : 'Fields'}
                </th>
                <th className="py-2.5 px-4 text-start font-semibold">
                  {ar ? 'آخر تحديث' : 'Last Updated'}
                </th>
                <th className="py-2.5 px-4 text-end font-semibold">
                  {ar ? 'الحقول' : 'Schema'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(overview?.tables || []).map((tbl) => {
                const isOpen = expandedTable === tbl.tableName;
                const label = tableDisplayName[tbl.tableName];
                return (
                  <React.Fragment key={tbl.tableName}>
                    <tr className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {label ? (ar ? label.ar : label.en) : tbl.tableName}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-500">
                          {tbl.tableName}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular font-semibold text-slate-900">
                        {tbl.rowCount}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-700">
                        {tbl.sizePretty}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-700">
                        {tbl.columns.length}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-500">
                        {tbl.latestUpdatedAt
                          ? new Date(tbl.latestUpdatedAt).toLocaleString(
                              ar ? 'ar-EG' : 'en-GB',
                            )
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTable(isOpen ? null : tbl.tableName)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap"
                        >
                          <span>{ar ? 'الحقول' : 'Fields'}</span>
                          {isOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={6} className="p-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {tbl.columns.map((col) => (
                              <div
                                key={col.name}
                                className="px-3 py-2 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="font-mono-tabular font-semibold text-slate-800 truncate">
                                  {col.name}
                                </span>
                                <span className="font-mono-tabular text-slate-500 shrink-0">
                                  {col.dataType}
                                  {!col.nullable ? ' · NOT NULL' : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Backup Export, Import & Clear Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {ar
                ? 'النسخ الاحتياطي والاستيراد ومسح البيانات'
                : 'Backup Export, Import & Data Reset'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {ar
                ? 'يُطبّق فلتر الفترة الزمنية ونوع السجلات (أدناه) تلقائياً عند التصدير أو المسح لفترة محددة.'
                : 'Active date-range and record-type filters below apply automatically to backup exports and range clears.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setClearScope(
                fromDate || toDate ? 'applications_range' : 'applications_all',
              );
              setClearConfirmInput('');
              setClearModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{ar ? 'مسح البيانات / الكل' : 'Clear Data / All'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Export Backups */}
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-800">
              {ar ? 'تصدير نسخة احتياطية' : 'Export Backup'}
              {(fromDate || toDate) && (
                <span className="font-normal text-teal-800 ms-2 font-mono-tabular">
                  ({fromDate || '...'} → {toDate || '...'})
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport('xlsx')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>
                  {exportingFormat === 'xlsx'
                    ? ar
                      ? 'جاري التصدير...'
                      : 'Exporting...'
                    : ar
                      ? 'تصدير Excel (XLSX)'
                      : 'Export XLSX'}
                </span>
              </button>
              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport('csv')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{ar ? 'تصدير CSV' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport('json')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>{ar ? 'تصدير JSON' : 'Export JSON'}</span>
              </button>
            </div>
          </div>

          {/* Import Backups */}
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-800">
              {ar
                ? 'استيراد نسخة احتياطية (XLSX / CSV / JSON)'
                : 'Import Backup (XLSX / CSV / JSON)'}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {importing
                    ? ar
                      ? 'جاري الاستيراد...'
                      : 'Importing...'
                    : ar
                      ? 'اختيار ملف للاستيراد'
                      : 'Choose Backup File'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv,.json"
                  disabled={importing}
                  className="hidden"
                  onChange={(e) => {
                    void handleImportFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              <span className="text-[11px] text-slate-500">
                {ar
                  ? 'يتم دمج وتحديث السجلات تلقائياً بدون فقدان البيانات الحالية.'
                  : 'Upserts matching records safely without wiping existing data.'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Data Explorer, Date Filters & CRUD */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'applications', ar: 'الطلبات', en: 'Applications' },
                  { id: 'users', ar: 'المستخدمون', en: 'Users' },
                  { id: 'capacity_configs', ar: 'السعة التدريبية', en: 'Capacities' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTable(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    activeTable === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ar ? tab.ar : tab.en}
                </button>
              ))}
            </div>

            {activeTable === 'applications' && (
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(null);
                  setEditorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{ar ? 'إضافة سجل جديد' : 'Add Record'}</span>
              </button>
            )}
          </div>

          {/* Filters Row (Date Range + Presets + Demo Filter + Search) */}
          {activeTable !== 'capacity_configs' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {ar ? 'بحث' : 'Search'}
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      ar ? 'الاسم، الرقم المرجعي، الهوية...' : 'Name, Ref, ID...'
                    }
                    className="w-full ps-8 pe-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {ar ? 'من تاريخ' : 'From Date'}
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {ar ? 'إلى تاريخ' : 'To Date'}
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                />
              </div>

              {activeTable === 'applications' && (
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {ar ? 'نوع البيانات' : 'Record Type'}
                  </label>
                  <select
                    value={demoFilter}
                    onChange={(e) =>
                      setDemoFilter(e.target.value as 'all' | 'real' | 'demo')
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="all">{ar ? 'الكل' : 'All'}</option>
                    <option value="real">{ar ? 'الحقيقي فقط' : 'Real only'}</option>
                    <option value="demo">{ar ? 'التجريبي فقط' : 'Demo only'}</option>
                  </select>
                </div>
              )}

              <div className="md:col-span-3 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', ar: 'كل الفترات', en: 'All time' },
                    { id: '7d', ar: '7 أيام', en: '7d' },
                    { id: '30d', ar: '30 يوماً', en: '30d' },
                    { id: 'month', ar: 'هذا الشهر', en: 'Month' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                  >
                    {ar ? preset.ar : preset.en}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Records Table */}
        <div className="overflow-x-auto">
          {loadingRecords ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {ar ? 'جاري تحميل السجلات...' : 'Loading records...'}
            </div>
          ) : activeTable === 'applications' ? (
            appRecords.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {ar
                  ? 'لا توجد سجلات مطابقة للفلاتر المحددة.'
                  : 'No application records match the current filters.'}
              </div>
            ) : (
              <table className="w-full text-xs text-start border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 text-start font-semibold">
                      {ar ? 'المرجع / الاسم' : 'Ref / Full Name'}
                    </th>
                    <th className="py-2.5 px-4 text-start font-semibold">
                      {ar ? 'الجامعة والنظام' : 'University & System'}
                    </th>
                    <th className="py-2.5 px-4 text-start font-semibold">
                      {ar ? 'التخصصات' : 'Specialties'}
                    </th>
                    <th className="py-2.5 px-4 text-start font-semibold">
                      {ar ? 'الحالة' : 'Status'}
                    </th>
                    <th className="py-2.5 px-4 text-start font-semibold">
                      {ar ? 'التاريخ' : 'Created'}
                    </th>
                    <th className="py-2.5 px-4 text-end font-semibold">
                      {ar ? 'إجراءات' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {appRecords.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {app.fullName}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-500">
                          {app.referenceCode}
                          {app.isDemo
                            ? ar
                              ? ' · تجريبي'
                              : ' · Demo'
                            : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="text-slate-800 truncate max-w-[200px]">
                          {app.universityName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {app.internshipSystem}
                          {app.internshipSystem === '5+2'
                            ? ` · ${app.trainingYear === 'year2' ? (ar ? 'سنة 2' : 'Y2') : ar ? 'سنة 1' : 'Y1'}`
                            : ''}
                          {' · '}
                          <span className="font-mono-tabular">
                            {app.cumulativePercentage}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {app.requestedSpecialties
                          .map((r) => {
                            const sp = SPECIALTY_BY_ID[r.specialtyId];
                            return sp ? (ar ? sp.nameAr : sp.nameEn) : r.specialtyId;
                          })
                          .join(' · ') || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-700">
                        {STATUS_LABELS[app.status]?.[lang] || app.status}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-500 whitespace-nowrap">
                        {app.createdAt
                          ? new Date(app.createdAt).toLocaleDateString(
                              ar ? 'ar-EG' : 'en-GB',
                            )
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRecord(app);
                              setEditorOpen(true);
                            }}
                            className="p-1.5 text-slate-600 hover:text-teal-800 hover:bg-teal-50 rounded-md"
                            title={ar ? 'تعديل' : 'Edit'}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === app.id ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDeleteRecord('applications', app.id)
                              }
                              className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-md"
                            >
                              {ar ? 'تأكيد' : 'Confirm'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(app.id)}
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                              title={ar ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : activeTable === 'users' ? (
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'الاسم' : 'Name'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'البريد الإلكتروني' : 'Email'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'الصلاحية' : 'Role'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'تاريخ الإنشاء' : 'Created'}
                  </th>
                  <th className="py-2.5 px-4 text-end font-semibold">
                    {ar ? 'إجراءات' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {userRecords.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      {u.fullName}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-700">
                      {u.email}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {u.role === 'admin'
                        ? ar
                          ? 'مسئول إدارة'
                          : 'Admin'
                        : ar
                          ? 'طبيب امتياز'
                          : 'Applicant'}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-500">
                      {new Date(u.createdAt).toLocaleDateString(
                        ar ? 'ar-EG' : 'en-GB',
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-end">
                      {confirmDeleteId === u.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecord('users', u.id)}
                          className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-md"
                        >
                          {ar ? 'تأكيد الحذف' : 'Confirm'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(u.id)}
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                          title={ar ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'السنة' : 'Year'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'الفترات المحددة' : 'Configured Slots'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'إجمالي المقاعد' : 'Total Seats'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'المقبولون' : 'Occupied'}
                  </th>
                  <th className="py-2.5 px-4 text-end font-semibold">
                    {ar ? 'إجراءات' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {capRecords.map((c) => {
                  const totalCap = Object.values(c.slots).reduce((a, b) => a + b, 0);
                  const totalOcc = Object.values(c.occupied).reduce((a, b) => a + b, 0);
                  return (
                    <tr key={c.year} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-tabular font-bold text-slate-900">
                        {c.year}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-700">
                        {Object.keys(c.slots).length}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-700">
                        {totalCap}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-teal-800 font-semibold">
                        {totalOcc}
                      </td>
                      <td className="py-2.5 px-4 text-end">
                        {confirmDeleteId === String(c.year) ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDeleteRecord(
                                'capacity_configs',
                                String(c.year),
                              )
                            }
                            className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-md"
                          >
                            {ar ? 'تأكيد' : 'Confirm'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(String(c.year))}
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                            title={ar ? 'حذف' : 'Delete'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Add / Edit Record Modal */}
      {editorOpen && (
        <AdminApplicationEditorModal
          open={editorOpen}
          lang={lang}
          record={editingRecord}
          onClose={() => {
            setEditorOpen(false);
            setEditingRecord(null);
          }}
          onSaved={() => {
            setEditorOpen(false);
            setEditingRecord(null);
            setFeedbackMsg({
              type: 'success',
              text: ar ? 'تم حفظ السجل في قاعدة البيانات.' : 'Record saved to database.',
            });
            void loadOverview();
            void loadRecords();
            onDataChanged?.();
          }}
        />
      )}

      {/* Safe Clear Data Confirmation Modal */}
      {clearModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-700">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold">
                {ar ? 'تأكيد مسح البيانات' : 'Confirm Data Clear'}
              </h3>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                {ar ? 'نطاق المسح' : 'Clear Scope'}
              </label>
              <select
                value={clearScope}
                onChange={(e) =>
                  setClearScope(
                    e.target.value as
                      | 'applications_all'
                      | 'applications_range'
                      | 'demo_only'
                      | 'capacities_all',
                  )
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="demo_only">
                  {ar ? 'مسح البيانات التجريبية فقط' : 'Clear demo records only'}
                </option>
                <option value="applications_range" disabled={!fromDate && !toDate}>
                  {ar
                    ? `مسح الطلبات ضمن الفترة (${fromDate || '...'} → ${toDate || '...'})`
                    : `Clear applications in range (${fromDate || '...'} → ${toDate || '...'})`}
                </option>
                <option value="applications_all">
                  {ar ? 'مسح جميع الطلبات بالكامل' : 'Clear ALL applications'}
                </option>
                <option value="capacities_all">
                  {ar ? 'مسح جداول السعة التدريبية' : 'Clear capacity tables'}
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-700">
                {ar
                  ? 'اكتب كلمة CLEAR للتأكيد (لا يؤثر المسح على حسابات الإدارة):'
                  : 'Type CLEAR to confirm (admin accounts are never removed):'}
              </label>
              <input
                type="text"
                value={clearConfirmInput}
                onChange={(e) => setClearConfirmInput(e.target.value)}
                placeholder="CLEAR"
                className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {ar ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={clearConfirmInput.trim() !== 'CLEAR' || clearing}
                onClick={() => void handleExecuteClear()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-45 rounded-lg"
              >
                {clearing
                  ? ar
                    ? 'جاري المسح...'
                    : 'Clearing...'
                  : ar
                    ? 'تنفيذ المسح'
                    : 'Execute Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
