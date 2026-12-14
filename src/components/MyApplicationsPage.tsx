import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  FileCheck,
  Lock,
  PlusCircle,
} from 'lucide-react';
import { SPECIALTY_BY_ID } from '../data/specialties';
import { GRADE_LABELS, STATUS_LABELS, UI_TEXT } from '../data/translations';
import { fetchMyApplications } from '../services/apiService';
import type {
  ApplicationStatus,
  AuthUser,
  InternshipApplication,
  Language,
} from '../types/portal';

interface MyApplicationsPageProps {
  lang: Language;
  user: AuthUser | null;
  onSignIn: () => void;
  onGoToForm: () => void;
  onEditApplication?: (app: InternshipApplication) => void;
}

export function getStatusStyle(status: ApplicationStatus): string {
  switch (status) {
    case 'accepted':
      return 'text-emerald-800 bg-emerald-50 border-emerald-200';
    case 'rejected':
      return 'text-red-800 bg-red-50 border-red-200';
    case 'incomplete_documents':
      return 'text-amber-900 bg-amber-50 border-amber-200';
    case 'applicant_revision_required':
      return 'text-indigo-900 bg-indigo-50 border-indigo-300';
    case 'under_review':
    default:
      return 'text-slate-800 bg-slate-100 border-slate-200';
  }
}

