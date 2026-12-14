import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Eye,
  FileCheck2,
  FileText,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  Save,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { PERIOD_BY_ID, SPECIALTIES, SPECIALTY_BY_ID } from '../data/specialties';
import {
  DOCUMENT_CATEGORY_LABELS,
  GRADE_LABELS,
  STATUS_LABELS,
  UI_TEXT,
  UNIVERSITY_LOCATION_LABELS,
  UNIVERSITY_TYPE_LABELS,
} from '../data/translations';
import {
  deleteApplicationRecord,
  fetchApplicationDocuments,
  seedSampleApplications,
  updateApplicationReview,
} from '../services/apiService';
import type {
  ApplicationDocumentRecord,
  ApplicationStatus,
  DocumentReviewState,
  InternshipApplication,
  Language,
} from '../types/portal';
import { exportApplicationsToCsv, formatFileSize } from '../utils/fileProcessor';
import { getStatusStyle } from './MyApplicationsPage';

interface TraineesPageProps {
  lang: Language;
  adminUid: string;
  adminEmail: string;
  applications: InternshipApplication[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

type SortKey = 'newest' | 'oldest' | 'pct_desc' | 'pct_asc' | 'name_asc' | 'grad_desc';

function parsePct(raw: string): number {
  const num = parseFloat(String(raw || '').replace(/[^0-9.]/g, ''));
  return Number.isNaN(num) ? 0 : num;
}

const MANDATORY_DOC_CATEGORIES = [
  'graduationCertificate',
  'personalPhoto',
  'nationalIdFront',
  'nationalIdBack',
  'previousInternshipStatement',
] as const;

function countVerifiedMandatory(review: DocumentReviewState): number {
  return MANDATORY_DOC_CATEGORIES.filter((k) => Boolean(review[k])).length;
}

function countUploadedMandatory(app: InternshipApplication): number | null {
  if (!app.uploadedDocCategories) return null;
  const set = new Set(app.uploadedDocCategories);
  return MANDATORY_DOC_CATEGORIES.filter((k) => set.has(k)).length;
}

function formatIsoDateTime(iso: string | undefined, lang: Language): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function parseResidenceParts(address: string): string[] {
  if (!address) return [];
  return address
    .split(/\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export const TraineesPage: React.FC<TraineesPageProps> = ({
  lang,
  adminUid,
  adminEmail,
  applications,
  loading,
  onRefresh,
}) => {
  const t = UI_TEXT[lang];

  // Filters & Sorting
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');
  const [systemFilter, setSystemFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [univLocFilter, setUnivLocFilter] = useState<string>('all');
  const [univTypeFilter, setUnivTypeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');

  // Selected Profile Drawer
  const [selectedApp, setSelectedApp] = useState<InternshipApplication | null>(null);
  const [profileDocs, setProfileDocs] = useState<ApplicationDocumentRecord[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ApplicationDocumentRecord | null>(null);

  // Review state inside drawer
  const [editStatus, setEditStatus] = useState<ApplicationStatus>('under_review');
  const [editDocReview, setEditDocReview] = useState<DocumentReviewState>({
    graduationCertificate: false,
    personalPhoto: false,
    nationalIdFront: false,
    nationalIdBack: false,
    previousInternshipStatement: false,
    noteAttachments: false,
  });
  const [editAdminNotes, setEditAdminNotes] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Sample seeding state
  const [seeding, setSeeding] = useState(false);

  const openProfile = async (app: InternshipApplication) => {
    setSelectedApp(app);
    setEditStatus(app.status);
    setEditDocReview({ ...app.documentReview });
    setEditAdminNotes(app.adminNotes || '');
    setSavedNotice(false);
    setPreviewDoc(null);
    setLoadingDocs(true);
    try {
      const docs = await fetchApplicationDocuments(app.id);
      setProfileDocs(docs);
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    if (!selectedApp) return;
    const updated = applications.find((a) => a.id === selectedApp.id);
    if (updated) {
      setSelectedApp(updated);
    }
  }, [applications, selectedApp?.id]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = applications.filter((app) => {
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      if (systemFilter !== 'all' && app.internshipSystem !== systemFilter) return false;
      if (gradeFilter !== 'all' && app.grade !== gradeFilter) return false;
      if (univLocFilter !== 'all' && app.universityLocation !== univLocFilter)
        return false;
      if (univTypeFilter !== 'all' && app.universityType !== univTypeFilter)
        return false;
      if (
        specialtyFilter !== 'all' &&
        !app.requestedSpecialties.some((r) => r.specialtyId === specialtyFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = [
          app.fullName,
          app.nationalIdOrPassport,
          app.mobilePhone,
          app.universityName,
          app.referenceCode,
          app.residenceAddress,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return (
            (a.createdAt ? Date.parse(a.createdAt) : 0) -
            (b.createdAt ? Date.parse(b.createdAt) : 0)
          );
        case 'pct_desc':
          return parsePct(b.cumulativePercentage) - parsePct(a.cumulativePercentage);
        case 'pct_asc':
          return parsePct(a.cumulativePercentage) - parsePct(b.cumulativePercentage);
        case 'name_asc':
          return a.fullName.localeCompare(b.fullName, lang === 'ar' ? 'ar' : 'en');
        case 'grad_desc':
          return b.graduationYear.localeCompare(a.graduationYear);
        case 'newest':
        default:
          return (
            (b.createdAt ? Date.parse(b.createdAt) : 0) -
            (a.createdAt ? Date.parse(a.createdAt) : 0)
          );
      }
    });
    return sorted;
  }, [
    applications,
    search,
    statusFilter,
    specialtyFilter,
    systemFilter,
    gradeFilter,
    univLocFilter,
    univTypeFilter,
    sortBy,
    lang,
  ]);

  const allMandatoryDocsChecked =
    editDocReview.graduationCertificate &&
    editDocReview.personalPhoto &&
    editDocReview.nationalIdFront &&
    editDocReview.nationalIdBack &&
    editDocReview.previousInternshipStatement;

  const handleSaveReview = async () => {
    if (!selectedApp) return;
    setSavingReview(true);
    setSavedNotice(false);
    try {
      await updateApplicationReview(selectedApp.id, {
        status: editStatus,
        documentReview: editDocReview,
        allDocumentsVerified: allMandatoryDocsChecked,
        adminNotes: editAdminNotes.trim(),
      });

      await onRefresh();
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSavingReview(false);
    }
  };

  const handleDeleteApp = async (appId: string) => {
    await deleteApplicationRecord(appId);
    setSelectedApp(null);
    await onRefresh();
  };

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      await seedSampleApplications();
      await onRefresh();
    } finally {
      setSeeding(false);
    }
  };

  const statusCounts = useMemo(() => {
    const counts: Record<ApplicationStatus, number> = {
      under_review: 0,
      accepted: 0,
      rejected: 0,
      incomplete_documents: 0,
      applicant_revision_required: 0,
    };
    for (const a of applications) {
      counts[a.status] = (counts[a.status] || 0) + 1;
    }
    return counts;
  }, [applications]);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t.traineesTitle}</h1>
          <p className="text-xs text-slate-500 mt-1 font-mono-tabular">
            {filteredApps.length} / {applications.length}{' '}
            {lang === 'ar' ? 'متقدم' : 'applicants'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {applications.length === 0 && !loading && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? t.seeding : t.seedDemoBtn}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'accepted' ? 'all' : 'accepted'))
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              statusFilter === 'accepted'
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              {t.acceptedListBtn} ({statusCounts.accepted})
            </span>
          </button>
          <button
            type="button"
            disabled={filteredApps.length === 0}
            onClick={() => exportApplicationsToCsv(filteredApps, lang)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportCsv}</span>
          </button>
        </div>
      </div>

      {/* Status Segmented Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 rounded-xl w-fit">
        {(
          [
            { id: 'all', label: `${t.allOption} (${applications.length})` },
            {
              id: 'under_review',
              label: `${STATUS_LABELS.under_review[lang]} (${statusCounts.under_review})`,
            },
            {
              id: 'accepted',
              label: `${STATUS_LABELS.accepted[lang]} (${statusCounts.accepted})`,
            },
            {
              id: 'incomplete_documents',
              label: `${STATUS_LABELS.incomplete_documents[lang]} (${statusCounts.incomplete_documents})`,
            },
            {
              id: 'applicant_revision_required',
              label: `${STATUS_LABELS.applicant_revision_required[lang]} (${statusCounts.applicant_revision_required})`,
            },
            {
              id: 'rejected',
              label: `${STATUS_LABELS.rejected[lang]} (${statusCounts.rejected})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              statusFilter === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={specialtyFilter}
              onChange={(e) => setSpecialtyFilter(e.target.value)}
              aria-label={t.filterSpecialty}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">
                {t.filterSpecialty}: {t.allOption}
              </option>
              {SPECIALTIES.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {lang === 'ar' ? sp.nameAr : sp.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
              aria-label={t.filterSystem}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">
                {t.filterSystem}: {t.allOption}
              </option>
              <option value="6+1">6+1</option>
              <option value="5+2">5+2</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label={t.sortBy}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="newest">
                {lang === 'ar' ? 'الأحدث تقديماً' : 'Newest First'}
              </option>
              <option value="oldest">
                {lang === 'ar' ? 'الأقدم تقديماً' : 'Oldest First'}
              </option>
              <option value="pct_desc">
                {lang === 'ar' ? 'النسبة المئوية (الأعلى)' : 'Percentage (High to Low)'}
              </option>
              <option value="pct_asc">
                {lang === 'ar' ? 'النسبة المئوية (الأقل)' : 'Percentage (Low to High)'}
              </option>
              <option value="name_asc">
                {lang === 'ar' ? 'الاسم (أبجدياً)' : 'Name (A–Z)'}
              </option>
              <option value="grad_desc">
                {lang === 'ar' ? 'سنة التخرج (الأحدث)' : 'Graduation Year (Latest)'}
              </option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            aria-label={t.filterGrade}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">
              {t.filterGrade}: {t.allOption}
            </option>
            <option value="excellent">{GRADE_LABELS.excellent[lang]}</option>
            <option value="very_good">{GRADE_LABELS.very_good[lang]}</option>
            <option value="good">{GRADE_LABELS.good[lang]}</option>
            <option value="pass">{GRADE_LABELS.pass[lang]}</option>
          </select>

          <select
            value={univLocFilter}
            onChange={(e) => setUnivLocFilter(e.target.value)}
            aria-label={t.filterUnivLoc}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">
              {t.filterUnivLoc}: {t.allOption}
            </option>
            <option value="inside_egypt">
              {UNIVERSITY_LOCATION_LABELS.inside_egypt[lang]}
            </option>
            <option value="outside_egypt">
              {UNIVERSITY_LOCATION_LABELS.outside_egypt[lang]}
            </option>
          </select>

          <select
            value={univTypeFilter}
            onChange={(e) => setUnivTypeFilter(e.target.value)}
            aria-label={t.filterUnivType}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">
              {t.filterUnivType}: {t.allOption}
            </option>
            <option value="public">{UNIVERSITY_TYPE_LABELS.public[lang]}</option>
            <option value="private">{UNIVERSITY_TYPE_LABELS.private[lang]}</option>
            <option value="national">{UNIVERSITY_TYPE_LABELS.national[lang]}</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">{t.noTraineesFound}</p>
            {applications.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedDemo()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg"
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? t.seeding : t.seedDemoBtn}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {lang === 'ar' ? 'المتدرب' : 'Trainee'}
                  </th>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {lang === 'ar'
                      ? 'الجامعة والتقدير والمجموع التراكمي'
                      : 'University, Grade & Cumulative Score'}
                  </th>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {lang === 'ar' ? 'محل الإقامة' : 'Residence Address'}
                  </th>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {lang === 'ar' ? 'التخصصات المطلوبة' : 'Requested Specialties'}
                  </th>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {lang === 'ar' ? 'المستندات' : 'Documents'}
                  </th>
                  <th className="text-start px-3.5 py-3 font-bold">
                    {t.filterStatus}
                  </th>
                  <th className="text-end px-3.5 py-3 font-bold">
                    {lang === 'ar' ? 'الإجراء' : 'Action'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredApps.map((app) => {
                  const verifiedCount = countVerifiedMandatory(app.documentReview);
                  const uploadedMandatoryCount = countUploadedMandatory(app);
                  const totalUploadedCount = app.uploadedDocCount;
                  const extraAttachments =
                    totalUploadedCount !== undefined && uploadedMandatoryCount !== null
                      ? Math.max(0, totalUploadedCount - uploadedMandatoryCount)
                      : 0;

                  return (
                    <tr
                      key={app.id}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer align-top"
                      onClick={() => void openProfile(app)}
                    >
                      {/* 1. المتدرب */}
                      <td className="px-3.5 py-3">
                        <div className="flex items-start gap-2.5">
                          {app.photoPreviewUrl ? (
                            <img
                              src={app.photoPreviewUrl}
                              alt={app.fullName}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 mt-0.5"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center font-bold shrink-0 mt-0.5">
                              <UserIcon className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-bold text-slate-900 truncate max-w-[200px]">
                              {app.fullName}
                            </div>
                            <div className="text-[11px] font-mono-tabular text-teal-800 font-semibold">
                              {app.referenceCode}
                              {app.isDemo && (
                                <span className="ms-1.5 px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded">
                                  {lang === 'ar' ? 'تجريبي' : 'Demo'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-tabular">
                              {app.nationalIdOrPassport}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-tabular">
                              {app.mobilePhone}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. الجامعة والتقدير والمجموع التراكمي */}
                      <td className="px-3.5 py-3 min-w-[200px] max-w-[240px]">
                        <div className="font-semibold text-slate-900 leading-snug">
                          {app.universityName}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {UNIVERSITY_TYPE_LABELS[app.universityType][lang]} ·{' '}
                          <span className="font-mono-tabular">{app.graduationYear}</span> ·{' '}
                          <span className="font-mono-tabular font-semibold text-slate-700">
                            {app.internshipSystem}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-1.5 py-0.5 bg-slate-100 text-slate-800 font-semibold rounded border border-slate-200">
                            {GRADE_LABELS[app.grade][lang]}
                          </span>
                          <span className="px-1.5 py-0.5 bg-teal-50 text-teal-900 font-mono-tabular font-semibold rounded border border-teal-200">
                            {lang === 'ar' ? 'المجموع:' : 'Total:'}{' '}
                            {app.cumulativeTotal || '—'}
                          </span>
                          <span className="font-mono-tabular text-slate-600 font-semibold">
                            ({app.cumulativePercentage})
                          </span>
                        </div>
                      </td>

                      {/* 3. محل الإقامة */}
                      <td className="px-3.5 py-3 min-w-[175px] max-w-[225px]">
                        <div className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                          <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                          <span className="line-clamp-3 break-words">
                            {app.residenceAddress || '—'}
                          </span>
                        </div>
                      </td>

                      {/* 4. التخصصات المطلوبة */}
                      <td className="px-3.5 py-3 min-w-[195px] max-w-[245px]">
                        <div className="space-y-1">
                          {app.requestedSpecialties.map((r, i) => {
                            const sp = SPECIALTY_BY_ID[r.specialtyId];
                            const period = PERIOD_BY_ID[r.periodId];
                            return (
                              <div
                                key={i}
                                className="text-[11px] leading-snug bg-slate-50 border border-slate-200/80 rounded px-2 py-1"
                              >
                                <div className="font-semibold text-slate-800 truncate">
                                  {sp
                                    ? lang === 'ar'
                                      ? sp.nameAr
                                      : sp.nameEn
                                    : r.specialtyId}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono-tabular">
                                  {period
                                    ? `${lang === 'ar' ? period.labelAr : period.labelEn} (${r.year})`
                                    : `${r.startDate} → ${r.endDate}`}
                                </div>
                              </div>
                            );
                          })}
                          <div className="text-[10px] font-mono-tabular font-semibold text-teal-800 pt-0.5">
                            {lang === 'ar'
                              ? `الإجمالي: ${app.totalRequestedMonths} أشهر`
                              : `Total: ${app.totalRequestedMonths} months`}
                          </div>
                        </div>
                      </td>

                      {/* 5. المستندات */}
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="space-y-1">
                          {uploadedMandatoryCount !== null && (
                            <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 font-mono-tabular">
                              <FileText className="w-3.5 h-3.5 text-slate-500" />
                              <span>
                                {uploadedMandatoryCount}/5{' '}
                                {lang === 'ar' ? 'مرفق أساسي' : 'mandatory'}
                              </span>
                            </div>
                          )}
                          {extraAttachments > 0 && (
                            <div className="text-[10px] text-slate-500 font-mono-tabular">
                              +{extraAttachments}{' '}
                              {lang === 'ar' ? 'مرفق إضافي' : 'extra'}
                            </div>
                          )}
                          <div>
                            {app.status === 'accepted' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-[11px]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {lang === 'ar'
                                    ? 'تم القبول والاعتماد'
                                    : 'Accepted & Approved'}
                                </span>
                              </span>
                            ) : app.allDocumentsVerified ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-[11px]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{t.docsVerified}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-slate-500 text-[11px]">
                                <Clock className="w-3.5 h-3.5" />
                                <span>
                                  {t.docsPending} ({verifiedCount}/5)
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 6. الحالة */}
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 text-[11px] font-bold border rounded-md ${getStatusStyle(
                            app.status,
                          )}`}
                        >
                          {STATUS_LABELS[app.status][lang]}
                        </span>
                      </td>

                      {/* 7. الإجراء */}
                      <td className="px-3.5 py-3 text-end whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openProfile(app);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
                        >
                          {t.viewProfile}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================= FULL TRAINEE PROFILE & REVIEW DRAWER ================= */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t.profileTitle}
          onClick={() => setSelectedApp(null)}
        >
          <div
            className="bg-white w-full max-w-4xl h-full overflow-y-auto border-s border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 truncate">
                    {t.profileTitle} — {selectedApp.fullName}
                  </h2>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-bold border rounded-md ${getStatusStyle(
                      selectedApp.status,
                    )}`}
                  >
                    {STATUS_LABELS[selectedApp.status][lang]}
                  </span>
                  {selectedApp.isDemo && (
                    <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                      {lang === 'ar' ? 'سجل تجريبي' : 'Demo Record'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tabular">
                  <span className="text-teal-800 font-bold">
                    {selectedApp.referenceCode}
                  </span>
                  <span>
                    {lang === 'ar' ? 'تاريخ التقديم:' : 'Submitted:'}{' '}
                    {formatIsoDateTime(selectedApp.createdAt, lang)}
                  </span>
                  {selectedApp.updatedAt && (
                    <span>
                      {lang === 'ar' ? 'آخر تحديث:' : 'Updated:'}{' '}
                      {formatIsoDateTime(selectedApp.updatedAt, lang)}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
                aria-label={t.close}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 flex-1">
              {/* SECTION 1: البيانات الشخصية والتواصل ومحل الإقامة */}
              <section className="space-y-4 pb-6 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <UserIcon className="w-4 h-4 text-teal-700" />
                  <h3>
                    {lang === 'ar'
                      ? 'أولاً: البيانات الشخصية وبيانات التواصل ومحل الإقامة'
                      : '1. Personal, Contact & Residence Information'}
                  </h3>
                </div>

                <div className="flex flex-col sm:flex-row gap-5">
                  {selectedApp.photoPreviewUrl ? (
                    <img
                      src={selectedApp.photoPreviewUrl}
                      alt={selectedApp.fullName}
                      className="w-28 h-36 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-28 h-36 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                      <UserIcon className="w-10 h-10" />
                    </div>
                  )}

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg sm:col-span-2 lg:col-span-3">
                      <div className="text-slate-500 text-[11px]">{t.fullName}</div>
                      <div className="font-bold text-slate-900 text-sm mt-0.5">
                        {selectedApp.fullName}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg">
                      <div className="text-slate-500 text-[11px]">
                        {lang === 'ar' ? 'نوع الهوية' : 'ID Type'}
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {selectedApp.idType === 'national_id'
                          ? lang === 'ar'
                            ? 'بطاقة الرقم القومي'
                            : 'National ID'
                          : lang === 'ar'
                            ? 'جواز سفر'
                            : 'Passport'}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg">
                      <div className="text-slate-500 text-[11px]">
                        {selectedApp.idType === 'national_id'
                          ? lang === 'ar'
                            ? 'الرقم القومي'
                            : 'National ID Number'
                          : lang === 'ar'
                            ? 'رقم جواز السفر'
                            : 'Passport Number'}
                      </div>
                      <div className="font-semibold font-mono-tabular text-slate-900 mt-0.5">
                        {selectedApp.nationalIdOrPassport}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg">
                      <div className="text-slate-500 text-[11px] flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{t.mobilePhone}</span>
                      </div>
                      <div className="font-semibold font-mono-tabular text-slate-900 mt-0.5">
                        {selectedApp.mobilePhone}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg sm:col-span-2">
                      <div className="text-slate-500 text-[11px] flex items-center gap-1">
                        <Mail className="w-3 h-3 text-slate-400" />
                        <span>
                          {lang === 'ar' ? 'البريد الإلكتروني للمتقدم' : 'Applicant Email'}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5 break-all">
                        {selectedApp.applicantEmail || '—'}
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg">
                      <div className="text-slate-500 text-[11px]">
                        {lang === 'ar' ? 'رقم الطلب المرجعي' : 'Reference Code'}
                      </div>
                      <div className="font-bold font-mono-tabular text-teal-800 mt-0.5">
                        {selectedApp.referenceCode}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Detailed Residence Address Block */}
                <div className="p-3.5 bg-teal-50/50 border border-teal-200/80 rounded-xl text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-teal-900">
                    <MapPin className="w-4 h-4 text-teal-700" />
                    <span>{t.residenceAddress}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                    {selectedApp.residenceAddress || '—'}
                  </div>
                  {(() => {
                    const parts = parseResidenceParts(selectedApp.residenceAddress);
                    if (parts.length < 2) return null;
                    const labelsAr = [
                      'المحافظة',
                      'المدينة / المركز / القسم',
                      'القرية / المنطقة / الشياخة',
                      'تفاصيل العنوان',
                    ];
                    const labelsEn = [
                      'Governorate',
                      'City / Center / Qism',
                      'Area / Village',
                      'Street Details',
                    ];
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1.5 border-t border-teal-200/60">
                        {parts.map((part, idx) => (
                          <div
                            key={idx}
                            className="bg-white/90 border border-teal-100 rounded-lg px-2.5 py-1.5"
                          >
                            <div className="text-[10px] text-slate-500">
                              {(lang === 'ar' ? labelsAr : labelsEn)[idx] ||
                                (lang === 'ar' ? 'تفاصيل إضافية' : 'Additional Detail')}
                            </div>
                            <div className="font-semibold text-slate-800 mt-0.5">
                              {part}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </section>

              {/* SECTION 2: البيانات الجامعية والأكاديمية ونظام الامتياز */}
              <section className="space-y-3 pb-6 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <GraduationCap className="w-4 h-4 text-teal-700" />
                  <h3>
                    {lang === 'ar'
                      ? 'ثانياً: البيانات الجامعية والأكاديمية ونظام الامتياز'
                      : '2. University, Academic & Internship System Details'}
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg sm:col-span-2 lg:col-span-3">
                    <div className="text-slate-500 text-[11px]">{t.universityName}</div>
                    <div className="font-bold text-slate-900 text-sm mt-0.5">
                      {selectedApp.universityName}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                    <div className="text-slate-500 text-[11px]">{t.universityLocation}</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {UNIVERSITY_LOCATION_LABELS[selectedApp.universityLocation][lang]}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                    <div className="text-slate-500 text-[11px]">{t.universityType}</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {UNIVERSITY_TYPE_LABELS[selectedApp.universityType][lang]}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                    <div className="text-slate-500 text-[11px]">{t.graduationYear}</div>
                    <div className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                      {selectedApp.graduationYear}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                    <div className="text-slate-500 text-[11px]">{t.grade}</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {GRADE_LABELS[selectedApp.grade][lang]}
                    </div>
                  </div>

                  <div className="p-3 bg-teal-50/60 border border-teal-200/80 rounded-lg">
                    <div className="text-teal-800 text-[11px] font-semibold">
                      {t.cumulativeTotal}
                    </div>
                    <div className="font-bold font-mono-tabular text-slate-900 text-sm mt-0.5">
                      {selectedApp.cumulativeTotal || '—'}
                    </div>
                  </div>

                  <div className="p-3 bg-teal-50/60 border border-teal-200/80 rounded-lg">
                    <div className="text-teal-800 text-[11px] font-semibold">
                      {t.cumulativePercentage}
                    </div>
                    <div className="font-bold font-mono-tabular text-slate-900 text-sm mt-0.5">
                      {selectedApp.cumulativePercentage || '—'}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                    <div className="text-slate-500 text-[11px]">{t.internshipSystem}</div>
                    <div className="font-bold font-mono-tabular text-slate-900 mt-0.5">
                      {selectedApp.internshipSystem === '6+1'
                        ? t.system61
                        : t.system52}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg sm:col-span-2">
                    <div className="text-slate-500 text-[11px]">{t.trainingYearLabel}</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {selectedApp.trainingYear === 'year1'
                        ? lang === 'ar'
                          ? 'السنة التدريبية الأولى (تخصصات أساسية - 3 أشهر)'
                          : 'Year 1 (Core Specialties - 3 Months)'
                        : selectedApp.trainingYear === 'year2'
                          ? lang === 'ar'
                            ? 'السنة التدريبية الثانية (تخصصات فرعية - شهران)'
                            : 'Year 2 (Subspecialties - 2 Months)'
                          : lang === 'ar'
                            ? 'سنة امتياز واحدة (نظام 6+1)'
                            : 'Single Internship Year (6+1 System)'}
                    </div>
                  </div>
                </div>
              </section>

              {/* SECTION 3: التخصصات المطلوبة للتدريب */}
              <section className="space-y-3 pb-6 border-b border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Stethoscope className="w-4 h-4 text-teal-700" />
                    <h3>
                      {lang === 'ar'
                        ? 'ثالثاً: التخصصات والفترات المطلوبة للتدريب'
                        : '3. Requested Training Specialties & Periods'}
                    </h3>
                  </div>
                  <span className="px-2.5 py-1 bg-teal-50 border border-teal-200 rounded-md text-xs font-mono-tabular text-teal-900 font-bold">
                    {selectedApp.requestedSpecialties.length}{' '}
                    {lang === 'ar' ? 'تخصصات' : 'rotations'} ·{' '}
                    {selectedApp.totalRequestedMonths}{' '}
                    {lang === 'ar' ? 'أشهر إجمالاً' : 'months total'}
                  </span>
                </div>

                {selectedApp.requestedSpecialties.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    {lang === 'ar'
                      ? 'لا توجد تخصصات مطلوبة مسجلة.'
                      : 'No requested rotations recorded.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="text-start px-3 py-2.5 font-bold">#</th>
                          <th className="text-start px-3 py-2.5 font-bold">
                            {lang === 'ar' ? 'التخصص' : 'Specialty'}
                          </th>
                          <th className="text-start px-3 py-2.5 font-bold">
                            {lang === 'ar' ? 'السنة والفترة' : 'Year & Period'}
                          </th>
                          <th className="text-start px-3 py-2.5 font-bold">
                            {lang === 'ar' ? 'من تاريخ' : 'Start Date'}
                          </th>
                          <th className="text-start px-3 py-2.5 font-bold">
                            {lang === 'ar' ? 'إلى تاريخ' : 'End Date'}
                          </th>
                          <th className="text-start px-3 py-2.5 font-bold">
                            {lang === 'ar' ? 'المدة' : 'Duration'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {selectedApp.requestedSpecialties.map((r, i) => {
                          const sp = SPECIALTY_BY_ID[r.specialtyId];
                          const period = PERIOD_BY_ID[r.periodId];
                          return (
                            <tr key={i}>
                              <td className="px-3 py-2.5 font-mono-tabular text-slate-500 font-semibold">
                                {i + 1}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-bold text-slate-900">
                                  {sp
                                    ? lang === 'ar'
                                      ? sp.nameAr
                                      : sp.nameEn
                                    : r.specialtyId}
                                </div>
                                {sp && (
                                  <div className="text-[10px] text-slate-400">
                                    {lang === 'ar' ? sp.nameEn : sp.nameAr}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-slate-700">
                                <div className="font-semibold">
                                  {period
                                    ? lang === 'ar'
                                      ? period.labelAr
                                      : period.labelEn
                                    : r.periodId || '—'}
                                </div>
                                <div className="text-[10px] font-mono-tabular text-slate-500">
                                  {lang === 'ar' ? 'سنة' : 'Year'} {r.year}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono-tabular text-slate-800 whitespace-nowrap">
                                {r.startDate}
                              </td>
                              <td className="px-3 py-2.5 font-mono-tabular text-slate-800 whitespace-nowrap">
                                {r.endDate}
                              </td>
                              <td className="px-3 py-2.5 font-mono-tabular font-semibold text-teal-800 whitespace-nowrap">
                                {r.durationMonths}{' '}
                                {lang === 'ar' ? 'أشهر' : 'months'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* SECTION 4: التدريب السابق الذي حصل عليه الطبيب */}
              <section className="space-y-4 pb-6 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Calendar className="w-4 h-4 text-teal-700" />
                  <h3>
                    {lang === 'ar'
                      ? 'رابعاً: التدريب السابق الذي حصل عليه الطبيب'
                      : '4. Previous Completed Internship Training'}
                  </h3>
                </div>

                {/* 4A: Previous Major Specialties */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
                    <span>
                      {lang === 'ar'
                        ? 'التخصصات الأساسية السابقة'
                        : 'Previous Major Specialties'}
                    </span>
                    <span className="font-mono-tabular text-slate-500">
                      ({selectedApp.previousMajorSpecialties.length})
                    </span>
                  </div>
                  {selectedApp.previousMajorSpecialties.length === 0 ? (
                    <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
                      {lang === 'ar'
                        ? 'لم يُسجّل المتقدم تدريباً سابقاً في التخصصات الأساسية.'
                        : 'No previous major specialty rotations reported.'}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedApp.previousMajorSpecialties.map((p, idx) => {
                        const sp = SPECIALTY_BY_ID[p.specialtyId];
                        return (
                          <div
                            key={idx}
                            className="text-xs text-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50 px-3 py-2.5 rounded-lg border border-slate-200"
                          >
                            <div className="font-bold text-slate-900">
                              {sp
                                ? lang === 'ar'
                                  ? sp.nameAr
                                  : sp.nameEn
                                : p.specialtyId}
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{p.hospitalName || '—'}</span>
                            </div>
                            <div className="font-mono-tabular text-slate-600 sm:text-end">
                              {p.startDate} → {p.endDate}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 4B: Previous Other Specialties */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
                    <span>
                      {lang === 'ar'
                        ? 'التخصصات الفرعية / الأخرى السابقة'
                        : 'Previous Other / Subspecialties'}
                    </span>
                    <span className="font-mono-tabular text-slate-500">
                      ({selectedApp.previousOtherSpecialties.length})
                    </span>
                  </div>
                  {selectedApp.previousOtherSpecialties.length === 0 ? (
                    <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
                      {lang === 'ar'
                        ? 'لم يُسجّل المتقدم تدريباً سابقاً في التخصصات الفرعية / الأخرى.'
                        : 'No previous other/subspecialty rotations reported.'}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedApp.previousOtherSpecialties.map((p, idx) => {
                        const sp = SPECIALTY_BY_ID[p.specialtyId];
                        return (
                          <div
                            key={idx}
                            className="text-xs text-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50 px-3 py-2.5 rounded-lg border border-slate-200"
                          >
                            <div className="font-bold text-slate-900">
                              {sp
                                ? lang === 'ar'
                                  ? sp.nameAr
                                  : sp.nameEn
                                : p.specialtyId}
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{p.hospitalName || '—'}</span>
                            </div>
                            <div className="font-mono-tabular text-slate-600 sm:text-end">
                              {p.startDate} → {p.endDate}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* SECTION 5: الإقرار وملاحظات المتقدم */}
              <section className="space-y-3 pb-6 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <h3>
                    {lang === 'ar'
                      ? 'خامساً: الإقرار وملاحظات المتقدم'
                      : '5. Declaration & Applicant Notes'}
                  </h3>
                </div>

                <div
                  className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                    selectedApp.declarationAccepted
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="font-semibold">
                    {selectedApp.declarationAccepted
                      ? lang === 'ar'
                        ? 'أقرّ المتقدم بصحة كافة البيانات والمستندات المقدمة والتزامه بلوائح التدريب بمستشفيات جامعة المنصورة.'
                        : 'Applicant confirmed accuracy of all submitted data and documents and agreed to training regulations.'
                      : lang === 'ar'
                        ? 'لم يتم تأكيد الإقرار.'
                        : 'Declaration not confirmed.'}
                  </span>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                  <div className="font-bold text-slate-700">{t.notesLabel}</div>
                  {selectedApp.notes?.trim() ? (
                    <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {selectedApp.notes}
                    </p>
                  ) : (
                    <p className="text-slate-400">
                      {lang === 'ar'
                        ? 'لا توجد ملاحظات إضافية مكتوبة من المتقدم.'
                        : 'No additional notes entered by the applicant.'}
                    </p>
                  )}
                </div>
              </section>

              {/* SECTION 6: Document Review Verification Checklist */}
              <section className="space-y-4 pb-6 border-b border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <FileCheck2 className="w-4 h-4 text-teal-700" />
                    <h3>
                      {lang === 'ar'
                        ? `سادساً: المستندات المرفوعة ومراجعتها (${profileDocs.length} ملف)`
                        : `6. Uploaded Documents & Verification (${profileDocs.length} files)`}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditDocReview({
                        graduationCertificate: true,
                        personalPhoto: true,
                        nationalIdFront: true,
                        nationalIdBack: true,
                        previousInternshipStatement: true,
                        noteAttachments: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.verifyAllDocs}</span>
                  </button>
                </div>

                {loadingDocs ? (
                  <div className="h-24 bg-slate-50 rounded-lg animate-pulse" />
                ) : (
                  <div className="space-y-2">
                    {MANDATORY_DOC_CATEGORIES.map((cat) => {
                      const docFile = profileDocs.find((d) => d.category === cat);
                      return (
                        <div
                          key={cat}
                          className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg"
                        >
                          <div className="space-y-1 min-w-0">
                            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-900">
                              <input
                                type="checkbox"
                                checked={editDocReview[cat]}
                                onChange={(e) =>
                                  setEditDocReview((prev) => ({
                                    ...prev,
                                    [cat]: e.target.checked,
                                  }))
                                }
                                className="w-4 h-4 accent-teal-800 rounded"
                              />
                              <span>{DOCUMENT_CATEGORY_LABELS[cat][lang]}</span>
                            </label>
                            {docFile && (
                              <div className="text-[11px] text-slate-500 ps-6 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="truncate max-w-[260px] font-medium text-slate-700">
                                  {docFile.fileName}
                                </span>
                                <span>·</span>
                                <span className="font-mono-tabular">
                                  {formatFileSize(docFile.fileSizeBytes)}
                                </span>
                                {docFile.mimeType && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono-tabular uppercase text-[10px]">
                                      {docFile.mimeType.split('/')[1] || docFile.mimeType}
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-xs">
                            {docFile ? (
                              <>
                                {docFile.dataUrl ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setPreviewDoc(docFile)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>{t.previewDoc}</span>
                                    </button>
                                    <a
                                      href={docFile.dataUrl}
                                      download={docFile.fileName}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-white hover:bg-teal-50 border border-teal-200 rounded-md"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>{t.downloadDoc}</span>
                                    </a>
                                  </>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">
                                    {lang === 'ar'
                                      ? 'معاينة غير متاحة'
                                      : 'Preview unavailable'}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">
                                {t.noFileUploaded}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Optional Note Attachments */}
                    {(() => {
                      const noteFiles = profileDocs.filter(
                        (d) => d.category === 'noteAttachment',
                      );
                      return (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-900">
                              <input
                                type="checkbox"
                                checked={editDocReview.noteAttachments}
                                onChange={(e) =>
                                  setEditDocReview((prev) => ({
                                    ...prev,
                                    noteAttachments: e.target.checked,
                                  }))
                                }
                                className="w-4 h-4 accent-teal-800 rounded"
                              />
                              <span>
                                {DOCUMENT_CATEGORY_LABELS.noteAttachment[lang]} (
                                {noteFiles.length})
                              </span>
                            </label>
                            {noteFiles.length === 0 && (
                              <span className="text-[11px] text-slate-400">
                                {lang === 'ar'
                                  ? 'لا توجد مرفقات إضافية'
                                  : 'No optional attachments'}
                              </span>
                            )}
                          </div>
                          {noteFiles.length > 0 && (
                            <div className="flex flex-wrap gap-2 ps-6">
                              {noteFiles.map((nf) => (
                                <div
                                  key={nf.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md"
                                >
                                  <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span className="truncate max-w-[160px] font-medium text-slate-800">
                                    {nf.fileName}
                                  </span>
                                  <span className="text-[10px] font-mono-tabular text-slate-400">
                                    ({formatFileSize(nf.fileSizeBytes)})
                                  </span>
                                  {nf.dataUrl && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setPreviewDoc(nf)}
                                        className="text-slate-600 hover:text-teal-800 p-0.5"
                                        title={t.previewDoc}
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                      </button>
                                      <a
                                        href={nf.dataUrl}
                                        download={nf.fileName}
                                        className="text-teal-700 hover:text-teal-900 p-0.5"
                                        title={t.downloadDoc}
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </a>
                                    </>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Inline Document Preview Panel */}
                {previewDoc && previewDoc.dataUrl && (
                  <div className="border border-slate-300 rounded-xl overflow-hidden bg-slate-50">
                    <div className="flex items-center justify-between px-4 py-2.5 bg-white border-b border-slate-200 text-xs">
                      <span className="font-semibold text-slate-900 truncate">
                        {previewDoc.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(null)}
                        className="text-slate-500 hover:text-slate-900"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="p-4 flex justify-center">
                      {previewDoc.mimeType === 'application/pdf' ? (
                        <iframe
                          src={previewDoc.dataUrl}
                          title={previewDoc.fileName}
                          className="w-full h-[420px] rounded border border-slate-200 bg-white"
                        />
                      ) : (
                        <img
                          src={previewDoc.dataUrl}
                          alt={previewDoc.fileName}
                          className="max-h-[420px] object-contain rounded border border-slate-200 bg-white"
                        />
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* SECTION 7: Status Decision & Admin Notes */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {lang === 'ar'
                      ? `سابعاً: ${t.statusDecision}`
                      : `7. ${t.statusDecision}`}
                  </h3>
                  {selectedApp.reviewedBy && (
                    <span className="text-[11px] text-slate-500">
                      {lang === 'ar' ? 'آخر مراجعة بواسطة:' : 'Last reviewed by:'}{' '}
                      <span className="font-semibold text-slate-700">
                        {selectedApp.reviewedBy}
                      </span>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {(
                    [
                      'under_review',
                      'accepted',
                      'incomplete_documents',
                      'applicant_revision_required',
                      'rejected',
                    ] as ApplicationStatus[]
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setEditStatus(st)}
                      className={`px-3 py-2.5 text-xs font-bold rounded-lg border transition-colors ${
                        editStatus === st
                          ? getStatusStyle(st)
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {STATUS_LABELS[st][lang]}
                    </button>
                  ))}
                </div>

                {editStatus === 'accepted' && (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950 space-y-1">
                    <div className="font-bold text-emerald-900">
                      {lang === 'ar'
                        ? 'سيتم إظهار عبارة التهنئة بالقبول للمتقدم تلقائياً'
                        : 'An automatic congratulatory acceptance message will be displayed to the applicant'}
                    </div>
                    <p className="leading-relaxed">
                      {lang === 'ar'
                        ? 'بمجرد حفظ حالة «قبول»، تختفي عبارة «تحت المراجعة / بانتظار المراجعة» وتظهر للمتقدم رسالة التهنئة بالقبول، مرفقاً بها التعليمات وخطوات استكمال التدريب التي تكتبها أدناه.'
                        : 'Once saved as Accepted, "Under Review / Pending Review" is replaced by an automatic congratulatory banner along with the training completion instructions you enter below.'}
                    </p>
                  </div>
                )}

                {editStatus === 'applicant_revision_required' && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-950">
                    {lang === 'ar'
                      ? 'عند حفظ هذه الحالة، سيتم فتح استمارة المتقدم للتعديل وإظهار ملاحظات الإدارة أدناه في صفحة «متابعة طلباتي» لكي يراجع البيانات المطلوبة ويعيد إرسالها.'
                      : 'Saving this status unlocks the applicant’s form for editing and displays your notes below inside their "My Applications" page.'}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {editStatus === 'accepted'
                      ? lang === 'ar'
                        ? 'تعليمات وخطوات استكمال التدريب للمتقدم (تظهر أسفل عبارة التهنئة)'
                        : 'Training Completion Instructions & Next Steps (shown under the congratulatory message)'
                      : editStatus === 'applicant_revision_required'
                        ? lang === 'ar'
                          ? 'ملاحظات الإدارة للمتقدم حول البيانات المطلوب مراجعتها وتعديلها'
                          : 'Administration Notes on Data Requiring Revision'
                        : t.adminNotesLabel}
                  </label>
                  <textarea
                    rows={editStatus === 'accepted' ? 4 : 3}
                    maxLength={3000}
                    value={editAdminNotes}
                    onChange={(e) => setEditAdminNotes(e.target.value)}
                    placeholder={
                      editStatus === 'accepted'
                        ? lang === 'ar'
                          ? 'مثال:\n1- التوجه إلى مقر الإدارة المركزية للتدريب الإلزامي لاستلام خطاب التوزيع.\n2- إحضار أصل شهادة التخرج والبطاقة الشخصية وصورتين شخصيتين.\n3- استكمال إجراءات القيد وسداد الرسوم قبل بدء الدورة...'
                          : 'Example:\n1. Visit the Central Training Administration office to collect your rotation letter.\n2. Bring original graduation certificate, national ID, and 2 personal photos.\n3. Complete registration before your rotation start date...'
                        : ''
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </section>
            </div>

            {/* Sticky Footer Save Actions */}
            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleDeleteApp(selectedApp.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t.delete}</span>
              </button>

              <div className="flex items-center gap-3">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <Check className="w-4 h-4" />
                    {t.saved}
                  </span>
                )}
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => void handleSaveReview()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingReview ? t.saving : t.saveReview}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
