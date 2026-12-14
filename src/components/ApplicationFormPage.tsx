import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AVAILABLE_TRAINING_YEARS,
  getAllowedPeriodsForSpecialtyAndYear,
  getAllowedYearsForSpecialty,
  getOfficialPeriodDates,
  getSlotKey,
  PREVIOUS_MAJOR_SPECIALTIES,
  PREVIOUS_OTHER_SPECIALTIES,
  SPECIALTIES,
  SPECIALTY_BY_ID,
  YEAR1_SPECIALTIES,
  YEAR2_SPECIALTIES,
} from '../data/specialties';
import {
  DECLARATION_TEXT,
  GRADE_LABELS,
  STATUS_LABELS,
  UI_TEXT,
  UNIVERSITY_LOCATION_LABELS,
  UNIVERSITY_TYPE_LABELS,
} from '../data/translations';
import {
  ApiError,
  fetchApplicationDocuments,
  fetchCapacityConfig,
  fetchMyApplications,
  isPortalCurrentlyOpen,
  submitInternshipApplication,
  updateApplicantRevision,
} from '../services/apiService';
import {
  VALIDATION_LIMITS,
  type ApplicationDocumentRecord,
  type AuthUser,
  type CapacityConfig,
  type DocumentCategory,
  type GradeType,
  type IdType,
  type InternshipApplication,
  type InternshipSystem,
  type Language,
  type PortalSettings,
  type PreviousTrainingEntry,
  type RequestedTrainingEntry,
  type TrainingYear,
  type UniversityLocation,
  type UniversityType,
  type UploadedFileDraft,
} from '../types/portal';
import {
  compressImageDataUrl,
  formatFileSize,
  processUploadedFile,
} from '../utils/fileProcessor';
import type { EgyptAddressSelection } from '../utils/egyptLocations';
import { EgyptAddressPicker } from './EgyptAddressPicker';
import { FaceCameraModal, type CameraCaptureMode } from './FaceCameraModal';

interface ApplicationFormPageProps {
  lang: Language;
  user: AuthUser | null;
  isAdmin: boolean;
  portalSettings: PortalSettings;
  editingApplication?: InternshipApplication | null;
  onCancelEdit?: () => void;
  onOpenRevision?: (app: InternshipApplication) => void;
  onSignIn: () => void;
  onSubmitted: () => void;
}

const ARABIC_OR_PERSIAN_DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9\u066A]/;
const ENGLISH_YEAR_RE = /^\d{4}$/;
const ENGLISH_TOTAL_RE = /^(?=.*\d)[0-9./\s]{1,40}$/;
const ENGLISH_PERCENTAGE_RE = /^\d{1,3}(\.\d{1,2})?%?$/;
const ENGLISH_PASSPORT_RE = /^[A-Za-z0-9-]{5,30}$/;

type NumericFieldKey =
  | 'nationalIdOrPassport'
  | 'mobilePhone'
  | 'graduationYear'
  | 'cumulativeTotal'
  | 'cumulativePercentage';