export const MyApplicationsPage: React.FC<MyApplicationsPageProps> = ({
  lang,
  user,
  onSignIn,
  onGoToForm,
  onEditApplication,
}) => {
  const t = UI_TEXT[lang];
  const [apps, setApps] = useState<InternshipApplication[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchMyApplications()
      .then((list) => {
        if (active) setApps(list);
      })
      .catch(() => {
        if (active) setApps([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900">{t.signInRequiredTitle}</h2>
          <p className="text-sm text-slate-600">{t.signInRequiredDesc}</p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors"
          >
            {t.signInGoogle}
          </button>
        </div>
      </div>
    );
  }

  const hasActiveNonRejectedApp =
    user.role !== 'admin' && apps.some((a) => a.status !== 'rejected');
  const hasOnlyRejectedApps =
    user.role !== 'admin' && apps.length > 0 && !hasActiveNonRejectedApp;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t.navMyApps}</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {lang === 'ar'
              ? 'متابعة حالة طلبات التدريب الإلزامي ومراجعة المستندات المرفوعة.'
              : 'Track your submitted mandatory internship applications and document verification status.'}
          </p>
        </div>
        {!loading && !hasActiveNonRejectedApp && (
          <button
            type="button"
            onClick={onGoToForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            <span>
              {hasOnlyRejectedApps
                ? lang === 'ar'
                  ? 'تقديم استمارة جديدة'
                  : 'Submit New Application'
                : t.navForm}
            </span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-36 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : apps.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">
            {lang === 'ar'
              ? 'لم تقم بتقديم أي طلب تدريب بعد.'
              : 'You have not submitted any internship applications yet.'}
          </p>
          <button
            type="button"
            onClick={onGoToForm}
            className="px-4 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors"
          >
            {t.navForm}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {apps.map((app) => (
            <div
              key={app.id}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-4">
                  {app.photoPreviewUrl ? (
                    <img
                      src={app.photoPreviewUrl}
                      alt={app.fullName}
                      className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-lg shrink-0">
                      {app.fullName.charAt(0)}
                    </div>
                  )}
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {app.fullName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                      <span className="font-mono-tabular font-semibold text-teal-800">
                        {app.referenceCode}
                      </span>
                      <span>·</span>
                      <span>{app.universityName}</span>
                      <span>·</span>
                      <span>{GRADE_LABELS[app.grade][lang]}</span>
                      <span>·</span>
                      <span className="font-mono-tabular">
                        {app.internshipSystem}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5">
                  <span
                    className={`inline-flex items-center px-3 py-1 text-xs font-bold border rounded-md ${getStatusStyle(
                      app.status,
                    )}`}
                  >
                    {STATUS_LABELS[app.status][lang]}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    {app.status === 'accepted' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 font-semibold">
                          {lang === 'ar'
                            ? 'تم قبول واعتماد الطلب'
                            : 'Accepted & Approved'}
                        </span>
                      </>
                    ) : app.allDocumentsVerified ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{t.docsVerified}</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{t.docsPending}</span>
                      </>
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  {lang === 'ar'
                    ? 'التخصصات المطلوبة للتدريب:'
                    : 'Requested Training Rotations:'}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {app.requestedSpecialties.map((r, i) => {
                    const sp = SPECIALTY_BY_ID[r.specialtyId];
                    return (
                      <div
                        key={i}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1"
                      >
                        <div className="font-bold text-slate-900">
                          {sp ? (lang === 'ar' ? sp.nameAr : sp.nameEn) : r.specialtyId}
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-600 font-mono-tabular">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            {r.startDate} → {r.endDate}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {app.status === 'accepted' ? (
                <div className="p-5 bg-emerald-50 border-2 border-emerald-300 rounded-xl space-y-3.5">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-base text-emerald-950">
                        {lang === 'ar'
                          ? 'ألف مبروك! تم قبول طلبك للتدريب الإلزامي بمستشفيات جامعة المنصورة'
                          : 'Congratulations! Your Mandatory Internship Application Has Been Accepted'}
                      </div>
                      <p className="text-xs sm:text-sm text-emerald-900 leading-relaxed">
                        {lang === 'ar'
                          ? `تتقدم الإدارة المركزية للتدريب الإلزامي بكلية الطب – جامعة المنصورة بأصدق التهاني للدكتور/الدكتورة ${app.fullName} بمناسبة قبول طلب التدريب، ونتمنى لكم فترة تدريب إكلينيكي موفقة ومثمرة.`
                          : `The Central Administration for Mandatory Training at the Faculty of Medicine, Mansoura University congratulates Dr. ${app.fullName} on being accepted for clinical training and wishes you a successful rotation.`}
                      </p>
                    </div>
                  </div>

                  {app.adminNotes && (
                    <div className="p-4 bg-white border border-emerald-200 rounded-lg text-xs sm:text-sm text-slate-800 space-y-2">
                      <div className="flex items-center gap-2 font-bold text-emerald-950">
                        <ClipboardList className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? 'تعليمات وخطوات استكمال التدريب من الإدارة:'
                            : 'Instructions & Steps to Complete Training:'}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed text-slate-700">
                        {app.adminNotes}
                      </p>
                    </div>
                  )}
                </div>
              ) : app.status === 'applicant_revision_required' ? (
                <div className="p-4 bg-indigo-50 border-2 border-indigo-300 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-indigo-950">
                      <AlertCircle className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-bold text-sm text-indigo-950">
                          {lang === 'ar'
                            ? 'طلب مراجعة وتعديل البيانات من قِبل الإدارة'
                            : 'Administration Requested Data Revision'}
                        </div>
                        <p className="text-indigo-900 leading-relaxed">
                          {lang === 'ar'
                            ? 'تم فتح استمارتك للتعديل بناءً على مراجعة الإدارة. يرجى الاطلاع على ملاحظات الإدارة بالأسفل وتعديل البيانات المطلوبة ثم إعادة الإرسال.'
                            : 'Your application has been unlocked for editing. Please review the notes below, update the requested details, and resubmit.'}
                        </p>
                      </div>
                    </div>
                    {onEditApplication && (
                      <button
                        type="button"
                        onClick={() => onEditApplication(app)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar'
                            ? 'فتح الاستمارة للتعديل'
                            : 'Open Form to Revise'}
                        </span>
                      </button>
                    )}
                  </div>

                  {app.adminNotes && (
                    <div className="p-3 bg-white border border-indigo-200 rounded-lg text-xs text-slate-800 flex items-start gap-2">
                      <FileCheck className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-indigo-950">
                          {lang === 'ar' ? 'ملاحظات الإدارة: ' : 'Administration Notes: '}
                        </span>
                        <span className="whitespace-pre-wrap">{app.adminNotes}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {app.adminNotes && (
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex items-start gap-2">
                      <FileCheck className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-slate-900">
                          {lang === 'ar' ? 'ملاحظات الإدارة: ' : 'Administration Notes: '}
                        </span>
                        <span className="whitespace-pre-wrap">{app.adminNotes}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 pt-1">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'الاستمارة مقفلة بعد الإرسال ولا يمكن تعديلها إلا إذا قامت الإدارة بفتحها لمراجعة البيانات.'
                        : 'Submitted applications are locked and can only be edited if Administration opens them for data revision.'}
                    </span>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
