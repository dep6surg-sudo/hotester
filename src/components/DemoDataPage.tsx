import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Edit3,
  FlaskConical,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { PERIOD_BY_ID, SPECIALTY_BY_ID } from '../data/specialties';
import { STATUS_LABELS } from '../data/translations';
import {
  adminDeleteDatabaseRecord,
  clearDemoApplications,
  fetchDemoDataSummary,
  generateDemoApplications,
} from '../services/apiService';
import type {
  DemoGenerationCapacitySummary,
  InternshipApplication,
  Language,
} from '../types/portal';
import { AdminApplicationEditorModal } from './AdminApplicationEditorModal';

interface DemoDataPageProps {
  lang: Language;
  onDataChanged?: () => void;
}

export const DemoDataPage: React.FC<DemoDataPageProps> = ({
  lang,
  onDataChanged,
}) => {
  const ar = lang === 'ar';

  const [summary, setSummary] = useState<DemoGenerationCapacitySummary | null>(
    null,
  );
  const [demoApps, setDemoApps] = useState<InternshipApplication[]>([]);
  const [loading, setLoading] = useState(true);

  // Generator controls
  const [count, setCount] = useState<number>(10);
  const [systemMode, setSystemMode] = useState<'mixed' | '5+2' | '6+1'>('mixed');
  const [statusMode, setStatusMode] = useState<
    'mixed' | 'under_review' | 'accepted'
  >('mixed');
  const [respectCapacity, setRespectCapacity] = useState<boolean>(true);
  const [generating, setGenerating] = useState(false);

  // Clear / Delete / Edit state
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecord, setEditingRecord] =
    useState<InternshipApplication | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadDemoData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchDemoDataSummary();
      setSummary(res.summary);
      setDemoApps(res.demoApplications);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر تحميل البيانات التجريبية.'
              : 'Failed to load demo data.',
      });
    } finally {
      setLoading(false);
    }
  }, [ar]);

  useEffect(() => {
    void loadDemoData();
  }, [loadDemoData]);

  const filteredDemoApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return demoApps;
    return demoApps.filter(
      (a) =>
        a.fullName.toLowerCase().includes(q) ||
        a.referenceCode.toLowerCase().includes(q) ||
        a.universityName.toLowerCase().includes(q) ||
        a.nationalIdOrPassport.toLowerCase().includes(q),
    );
  }, [demoApps, search]);

  const handleGenerate = async () => {
    setGenerating(true);
    setFeedback(null);
    try {
      const safeCount = Math.max(1, Math.min(100, Math.floor(count || 1)));
      const res = await generateDemoApplications({
        count: safeCount,
        systemMode,
        statusMode,
        respectCapacity,
      });
      setSummary(res.summary);
      setDemoApps(res.demoApplications);
      setFeedback({
        type: 'success',
        text:
          res.skippedDueToCapacity > 0
            ? ar
              ? `تم إنشاء ${res.inserted} متقدم تجريبي وفق الفترات والسعات المتاحة (تعذر إضافة ${res.skippedDueToCapacity} لاكتمال السعة المتاحة).`
              : `Generated ${res.inserted} demo applicants within available periods & capacities (${res.skippedDueToCapacity} skipped due to capacity limits).`
            : ar
              ? `تم إنشاء ${res.inserted} متقدم تجريبي بنجاح وفق الفترات والسعات المتاحة في الإعدادات.`
              : `Successfully generated ${res.inserted} demo applicants respecting available periods & capacities.`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر إنشاء البيانات التجريبية.'
              : 'Failed to generate demo applicants.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleClearAllDemo = async () => {
    setClearingAll(true);
    setFeedback(null);
    try {
      const res = await clearDemoApplications();
      setSummary(res.summary);
      setDemoApps([]);
      setConfirmClearAll(false);
      setFeedback({
        type: 'success',
        text: ar
          ? `تم محو جميع البيانات التجريبية (${res.deleted} سجل) وإعادة حساب السعات بنجاح.`
          : `Cleared all ${res.deleted} demo records and recalculated capacities.`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر محو البيانات التجريبية.'
              : 'Failed to clear demo data.',
      });
    } finally {
      setClearingAll(false);
    }
  };

  const handleDeleteOne = async (id: string) => {
    setFeedback(null);
    try {
      await adminDeleteDatabaseRecord('applications', id);
      setConfirmDeleteId(null);
      await loadDemoData();
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر حذف السجل التجريبي.'
              : 'Failed to delete demo record.',
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 [text-wrap:balance]">
            {ar ? 'إدارة البيانات التجريبية' : 'Demo Data Studio'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {ar
              ? 'إنشاء متقدمين تجريبيين بالعدد المطلوب وفق الفترات التدريبية والسعات المتاحة حالياً في الإعدادات، مع إمكانية التعديل أو المحو في أي وقت.'
              : 'Generate realistic demo intern applicants respecting currently enabled periods & remaining capacities, with full edit and wipe controls.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDemoData()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{ar ? 'تحديث' : 'Refresh'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline shrink-0"
          >
            {ar ? 'إخفاء' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* 4-Column Live Availability & Demo KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'البيانات التجريبية الحالية' : 'Current Demo Records'}</span>
            <FlaskConical className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-900">
            {loading ? '—' : summary?.currentDemoCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500">
            {ar ? 'معزولة بعلامة تجريبي لسهولة المحو' : 'Tagged as demo for one-click wipe'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'السنوات المفعّلة بالإعدادات' : 'Enabled Years'}</span>
            <Calendar className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-xl font-bold font-mono-tabular text-slate-900">
            {loading
              ? '—'
              : summary && summary.enabledYears.length > 0
                ? summary.enabledYears.join(' · ')
                : ar
                  ? 'لا يوجد'
                  : 'None'}
          </div>
          <div className="text-[11px] text-slate-500">
            {ar ? 'مربوطة مباشرة بإعدادات الفترات' : 'Synced with portal availability'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'الفترات المفتوحة للتوليد' : 'Open Period Slots'}</span>
            <Layers className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-900">
            {loading ? '—' : summary?.totalOpenSlots ?? 0}
          </div>
          <div className="text-[11px] text-slate-500">
            {ar ? 'تخصص × فترة متاحة حالياً' : 'Specialty × period slots open'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{ar ? 'المقاعد المتبقية بالسعة' : 'Remaining Configured Seats'}</span>
            <Users className="w-4 h-4 text-teal-800" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-teal-800">
            {loading
              ? '—'
              : summary?.hasConfiguredCapacities
                ? summary.availableCapacityRemaining
                : ar
                  ? 'مفتوحة'
                  : 'Open'}
          </div>
          <div className="text-[11px] text-slate-500">
            {summary?.hasConfiguredCapacities
              ? ar
                ? 'إجمالي المقاعد المتاحة حسب السعة'
                : 'Total remaining configured seats'
              : ar
                ? 'لم تُحدد سعات قصوى بعد (السعة مفتوحة)'
                : 'No caps configured yet (open)'}
          </div>
        </div>
      </div>

      {/* Section 1: Demo Generator Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="pb-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            {ar
              ? 'إنشاء متقدمين تجريبيين حسب الفترات والسعات المتاحة'
              : 'Generate Demo Applicants (Availability & Capacity Aware)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {ar
              ? 'يلتزم التوليد بجميع قواعد التقديم: فترات الإعدادات المتاحة، السعات المتبقية، عدم تكرار التخصص أو الفترة، وفصل السنة الأولى عن الثانية في نظام (5+2).'
              : 'Strictly obeys all portal rules: enabled periods, remaining capacities, unique specialties & non-overlapping periods, and (5+2) Year 1/Year 2 separation.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          {/* Desired Applicant Count */}
          <div className="md:col-span-4 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-800">
              {ar ? 'عدد المتقدمين المطلوب إنشاؤهم (1 – 100)' : 'Number of Applicants (1 – 100)'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={count}
                onChange={(e) =>
                  setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                }
                className="w-24 px-3 py-2 text-sm font-mono-tabular font-bold bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
              <div className="flex items-center gap-1">
                {[5, 10, 20, 50].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCount(preset)}
                    className={`px-2.5 py-1.5 text-xs font-mono-tabular font-semibold rounded-md transition-colors ${
                      count === preset
                        ? 'bg-teal-800 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* System Mode */}
          <div className="md:col-span-3 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-800">
              {ar ? 'نظام الامتياز' : 'Internship System'}
            </label>
            <select
              value={systemMode}
              onChange={(e) =>
                setSystemMode(e.target.value as 'mixed' | '5+2' | '6+1')
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="mixed">
                {ar ? 'متنوع (5+2 و 6+1)' : 'Mixed (5+2 & 6+1)'}
              </option>
              <option value="5+2">{ar ? 'نظام (5+2) فقط' : '(5+2) Only'}</option>
              <option value="6+1">{ar ? 'نظام (6+1) فقط' : '(6+1) Only'}</option>
            </select>
          </div>

          {/* Initial Status Distribution */}
          <div className="md:col-span-3 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-800">
              {ar ? 'توزيع الحالات' : 'Status Distribution'}
            </label>
            <select
              value={statusMode}
              onChange={(e) =>
                setStatusMode(
                  e.target.value as 'mixed' | 'under_review' | 'accepted',
                )
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="mixed">
                {ar ? 'متنوع (مقبول / مراجعة / مرفوض)' : 'Mixed statuses'}
              </option>
              <option value="under_review">
                {ar ? 'تحت المراجعة فقط' : 'Under Review only'}
              </option>
              <option value="accepted">
                {ar ? 'مقبول فقط (يخصم من السعة)' : 'Accepted only'}
              </option>
            </select>
          </div>

          {/* Primary Generate CTA */}
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={generating || (summary?.totalOpenSlots ?? 0) === 0}
              onClick={() => void handleGenerate()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              <FlaskConical className="w-4 h-4" />
              <span>
                {generating
                  ? ar
                    ? 'جاري الإنشاء...'
                    : 'Generating...'
                  : ar
                    ? 'إنشاء البيانات'
                    : 'Generate'}
              </span>
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={respectCapacity}
            onChange={(e) => setRespectCapacity(e.target.checked)}
            className="w-4 h-4 accent-teal-800 rounded"
          />
          <span>
            {ar
              ? 'الالتزام بالحد الأقصى للسعات المتبقية في جدول السعة التدريبية لكل فترة وتخصص'
              : 'Strictly respect remaining capacity limits per specialty and period'}
          </span>
        </label>
      </section>

      {/* Section 2: Demo Records List with Edit, Add & Wipe Controls */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[220px]">
            <h2 className="text-base font-bold text-slate-900 whitespace-nowrap">
              {ar ? 'السجلات التجريبية الحالية' : 'Current Demo Applicants'}
            </h2>
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={ar ? 'بحث في البيانات التجريبية...' : 'Search demo records...'}
                className="w-full ps-8 pe-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{ar ? 'إضافة متقدم تجريبي يدوياً' : 'Add Custom Demo'}</span>
            </button>

            {demoApps.length > 0 &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => void handleClearAllDemo()}
                    className="px-3 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
                  >
                    {clearingAll
                      ? ar
                        ? 'جاري المحو...'
                        : 'Clearing...'
                      : ar
                        ? `تأكيد محو (${demoApps.length})`
                        : `Confirm Wipe (${demoApps.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {ar ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{ar ? 'محو جميع البيانات التجريبية' : 'Wipe All Demo Data'}</span>
                </button>
              ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {ar ? 'جاري التحميل...' : 'Loading demo records...'}
            </div>
          ) : filteredDemoApps.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FlaskConical className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                {ar ? 'لا توجد بيانات تجريبية حالياً.' : 'No demo applicants yet.'}
              </p>
              <p className="text-xs text-slate-500">
                {ar
                  ? 'حدد عدد المتقدمين أعلاه واضغط «إنشاء البيانات» لاختبار البوابة والإحصائيات والسعات.'
                  : 'Choose a count above and click Generate to test capacities, filters, and KPI charts.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'المتقدم التجريبي' : 'Demo Applicant'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'الجامعة والنظام' : 'University & System'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'التخصصات والفترات المختارة' : 'Assigned Specialties & Periods'}
                  </th>
                  <th className="py-2.5 px-4 text-start font-semibold">
                    {ar ? 'الحالة' : 'Status'}
                  </th>
                  <th className="py-2.5 px-4 text-end font-semibold">
                    {ar ? 'تعديل / حذف' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDemoApps.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {app.fullName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">
                        {app.referenceCode} · {app.mobilePhone}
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
                      <div className="space-y-0.5">
                        {app.requestedSpecialties.map((r, i) => {
                          const sp = SPECIALTY_BY_ID[r.specialtyId];
                          const pr = PERIOD_BY_ID[r.periodId];
                          return (
                            <div key={i} className="text-[11px]">
                              <span className="font-semibold">
                                {sp ? (ar ? sp.nameAr : sp.nameEn) : r.specialtyId}
                              </span>
                              <span className="text-slate-400"> · </span>
                              <span className="font-mono-tabular text-slate-600">
                                {pr ? (ar ? pr.labelAr : pr.labelEn) : r.periodId} ({r.year})
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-700">
                      {STATUS_LABELS[app.status]?.[lang] || app.status}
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
                            onClick={() => void handleDeleteOne(app.id)}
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
          )}
        </div>
      </section>

      {/* Edit / Add Custom Demo Applicant Modal */}
      {editorOpen && (
        <AdminApplicationEditorModal
          open={editorOpen}
          lang={lang}
          record={editingRecord}
          defaultIsDemo
          onClose={() => {
            setEditorOpen(false);
            setEditingRecord(null);
          }}
          onSaved={() => {
            setEditorOpen(false);
            setEditingRecord(null);
            setFeedback({
              type: 'success',
              text: ar
                ? 'تم حفظ تعديل البيانات التجريبية بنجاح.'
                : 'Demo record saved successfully.',
            });
            void loadDemoData();
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
};
