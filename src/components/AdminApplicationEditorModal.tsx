import React, { useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import {
  AVAILABLE_TRAINING_YEARS,
  getOfficialPeriodDates,
  getPeriodsForSpecialty,
  SPECIALTIES,
  SPECIALTY_BY_ID,
  YEAR1_SPECIALTIES,
  YEAR2_SPECIALTIES,
} from '../data/specialties';
import {
  GRADE_LABELS,
  STATUS_LABELS,
  UNIVERSITY_LOCATION_LABELS,
  UNIVERSITY_TYPE_LABELS,
} from '../data/translations';
import {
  adminCreateApplication,
  adminUpdateApplication,
} from '../services/apiService';
import type {
  ApplicationStatus,
  GradeType,
  IdType,
  InternshipApplication,
  InternshipSystem,
  Language,
  RequestedTrainingEntry,
  TrainingYear,
  UniversityLocation,
  UniversityType,
} from '../types/portal';

interface AdminApplicationEditorModalProps {
  open: boolean;
  lang: Language;
  record: InternshipApplication | null;
  defaultIsDemo?: boolean;
  onClose: () => void;
  onSaved: (saved: InternshipApplication) => void;
}

export const AdminApplicationEditorModal: React.FC<
  AdminApplicationEditorModalProps
> = ({ open, lang, record, defaultIsDemo = false, onClose, onSaved }) => {
  const ar = lang === 'ar';
  const isEdit = Boolean(record);

  const [fullName, setFullName] = useState(record?.fullName || '');
  const [idType, setIdType] = useState<IdType>(record?.idType || 'national_id');
  const [nationalIdOrPassport, setNationalIdOrPassport] = useState(
    record?.nationalIdOrPassport || '',
  );
  const [mobilePhone, setMobilePhone] = useState(record?.mobilePhone || '');
  const [residenceAddress, setResidenceAddress] = useState(
    record?.residenceAddress || '',
  );
  const [universityLocation, setUniversityLocation] =
    useState<UniversityLocation>(record?.universityLocation || 'inside_egypt');
  const [universityType, setUniversityType] = useState<UniversityType>(
    record?.universityType || 'public',
  );
  const [universityName, setUniversityName] = useState(
    record?.universityName || '',
  );
  const [graduationYear, setGraduationYear] = useState(
    record?.graduationYear || '2025',
  );
  const [grade, setGrade] = useState<GradeType>(record?.grade || 'very_good');
  const [cumulativeTotal, setCumulativeTotal] = useState(
    record?.cumulativeTotal || '5100 / 6000',
  );
  const [cumulativePercentage, setCumulativePercentage] = useState(
    record?.cumulativePercentage || '85.0%',
  );
  const [internshipSystem, setInternshipSystem] = useState<InternshipSystem>(
    record?.internshipSystem || '5+2',
  );
  const [trainingYear, setTrainingYear] = useState<TrainingYear>(
    record?.trainingYear || 'year1',
  );
  const [status, setStatus] = useState<ApplicationStatus>(
    record?.status || 'under_review',
  );
  const [allDocumentsVerified, setAllDocumentsVerified] = useState<boolean>(
    record?.allDocumentsVerified ?? false,
  );
  const [isDemo, setIsDemo] = useState<boolean>(
    record?.isDemo ?? defaultIsDemo,
  );
  const [notes, setNotes] = useState(record?.notes || '');
  const [adminNotes, setAdminNotes] = useState(record?.adminNotes || '');
  const [requested, setRequested] = useState<RequestedTrainingEntry[]>(() => {
    if (record && record.requestedSpecialties.length > 0) {
      return record.requestedSpecialties;
    }
    const sp = YEAR1_SPECIALTIES[0];
    const yr = AVAILABLE_TRAINING_YEARS[0];
    return [
      {
        specialtyId: sp.id,
        durationMonths: sp.durationMonths,
        year: yr,
        periodId: '3m_mar_may',
        ...getOfficialPeriodDates('3m_mar_may', yr),
      },
    ];
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const eligibleSpecialties =
    internshipSystem === '6+1'
      ? SPECIALTIES
      : trainingYear === 'year2'
        ? YEAR2_SPECIALTIES
        : YEAR1_SPECIALTIES;

  const totalMonths = requested.reduce((s, r) => s + r.durationMonths, 0);

  const handleSystemChange = (next: InternshipSystem) => {
    setInternshipSystem(next);
    const nextYear: TrainingYear = next === '6+1' ? 'none' : 'year1';
    setTrainingYear(nextYear);
    const sp = next === '6+1' ? SPECIALTIES[0] : YEAR1_SPECIALTIES[0];
    const p = getPeriodsForSpecialty(sp.id)[0];
    const yr = AVAILABLE_TRAINING_YEARS[0];
    setRequested([
      {
        specialtyId: sp.id,
        durationMonths: sp.durationMonths,
        year: yr,
        periodId: p.id,
        ...getOfficialPeriodDates(p.id, yr),
      },
    ]);
  };

  const handleYearChange = (next: TrainingYear) => {
    setTrainingYear(next);
    const list = next === 'year2' ? YEAR2_SPECIALTIES : YEAR1_SPECIALTIES;
    const sp = list[0];
    const p = getPeriodsForSpecialty(sp.id)[0];
    const yr = AVAILABLE_TRAINING_YEARS[0];
    setRequested([
      {
        specialtyId: sp.id,
        durationMonths: sp.durationMonths,
        year: yr,
        periodId: p.id,
        ...getOfficialPeriodDates(p.id, yr),
      },
    ]);
  };

  const addRotation = () => {
    const usedSpecs = new Set(requested.map((r) => r.specialtyId));
    const rem = 6 - totalMonths;
    const sp = eligibleSpecialties.find(
      (s) => !usedSpecs.has(s.id) && s.durationMonths <= rem,
    );
    if (!sp) return;
    const periods = getPeriodsForSpecialty(sp.id);
    const yr = AVAILABLE_TRAINING_YEARS[0];
    const freePeriod =
      periods.find((p) => {
        const { startDate, endDate } = getOfficialPeriodDates(p.id, yr);
        return !requested.some(
          (r) =>
            (r.year === yr && r.periodId === p.id) ||
            (r.startDate <= endDate && startDate <= r.endDate),
        );
      }) || periods[0];
    setRequested((prev) => [
      ...prev,
      {
        specialtyId: sp.id,
        durationMonths: sp.durationMonths,
        year: yr,
        periodId: freePeriod.id,
        ...getOfficialPeriodDates(freePeriod.id, yr),
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 3) {
      setError(ar ? 'يرجى إدخال الاسم الكامل (3 أحرف على الأقل).' : 'Full name is required.');
      return;
    }
    if (requested.length === 0) {
      setError(
        ar ? 'يرجى إضافة تخصص مطلوب واحد على الأقل.' : 'Please include at least one specialty.',
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        fullName: fullName.trim(),
        idType,
        nationalIdOrPassport: nationalIdOrPassport.trim(),
        mobilePhone: mobilePhone.trim(),
        residenceAddress: residenceAddress.trim(),
        universityLocation,
        universityType,
        universityName: universityName.trim(),
        graduationYear: graduationYear.trim(),
        grade,
        cumulativeTotal: cumulativeTotal.trim(),
        cumulativePercentage: cumulativePercentage.trim(),
        internshipSystem,
        trainingYear: internshipSystem === '6+1' ? 'none' : trainingYear,
        status,
        allDocumentsVerified,
        isDemo,
        notes,
        adminNotes,
        requestedSpecialties: requested,
      };
      const saved = record
        ? await adminUpdateApplication(record.id, payload)
        : await adminCreateApplication(payload);
      onSaved(saved);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? 'تعذر حفظ السجل.'
            : 'Failed to save record.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isEdit
                ? ar
                  ? `تعديل السجل (${record?.referenceCode})`
                  : `Edit Record (${record?.referenceCode})`
                : ar
                  ? 'إضافة سجل متقدم جديد'
                  : 'Add New Applicant Record'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {ar
                ? 'يتم الحفظ مباشرة في قاعدة بيانات Neon مع تحديث السعات تلقائياً.'
                : 'Saved directly to Neon PostgreSQL with automatic capacity recalculation.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label={ar ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'الاسم الرباعي *' : 'Full Name *'}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'نوع الهوية' : 'ID Type'}
              </label>
              <select
                value={idType}
                onChange={(e) => setIdType(e.target.value as IdType)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="national_id">
                  {ar ? 'رقم قومي' : 'National ID'}
                </option>
                <option value="passport">
                  {ar ? 'جواز سفر' : 'Passport'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'رقم الهوية / الجواز' : 'ID / Passport Number'}
              </label>
              <input
                type="text"
                value={nationalIdOrPassport}
                onChange={(e) => setNationalIdOrPassport(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'رقم الهاتف' : 'Mobile Phone'}
              </label>
              <input
                type="text"
                value={mobilePhone}
                onChange={(e) => setMobilePhone(e.target.value.replace(/\D/g, ''))}
                className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'محل الإقامة' : 'Residence Address'}
              </label>
              <input
                type="text"
                value={residenceAddress}
                onChange={(e) => setResidenceAddress(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'مكان الجامعة' : 'University Location'}
              </label>
              <select
                value={universityLocation}
                onChange={(e) =>
                  setUniversityLocation(e.target.value as UniversityLocation)
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="inside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.inside_egypt[lang]}
                </option>
                <option value="outside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.outside_egypt[lang]}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'نوع الجامعة' : 'University Type'}
              </label>
              <select
                value={universityType}
                onChange={(e) =>
                  setUniversityType(e.target.value as UniversityType)
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="public">{UNIVERSITY_TYPE_LABELS.public[lang]}</option>
                <option value="private">{UNIVERSITY_TYPE_LABELS.private[lang]}</option>
                <option value="national">{UNIVERSITY_TYPE_LABELS.national[lang]}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'اسم الجامعة' : 'University Name'}
              </label>
              <input
                type="text"
                value={universityName}
                onChange={(e) => setUniversityName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'سنة التخرج' : 'Graduation Year'}
              </label>
              <input
                type="text"
                value={graduationYear}
                onChange={(e) => setGraduationYear(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'التقدير' : 'Grade'}
              </label>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as GradeType)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="excellent">{GRADE_LABELS.excellent[lang]}</option>
                <option value="very_good">{GRADE_LABELS.very_good[lang]}</option>
                <option value="good">{GRADE_LABELS.good[lang]}</option>
                <option value="pass">{GRADE_LABELS.pass[lang]}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'النسبة المئوية / المجموع' : 'Percentage / Total'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={cumulativePercentage}
                  onChange={(e) => setCumulativePercentage(e.target.value)}
                  placeholder="88.5%"
                  className="px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={cumulativeTotal}
                  onChange={(e) => setCumulativeTotal(e.target.value)}
                  placeholder="5300 / 6000"
                  className="px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'نظام الامتياز' : 'Internship System'}
              </label>
              <select
                value={internshipSystem}
                onChange={(e) =>
                  handleSystemChange(e.target.value as InternshipSystem)
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="5+2">{ar ? 'نظام (5+2)' : '(5+2) System'}</option>
                <option value="6+1">{ar ? 'نظام (6+1)' : '(6+1) System'}</option>
              </select>
            </div>

            {internshipSystem === '5+2' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'سنة التدريب (5+2)' : 'Training Year (5+2)'}
                </label>
                <select
                  value={trainingYear === 'year2' ? 'year2' : 'year1'}
                  onChange={(e) =>
                    handleYearChange(e.target.value as TrainingYear)
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="year1">
                    {ar ? 'السنة الأولى فقط' : 'Year 1 Only'}
                  </option>
                  <option value="year2">
                    {ar ? 'السنة الثانية فقط' : 'Year 2 Only'}
                  </option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'حالة الطلب' : 'Application Status'}
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {(['under_review', 'accepted', 'incomplete_documents', 'rejected'] as ApplicationStatus[]).map(
                  (st) => (
                    <option key={st} value={st}>
                      {STATUS_LABELS[st][lang]}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allDocumentsVerified}
                  onChange={(e) => setAllDocumentsVerified(e.target.checked)}
                  className="w-4 h-4 accent-teal-800 rounded"
                />
                <span>{ar ? 'المستندات مراجعة' : 'Docs verified'}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDemo}
                  onChange={(e) => setIsDemo(e.target.checked)}
                  className="w-4 h-4 accent-teal-800 rounded"
                />
                <span>{ar ? 'سجل تجريبي' : 'Demo record'}</span>
              </label>
            </div>
          </div>

          {/* Requested Specialties Editor */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                {ar ? 'التخصصات والفترات المطلوبة' : 'Requested Specialties & Periods'}{' '}
                <span className="font-mono-tabular font-normal text-slate-500">
                  ({totalMonths} / 6 {ar ? 'أشهر' : 'mo'})
                </span>
              </div>
              <button
                type="button"
                disabled={totalMonths >= 6 || requested.length >= 3}
                onClick={addRotation}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{ar ? 'إضافة تخصص' : 'Add Specialty'}</span>
              </button>
            </div>

            <div className="space-y-2">
              {requested.map((row, idx) => {
                const periods = getPeriodsForSpecialty(row.specialtyId);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg items-center"
                  >
                    <select
                      value={row.specialtyId}
                      onChange={(e) => {
                        const sp = SPECIALTY_BY_ID[e.target.value];
                        if (!sp) return;
                        const p = getPeriodsForSpecialty(sp.id)[0];
                        setRequested((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  specialtyId: sp.id,
                                  durationMonths: sp.durationMonths,
                                  year: item.year,
                                  periodId: p.id,
                                  ...getOfficialPeriodDates(p.id, item.year),
                                }
                              : item,
                          ),
                        );
                      }}
                      className="sm:col-span-5 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      {eligibleSpecialties.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {ar ? sp.nameAr : sp.nameEn}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.year}
                      onChange={(e) => {
                        const yr = Number(e.target.value);
                        setRequested((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  year: yr,
                                  ...getOfficialPeriodDates(item.periodId, yr),
                                }
                              : item,
                          ),
                        );
                      }}
                      className="sm:col-span-2 px-2 py-1.5 text-xs font-mono-tabular bg-white border border-slate-300 rounded-md"
                    >
                      {AVAILABLE_TRAINING_YEARS.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.periodId}
                      onChange={(e) => {
                        const pid = e.target.value;
                        setRequested((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  periodId: pid,
                                  ...getOfficialPeriodDates(pid, item.year),
                                }
                              : item,
                          ),
                        );
                      }}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      {periods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {ar ? p.labelAr : p.labelEn}
                        </option>
                      ))}
                    </select>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={requested.length <= 1}
                        onClick={() =>
                          setRequested((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30 rounded-md"
                        aria-label={ar ? 'حذف' : 'Remove'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'ملاحظات المتقدم' : 'Applicant Notes'}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {ar ? 'ملاحظات الإدارة' : 'Admin Notes'}
              </label>
              <textarea
                rows={2}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
            >
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? ar
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : ar
                    ? 'حفظ التعديلات'
                    : 'Save Record'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
