import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Image as ImageIcon,
  Lock,
  Save,
  ShieldAlert,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  ALL_PERIOD_IDS,
  AVAILABLE_TRAINING_YEARS,
  getDefaultTrainingAvailability,
  getPeriodsForSpecialty,
  getSlotKey,
  SPECIALTIES,
  THREE_MONTH_PERIODS,
  TWO_MONTH_PERIODS,
  YEAR1_SPECIALTIES,
  YEAR2_SPECIALTIES,
} from '../data/specialties';
import { UI_TEXT } from '../data/translations';
import {
  fetchCapacityConfig,
  saveCapacityConfig,
  savePortalSettings,
} from '../services/apiService';
import {
  FULL_ADMIN_PERMISSIONS,
  type AdminPermissions,
  type Language,
  type PortalSettings,
  type TrainingAvailabilityConfig,
} from '../types/portal';
import { processCoverPhotoFile } from '../utils/fileProcessor';
import { UserAccountsPanel } from './UserAccountsPanel';

interface SettingsPageProps {
  lang: Language;
  adminEmail: string;
  currentUserId: string;
  permissions?: AdminPermissions;
  portalSettings: PortalSettings;
  onSettingsUpdated: (next: PortalSettings) => void;
  onSelfUpdated?: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  lang,
  adminEmail,
  currentUserId,
  permissions,
  portalSettings,
  onSettingsUpdated,
  onSelfUpdated,
}) => {
  const t = UI_TEXT[lang];
  const perms: AdminPermissions = permissions || FULL_ADMIN_PERMISSIONS;

  // Window control state
  const [isOpen, setIsOpen] = useState(portalSettings.isOpen);
  const [closeAt, setCloseAt] = useState(portalSettings.closeAt || '');
  const [closedMessageAr, setClosedMessageAr] = useState(
    portalSettings.closedMessageAr,
  );
  const [closedMessageEn, setClosedMessageEn] = useState(
    portalSettings.closedMessageEn,
  );
  const [coverPhotoUrl, setCoverPhotoUrl] = useState(
    portalSettings.coverPhotoUrl || '',
  );
  const [coverError, setCoverError] = useState<string | null>(null);
  const [processingCover, setProcessingCover] = useState(false);
  const [savingWindow, setSavingWindow] = useState(false);
  const [windowSavedToast, setWindowSavedToast] = useState(false);

  // Available Training Years & Periods state
  const [availability, setAvailability] = useState<TrainingAvailabilityConfig>(
    () => portalSettings.availableTraining || getDefaultTrainingAvailability(),
  );
  const [availActiveYear, setAvailActiveYear] = useState<number>(
    AVAILABLE_TRAINING_YEARS[0],
  );
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [availSavedToast, setAvailSavedToast] = useState(false);

  // Capacity manager state
  const [selectedYear, setSelectedYear] = useState<number>(
    AVAILABLE_TRAINING_YEARS[0],
  );
  const [slots, setSlots] = useState<Record<string, number>>({});
  const [occupied, setOccupied] = useState<Record<string, number>>({});
  const [loadingCap, setLoadingCap] = useState(true);
  const [savingCap, setSavingCap] = useState(false);
  const [capSavedToast, setCapSavedToast] = useState(false);

  // Quick single-slot setter (exact flow from PDF: choose specialty -> choose period -> set max)
  const [quickSpecId, setQuickSpecId] = useState<string>(SPECIALTIES[0].id);
  const quickPeriods = getPeriodsForSpecialty(quickSpecId);
  const [quickPeriodId, setQuickPeriodId] = useState<string>(
    quickPeriods[0].id,
  );
  const [quickMax, setQuickMax] = useState<number>(15);
  const [bulkDefault, setBulkDefault] = useState<number>(10);

  useEffect(() => {
    setIsOpen(portalSettings.isOpen);
    setCloseAt(portalSettings.closeAt || '');
    setClosedMessageAr(portalSettings.closedMessageAr);
    setClosedMessageEn(portalSettings.closedMessageEn);
    setCoverPhotoUrl(portalSettings.coverPhotoUrl || '');
    if (portalSettings.availableTraining) {
      setAvailability(portalSettings.availableTraining);
    }
  }, [portalSettings]);

  useEffect(() => {
    let active = true;
    setLoadingCap(true);
    fetchCapacityConfig(selectedYear)
      .then((cfg) => {
        if (!active) return;
        setSlots(cfg.slots);
        setOccupied(cfg.occupied);
      })
      .finally(() => {
        if (active) setLoadingCap(false);
      });
    return () => {
      active = false;
    };
  }, [selectedYear]);

  const handleQuickSpecChange = (nextSpecId: string) => {
    setQuickSpecId(nextSpecId);
    const periods = getPeriodsForSpecialty(nextSpecId);
    const nextPeriod = periods[0].id;
    setQuickPeriodId(nextPeriod);
    const key = getSlotKey(nextSpecId, nextPeriod);
    setQuickMax(slots[key] ?? 15);
  };

  const handleQuickPeriodChange = (nextPeriodId: string) => {
    setQuickPeriodId(nextPeriodId);
    const key = getSlotKey(quickSpecId, nextPeriodId);
    setQuickMax(slots[key] ?? 15);
  };

  const handleCoverPhotoSelect = async (file: File | undefined) => {
    if (!file) return;
    setCoverError(null);
    setProcessingCover(true);
    try {
      const result = await processCoverPhotoFile(file, lang);
      if (result.error) {
        setCoverError(result.error);
        return;
      }
      if (result.dataUrl) {
        setCoverPhotoUrl(result.dataUrl);
      }
    } finally {
      setProcessingCover(false);
    }
  };

  const handleSaveWindow = async () => {
    setSavingWindow(true);
    setWindowSavedToast(false);
    setCoverError(null);
    try {
      const next: Omit<PortalSettings, 'updatedAt'> = {
        isOpen,
        closeAt: closeAt.trim(),
        closedMessageAr: closedMessageAr.trim(),
        closedMessageEn: closedMessageEn.trim(),
        coverPhotoUrl,
        availableTraining: availability,
        updatedBy: adminEmail,
      };
      await savePortalSettings(next);
      onSettingsUpdated(next);
      setWindowSavedToast(true);
      setTimeout(() => setWindowSavedToast(false), 3000);
    } catch (err) {
      setCoverError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر حفظ الإعدادات. يرجى المحاولة مجدداً.'
            : 'Failed to save settings. Please try again.',
      );
    } finally {
      setSavingWindow(false);
    }
  };

  const toggleEnabledYear = (yr: number) => {
    setAvailability((prev) => {
      const exists = prev.enabledYears.includes(yr);
      const nextYears = exists
        ? prev.enabledYears.filter((y) => y !== yr)
        : [...prev.enabledYears, yr].sort((a, b) => a - b);
      const nextPeriodsByYear = { ...prev.enabledPeriodsByYear };
      if (!exists && (!nextPeriodsByYear[String(yr)] || nextPeriodsByYear[String(yr)].length === 0)) {
        nextPeriodsByYear[String(yr)] = [...ALL_PERIOD_IDS];
      }
      return {
        configured: true,
        enabledYears: nextYears,
        enabledPeriodsByYear: nextPeriodsByYear,
      };
    });
  };

  const togglePeriodForActiveYear = (periodId: string) => {
    const key = String(availActiveYear);
    setAvailability((prev) => {
      const current = prev.enabledPeriodsByYear[key] || [];
      const exists = current.includes(periodId);
      const nextList = exists
        ? current.filter((id) => id !== periodId)
        : [...current, periodId];
      return {
        configured: true,
        enabledYears: prev.enabledYears,
        enabledPeriodsByYear: {
          ...prev.enabledPeriodsByYear,
          [key]: nextList,
        },
      };
    });
  };

  const setGroupPeriodsForActiveYear = (periodIds: string[], enable: boolean) => {
    const key = String(availActiveYear);
    setAvailability((prev) => {
      const currentSet = new Set(prev.enabledPeriodsByYear[key] || []);
      for (const pid of periodIds) {
        if (enable) currentSet.add(pid);
        else currentSet.delete(pid);
      }
      return {
        configured: true,
        enabledYears: prev.enabledYears,
        enabledPeriodsByYear: {
          ...prev.enabledPeriodsByYear,
          [key]: Array.from(currentSet),
        },
      };
    });
  };

  const handleSaveAvailability = async () => {
    setSavingAvailability(true);
    setAvailSavedToast(false);
    try {
      const configuredAvailability: TrainingAvailabilityConfig = {
        ...availability,
        configured: true,
      };
      const next: Omit<PortalSettings, 'updatedAt'> = {
        isOpen,
        closeAt: closeAt.trim(),
        closedMessageAr: closedMessageAr.trim(),
        closedMessageEn: closedMessageEn.trim(),
        coverPhotoUrl,
        availableTraining: configuredAvailability,
        updatedBy: adminEmail,
      };
      await savePortalSettings(next);
      setAvailability(configuredAvailability);
      onSettingsUpdated(next);
      setAvailSavedToast(true);
      setTimeout(() => setAvailSavedToast(false), 3000);
    } finally {
      setSavingAvailability(false);
    }
  };

  const handleSlotChange = (specId: string, periodId: string, raw: string) => {
    const key = getSlotKey(specId, periodId);
    if (raw === '') {
      setSlots((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const parsed = Math.max(0, Math.min(500, parseInt(raw, 10) || 0));
    setSlots((prev) => ({ ...prev, [key]: parsed }));
  };

  const handleApplyQuickSlot = async () => {
    const key = getSlotKey(quickSpecId, quickPeriodId);
    const val = Math.max(0, Math.min(500, Number(quickMax) || 0));
    const nextSlots = { ...slots, [key]: val };
    setSlots(nextSlots);
    setSavingCap(true);
    setCapSavedToast(false);
    try {
      await saveCapacityConfig(selectedYear, nextSlots);
      setCapSavedToast(true);
      setTimeout(() => setCapSavedToast(false), 3000);
    } finally {
      setSavingCap(false);
    }
  };

  const handleApplyBulkEmpty = () => {
    const val = Math.max(0, Math.min(500, Number(bulkDefault) || 0));
    const nextSlots = { ...slots };
    for (const sp of YEAR1_SPECIALTIES) {
      for (const p of THREE_MONTH_PERIODS) {
        const k = getSlotKey(sp.id, p.id);
        if (nextSlots[k] === undefined) nextSlots[k] = val;
      }
    }
    for (const sp of YEAR2_SPECIALTIES) {
      for (const p of TWO_MONTH_PERIODS) {
        const k = getSlotKey(sp.id, p.id);
        if (nextSlots[k] === undefined) nextSlots[k] = val;
      }
    }
    setSlots(nextSlots);
  };

  const handleSaveAllCapacities = async () => {
    setSavingCap(true);
    setCapSavedToast(false);
    try {
      await saveCapacityConfig(selectedYear, slots);
      setCapSavedToast(true);
      setTimeout(() => setCapSavedToast(false), 3000);
    } finally {
      setSavingCap(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-12">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t.settingsTitle}</h1>
        <p className="text-sm text-slate-600 mt-1">{t.capacitySubtitle}</p>
      </div>

      {/* SECTION 1: Application Window Control */}
      {perms.manageWindowSettings && (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            {t.windowControlTitle}
          </h2>
          {windowSavedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <Check className="w-4 h-4" />
              {t.saved}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Manual Open / Close Toggle */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-slate-800">
              {t.openPortalLabel}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsOpen(true)}
                className={`flex items-center justify-center gap-2 px-4 py-3 text-xs font-bold rounded-lg border transition-colors ${
                  isOpen
                    ? 'bg-emerald-50 border-emerald-600 text-emerald-900'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Unlock className="w-4 h-4 shrink-0" />
                <span>{lang === 'ar' ? 'فتح باب التقديم' : 'Open Portal'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className={`flex items-center justify-center gap-2 px-4 py-3 text-xs font-bold rounded-lg border transition-colors ${
                  !isOpen
                    ? 'bg-red-50 border-red-600 text-red-900'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>{lang === 'ar' ? 'إغلاق يدوي' : 'Close Manually'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500">
              {isOpen ? t.portalOpen : t.portalClosed}
            </p>
          </div>

          {/* Scheduled Closing Timestamp */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-slate-800">
              {t.autoCloseLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="datetime-local"
                value={closeAt}
                onChange={(e) => setCloseAt(e.target.value)}
                className="flex-1 px-3.5 py-2.5 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
              {closeAt && (
                <button
                  type="button"
                  onClick={() => setCloseAt('')}
                  className="px-3 py-2.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                >
                  {lang === 'ar' ? 'مسح' : 'Clear'}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">{t.autoCloseHint}</p>
          </div>

          {/* Closed Notice Messages */}
          <div>
            <label className="block text-sm font-semibold text-slate-800 mb-1.5">
              {t.closedMsgAr}
            </label>
            <textarea
              rows={2}
              maxLength={500}
              dir="rtl"
              value={closedMessageAr}
              onChange={(e) => setClosedMessageAr(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-800 mb-1.5">
              {t.closedMsgEn}
            </label>
            <textarea
              rows={2}
              maxLength={500}
              dir="ltr"
              value={closedMessageEn}
              onChange={(e) => setClosedMessageEn(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>

        {/* Cover Photo Upload for Application Interface */}
        <div className="pt-5 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {t.coverPhotoTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{t.coverPhotoHint}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {processingCover
                    ? t.loading
                    : coverPhotoUrl
                      ? t.changeCoverPhoto
                      : t.uploadCoverPhoto}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  className="hidden"
                  onChange={(e) => {
                    void handleCoverPhotoSelect(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {coverPhotoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setCoverPhotoUrl('');
                    setCoverError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.removeCoverPhoto}</span>
                </button>
              )}
            </div>
          </div>

          {coverError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {coverError}
            </p>
          )}

          {coverPhotoUrl ? (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={coverPhotoUrl}
                alt={t.coverPhotoTitle}
                className="w-full h-44 sm:h-56 object-cover block"
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-8 px-4 text-center space-y-2">
              <ImageIcon className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500">{t.noCoverPhotoSet}</p>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={savingWindow || processingCover}
            onClick={() => void handleSaveWindow()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{savingWindow ? t.saving : t.saveWindowSettings}</span>
          </button>
        </div>
      </section>
      )}

      {/* SECTION 2: Available Training Years & Periods */}
      {perms.manageAvailability && (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {t.availabilityTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.availabilitySubtitle}
            </p>
          </div>
          {availSavedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <Check className="w-4 h-4" />
              {t.saved}
            </span>
          )}
        </div>

        {/* Step 1: Select Enabled Years & Choose Year to Edit */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-slate-700">
            {t.enabledYearsLabel}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {AVAILABLE_TRAINING_YEARS.map((yr) => {
              const isEnabled = availability.enabledYears.includes(yr);
              const isSelected = availActiveYear === yr;
              const enabledCount = (
                availability.enabledPeriodsByYear[String(yr)] || []
              ).length;
              return (
                <div
                  key={yr}
                  onClick={() => setAvailActiveYear(yr)}
                  className={`p-3.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-teal-700 bg-teal-50/60'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-slate-50'
                  }`}
                >
                  <label
                    className="flex items-center gap-2.5 cursor-pointer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={() => {
                        toggleEnabledYear(yr);
                        setAvailActiveYear(yr);
                      }}
                      className="w-4 h-4 accent-teal-800 rounded"
                    />
                    <span className="text-sm font-bold font-mono-tabular text-slate-900">
                      {yr}
                    </span>
                  </label>
                  <span
                    className={`text-[11px] font-mono-tabular font-semibold ${
                      isEnabled ? 'text-teal-800' : 'text-slate-400'
                    }`}
                  >
                    {isEnabled
                      ? lang === 'ar'
                        ? `${enabledCount} / ${ALL_PERIOD_IDS.length} فترة`
                        : `${enabledCount} / ${ALL_PERIOD_IDS.length} periods`
                      : lang === 'ar'
                        ? 'مغلقة'
                        : 'Disabled'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 2: Checkboxes for 3-Month & 2-Month Periods of Selected Year */}
        {(() => {
          const yearEnabled = availability.enabledYears.includes(availActiveYear);
          const activeList =
            availability.enabledPeriodsByYear[String(availActiveYear)] || [];

          if (!yearEnabled) {
            return (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 flex flex-wrap items-center justify-between gap-3">
                <span>{t.yearDisabledHint}</span>
                <button
                  type="button"
                  onClick={() => toggleEnabledYear(availActiveYear)}
                  className="px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
                >
                  {lang === 'ar'
                    ? `تفعيل سنة ${availActiveYear}`
                    : `Enable Year ${availActiveYear}`}
                </button>
              </div>
            );
          }

          return (
            <div className="space-y-5">
              {/* 3-Month Core Specialties Periods */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    {t.configureYearPeriods} {availActiveYear} — {t.core3mGroup}
                  </h3>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setGroupPeriodsForActiveYear(
                          THREE_MONTH_PERIODS.map((p) => p.id),
                          true,
                        )
                      }
                      className="text-teal-800 hover:underline font-semibold"
                    >
                      {t.selectAll}
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setGroupPeriodsForActiveYear(
                          THREE_MONTH_PERIODS.map((p) => p.id),
                          false,
                        )
                      }
                      className="text-slate-600 hover:underline font-medium"
                    >
                      {t.clearAll}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {THREE_MONTH_PERIODS.map((p) => {
                    const checked = activeList.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer text-xs font-semibold transition-colors ${
                          checked
                            ? 'bg-white border-teal-600 text-teal-950'
                            : 'bg-white/60 border-slate-200 text-slate-500 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePeriodForActiveYear(p.id)}
                          className="w-4 h-4 accent-teal-800 rounded shrink-0"
                        />
                        <span>{lang === 'ar' ? p.labelAr : p.labelEn}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 2-Month Other Specialties Periods */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    {t.configureYearPeriods} {availActiveYear} — {t.other2mGroup}
                  </h3>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setGroupPeriodsForActiveYear(
                          TWO_MONTH_PERIODS.map((p) => p.id),
                          true,
                        )
                      }
                      className="text-teal-800 hover:underline font-semibold"
                    >
                      {t.selectAll}
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setGroupPeriodsForActiveYear(
                          TWO_MONTH_PERIODS.map((p) => p.id),
                          false,
                        )
                      }
                      className="text-slate-600 hover:underline font-medium"
                    >
                      {t.clearAll}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {TWO_MONTH_PERIODS.map((p) => {
                    const checked = activeList.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer text-xs font-semibold transition-colors ${
                          checked
                            ? 'bg-white border-teal-600 text-teal-950'
                            : 'bg-white/60 border-slate-200 text-slate-500 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePeriodForActiveYear(p.id)}
                          className="w-4 h-4 accent-teal-800 rounded shrink-0"
                        />
                        <span>{lang === 'ar' ? p.labelAr : p.labelEn}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={savingAvailability}
            onClick={() => void handleSaveAvailability()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{savingAvailability ? t.saving : t.saveAvailability}</span>
          </button>
        </div>
      </section>
      )}

      {/* SECTION 3: Training Capacity Management */}
      {perms.manageCapacity && (
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {t.capacityTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t.capacitySubtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            {capSavedToast && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <Check className="w-4 h-4" />
                {t.saved}
              </span>
            )}
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-2 text-sm font-bold font-mono-tabular bg-slate-50 border border-slate-300 rounded-lg"
                aria-label={t.selectYear}
              >
                {AVAILABLE_TRAINING_YEARS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Quick Specialty + Period + Max Picker */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.selectSpecialty}
            </label>
            <select
              value={quickSpecId}
              onChange={(e) => handleQuickSpecChange(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              {SPECIALTIES.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {lang === 'ar' ? sp.nameAr : sp.nameEn} ({sp.durationMonths}{' '}
                  {lang === 'ar' ? 'أشهر' : 'm'})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.selectPeriod} ({selectedYear})
            </label>
            <select
              value={quickPeriodId}
              onChange={(e) => handleQuickPeriodChange(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              {quickPeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'ar' ? p.labelAr : p.labelEn}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {t.maxTrainees}
            </label>
            <input
              type="number"
              min={0}
              max={500}
              value={quickMax}
              onChange={(e) => setQuickMax(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="button"
              disabled={savingCap}
              onClick={() => void handleApplyQuickSlot()}
              className="w-full px-3.5 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {t.applyCapacity}
            </button>
          </div>
        </div>

        {/* Bulk Default + Save Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>{t.bulkDefaultLabel}</span>
            <input
              type="number"
              min={0}
              max={500}
              value={bulkDefault}
              onChange={(e) => setBulkDefault(Number(e.target.value))}
              className="w-20 px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-300 rounded-md"
            />
            <button
              type="button"
              onClick={handleApplyBulkEmpty}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              {t.applyBulk}
            </button>
          </div>
          <button
            type="button"
            disabled={savingCap || loadingCap}
            onClick={() => void handleSaveAllCapacities()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {savingCap ? t.saving : `${t.saveAllCapacities} (${selectedYear})`}
            </span>
          </button>
        </div>

        {loadingCap ? (
          <div className="h-48 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
        ) : (
          <div className="space-y-8">
            {/* Table 1: 4 Core 3-Month Specialties */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">
                {t.core3mGroup} — {selectedYear}
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="text-start px-4 py-3 font-bold min-w-[180px]">
                        {t.specialty}
                      </th>
                      {THREE_MONTH_PERIODS.map((p) => (
                        <th
                          key={p.id}
                          className="text-center px-3 py-3 font-bold min-w-[140px]"
                        >
                          {lang === 'ar' ? p.labelAr : p.labelEn}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {YEAR1_SPECIALTIES.map((sp) => (
                      <tr key={sp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {lang === 'ar' ? sp.nameAr : sp.nameEn}
                        </td>
                        {THREE_MONTH_PERIODS.map((p) => {
                          const key = getSlotKey(sp.id, p.id);
                          const maxVal = slots[key];
                          const occVal = occupied[key] || 0;
                          const isFull =
                            typeof maxVal === 'number' &&
                            maxVal > 0 &&
                            occVal >= maxVal;
                          return (
                            <td key={p.id} className="px-3 py-2 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={500}
                                  placeholder="—"
                                  value={maxVal ?? ''}
                                  onChange={(e) =>
                                    handleSlotChange(sp.id, p.id, e.target.value)
                                  }
                                  className={`w-20 px-2 py-1 text-center font-mono-tabular border rounded-md ${
                                    isFull
                                      ? 'border-red-400 bg-red-50 text-red-900'
                                      : 'border-slate-300 bg-white text-slate-900'
                                  }`}
                                />
                                <span className="text-[11px] font-mono-tabular text-slate-500">
                                  {occVal} / {maxVal ?? '∞'}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Table 2: 19 Two-Month Specialties */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">
                {t.other2mGroup} — {selectedYear}
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="text-start px-4 py-3 font-bold min-w-[200px]">
                        {t.specialty}
                      </th>
                      {TWO_MONTH_PERIODS.map((p) => (
                        <th
                          key={p.id}
                          className="text-center px-2.5 py-3 font-bold min-w-[115px]"
                        >
                          {lang === 'ar' ? p.labelAr : p.labelEn}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {YEAR2_SPECIALTIES.map((sp) => (
                      <tr key={sp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {lang === 'ar' ? sp.nameAr : sp.nameEn}
                        </td>
                        {TWO_MONTH_PERIODS.map((p) => {
                          const key = getSlotKey(sp.id, p.id);
                          const maxVal = slots[key];
                          const occVal = occupied[key] || 0;
                          const isFull =
                            typeof maxVal === 'number' &&
                            maxVal > 0 &&
                            occVal >= maxVal;
                          return (
                            <td key={p.id} className="px-2 py-2 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={500}
                                  placeholder="—"
                                  value={maxVal ?? ''}
                                  onChange={(e) =>
                                    handleSlotChange(sp.id, p.id, e.target.value)
                                  }
                                  className={`w-16 px-1.5 py-1 text-center font-mono-tabular border rounded-md ${
                                    isFull
                                      ? 'border-red-400 bg-red-50 text-red-900'
                                      : 'border-slate-300 bg-white text-slate-900'
                                  }`}
                                />
                                <span className="text-[11px] font-mono-tabular text-slate-500">
                                  {occVal} / {maxVal ?? '∞'}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* SECTION 4: User Accounts Management (Admins & Applicants) */}
      {perms.manageAccounts && (
        <UserAccountsPanel
          lang={lang}
          currentUserId={currentUserId}
          onSelfUpdated={onSelfUpdated}
        />
      )}
    </div>
  );
};

export const AdminAccessRequiredCard: React.FC<{
  lang: Language;
  onSignIn: () => void;
  signedIn: boolean;
}> = ({ lang, onSignIn, signedIn }) => {
  const t = UI_TEXT[lang];
  return (
    <div className="max-w-xl mx-auto py-12">
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">{t.adminOnlyTitle}</h2>
        <p className="text-sm text-slate-600">{t.adminOnlyDesc}</p>
        {!signedIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors"
          >
            {t.signInGoogle}
          </button>
        )}
      </div>
    </div>
  );
};