export const ApplicationFormPage: React.FC<ApplicationFormPageProps> = ({
  lang,
  user,
  isAdmin,
  portalSettings,
  editingApplication = null,
  onCancelEdit,
  onOpenRevision,
  onSignIn,
  onSubmitted,
}) => {
  const t = UI_TEXT[lang];
  const portalOpen = isPortalCurrentlyOpen(portalSettings);
  const isEditingRevision = Boolean(
    editingApplication && editingApplication.status === 'applicant_revision_required',
  );

  // Basic Info State
  const [fullName, setFullName] = useState('');
  const [idType, setIdType] = useState<IdType>('national_id');
  const [nationalIdOrPassport, setNationalIdOrPassport] = useState('');
  const [addressSelection, setAddressSelection] =
    useState<EgyptAddressSelection>({
      governorateCode: '',
      districtId: '',
      areaId: '',
      streetDetails: '',
    });
  const [residenceAddress, setResidenceAddress] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [universityLocation, setUniversityLocation] =
    useState<UniversityLocation>('inside_egypt');
  const [universityType, setUniversityType] = useState<UniversityType>('public');
  const [universityName, setUniversityName] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [grade, setGrade] = useState<GradeType>('excellent');
  const [cumulativeTotal, setCumulativeTotal] = useState('');
  const [internshipSystem, setInternshipSystem] = useState<InternshipSystem>('5+2');
  const [trainingYear, setTrainingYear] = useState<TrainingYear>('none');
  const [cumulativePercentage, setCumulativePercentage] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [notes, setNotes] = useState('');

  // Files State
  const [requiredFiles, setRequiredFiles] = useState<
    Partial<Record<Exclude<DocumentCategory, 'noteAttachment'>, UploadedFileDraft>>
  >({});
  const [existingDocs, setExistingDocs] = useState<ApplicationDocumentRecord[]>([]);
  const [noteAttachments, setNoteAttachments] = useState<UploadedFileDraft[]>([]);
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [activeCameraCategory, setActiveCameraCategory] = useState<
    Exclude<DocumentCategory, 'noteAttachment'> | null
  >(null);

  // Section II: Training State
  const [prevMajor, setPrevMajor] = useState<PreviousTrainingEntry[]>([]);
  const [prevOther, setPrevOther] = useState<PreviousTrainingEntry[]>([]);
  const [requested, setRequested] = useState<RequestedTrainingEntry[]>([]);
  const [excludedTrainedNotice, setExcludedTrainedNotice] = useState<string>('');

  // Capacity configs by year
  const [capacitiesByYear, setCapacitiesByYear] = useState<
    Record<number, CapacityConfig>
  >({});

  // Submission state
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [digitWarnings, setDigitWarnings] = useState<
    Partial<Record<NumericFieldKey, string>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [prefilledForUid, setPrefilledForUid] = useState<string | null>(null);
  const [myExistingApps, setMyExistingApps] = useState<InternshipApplication[]>([]);
  const [checkingExistingApps, setCheckingExistingApps] = useState(false);

  // Load applicant's existing applications to enforce the Single Application Limit (re-apply only if rejected)
  useEffect(() => {
    if (!user || isAdmin || isEditingRevision) {
      setMyExistingApps([]);
      setCheckingExistingApps(false);
      return;
    }
    let active = true;
    setCheckingExistingApps(true);
    fetchMyApplications()
      .then((list) => {
        if (active) setMyExistingApps(list);
      })
      .catch(() => {
        if (active) setMyExistingApps([]);
      })
      .finally(() => {
        if (active) setCheckingExistingApps(false);
      });
    return () => {
      active = false;
    };
  }, [user, isAdmin, isEditingRevision, submittedRef]);

  const activeBlockingApp = useMemo(() => {
    if (isAdmin || isEditingRevision) return null;
    return myExistingApps.find((app) => app.status !== 'rejected') || null;
  }, [myExistingApps, isAdmin, isEditingRevision]);

  const hasRejectedPreviousApp = useMemo(() => {
    if (isAdmin || isEditingRevision || activeBlockingApp) return false;
    return myExistingApps.some((app) => app.status === 'rejected');
  }, [myExistingApps, isAdmin, isEditingRevision, activeBlockingApp]);

  // Auto pre-fill registration profile fields on new application (still fully editable!)
  useEffect(() => {
    if (isEditingRevision) return;
    if (!user || user.role !== 'applicant') return;
    if (prefilledForUid === user.uid) return;
    setPrefilledForUid(user.uid);
    if (user.fullName) setFullName((prev) => prev || user.fullName);
    if (user.idType) setIdType(user.idType);
    if (user.nationalIdOrPassport) {
      setNationalIdOrPassport((prev) => prev || user.nationalIdOrPassport || '');
    }
    if (user.universityName) {
      setUniversityName((prev) => prev || user.universityName || '');
    }
    if (user.phone) {
      setMobilePhone((prev) => prev || user.phone || '');
    }
  }, [user, isEditingRevision, prefilledForUid]);

  // Hydrate all fields & existing documents when editing an admin-opened revision application
  useEffect(() => {
    if (!editingApplication || editingApplication.status !== 'applicant_revision_required') {
      setExistingDocs([]);
      return;
    }
    let active = true;
    setSubmittedRef(null);
    setFormErrors([]);
    setFullName(editingApplication.fullName || '');
    setIdType(editingApplication.idType || 'national_id');
    setNationalIdOrPassport(editingApplication.nationalIdOrPassport || '');
    setResidenceAddress(editingApplication.residenceAddress || '');
    setAddressSelection({
      governorateCode: '',
      districtId: '',
      areaId: '',
      streetDetails: '',
    });
    setMobilePhone(editingApplication.mobilePhone || '');
    setUniversityLocation(editingApplication.universityLocation || 'inside_egypt');
    setUniversityType(editingApplication.universityType || 'public');
    setUniversityName(editingApplication.universityName || '');
    setGraduationYear(editingApplication.graduationYear || '');
    setGrade(editingApplication.grade || 'excellent');
    setCumulativeTotal(editingApplication.cumulativeTotal || '');
    setInternshipSystem(editingApplication.internshipSystem || '5+2');
    setTrainingYear(editingApplication.trainingYear || 'none');
    setCumulativePercentage(editingApplication.cumulativePercentage || '');
    setDeclarationAccepted(true);
    setNotes(editingApplication.notes || '');
    setPrevMajor(editingApplication.previousMajorSpecialties || []);
    setPrevOther(editingApplication.previousOtherSpecialties || []);
    setRequested(editingApplication.requestedSpecialties || []);
    setRequiredFiles({});
    setNoteAttachments([]);

    fetchApplicationDocuments(editingApplication.id)
      .then((docs) => {
        if (active) setExistingDocs(docs);
      })
      .catch(() => {
        if (active) setExistingDocs([]);
      });
    return () => {
      active = false;
    };
  }, [editingApplication]);

  const englishDigitsHint =
    lang === 'ar'
      ? 'أرقام إنجليزية فقط (0-9)'
      : 'English digits only (0-9)';

  const englishPassportHint =
    lang === 'ar'
      ? 'أحرف وأرقام إنجليزية فقط (A-Z, 0-9)'
      : 'English letters & digits only (A-Z, 0-9)';

  const handleNumericFieldChange = (
    field: NumericFieldKey,
    raw: string,
    allowedStripRegex: RegExp,
    maxLen: number,
    setter: (val: string) => void,
    customWarningAr?: string,
    customWarningEn?: string,
  ) => {
    const cleaned = raw.replace(allowedStripRegex, '').slice(0, maxLen);
    setter(cleaned);

    if (ARABIC_OR_PERSIAN_DIGIT_RE.test(raw)) {
      setDigitWarnings((prev) => ({
        ...prev,
        [field]:
          lang === 'ar'
            ? 'يُرجى الكتابة بالأرقام الإنجليزية فقط (0-9) — لا تُقبل الأرقام العربية (٠-٩).'
            : 'Please use English digits only (0-9) — Arabic numerals are not accepted.',
      }));
    } else if (cleaned !== raw.slice(0, maxLen)) {
      setDigitWarnings((prev) => ({
        ...prev,
        [field]:
          lang === 'ar'
            ? customWarningAr || 'يُسمح بإدخال الأرقام الإنجليزية فقط (0-9).'
            : customWarningEn || 'Only English digits (0-9) are allowed.',
      }));
    } else if (digitWarnings[field]) {
      setDigitWarnings((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  useEffect(() => {
    let active = true;
    async function loadCapacities() {
      const results = await Promise.all(
        AVAILABLE_TRAINING_YEARS.map(async (yr) => {
          try {
            const cfg = await fetchCapacityConfig(yr);
            return [yr, cfg] as const;
          } catch {
            return [
              yr,
              { year: yr, slots: {}, occupied: {}, updatedBy: 'system' },
            ] as const;
          }
        }),
      );
      if (active) {
        setCapacitiesByYear(Object.fromEntries(results));
      }
    }
    void loadCapacities();
    return () => {
      active = false;
    };
  }, []);

  const availability = portalSettings.availableTraining;

  // Eligible specialties based on system + training year AND having at least one available period in Settings
  const eligibleSpecialties = useMemo(() => {
    if (internshipSystem === '5+2' && trainingYear === 'none') {
      return [];
    }
    const base =
      internshipSystem === '6+1'
        ? SPECIALTIES
        : trainingYear === 'year1'
          ? YEAR1_SPECIALTIES
          : YEAR2_SPECIALTIES;
    return base.filter(
      (s) => getAllowedYearsForSpecialty(s.id, availability).length > 0,
    );
  }, [internshipSystem, trainingYear, availability]);

  // All specialty IDs already completed in Previous Major or Previous Other Specialties
  const previouslyTrainedSpecialtyIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of prevMajor) {
      if (p.specialtyId) set.add(p.specialtyId);
    }
    for (const p of prevOther) {
      if (p.specialtyId) set.add(p.specialtyId);
    }
    return set;
  }, [prevMajor, prevOther]);

  // Eligible specialties that have not been previously completed
  const availableEligibleSpecialties = useMemo(
    () =>
      eligibleSpecialties.filter(
        (s) => !previouslyTrainedSpecialtyIds.has(s.id),
      ),
    [eligibleSpecialties, previouslyTrainedSpecialtyIds],
  );

  // Clear or adjust any previously selected entries if admin availability, system/year, or previous training changed
  useEffect(() => {
    const allowedSpecialtyIds = new Set(eligibleSpecialties.map((s) => s.id));
    setRequested((prev) => {
      const removedBecauseTrained: string[] = [];
      const next = prev.filter((item) => {
        if (previouslyTrainedSpecialtyIds.has(item.specialtyId)) {
          const sp = SPECIALTY_BY_ID[item.specialtyId];
          removedBecauseTrained.push(
            sp ? (lang === 'ar' ? sp.nameAr : sp.nameEn) : item.specialtyId,
          );
          return false;
        }
        if (!allowedSpecialtyIds.has(item.specialtyId)) return false;
        const allowedPeriods = getAllowedPeriodsForSpecialtyAndYear(
          item.specialtyId,
          item.year,
          availability,
        );
        return allowedPeriods.some((p) => p.id === item.periodId);
      });
      if (removedBecauseTrained.length > 0) {
        setExcludedTrainedNotice(
          lang === 'ar'
            ? `تم استبعاد (${removedBecauseTrained.join('، ')}) تلقائياً من التخصصات المطلوبة لأنه مسجّل ضمن التخصصات التي تم التدريب بها سابقاً.`
            : `Automatically removed (${removedBecauseTrained.join(', ')}) from requested specialties because it is listed under previously completed training.`,
        );
      }
      return next;
    });
  }, [availability, eligibleSpecialties, previouslyTrainedSpecialtyIds, lang]);

  const totalRequestedMonths = useMemo(
    () => requested.reduce((sum, item) => sum + item.durationMonths, 0),
    [requested],
  );

  const maxAllowedCount =
    internshipSystem === '5+2'
      ? trainingYear === 'year1'
        ? 2
        : trainingYear === 'year2'
          ? 3
          : 0
      : 3;

  const hasPeriodConflict = (
    year: number,
    periodId: string,
    entries: RequestedTrainingEntry[],
    excludeIdx?: number,
  ): boolean => {
    const { startDate, endDate } = getOfficialPeriodDates(periodId, year);
    if (!startDate || !endDate) return true;
    return entries.some((r, i) => {
      if (excludeIdx !== undefined && i === excludeIdx) return false;
      if (r.year === year && r.periodId === periodId) return true;
      return Boolean(
        r.startDate && r.endDate && r.startDate <= endDate && startDate <= r.endDate,
      );
    });
  };

  const findAvailableYearAndPeriod = (
    specialtyId: string,
    entries: RequestedTrainingEntry[],
    excludeIdx?: number,
    preferredYear?: number,
  ): { year: number; periodId: string; startDate: string; endDate: string } | null => {
    const allowedYears = getAllowedYearsForSpecialty(specialtyId, availability);
    if (allowedYears.length === 0) return null;
    const orderedYears =
      preferredYear && allowedYears.includes(preferredYear)
        ? [preferredYear, ...allowedYears.filter((y) => y !== preferredYear)]
        : allowedYears;
    for (const yr of orderedYears) {
      const allowedPeriods = getAllowedPeriodsForSpecialtyAndYear(
        specialtyId,
        yr,
        availability,
      );
      const freePeriod = allowedPeriods.find(
        (p) => !hasPeriodConflict(yr, p.id, entries, excludeIdx),
      );
      if (freePeriod) {
        const { startDate, endDate } = getOfficialPeriodDates(freePeriod.id, yr);
        return { year: yr, periodId: freePeriod.id, startDate, endDate };
      }
    }
    return null;
  };

  const canAddMoreRequested = useMemo(() => {
    if (internshipSystem === '5+2' && trainingYear === 'none') return false;
    if (availableEligibleSpecialties.length === 0) return false;
    if (requested.length >= maxAllowedCount) return false;
    const remainingMonths =
      VALIDATION_LIMITS.MAX_TOTAL_MONTHS - totalRequestedMonths;
    const usedIds = new Set(requested.map((r) => r.specialtyId));
    return availableEligibleSpecialties.some(
      (s) =>
        !usedIds.has(s.id) &&
        !previouslyTrainedSpecialtyIds.has(s.id) &&
        s.durationMonths <= remainingMonths &&
        findAvailableYearAndPeriod(s.id, requested) !== null,
    );
  }, [
    internshipSystem,
    trainingYear,
    availableEligibleSpecialties,
    previouslyTrainedSpecialtyIds,
    requested,
    maxAllowedCount,
    totalRequestedMonths,
    availability,
  ]);

  const handleSystemChange = (next: InternshipSystem) => {
    setInternshipSystem(next);
    setTrainingYear('none');
    setRequested([]);
  };

  const handleTrainingYearChange = (next: TrainingYear) => {
    if (requested.length > 0 && next !== trainingYear) {
      return;
    }
    setTrainingYear(next);
  };

  const handleUnlockAndSwitchYear = () => {
    setRequested([]);
    setTrainingYear('none');
  };

  const handleRequiredFileSelect = async (
    category: Exclude<DocumentCategory, 'noteAttachment'>,
    file: File | undefined,
  ) => {
    if (!file) return;
    setFileErrors((prev) => ({ ...prev, [category]: '' }));
    const result = await processUploadedFile(file, category, lang);
    if (result.error) {
      setFileErrors((prev) => ({ ...prev, [category]: result.error! }));
      return;
    }
    if (result.draft) {
      setRequiredFiles((prev) => ({ ...prev, [category]: result.draft }));
    }
  };

  const handleCameraCaptured = async (
    category: Exclude<DocumentCategory, 'noteAttachment'>,
    rawDataUrl: string,
  ) => {
    try {
      const isPersonal = category === 'personalPhoto';
      const maxDim = isPersonal ? 900 : 1400;
      const maxChars = isPersonal ? 480_000 : 620_000;
      const fullImg = await compressImageDataUrl(rawDataUrl, maxDim, maxChars, 0.86);
      const thumbImg = await compressImageDataUrl(rawDataUrl, 360, 95_000, 0.78);
      const filePrefixMap: Record<
        Exclude<DocumentCategory, 'noteAttachment'>,
        string
      > = {
        graduationCertificate: 'graduation-certificate',
        personalPhoto: 'personal-photo',
        nationalIdFront: 'national-id-front',
        nationalIdBack: 'national-id-back',
        previousInternshipStatement: 'previous-internship-statement',
      };
      setRequiredFiles((prev) => ({
        ...prev,
        [category]: {
          category,
          fileName: `${filePrefixMap[category]}-${Date.now()}.jpg`,
          mimeType: 'image/jpeg',
          fileSizeBytes: Math.round((fullImg.length * 3) / 4),
          dataUrl: fullImg,
          previewThumbnailUrl: thumbImg,
          isPreviewOnly: false,
        },
      }));
      setFileErrors((prev) => ({ ...prev, [category]: '' }));
    } catch {
      setFileErrors((prev) => ({
        ...prev,
        [category]:
          lang === 'ar'
            ? 'تعذر حفظ الصورة الملتقطة.'
            : 'Failed to process captured photo.',
      }));
    }
  };

  const handleNoteAttachmentsSelect = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    setFileErrors((prev) => ({ ...prev, noteAttachment: '' }));
    const remaining = VALIDATION_LIMITS.MAX_NOTE_ATTACHMENTS - noteAttachments.length;
    if (remaining <= 0) {
      setFileErrors((prev) => ({
        ...prev,
        noteAttachment:
          lang === 'ar'
            ? 'الحد الأقصى هو 5 ملفات إضافية.'
            : 'Maximum 5 additional files allowed.',
      }));
      return;
    }

    const toProcess = Array.from(filesList).slice(0, remaining);
    const added: UploadedFileDraft[] = [];
    for (const f of toProcess) {
      const res = await processUploadedFile(f, 'noteAttachment', lang);
      if (res.error) {
        setFileErrors((prev) => ({ ...prev, noteAttachment: res.error! }));
      } else if (res.draft) {
        added.push(res.draft);
      }
    }
    if (added.length > 0) {
      setNoteAttachments((prev) => [...prev, ...added]);
    }
  };

  // Previous Training Helpers (no duplicate specialties)
  const addPrevMajor = () => {
    const used = new Set(prevMajor.map((x) => x.specialtyId));
    const nextSpec = PREVIOUS_MAJOR_SPECIALTIES.find((s) => !used.has(s.id));
    if (!nextSpec) return;
    setPrevMajor((prev) => [
      ...prev,
      { specialtyId: nextSpec.id, startDate: '', endDate: '', hospitalName: '' },
    ]);
  };

  const addPrevOther = () => {
    const used = new Set(prevOther.map((x) => x.specialtyId));
    const nextSpec = PREVIOUS_OTHER_SPECIALTIES.find((s) => !used.has(s.id));
    if (!nextSpec) return;
    setPrevOther((prev) => [
      ...prev,
      { specialtyId: nextSpec.id, startDate: '', endDate: '', hospitalName: '' },
    ]);
  };

  // Requested Specialties Helpers (strictly respecting configured available years & periods, excluding previously completed specialties, no duplicate specialties or periods)
  const addRequestedSpecialty = () => {
    const remainingMonths = VALIDATION_LIMITS.MAX_TOTAL_MONTHS - totalRequestedMonths;
    const usedIds = new Set(requested.map((r) => r.specialtyId));

    let chosenSpec: (typeof availableEligibleSpecialties)[number] | null = null;
    let chosenSlot: {
      year: number;
      periodId: string;
      startDate: string;
      endDate: string;
    } | null = null;

    for (const s of availableEligibleSpecialties) {
      if (
        usedIds.has(s.id) ||
        previouslyTrainedSpecialtyIds.has(s.id) ||
        s.durationMonths > remainingMonths
      ) {
        continue;
      }
      const slot = findAvailableYearAndPeriod(s.id, requested);
      if (slot) {
        chosenSpec = s;
        chosenSlot = slot;
        break;
      }
    }
    if (!chosenSpec || !chosenSlot) return;

    setExcludedTrainedNotice('');
    setRequested((prev) => [
      ...prev,
      {
        specialtyId: chosenSpec.id,
        durationMonths: chosenSpec.durationMonths,
        year: chosenSlot.year,
        periodId: chosenSlot.periodId,
        startDate: chosenSlot.startDate,
        endDate: chosenSlot.endDate,
      },
    ]);
  };

  const updateRequestedSpecialty = (
    idx: number,
    specialtyId: string,
  ) => {
    const spec = SPECIALTY_BY_ID[specialtyId];
    if (!spec) return;
    if (previouslyTrainedSpecialtyIds.has(specialtyId)) {
      return;
    }
    if (requested.some((item, i) => i !== idx && item.specialtyId === specialtyId)) {
      return;
    }
    const otherMonths = requested.reduce(
      (sum, item, i) => (i === idx ? sum : sum + item.durationMonths),
      0,
    );
    if (otherMonths + spec.durationMonths > VALIDATION_LIMITS.MAX_TOTAL_MONTHS) {
      return;
    }

    const currentEntry = requested[idx];
    let nextSlot: {
      year: number;
      periodId: string;
      startDate: string;
      endDate: string;
    } | null = null;

    if (currentEntry) {
      const allowedSameYr = getAllowedPeriodsForSpecialtyAndYear(
        specialtyId,
        currentEntry.year,
        availability,
      );
      const keepCurrentPeriod = allowedSameYr.find(
        (p) =>
          p.id === currentEntry.periodId &&
          !hasPeriodConflict(currentEntry.year, p.id, requested, idx),
      );
      if (keepCurrentPeriod) {
        const { startDate, endDate } = getOfficialPeriodDates(
          keepCurrentPeriod.id,
          currentEntry.year,
        );
        nextSlot = {
          year: currentEntry.year,
          periodId: keepCurrentPeriod.id,
          startDate,
          endDate,
        };
      }
    }

    if (!nextSlot) {
      nextSlot = findAvailableYearAndPeriod(
        specialtyId,
        requested,
        idx,
        currentEntry?.year,
      );
    }
    if (!nextSlot) return;

    setRequested((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              specialtyId,
              durationMonths: spec.durationMonths,
              year: nextSlot.year,
              periodId: nextSlot.periodId,
              startDate: nextSlot.startDate,
              endDate: nextSlot.endDate,
            }
          : item,
      ),
    );
  };

  const updateRequestedPeriodOrYear = (
    idx: number,
    year: number,
    periodId: string,
  ) => {
    setRequested((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const allowedPeriods = getAllowedPeriodsForSpecialtyAndYear(
        target.specialtyId,
        year,
        availability,
      );
      if (allowedPeriods.length === 0) return prev;

      const requestedValid = allowedPeriods.find(
        (p) => p.id === periodId && !hasPeriodConflict(year, p.id, prev, idx),
      );
      const fallbackFree = allowedPeriods.find(
        (p) => !hasPeriodConflict(year, p.id, prev, idx),
      );
      const validPeriod = requestedValid ?? fallbackFree;
      if (!validPeriod) return prev;

      const { startDate, endDate } = getOfficialPeriodDates(validPeriod.id, year);
      return prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              year,
              periodId: validPeriod.id,
              startDate,
              endDate,
            }
          : item,
      );
    });
  };

  const getSeatStatus = (entry: RequestedTrainingEntry) => {
    if (!entry.periodId || entry.periodId === 'custom') return null;
    const cfg = capacitiesByYear[entry.year];
    if (!cfg) return null;
    const key = getSlotKey(entry.specialtyId, entry.periodId);
    const maxCap = cfg.slots[key];
    if (typeof maxCap !== 'number') return null;
    const occ = cfg.occupied[key] || 0;
    return {
      maxCap,
      occupied: occ,
      remaining: Math.max(0, maxCap - occ),
    };
  };

  const validateAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const errors: string[] = [];
    const ar = lang === 'ar';

    if (fullName.trim().length < VALIDATION_LIMITS.FULL_NAME_MIN) {
      errors.push(ar ? 'يرجى إدخال الاسم رباعياً بشكل صحيح.' : 'Please enter your full quadruple name.');
    }

    const cleanId = nationalIdOrPassport.trim();
    if (idType === 'national_id') {
      if (!VALIDATION_LIMITS.NATIONAL_ID_REGEX.test(cleanId)) {
        errors.push(
          ar
            ? 'الرقم القومي للمصريين يجب أن يتكون من 14 رقماً إنجليزياً فقط (0-9).'
            : 'Egyptian National ID must be exactly 14 English digits (0-9).',
        );
      }
    } else if (!ENGLISH_PASSPORT_RE.test(cleanId)) {
      errors.push(
        ar
          ? 'يرجى إدخال رقم جواز السفر بأحرف وأرقام إنجليزية فقط (5 إلى 30 خانة).'
          : 'Please enter the passport number using English letters and digits only (5 to 30 characters).',
      );
    }

    if (
      isEditingRevision
        ? residenceAddress.trim().length < 2
        : !addressSelection.governorateCode ||
          !addressSelection.districtId ||
          residenceAddress.trim().length < 2
    ) {
      errors.push(
        ar
          ? 'يرجى اختيار محل الإقامة (المحافظة والمدينة / المركز والمنطقة أو القرية).'
          : 'Please select your residence address (Governorate, City/Center, and Area/Village).',
      );
    }

    const cleanPhone = mobilePhone.trim();
    if (!VALIDATION_LIMITS.PHONE_REGEX.test(cleanPhone)) {
      errors.push(
        ar
          ? 'رقم الهاتف المحمول يجب أن يحتوي على أرقام إنجليزية فقط (6 إلى 20 رقماً).'
          : 'Mobile phone number must contain English digits only (6 to 20 digits).',
      );
    }

    if (universityName.trim().length < 2) {
      errors.push(ar ? 'يرجى إدخال اسم الجامعة.' : 'Please enter your university name.');
    }
    const cleanGradYear = graduationYear.trim();
    const gradYearNum = Number(cleanGradYear);
    if (
      !ENGLISH_YEAR_RE.test(cleanGradYear) ||
      gradYearNum < 1970 ||
      gradYearNum > 2035
    ) {
      errors.push(
        ar
          ? 'سنة الحصول على البكالوريوس يجب أن تتكون من 4 أرقام إنجليزية فقط (مثال: 2025).'
          : "Bachelor's graduation year must be 4 English digits only (e.g., 2025).",
      );
    }
    const cleanTotal = cumulativeTotal.trim();
    if (!ENGLISH_TOTAL_RE.test(cleanTotal)) {
      errors.push(
        ar
          ? 'يرجى إدخال المجموع التراكمي بأرقام إنجليزية فقط (مثال: 5420 / 6000).'
          : 'Please enter your cumulative total score using English digits only (e.g., 5420 / 6000).',
      );
    }
    const cleanPct = cumulativePercentage.trim();
    const pctNum = Number.parseFloat(cleanPct.replace('%', ''));
    if (
      !ENGLISH_PERCENTAGE_RE.test(cleanPct) ||
      !Number.isFinite(pctNum) ||
      pctNum <= 0 ||
      pctNum > 100
    ) {
      errors.push(
        ar
          ? 'يرجى إدخال النسبة المئوية التراكمية بأرقام إنجليزية فقط من 1 إلى 100 (مثال: 87.5%).'
          : 'Please enter your cumulative percentage using English digits only between 1 and 100 (e.g., 87.5%).',
      );
    }

    // Required 5 files
    const reqCategories: Array<{
      key: Exclude<DocumentCategory, 'noteAttachment'>;
      labelAr: string;
      labelEn: string;
    }> = [
      { key: 'graduationCertificate', labelAr: 'صورة شهادة التخرج', labelEn: 'Graduation Certificate' },
      { key: 'personalPhoto', labelAr: 'الصورة الشخصية', labelEn: 'Personal Photo' },
      { key: 'nationalIdFront', labelAr: 'صورة بطاقة الرقم القومي (الوجه) أو الجواز', labelEn: 'National ID (Front) / Passport' },
      { key: 'nationalIdBack', labelAr: 'صورة بطاقة الرقم القومي (الظهر) أو الجواز', labelEn: 'National ID (Back) / Passport' },
      { key: 'previousInternshipStatement', labelAr: 'بيان دورات تدريب الامتياز السابقة', labelEn: 'Previous Internship Statement' },
    ];
    for (const rc of reqCategories) {
      const hasExisting =
        isEditingRevision && existingDocs.some((d) => d.category === rc.key);
      if (!requiredFiles[rc.key] && !hasExisting) {
        errors.push(
          ar ? `يرجى رفع: ${rc.labelAr}` : `Please upload: ${rc.labelEn}`,
        );
      }
    }

    if (!declarationAccepted) {
      errors.push(
        ar
          ? 'يجب الموافقة على الإقرار قبل إرسال النموذج.'
          : 'You must accept the declaration before submitting.',
      );
    }

    // Validate previous trainings if added
    const seenPrevMajor = new Set<string>();
    for (const [idx, item] of prevMajor.entries()) {
      if (seenPrevMajor.has(item.specialtyId)) {
        errors.push(
          ar
            ? 'لا يمكن تكرار نفس التخصص الرئيسي السابق أكثر من مرة.'
            : 'Duplicate previous major specialties are not allowed.',
        );
      }
      seenPrevMajor.add(item.specialtyId);
      if (!item.startDate || !item.endDate || !item.hospitalName.trim()) {
        errors.push(
          ar
            ? `التخصص الرئيسي السابق رقم ${idx + 1}: يرجى استكمال تاريخ البداية والنهاية واسم المستشفى الجامعي.`
            : `Previous major specialty #${idx + 1}: start date, end date, and university hospital are required.`,
        );
      }
    }
    const seenPrevOther = new Set<string>();
    for (const [idx, item] of prevOther.entries()) {
      if (seenPrevOther.has(item.specialtyId)) {
        errors.push(
          ar
            ? 'لا يمكن تكرار نفس التخصص الآخر السابق أكثر من مرة.'
            : 'Duplicate previous other specialties are not allowed.',
        );
      }
      seenPrevOther.add(item.specialtyId);
      if (!item.startDate || !item.endDate || !item.hospitalName.trim()) {
        errors.push(
          ar
            ? `التخصص الآخر السابق رقم ${idx + 1}: يرجى استكمال تاريخ البداية والنهاية واسم المستشفى الجامعي.`
            : `Previous other specialty #${idx + 1}: start date, end date, and university hospital are required.`,
        );
      }
    }

    // Validate 5+2 strict single-year rule (Year 1 ONLY or Year 2 ONLY, never both)
    if (internshipSystem === '5+2') {
      if (trainingYear !== 'year1' && trainingYear !== 'year2') {
        errors.push(
          ar
            ? 'يرجى اختيار سنة التدريب المطلوبة (السنة الأولى فقط أو السنة الثانية فقط) لنظام (5+2).'
            : 'Please select your required training year (Year 1 only or Year 2 only) for the (5+2) system.',
        );
      } else {
        const year1Set = new Set(YEAR1_SPECIALTIES.map((s) => s.id));
        const year2Set = new Set(YEAR2_SPECIALTIES.map((s) => s.id));
        const hasYear1 = requested.some((r) => year1Set.has(r.specialtyId));
        const hasYear2 = requested.some((r) => year2Set.has(r.specialtyId));
        if (hasYear1 && hasYear2) {
          errors.push(
            ar
              ? 'في نظام (5+2) لا يمكن الجمع بين تخصصات السنة الأولى وتخصصات السنة الثانية.'
              : 'In the (5+2) system, you cannot combine Year 1 and Year 2 specialties.',
          );
        } else if (trainingYear === 'year1' && hasYear2) {
          errors.push(
            ar
              ? 'تم اختيار تخصصات لا تتبع السنة الأولى. يرجى اختيار تخصصات السنة الأولى فقط.'
              : 'Only Year 1 specialties are allowed when Year 1 is selected.',
          );
        } else if (trainingYear === 'year2' && hasYear1) {
          errors.push(
            ar
              ? 'تم اختيار تخصصات لا تتبع السنة الثانية. يرجى اختيار تخصصات السنة الثانية فقط.'
              : 'Only Year 2 specialties are allowed when Year 2 is selected.',
          );
        }
        const maxYearCount = trainingYear === 'year1' ? 2 : 3;
        if (requested.length > maxYearCount) {
          errors.push(
            ar
              ? trainingYear === 'year1'
                ? 'الحد الأقصى لتخصصات السنة الأولى هو تخصصان فقط.'
                : 'الحد الأقصى لتخصصات السنة الثانية هو 3 تخصصات فقط.'
              : trainingYear === 'year1'
                ? 'Maximum 2 specialties allowed for Year 1.'
                : 'Maximum 3 specialties allowed for Year 2.',
          );
        }
      }
    }

    // Validate requested specialties
    if (requested.length === 0) {
      errors.push(
        ar
          ? 'يرجى إضافة تخصص واحد على الأقل للتدريب المطلوب.'
          : 'Please add at least one requested training specialty.',
      );
    }
    if (totalRequestedMonths > VALIDATION_LIMITS.MAX_TOTAL_MONTHS) {
      errors.push(
        ar
          ? 'إجمالي مدة التدريب المطلوبة لا يجوز أن يتجاوز 6 أشهر.'
          : 'Total requested training duration cannot exceed 6 months.',
      );
    }

    const seenSpec = new Set<string>();
    for (const [idx, item] of requested.entries()) {
      if (previouslyTrainedSpecialtyIds.has(item.specialtyId)) {
        const sp = SPECIALTY_BY_ID[item.specialtyId];
        errors.push(
          ar
            ? `لا يمكن اختيار تخصص "${sp?.nameAr ?? item.specialtyId}" للتدريب لأنه مسجّل بالفعل ضمن التخصصات التي تم التدريب بها سابقاً.`
            : `Specialty "${sp?.nameEn ?? item.specialtyId}" cannot be requested because it is already listed under previously completed training.`,
        );
      }
      if (seenSpec.has(item.specialtyId)) {
        errors.push(
          ar
            ? 'لا يمكن تكرار نفس التخصص المطلوب أكثر من مرة.'
            : 'Duplicate requested specialties are not allowed.',
        );
      }
      seenSpec.add(item.specialtyId);
      if (!item.startDate || !item.endDate) {
        errors.push(
          ar
            ? `التخصص المطلوب رقم ${idx + 1}: يرجى تحديد تاريخ بداية التدريب.`
            : `Requested specialty #${idx + 1}: please choose a start date/period.`,
        );
      }
      const seat = getSeatStatus(item);
      if (seat && seat.maxCap > 0 && seat.remaining <= 0) {
        const sp = SPECIALTY_BY_ID[item.specialtyId];
        errors.push(
          ar
            ? `التخصص "${sp?.nameAr ?? item.specialtyId}" مكتمل السعة في الفترة المختارة (${item.year}). يرجى اختيار فترة أخرى.`
            : `Specialty "${sp?.nameEn ?? item.specialtyId}" has reached full capacity for the chosen period (${item.year}).`,
        );
      }
    }

    // Check overlapping requested dates
    for (let i = 0; i < requested.length; i += 1) {
      for (let j = i + 1; j < requested.length; j += 1) {
        const a = requested[i];
        const b = requested[j];
        if (a.startDate && a.endDate && b.startDate && b.endDate) {
          if (a.startDate <= b.endDate && b.startDate <= a.endDate) {
            errors.push(
              ar
                ? 'يوجد تعارض (تداخل زمني) بين تواريخ التخصصات المطلوبة للتدريب.'
                : 'Selected requested specialty dates overlap with each other.',
            );
            break;
          }
        }
      }
    }

    if (errors.length > 0) {
      setFormErrors(errors);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setFormErrors([]);
    setSubmitting(true);

    try {
      const filesToUpload: UploadedFileDraft[] = [
        ...[
          requiredFiles.graduationCertificate,
          requiredFiles.personalPhoto,
          requiredFiles.nationalIdFront,
          requiredFiles.nationalIdBack,
          requiredFiles.previousInternshipStatement,
        ].filter((f): f is UploadedFileDraft => Boolean(f)),
        ...noteAttachments,
      ];

      const photoPreviewUrl =
        requiredFiles.personalPhoto?.previewThumbnailUrl ||
        (requiredFiles.personalPhoto?.mimeType.startsWith('image/')
          ? requiredFiles.personalPhoto.dataUrl.slice(0, 115_000)
          : editingApplication?.photoPreviewUrl || '');

      const appPayload = {
        applicantUid: user.uid,
        applicantEmail: (user.email || '').slice(0, 160),
        fullName: fullName.trim().slice(0, 150),
        idType,
        nationalIdOrPassport: cleanId.slice(0, 30),
        residenceAddress: residenceAddress.trim().slice(0, 300),
        hasLocation: false,
        locationLat: 0,
        locationLng: 0,
        mobilePhone: cleanPhone.slice(0, 20),
        universityLocation,
        universityType,
        universityName: universityName.trim().slice(0, 150),
        graduationYear: graduationYear.trim().slice(0, 10),
        grade,
        cumulativeTotal: cumulativeTotal.trim().slice(0, 40),
        internshipSystem,
        trainingYear: internshipSystem === '5+2' ? trainingYear : 'none',
        cumulativePercentage: cumulativePercentage.trim().slice(0, 20),
        declarationAccepted: true,
        notes: notes.trim().slice(0, 2000),
        photoPreviewUrl,
        previousMajorSpecialties: prevMajor.map((x) => ({
          specialtyId: x.specialtyId,
          startDate: x.startDate,
          endDate: x.endDate,
          hospitalName: x.hospitalName.trim().slice(0, 150),
        })),
        previousOtherSpecialties: prevOther.map((x) => ({
          specialtyId: x.specialtyId,
          startDate: x.startDate,
          endDate: x.endDate,
          hospitalName: x.hospitalName.trim().slice(0, 150),
        })),
        requestedSpecialties: requested,
        totalRequestedMonths,
      };

      const { referenceCode } =
        isEditingRevision && editingApplication
          ? await updateApplicantRevision(
              editingApplication.id,
              appPayload,
              filesToUpload,
            )
          : await submitInternshipApplication(appPayload, filesToUpload);

      setSubmittedRef(referenceCode);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DATABASE_NOT_CONFIGURED') {
        setFormErrors([
          ar
            ? 'قاعدة بيانات Neon غير مرتبطة بعد. يرجى إضافة DATABASE_URL في Secrets.'
            : 'Neon database is not configured yet. Please add DATABASE_URL in Secrets.',
        ]);
      } else if (err instanceof ApiError && err.code === 'APPLICATION_ALREADY_EXISTS') {
        setFormErrors([
          ar
            ? 'لقد قمت بتقديم استمارة بالفعل. يُسمح للمتقدم بتقديم استمارة واحدة فقط، ولا يُسمح بتقديم استمارة أخرى إلا في حالة رفض الاستمارة السابقة.'
            : 'You have already submitted an application. Only one application is allowed unless your previous application was rejected.',
        ]);
        fetchMyApplications()
          .then((list) => setMyExistingApps(list))
          .catch(() => {});
      } else if (
        err instanceof ApiError &&
        err.code === 'NATIONAL_ID_APPLICATION_EXISTS'
      ) {
        setFormErrors([
          ar
            ? 'يوجد طلب قائم بالفعل مسجل بهذا الرقم القومي / رقم جواز السفر.'
            : 'An active application already exists for this National ID / Passport.',
        ]);
      } else {
        setFormErrors([
          err instanceof Error
            ? err.message
            : ar
              ? 'تعذر إرسال الطلب. يرجى المحاولة مجدداً.'
              : 'Failed to submit application. Please try again.',
        ]);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmittedRef(null);
    setFullName(user?.role === 'applicant' ? user.fullName || '' : '');
    setIdType(user?.role === 'applicant' ? user.idType || 'national_id' : 'national_id');
    setNationalIdOrPassport(
      user?.role === 'applicant' ? user.nationalIdOrPassport || '' : '',
    );
    setAddressSelection({
      governorateCode: '',
      districtId: '',
      areaId: '',
      streetDetails: '',
    });
    setResidenceAddress('');
    setMobilePhone(user?.role === 'applicant' ? user.phone || '' : '');
    setUniversityName(user?.role === 'applicant' ? user.universityName || '' : '');
    setGraduationYear('');
    setCumulativeTotal('');
    setCumulativePercentage('');
    setDeclarationAccepted(false);
    setNotes('');
    setRequiredFiles({});
    setExistingDocs([]);
    setNoteAttachments([]);
    setPrevMajor([]);
    setPrevOther([]);
    setRequested([]);
    setExcludedTrainedNotice('');
    setTrainingYear('none');
    setFormErrors([]);
    setDigitWarnings({});
    if (onCancelEdit) onCancelEdit();
  };

  // Closed portal state (for non-admin applicants unless editing an admin-opened revision)
  if (!portalOpen && !isAdmin && !isEditingRevision) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden text-center">
          {portalSettings.coverPhotoUrl && (
            <img
              src={portalSettings.coverPhotoUrl}
              alt={t.portalTitle}
              className="w-full h-44 sm:h-56 object-cover border-b border-slate-200 block"
            />
          )}
          <div className="p-8 space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">{t.portalClosedTitle}</h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
              {lang === 'ar'
                ? portalSettings.closedMessageAr || t.portalClosedDefault
                : portalSettings.closedMessageEn || t.portalClosedDefault}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Success Receipt State
  if (submittedRef) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">{t.submitSuccessTitle}</h2>
          <p className="text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
            {t.submitSuccessDesc}
          </p>
          <div className="inline-flex flex-col items-center bg-slate-50 border border-slate-200 rounded-xl px-6 py-4">
            <span className="text-xs text-slate-500">{t.referenceNumber}</span>
            <span className="text-xl font-bold font-mono-tabular text-teal-800 mt-1">
              {submittedRef}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onSubmitted}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
            >
              {t.viewMyApplications}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={resetForm}
                className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                {t.submitAnother}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Loading existing application status check for signed-in applicants
  if (user && !isAdmin && !isEditingRevision && checkingExistingApps) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-teal-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">
            {lang === 'ar'
              ? 'جاري التحقق من حالة طلباتك السابقة...'
              : 'Checking your existing application status...'}
          </p>
        </div>
      </div>
    );
  }

  // Single Application Limit: Block new application if the applicant already has a non-rejected application
  if (activeBlockingApp && !isAdmin && !isEditingRevision) {
    const isAccepted = activeBlockingApp.status === 'accepted';
    return (
      <div className="max-w-2xl mx-auto py-10">
        <div
          className={`bg-white border rounded-xl p-8 text-center space-y-5 ${
            isAccepted ? 'border-emerald-300' : 'border-slate-200'
          }`}
        >
          <div
            className={`w-14 h-14 rounded-xl flex items-center justify-center mx-auto ${
              isAccepted
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {isAccepted ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : (
              <Lock className="w-7 h-7" />
            )}
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">
              {isAccepted
                ? lang === 'ar'
                  ? 'ألف مبروك! تم قبول طلب التدريب الخاص بك'
                  : 'Congratulations! Your Training Application Is Accepted'
                : lang === 'ar'
                  ? 'تم تقديم استمارة التدريب بالفعل'
                  : 'Application Already Submitted'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
              {isAccepted
                ? lang === 'ar'
                  ? `تتقدم الإدارة المركزية للتدريب الإلزامي بكلية الطب – جامعة المنصورة بأصدق التهاني للدكتور/الدكتورة ${activeBlockingApp.fullName} بمناسبة قبول طلب التدريب، ونتمنى لكم فترة تدريب إكلينيكي موفقة.`
                  : `Congratulations Dr. ${activeBlockingApp.fullName}! Your mandatory internship training application at Mansoura University Hospitals has been accepted.`
                : lang === 'ar'
                  ? 'يُسمح لكل متقدم بتقديم استمارة تقديم واحدة فقط، ولا يُسمح بتقديم استمارة أخرى إلا في حالة رفض الاستمارة التي قمت بتقديمها.'
                  : 'Each applicant may submit only one application. A new application is only permitted if your previous application is rejected.'}
            </p>
          </div>

          <div className="inline-flex flex-col sm:flex-row items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-5 py-3.5 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">{t.referenceNumber}:</span>
              <span className="font-mono-tabular font-bold text-teal-800">
                {activeBlockingApp.referenceCode}
              </span>
            </div>
            <span className="hidden sm:inline text-slate-300">|</span>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">
                {lang === 'ar' ? 'الحالة الحالية:' : 'Current Status:'}
              </span>
              <span
                className={`font-bold ${
                  isAccepted ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {STATUS_LABELS[activeBlockingApp.status]?.[lang] || activeBlockingApp.status}
              </span>
            </div>
          </div>

          {isAccepted && activeBlockingApp.adminNotes && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-950 text-start space-y-2">
              <div className="font-bold text-emerald-900">
                {lang === 'ar'
                  ? 'تعليمات وخطوات استكمال التدريب من الإدارة:'
                  : 'Instructions & Steps to Complete Training:'}
              </div>
              <p className="text-emerald-900 whitespace-pre-wrap leading-relaxed">
                {activeBlockingApp.adminNotes}
              </p>
            </div>
          )}

          {activeBlockingApp.status === 'applicant_revision_required' && (
            <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 text-start space-y-2">
              <div className="font-bold text-indigo-900">
                {lang === 'ar'
                  ? 'قامت الإدارة بفتح استمارتك الحالية للتعديل:'
                  : 'Administration has unlocked your existing application for revision:'}
              </div>
              {activeBlockingApp.adminNotes && (
                <p className="text-indigo-900 whitespace-pre-wrap leading-relaxed">
                  {activeBlockingApp.adminNotes}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {activeBlockingApp.status === 'applicant_revision_required' &&
              onOpenRevision && (
                <button
                  type="button"
                  onClick={() => onOpenRevision(activeBlockingApp)}
                  className="px-5 py-2.5 text-sm font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  {lang === 'ar'
                    ? 'فتح الاستمارة للتعديل'
                    : 'Open Application for Revision'}
                </button>
              )}
            <button
              type="button"
              onClick={onSubmitted}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
            >
              {t.viewMyApplications}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {hasRejectedPreviousApp && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-3 text-xs text-amber-950">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold">
              {lang === 'ar'
                ? 'تم السماح بتقديم استمارة جديدة بعد رفض طلبك السابق'
                : 'Re-application Enabled After Previous Rejection'}
            </div>
            <p className="leading-relaxed">
              {lang === 'ar'
                ? 'نظراً لرفض الاستمارة التي قمت بتقديمها سابقاً، يُتاح لك الآن ملء وإرسال استمارة تقديم جديدة.'
                : 'Because your previous application was rejected, you are permitted to fill and submit a new application.'}
            </p>
          </div>
        </div>
      )}
      {/* Header Banner (with Optional Admin-Uploaded Cover Photo) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {portalSettings.coverPhotoUrl && (
          <div className="w-full h-44 sm:h-56 md:h-64 bg-slate-100 border-b border-slate-200">
            <img
              src={portalSettings.coverPhotoUrl}
              alt={t.portalTitle}
              className="w-full h-full object-cover block"
            />
          </div>
        )}
        <div className="p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-teal-800">{t.brandFull}</p>
              <h1 className="text-2xl font-bold text-slate-900 mt-1 [text-wrap:balance]">
                {t.portalTitle}
              </h1>
              <p className="text-sm text-slate-600 mt-1">{t.portalSubtitle}</p>
            </div>
            <div className="text-xs text-slate-600 space-y-1">
              <div className="font-semibold text-teal-800">
                {portalOpen ? t.portalOpenNotice : t.portalClosedTitle}
              </div>
              {portalSettings.closeAt && (
                <div className="flex items-center gap-1.5 text-slate-500 font-mono-tabular">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {t.closesOn} {new Date(portalSettings.closeAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB')}
                  </span>
                </div>
              )}
            </div>
          </div>
          {!portalOpen && isAdmin && (
            <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              {lang === 'ar'
                ? 'ملاحظة للمسئول: باب التقديم مغلق حالياً للمتقدمين، وأنت تشاهد النموذج بصلاحية الإدارة.'
                : 'Admin Notice: The portal is currently closed to external applicants. You are viewing the form as an administrator.'}
            </div>
          )}
        </div>
      </div>

      {/* Auth Gate for Applicants */}
      {!user && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              {t.signInRequiredTitle}
            </h2>
            <p className="text-sm text-slate-600 max-w-2xl">
              {t.signInRequiredDesc}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {t.signInGoogle}
          </button>
        </div>
      )}

      {/* Admin-Opened Data Revision Banner */}
      {isEditingRevision && editingApplication && (
        <div className="bg-indigo-50 border-2 border-indigo-300 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-bold text-indigo-950">
                {lang === 'ar'
                  ? `وضع مراجعة وتعديل الاستمارة (${editingApplication.referenceCode})`
                  : `Application Revision Mode (${editingApplication.referenceCode})`}
              </div>
              <p className="text-xs text-indigo-900">
                {lang === 'ar'
                  ? 'قامت الإدارة بفتح استمارتك للتعديل والمراجعة. عدّل البيانات المطلوبة (وتظل المستندات السابقة محفوظة ما لم تقم برفع بديل لها) ثم اضغط «حفظ التعديلات وإعادة الإرسال».'
                  : 'Administration has unlocked your application for revision. Update the requested fields (previously uploaded files remain saved unless you replace them), then resubmit.'}
              </p>
            </div>
            {onCancelEdit && (
              <button
                type="button"
                onClick={onCancelEdit}
                className="px-3 py-1.5 text-xs font-semibold text-indigo-900 bg-white hover:bg-indigo-100 border border-indigo-300 rounded-lg whitespace-nowrap"
              >
                {lang === 'ar' ? 'إلغاء التعديل' : 'Cancel Revision'}
              </button>
            )}
          </div>
          {editingApplication.adminNotes && (
            <div className="p-3 bg-white border border-indigo-200 rounded-lg text-xs text-slate-800">
              <span className="font-bold text-indigo-950">
                {lang === 'ar' ? 'ملاحظات الإدارة المطلوبة: ' : 'Administration Notes: '}
              </span>
              <span>{editingApplication.adminNotes}</span>
            </div>
          )}
          {residenceAddress && !addressSelection.governorateCode && (
            <div className="text-[11px] text-indigo-900">
              <span className="font-bold">
                {lang === 'ar' ? 'محل الإقامة المسجل حالياً: ' : 'Current Saved Residence: '}
              </span>
              <span>{residenceAddress}</span>
              {' — '}
              <span>
                {lang === 'ar'
                  ? '(يمكنك الإبقاء عليه كما هو أو اختيار عنوان جديد بالأسفل)'
                  : '(leave unchanged or pick a new location below)'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Validation Errors Summary */}
      {formErrors.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-red-800 font-bold text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'يرجى مراجعة وتصحيح الحقول التالية:'
                : 'Please review and correct the following fields:'}
            </span>
          </div>
          <ul className="list-disc list-inside text-sm text-red-700 space-y-1">
            {formErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={validateAndSubmit} className="space-y-8" noValidate>
        {/* ================= SECTION I: BASIC INFO ================= */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">{t.section1Title}</h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-lg px-3 py-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-teal-700" />
              <span>
                {lang === 'ar'
                  ? 'تنبيه هام: تُكتب جميع الأرقام في الاستمارة بالأرقام الإنجليزية فقط (0-9)'
                  : 'Important: Enter all numbers across the form using English digits only (0-9)'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Full Name */}
            <div className="md:col-span-2">
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.fullName} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t.fullNamePlaceholder}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            {/* ID Type */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.idTypeLabel} <span className="text-red-600">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIdType('national_id');
                    setNationalIdOrPassport('');
                  }}
                  className={`px-3 py-2.5 text-xs font-semibold rounded-lg border transition-colors ${
                    idType === 'national_id'
                      ? 'bg-teal-50 border-teal-700 text-teal-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t.idTypeNational}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIdType('passport');
                    setNationalIdOrPassport('');
                  }}
                  className={`px-3 py-2.5 text-xs font-semibold rounded-lg border transition-colors ${
                    idType === 'passport'
                      ? 'bg-teal-50 border-teal-700 text-teal-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t.idTypePassport}
                </button>
              </div>
            </div>

            {/* National ID or Passport */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-semibold text-slate-800">
                  {t.nationalIdLabel} <span className="text-red-600">*</span>
                </label>
                {idType === 'national_id' && (
                  <span
                    className={`text-xs font-mono-tabular ${
                      nationalIdOrPassport.length === 14
                        ? 'text-emerald-700 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {nationalIdOrPassport.length} / 14
                  </span>
                )}
              </div>
              <input
                type="text"
                dir="ltr"
                required
                inputMode={idType === 'national_id' ? 'numeric' : 'text'}
                maxLength={idType === 'national_id' ? 14 : 30}
                value={nationalIdOrPassport}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (idType === 'national_id') {
                    handleNumericFieldChange(
                      'nationalIdOrPassport',
                      raw,
                      /[^0-9]/g,
                      14,
                      setNationalIdOrPassport,
                    );
                  } else {
                    handleNumericFieldChange(
                      'nationalIdOrPassport',
                      raw,
                      /[^A-Za-z0-9-]/g,
                      30,
                      (val) => setNationalIdOrPassport(val.toUpperCase()),
                      'يُسمح بأحرف وأرقام إنجليزية فقط (A-Z, 0-9) لرقم جواز السفر.',
                      'Only English letters and digits (A-Z, 0-9) are allowed for passport numbers.',
                    );
                  }
                }}
                placeholder={
                  idType === 'national_id'
                    ? t.nationalIdPlaceholder
                    : t.passportPlaceholder
                }
                className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                  digitWarnings.nationalIdOrPassport
                    ? 'border-amber-500 focus:border-amber-600'
                    : 'border-slate-300 focus:border-teal-700'
                }`}
              />
              {digitWarnings.nationalIdOrPassport ? (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {digitWarnings.nationalIdOrPassport}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {idType === 'national_id'
                    ? englishDigitsHint
                    : englishPassportHint}
                </p>
              )}
            </div>

            {/* Mobile Phone */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.mobilePhone} <span className="text-red-600">*</span>
              </label>
              <input
                type="tel"
                dir="ltr"
                required
                inputMode="numeric"
                maxLength={20}
                value={mobilePhone}
                onChange={(e) =>
                  handleNumericFieldChange(
                    'mobilePhone',
                    e.target.value,
                    /[^0-9]/g,
                    20,
                    setMobilePhone,
                  )
                }
                placeholder={t.mobilePhonePlaceholder}
                className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                  digitWarnings.mobilePhone
                    ? 'border-amber-500 focus:border-amber-600'
                    : 'border-slate-300 focus:border-teal-700'
                }`}
              />
              {digitWarnings.mobilePhone ? (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {digitWarnings.mobilePhone}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {englishDigitsHint}
                </p>
              )}
            </div>

            {/* Structured Egypt Residence Address Picker (Governorate -> City/Center -> Area/Village + Smart Search) */}
            <EgyptAddressPicker
              lang={lang}
              selection={addressSelection}
              onChange={(nextSel, formatted) => {
                setAddressSelection(nextSel);
                setResidenceAddress(formatted);
              }}
            />

            {/* University Location */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.universityLocation} <span className="text-red-600">*</span>
              </label>
              <select
                value={universityLocation}
                onChange={(e) =>
                  setUniversityLocation(e.target.value as UniversityLocation)
                }
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="inside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.inside_egypt[lang]}
                </option>
                <option value="outside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.outside_egypt[lang]}
                </option>
              </select>
            </div>

            {/* University Type */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.universityType} <span className="text-red-600">*</span>
              </label>
              <select
                value={universityType}
                onChange={(e) =>
                  setUniversityType(e.target.value as UniversityType)
                }
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="public">{UNIVERSITY_TYPE_LABELS.public[lang]}</option>
                <option value="private">{UNIVERSITY_TYPE_LABELS.private[lang]}</option>
                <option value="national">{UNIVERSITY_TYPE_LABELS.national[lang]}</option>
              </select>
            </div>

            {/* University Name */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.universityName} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.UNIVERSITY_NAME_MAX}
                value={universityName}
                onChange={(e) => setUniversityName(e.target.value)}
                placeholder={t.universityNamePlaceholder}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            {/* Graduation Year */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.graduationYear} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                required
                maxLength={4}
                value={graduationYear}
                onChange={(e) =>
                  handleNumericFieldChange(
                    'graduationYear',
                    e.target.value,
                    /[^0-9]/g,
                    4,
                    setGraduationYear,
                  )
                }
                placeholder={t.graduationYearPlaceholder}
                className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                  digitWarnings.graduationYear
                    ? 'border-amber-500 focus:border-amber-600'
                    : 'border-slate-300 focus:border-teal-700'
                }`}
              />
              {digitWarnings.graduationYear ? (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {digitWarnings.graduationYear}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {englishDigitsHint}
                </p>
              )}
            </div>

            {/* Grade */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.grade} <span className="text-red-600">*</span>
              </label>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as GradeType)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="excellent">{GRADE_LABELS.excellent[lang]}</option>
                <option value="very_good">{GRADE_LABELS.very_good[lang]}</option>
                <option value="good">{GRADE_LABELS.good[lang]}</option>
                <option value="pass">{GRADE_LABELS.pass[lang]}</option>
              </select>
            </div>

            {/* Cumulative Total */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.cumulativeTotal} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                required
                maxLength={40}
                value={cumulativeTotal}
                onChange={(e) =>
                  handleNumericFieldChange(
                    'cumulativeTotal',
                    e.target.value,
                    /[^0-9./\s]/g,
                    40,
                    setCumulativeTotal,
                    'يُسمح بالأرقام الإنجليزية (0-9) والعلامات (. أو /) فقط.',
                    'Only English digits (0-9) and (. or /) are allowed.',
                  )
                }
                placeholder={t.cumulativeTotalPlaceholder}
                className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                  digitWarnings.cumulativeTotal
                    ? 'border-amber-500 focus:border-amber-600'
                    : 'border-slate-300 focus:border-teal-700'
                }`}
              />
              {digitWarnings.cumulativeTotal ? (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {digitWarnings.cumulativeTotal}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {englishDigitsHint}
                </p>
              )}
            </div>

            {/* Internship System */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.internshipSystem} <span className="text-red-600">*</span>
              </label>
              <select
                value={internshipSystem}
                onChange={(e) =>
                  handleSystemChange(e.target.value as InternshipSystem)
                }
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="6+1">{t.system61}</option>
                <option value="5+2">{t.system52}</option>
              </select>
            </div>

            {/* Cumulative Percentage */}
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.cumulativePercentage} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                required
                maxLength={20}
                value={cumulativePercentage}
                onChange={(e) =>
                  handleNumericFieldChange(
                    'cumulativePercentage',
                    e.target.value,
                    /[^0-9.%]/g,
                    20,
                    setCumulativePercentage,
                    'يُسمح بالأرقام الإنجليزية (0-9) والعلامة العشرية (.) و(%) فقط.',
                    'Only English digits (0-9), decimal point (.), and (%) are allowed.',
                  )
                }
                placeholder={t.cumulativePercentagePlaceholder}
                className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                  digitWarnings.cumulativePercentage
                    ? 'border-amber-500 focus:border-amber-600'
                    : 'border-slate-300 focus:border-teal-700'
                }`}
              />
              {digitWarnings.cumulativePercentage ? (
                <p className="text-xs text-amber-800 mt-1 font-medium">
                  {digitWarnings.cumulativePercentage}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {englishDigitsHint}
                </p>
              )}
            </div>
          </div>

          {/* Required Documents Section */}
          <div className="pt-6 border-t border-slate-200 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {t.documentsTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{t.documentsRule}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* 1. Graduation Certificate (File OR Document Camera) */}
              <DocumentUploadSlot
                label={t.uploadGradCert}
                required={!existingDocs.some((d) => d.category === 'graduationCertificate')}
                existingFileName={
                  existingDocs.find((d) => d.category === 'graduationCertificate')?.fileName
                }
                draft={requiredFiles.graduationCertificate}
                error={fileErrors.graduationCertificate}
                lang={lang}
                allowCamera
                cameraLabel={t.openDocCamera}
                onOpenCamera={() =>
                  setActiveCameraCategory('graduationCertificate')
                }
                onFileSelect={(f) =>
                  void handleRequiredFileSelect('graduationCertificate', f)
                }
                onRemove={() =>
                  setRequiredFiles((p) => {
                    const next = { ...p };
                    delete next.graduationCertificate;
                    return next;
                  })
                }
              />

              {/* 2. Personal Photo (File OR Face-Fitting Camera) */}
              <DocumentUploadSlot
                label={t.uploadPersonalPhoto}
                required={!existingDocs.some((d) => d.category === 'personalPhoto')}
                existingFileName={
                  existingDocs.find((d) => d.category === 'personalPhoto')?.fileName
                }
                draft={requiredFiles.personalPhoto}
                error={fileErrors.personalPhoto}
                lang={lang}
                allowCamera
                cameraLabel={t.openCamera}
                onOpenCamera={() => setActiveCameraCategory('personalPhoto')}
                onFileSelect={(f) =>
                  void handleRequiredFileSelect('personalPhoto', f)
                }
                onRemove={() =>
                  setRequiredFiles((p) => {
                    const next = { ...p };
                    delete next.personalPhoto;
                    return next;
                  })
                }
              />

              {/* 3. National ID Front / Passport (File OR ID Box Camera) */}
              <DocumentUploadSlot
                label={t.uploadIdFront}
                required={!existingDocs.some((d) => d.category === 'nationalIdFront')}
                existingFileName={
                  existingDocs.find((d) => d.category === 'nationalIdFront')?.fileName
                }
                draft={requiredFiles.nationalIdFront}
                error={fileErrors.nationalIdFront}
                lang={lang}
                allowCamera
                cameraLabel={t.openIdCamera}
                onOpenCamera={() => setActiveCameraCategory('nationalIdFront')}
                onFileSelect={(f) =>
                  void handleRequiredFileSelect('nationalIdFront', f)
                }
                onRemove={() =>
                  setRequiredFiles((p) => {
                    const next = { ...p };
                    delete next.nationalIdFront;
                    return next;
                  })
                }
              />

              {/* 4. National ID Back / Passport (File OR ID Box Camera) */}
              <DocumentUploadSlot
                label={t.uploadIdBack}
                required={!existingDocs.some((d) => d.category === 'nationalIdBack')}
                existingFileName={
                  existingDocs.find((d) => d.category === 'nationalIdBack')?.fileName
                }
                draft={requiredFiles.nationalIdBack}
                error={fileErrors.nationalIdBack}
                lang={lang}
                allowCamera
                cameraLabel={t.openIdCamera}
                onOpenCamera={() => setActiveCameraCategory('nationalIdBack')}
                onFileSelect={(f) =>
                  void handleRequiredFileSelect('nationalIdBack', f)
                }
                onRemove={() =>
                  setRequiredFiles((p) => {
                    const next = { ...p };
                    delete next.nationalIdBack;
                    return next;
                  })
                }
              />

              {/* 5. Previous Internship Statement (File OR Document Camera) */}
              <div className="md:col-span-2">
                <DocumentUploadSlot
                  label={t.uploadPrevStatement}
                  required={
                    !existingDocs.some(
                      (d) => d.category === 'previousInternshipStatement',
                    )
                  }
                  existingFileName={
                    existingDocs.find(
                      (d) => d.category === 'previousInternshipStatement',
                    )?.fileName
                  }
                  draft={requiredFiles.previousInternshipStatement}
                  error={fileErrors.previousInternshipStatement}
                  lang={lang}
                  allowCamera
                  cameraLabel={t.openDocCamera}
                  onOpenCamera={() =>
                    setActiveCameraCategory('previousInternshipStatement')
                  }
                  onFileSelect={(f) =>
                    void handleRequiredFileSelect('previousInternshipStatement', f)
                  }
                  onRemove={() =>
                    setRequiredFiles((p) => {
                      const next = { ...p };
                      delete next.previousInternshipStatement;
                      return next;
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* Notes & Optional Additional Attachments (max 5) */}
          <div className="pt-6 border-t border-slate-200 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                {t.notesLabel}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({t.optional})
                </span>
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.NOTES_MAX}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.notesPlaceholder}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold text-slate-800">
                    {t.noteAttachmentsLabel}{' '}
                  </span>
                  <span className="text-xs text-slate-500">({t.optional})</span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t.noteAttachmentsRule}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {t.chooseFile} ({noteAttachments.length}/5)
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,image/*"
                    disabled={
                      noteAttachments.length >= VALIDATION_LIMITS.MAX_NOTE_ATTACHMENTS
                    }
                    className="hidden"
                    onChange={(e) => {
                      void handleNoteAttachmentsSelect(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {fileErrors.noteAttachment && (
                <p className="text-xs text-red-700">{fileErrors.noteAttachment}</p>
              )}
              {noteAttachments.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {noteAttachments.map((file, idx) => (
                    <div
                      key={`${file.fileName}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                        <span className="truncate font-medium text-slate-800">
                          {file.fileName}
                        </span>
                        <span className="text-slate-500 font-mono-tabular shrink-0">
                          {formatFileSize(file.fileSizeBytes)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setNoteAttachments((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="text-red-600 hover:text-red-800 p-1"
                        aria-label={t.remove}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Mandatory Declaration */}
          <div className="pt-6 border-t border-slate-200">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="text-sm font-bold text-slate-900">
                {t.declarationTitle} <span className="text-red-600">*</span>
              </div>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={declarationAccepted}
                  onChange={(e) => setDeclarationAccepted(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-teal-800 rounded shrink-0"
                />
                <span className="text-sm text-slate-700 leading-relaxed">
                  {DECLARATION_TEXT[lang]}
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* ================= SECTION II: TRAINING DATA ================= */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-8">
          <div className="pb-4 border-b border-slate-200">
            <h2 className="text-lg font-bold text-slate-900">{t.section2Title}</h2>
          </div>

          {/* II.1 Previous Major Specialties (Optional) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {t.prevMajorTitle}{' '}
                  <span className="font-normal text-slate-500">
                    ({t.optional})
                  </span>
                </h3>
              </div>
              <button
                type="button"
                disabled={prevMajor.length >= 8}
                onClick={addPrevMajor}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.addSpecialty}</span>
              </button>
            </div>

            {prevMajor.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">{t.prevEmpty}</p>
            ) : (
              <div className="space-y-3">
                {prevMajor.map((entry, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg items-end"
                  >
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.specialty} <span className="text-red-600">*</span>
                      </label>
                      <select
                        value={entry.specialtyId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          if (
                            prevMajor.some(
                              (row, i) => i !== idx && row.specialtyId === nextId,
                            )
                          ) {
                            return;
                          }
                          setPrevMajor((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, specialtyId: nextId } : row,
                            ),
                          );
                        }}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {PREVIOUS_MAJOR_SPECIALTIES.map((sp) => {
                          const usedElsewhere = prevMajor.some(
                            (row, i) => i !== idx && row.specialtyId === sp.id,
                          );
                          return (
                            <option
                              key={sp.id}
                              value={sp.id}
                              disabled={usedElsewhere}
                            >
                              {lang === 'ar' ? sp.nameAr : sp.nameEn}
                              {usedElsewhere
                                ? lang === 'ar'
                                  ? ' (تم اختياره)'
                                  : ' (Selected)'
                                : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.startDate} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={entry.startDate}
                        onChange={(e) =>
                          setPrevMajor((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, startDate: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.endDate} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={entry.endDate}
                        onChange={(e) =>
                          setPrevMajor((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, endDate: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.hospitalName} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={entry.hospitalName}
                        onChange={(e) =>
                          setPrevMajor((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, hospitalName: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder={t.hospitalPlaceholder}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setPrevMajor((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                        aria-label={t.remove}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* II.2 Previous Other / Subspecialties (Optional) */}
          <div className="pt-6 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">
                {t.prevOtherTitle}{' '}
                <span className="font-normal text-slate-500">({t.optional})</span>
              </h3>
              <button
                type="button"
                disabled={prevOther.length >= 15}
                onClick={addPrevOther}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.addSpecialty}</span>
              </button>
            </div>

            {prevOther.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">{t.prevEmpty}</p>
            ) : (
              <div className="space-y-3">
                {prevOther.map((entry, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg items-end"
                  >
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.specialty} <span className="text-red-600">*</span>
                      </label>
                      <select
                        value={entry.specialtyId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          if (
                            prevOther.some(
                              (row, i) => i !== idx && row.specialtyId === nextId,
                            )
                          ) {
                            return;
                          }
                          setPrevOther((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, specialtyId: nextId } : row,
                            ),
                          );
                        }}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {PREVIOUS_OTHER_SPECIALTIES.map((sp) => {
                          const usedElsewhere = prevOther.some(
                            (row, i) => i !== idx && row.specialtyId === sp.id,
                          );
                          return (
                            <option
                              key={sp.id}
                              value={sp.id}
                              disabled={usedElsewhere}
                            >
                              {lang === 'ar' ? sp.nameAr : sp.nameEn}
                              {usedElsewhere
                                ? lang === 'ar'
                                  ? ' (تم اختياره)'
                                  : ' (Selected)'
                                : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.startDate} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={entry.startDate}
                        onChange={(e) =>
                          setPrevOther((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, startDate: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.endDate} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={entry.endDate}
                        onChange={(e) =>
                          setPrevOther((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, endDate: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t.hospitalName} <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={entry.hospitalName}
                        onChange={(e) =>
                          setPrevOther((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, hospitalName: e.target.value }
                                : row,
                            ),
                          )
                        }
                        placeholder={t.hospitalPlaceholder}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setPrevOther((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                        aria-label={t.remove}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* II.3 Training Year Selection (ONLY for 5+2 system — strictly mutually exclusive) */}
          {internshipSystem === '5+2' && (
            <div className="pt-6 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    {t.trainingYearLabel} <span className="text-red-600">*</span>
                  </h3>
                  <p className="text-xs text-teal-900 bg-teal-50/70 border border-teal-200/80 rounded-lg px-3 py-1.5 inline-block">
                    {t.trainingYearExclusiveRule}
                  </p>
                </div>
                {requested.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUnlockAndSwitchYear}
                    className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {t.switchYearClearBtn}
                  </button>
                )}
              </div>
              <div
                role="radiogroup"
                aria-label={t.trainingYearLabel}
                className="grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                {(['year1', 'year2'] as const).map((yrKey) => {
                  const isSelected = trainingYear === yrKey;
                  const isLockedByOther =
                    requested.length > 0 && trainingYear !== yrKey;
                  const titleText =
                    yrKey === 'year1'
                      ? lang === 'ar'
                        ? 'السنة الأولى فقط'
                        : 'Year 1 Only'
                      : lang === 'ar'
                        ? 'السنة الثانية فقط'
                        : 'Year 2 Only';
                  const descText = yrKey === 'year1' ? t.year1 : t.year2;

                  return (
                    <button
                      key={yrKey}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={isLockedByOther}
                      onClick={() => handleTrainingYearChange(yrKey)}
                      className={`text-start p-4 rounded-xl border transition-colors ${
                        isSelected
                          ? 'bg-teal-50 border-teal-700 text-teal-950 ring-1 ring-teal-700'
                          : isLockedByOther
                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-75'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'border-teal-700 bg-teal-700'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isSelected && (
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <span className="font-bold text-sm">{titleText}</span>
                        </div>
                        {isLockedByOther && (
                          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-1.5">{descText}</div>
                      {isLockedByOther && (
                        <div className="text-[11px] font-medium text-amber-800 mt-2">
                          {t.yearLockedHint}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* II.4 Requested Specialties (Mandatory, max 6 months) */}
          <div className="pt-6 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  {t.requestedTitle} <span className="text-red-600">*</span>
                </h3>
                <p className="text-xs text-slate-600">
                  {internshipSystem === '6+1'
                    ? t.requestedRule61
                    : trainingYear === 'year1'
                      ? t.requestedRule52Y1
                      : trainingYear === 'year2'
                        ? t.requestedRule52Y2
                        : t.selectTrainingYearFirst}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-xs text-slate-700 font-mono-tabular">
                  <span>{t.totalMonthsUsed} </span>
                  <strong
                    className={
                      totalRequestedMonths > 6 ? 'text-red-700' : 'text-teal-800'
                    }
                  >
                    {totalRequestedMonths} / 6
                  </strong>
                </div>
                <button
                  type="button"
                  disabled={!canAddMoreRequested}
                  onClick={addRequestedSpecialty}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.addSpecialty}</span>
                </button>
              </div>
            </div>

            {excludedTrainedNotice && (
              <div className="flex items-start justify-between gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{excludedTrainedNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setExcludedTrainedNotice('')}
                  className="text-amber-700 hover:text-amber-950 font-bold shrink-0"
                  aria-label={t.close}
                >
                  ×
                </button>
              </div>
            )}

            {internshipSystem === '5+2' && trainingYear === 'none' ? (
              <div className="border border-dashed border-teal-300 bg-teal-50/40 rounded-xl p-6 text-center space-y-2">
                <Calendar className="w-7 h-7 text-teal-700 mx-auto" />
                <p className="text-sm font-semibold text-teal-950">
                  {t.selectTrainingYearFirst}
                </p>
              </div>
            ) : eligibleSpecialties.length === 0 ? (
              <div className="border border-amber-200 bg-amber-50 rounded-xl p-6 text-center space-y-2">
                <Calendar className="w-7 h-7 text-amber-700 mx-auto" />
                <p className="text-sm font-semibold text-amber-950">
                  {t.noPeriodsEnabledWarning}
                </p>
              </div>
            ) : availableEligibleSpecialties.length === 0 ? (
              <div className="border border-amber-200 bg-amber-50 rounded-xl p-6 text-center space-y-2">
                <AlertCircle className="w-7 h-7 text-amber-700 mx-auto" />
                <p className="text-sm font-semibold text-amber-950">
                  {lang === 'ar'
                    ? 'جميع التخصصات المتاحة لهذه المرحلة مُسجّلة بالفعل ضمن التخصصات التي تم التدريب بها سابقاً.'
                    : 'All eligible specialties for this tier have already been listed under your previously completed training.'}
                </p>
              </div>
            ) : requested.length === 0 ? (
              <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center space-y-3">
                <Calendar className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-600">
                  {lang === 'ar'
                    ? 'اضغط على "إضافة تخصص" لاختيار التخصصات والفترات التدريبية المتاحة (بحد أقصى 6 أشهر).'
                    : 'Click "Add Specialty" to select your requested specialties and available training periods (up to 6 months).'}
                </p>
                <button
                  type="button"
                  disabled={!canAddMoreRequested}
                  onClick={addRequestedSpecialty}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 disabled:opacity-45 border border-teal-200 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.addSpecialty}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {requested.map((entry, idx) => {
                  const allowedYears = getAllowedYearsForSpecialty(
                    entry.specialtyId,
                    availability,
                  );
                  const periods = getAllowedPeriodsForSpecialtyAndYear(
                    entry.specialtyId,
                    entry.year,
                    availability,
                  );
                  const seat = getSeatStatus(entry);
                  const otherMonths = totalRequestedMonths - entry.durationMonths;
                  return (
                    <div
                      key={idx}
                      className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                        <div className="flex items-center gap-2 text-xs text-slate-600">
                          <span className="font-bold text-slate-900">
                            {lang === 'ar'
                              ? `تخصص رقم ${idx + 1}`
                              : `Specialty #${idx + 1}`}
                          </span>
                          <span>·</span>
                          <span className="font-mono-tabular font-semibold text-teal-800">
                            {entry.durationMonths}{' '}
                            {lang === 'ar' ? 'أشهر' : 'months'}
                          </span>
                          {seat && (
                            <>
                              <span>·</span>
                              <span
                                className={`font-semibold font-mono-tabular ${
                                  seat.remaining <= 0
                                    ? 'text-red-700'
                                    : seat.remaining <= 3
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {seat.remaining <= 0
                                  ? t.seatsFull
                                  : `${t.seatsAvailable} ${seat.remaining} / ${seat.maxCap}`}
                              </span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setRequested((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-800 font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t.remove}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        {/* Specialty Selector */}
                        <div className="md:col-span-4">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.specialty} <span className="text-red-600">*</span>
                          </label>
                          <select
                            value={entry.specialtyId}
                            onChange={(e) =>
                              updateRequestedSpecialty(idx, e.target.value)
                            }
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {eligibleSpecialties.map((sp) => {
                              const alreadyTrained =
                                previouslyTrainedSpecialtyIds.has(sp.id);
                              const alreadySelected = requested.some(
                                (r, rIdx) => rIdx !== idx && r.specialtyId === sp.id,
                              );
                              const exceeds =
                                otherMonths + sp.durationMonths >
                                VALIDATION_LIMITS.MAX_TOTAL_MONTHS;
                              const noFreePeriod =
                                sp.id !== entry.specialtyId &&
                                findAvailableYearAndPeriod(sp.id, requested, idx) === null;
                              return (
                                <option
                                  key={sp.id}
                                  value={sp.id}
                                  disabled={
                                    alreadyTrained ||
                                    alreadySelected ||
                                    exceeds ||
                                    noFreePeriod
                                  }
                                >
                                  {lang === 'ar' ? sp.nameAr : sp.nameEn} (
                                  {sp.durationMonths}{' '}
                                  {lang === 'ar' ? 'أشهر' : 'm'})
                                  {alreadyTrained
                                    ? lang === 'ar'
                                      ? ' — غير متاح (تم التدريب به سابقاً)'
                                      : ' — Unavailable (previously completed)'
                                    : alreadySelected
                                      ? lang === 'ar'
                                        ? ' — تم اختياره'
                                        : ' — Already selected'
                                      : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Year (Strictly Filtered by Admin Availability Settings & Free Periods) */}
                        <div className="md:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.yearLabel} <span className="text-red-600">*</span>
                          </label>
                          <select
                            value={entry.year}
                            onChange={(e) => {
                              const nextYr = Number(e.target.value);
                              const nextPeriods =
                                getAllowedPeriodsForSpecialtyAndYear(
                                  entry.specialtyId,
                                  nextYr,
                                  availability,
                                );
                              const preferredPeriod = nextPeriods.find(
                                (p) =>
                                  p.id === entry.periodId &&
                                  !hasPeriodConflict(nextYr, p.id, requested, idx),
                              );
                              const firstFree = nextPeriods.find(
                                (p) =>
                                  !hasPeriodConflict(nextYr, p.id, requested, idx),
                              );
                              const pid = preferredPeriod?.id ?? firstFree?.id;
                              if (pid) {
                                updateRequestedPeriodOrYear(idx, nextYr, pid);
                              }
                            }}
                            className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                          >
                            {allowedYears.map((yr) => {
                              const yrHasFreePeriod =
                                getAllowedPeriodsForSpecialtyAndYear(
                                  entry.specialtyId,
                                  yr,
                                  availability,
                                ).some(
                                  (p) =>
                                    !hasPeriodConflict(yr, p.id, requested, idx),
                                );
                              return (
                                <option
                                  key={yr}
                                  value={yr}
                                  disabled={yr !== entry.year && !yrHasFreePeriod}
                                >
                                  {yr}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Available Official Period (Strictly Filtered by Admin Settings & Non-Duplicate) */}
                        <div className="md:col-span-6">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.periodLabel} <span className="text-red-600">*</span>
                          </label>
                          <select
                            value={entry.periodId}
                            onChange={(e) => {
                              updateRequestedPeriodOrYear(
                                idx,
                                entry.year,
                                e.target.value,
                              );
                            }}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {periods.map((p) => {
                              const sameExactPeriod = requested.some(
                                (r, rIdx) =>
                                  rIdx !== idx &&
                                  r.year === entry.year &&
                                  r.periodId === p.id,
                              );
                              const periodConflicts = hasPeriodConflict(
                                entry.year,
                                p.id,
                                requested,
                                idx,
                              );
                              return (
                                <option
                                  key={p.id}
                                  value={p.id}
                                  disabled={periodConflicts}
                                >
                                  {lang === 'ar' ? p.labelAr : p.labelEn}
                                  {sameExactPeriod
                                    ? lang === 'ar'
                                      ? ' — تم اختيارها'
                                      : ' — Already selected'
                                    : periodConflicts
                                      ? lang === 'ar'
                                        ? ' — متداخلة مع فترة أخرى'
                                        : ' — Overlaps selected period'
                                      : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Exact Start Date & Auto-Calculated End Date (Read-Only from Selected Available Period) */}
                        <div className="md:col-span-6">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.startDate}
                          </label>
                          <input
                            type="date"
                            readOnly
                            value={entry.startDate}
                            className="w-full px-3 py-2 text-xs font-mono-tabular bg-slate-100 text-slate-700 border border-slate-200 rounded-lg cursor-not-allowed"
                          />
                        </div>

                        <div className="md:col-span-6">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t.endDateAuto}
                          </label>
                          <input
                            type="date"
                            readOnly
                            value={entry.endDate}
                            className="w-full px-3 py-2 text-xs font-mono-tabular bg-slate-100 text-slate-700 border border-slate-200 rounded-lg cursor-not-allowed"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Submit Button */}
          <div className="pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              {isEditingRevision
                ? lang === 'ar'
                  ? 'عند الحفظ ستعود حالة الاستمارة إلى "تحت المراجعة" ويُغلق التعديل تلقائياً.'
                  : 'Upon saving, your application returns to "Under Review" and editing locks again.'
                : lang === 'ar'
                  ? 'تُحفظ الاستمارة تلقائياً بحالة "تحت المراجعة" ولا يمكن تعديلها بعد الإرسال إلا بموافقة الإدارة.'
                  : 'Your application is registered as "Under Review" and locked after submission unless reopened by Administration.'}
            </p>
            {user ? (
              <div className="flex items-center gap-2">
                {isEditingRevision && onCancelEdit && (
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    className="px-4 py-3 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-3 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  {submitting
                    ? t.submitting
                    : isEditingRevision
                      ? lang === 'ar'
                        ? 'حفظ التعديلات وإعادة الإرسال'
                        : 'Save Revisions & Resubmit'
                      : t.submitApplication}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="px-6 py-3 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
              >
                {t.signInGoogle}
              </button>
            )}
          </div>
        </section>
      </form>

      {/* Multi-Mode Camera Modal (Face Oval / National ID Box / Document Frame) */}
      {(() => {
        const cameraConfigMap: Record<
          Exclude<DocumentCategory, 'noteAttachment'>,
          { mode: CameraCaptureMode; title: string; hint: string }
        > = {
          personalPhoto: {
            mode: 'face',
            title: t.cameraTitle,
            hint: t.cameraHint,
          },
          nationalIdFront: {
            mode: 'id_card',
            title: t.cameraIdFrontTitle,
            hint: t.cameraIdHint,
          },
          nationalIdBack: {
            mode: 'id_card',
            title: t.cameraIdBackTitle,
            hint: t.cameraIdHint,
          },
          graduationCertificate: {
            mode: 'document',
            title: t.cameraGradCertTitle,
            hint: t.cameraDocHint,
          },
          previousInternshipStatement: {
            mode: 'document',
            title: t.cameraPrevStatementTitle,
            hint: t.cameraDocHint,
          },
        };
        const activeConfig = activeCameraCategory
          ? cameraConfigMap[activeCameraCategory]
          : undefined;
        return (
          <FaceCameraModal
            open={activeCameraCategory !== null}
            lang={lang}
            mode={activeConfig?.mode ?? 'face'}
            title={activeConfig?.title}
            hint={activeConfig?.hint}
            onClose={() => setActiveCameraCategory(null)}
            onCapture={(dataUrl) => {
              if (activeCameraCategory) {
                void handleCameraCaptured(activeCameraCategory, dataUrl);
              }
            }}
          />
        );
      })()}
    </div>
  );
};

interface DocumentUploadSlotProps {
  label: string;
  required?: boolean;
  existingFileName?: string;
  draft?: UploadedFileDraft;
  error?: string;
  lang: Language;
  allowCamera?: boolean;
  cameraLabel?: string;
  onOpenCamera?: () => void;
  onFileSelect: (file: File | undefined) => void;
  onRemove: () => void;
}

const DocumentUploadSlot: React.FC<DocumentUploadSlotProps> = ({
  label,
  required,
  existingFileName,
  draft,
  error,
  lang,
  allowCamera,
  cameraLabel,
  onOpenCamera,
  onFileSelect,
  onRemove,
}) => {
  const t = UI_TEXT[lang];

  return (
    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 flex flex-col justify-between">
      <div className="space-y-1">
        <div className="text-xs font-bold text-slate-800 leading-snug">
          {label} {required && <span className="text-red-600">*</span>}
        </div>
        {existingFileName && !draft && (
          <p className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
            {lang === 'ar'
              ? `مرفق مسبقاً (${existingFileName}) — يمكنك رفع بديل إذا لزم الأمر`
              : `Already on file (${existingFileName}) — upload only if replacing`}
          </p>
        )}
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>

      {draft ? (
        <div className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {draft.mimeType.startsWith('image/') && draft.dataUrl ? (
              <img
                src={draft.previewThumbnailUrl || draft.dataUrl}
                alt={label}
                className="w-11 h-11 rounded-md object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-md bg-teal-50 text-teal-800 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {draft.fileName}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-tabular">
                {formatFileSize(draft.fileSizeBytes)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRemove}
            className="p-1.5 text-slate-500 hover:text-red-700 rounded-md"
            aria-label={t.remove}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" />
            <span>{t.chooseFile}</span>
            <input
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={(e) => {
                onFileSelect(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {allowCamera && onOpenCamera && (
            <button
              type="button"
              onClick={onOpenCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{cameraLabel || t.openCamera}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
