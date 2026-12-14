export interface SpecialtyItem {
  id: string;
  nameAr: string;
  nameEn: string;
  durationMonths: 2 | 3;
  group: 'core4' | 'major4' | 'sub15';
}

export interface TrainingPeriod {
  id: string;
  durationMonths: 2 | 3;
  labelAr: string;
  labelEn: string;
  startMonth: number; // 1-12
  startDay: number;
  endMonth: number; // 1-12
  endDay: number;
  crossesYear?: boolean;
}

// Exact 23 Specialties from the specification PDF
export const SPECIALTIES: SpecialtyItem[] = [
  // Core 4 (3 months each — Year 1 of 5+2, and 3-month tier in 6+1)
  {
    id: 'general_surgery',
    nameAr: 'الجراحة العامة',
    nameEn: 'General Surgery',
    durationMonths: 3,
    group: 'core4',
  },
  {
    id: 'internal_medicine',
    nameAr: 'الباطنة العامة',
    nameEn: 'Internal Medicine',
    durationMonths: 3,
    group: 'core4',
  },
  {
    id: 'obs_gyn',
    nameAr: 'النساء والتوليد',
    nameEn: 'Obstetrics & Gynecology',
    durationMonths: 3,
    group: 'core4',
  },
  {
    id: 'pediatrics',
    nameAr: 'طب الأطفال',
    nameEn: 'Pediatrics',
    durationMonths: 3,
    group: 'core4',
  },

  // Additional 4 Major Specialties (listed in Previous Major Specialties #1, and 2-month rotations in Year 2 / 6+1)
  {
    id: 'anesthesia_icu',
    nameAr: 'التخدير والعناية المركزة',
    nameEn: 'Anesthesia & Intensive Care',
    durationMonths: 2,
    group: 'major4',
  },
  {
    id: 'psychiatry',
    nameAr: 'الطب النفسي',
    nameEn: 'Psychiatry',
    durationMonths: 2,
    group: 'major4',
  },
  {
    id: 'emergency_medicine',
    nameAr: 'طب الطوارئ',
    nameEn: 'Emergency Medicine',
    durationMonths: 2,
    group: 'major4',
  },
  {
    id: 'family_medicine',
    nameAr: 'طب الأسرة',
    nameEn: 'Family Medicine',
    durationMonths: 2,
    group: 'major4',
  },

  // 15 Subspecialties / Other Specialties (listed in Section #2 and 2-month rotations in Year 2 / 6+1)
  {
    id: 'dermatology',
    nameAr: 'الأمراض الجلدية والتناسلية',
    nameEn: 'Dermatology & Venereology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'rheumatology_rehab',
    nameAr: 'الروماتيزم والتأهيل',
    nameEn: 'Rheumatology & Rehabilitation',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'neurology',
    nameAr: 'طب المخ والأعصاب',
    nameEn: 'Neurology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'clinical_pathology',
    nameAr: 'الباثولوجيا الإكلينيكية',
    nameEn: 'Clinical Pathology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'chest_diseases',
    nameAr: 'الأمراض الصدرية',
    nameEn: 'Chest Diseases',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'diagnostic_radiology',
    nameAr: 'الأشعة التشخيصية',
    nameEn: 'Diagnostic Radiology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'nuclear_medicine_oncology',
    nameAr: 'الطب النووي والأورام',
    nameEn: 'Nuclear Medicine & Oncology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'orthopedic_surgery',
    nameAr: 'جراحة العظام',
    nameEn: 'Orthopedic Surgery',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'ent',
    nameAr: 'جراحة الأنف والأذن والحنجرة',
    nameEn: 'ENT (Otorhinolaryngology)',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'urology',
    nameAr: 'جراحة المسالك البولية',
    nameEn: 'Urology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'ophthalmology',
    nameAr: 'طب وجراحة العيون',
    nameEn: 'Ophthalmology',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'cardiothoracic_surgery',
    nameAr: 'جراحة القلب والصدر',
    nameEn: 'Cardiothoracic Surgery',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'plastic_surgery',
    nameAr: 'جراحة التجميل',
    nameEn: 'Plastic Surgery',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'neurosurgery',
    nameAr: 'جراحة المخ والأعصاب',
    nameEn: 'Neurosurgery',
    durationMonths: 2,
    group: 'sub15',
  },
  {
    id: 'vascular_surgery',
    nameAr: 'جراحة الأوعية الدموية',
    nameEn: 'Vascular Surgery',
    durationMonths: 2,
    group: 'sub15',
  },
];

export const SPECIALTY_BY_ID: Record<string, SpecialtyItem> = Object.fromEntries(
  SPECIALTIES.map((s) => [s.id, s]),
);

// Section II.1: 8 Previous Major Specialties
export const PREVIOUS_MAJOR_SPECIALTIES = SPECIALTIES.filter(
  (s) => s.group === 'core4' || s.group === 'major4',
);

// Section II.2: 15 Previous Other/Elective Specialties
export const PREVIOUS_OTHER_SPECIALTIES = SPECIALTIES.filter((s) => s.group === 'sub15');

// Section II.4: 5+2 Year 1 (Core 4 — 3 months each, max 2)
export const YEAR1_SPECIALTIES = SPECIALTIES.filter((s) => s.group === 'core4');

// Section II.4: 5+2 Year 2 (19 specialties — 2 months each, max 3)
export const YEAR2_SPECIALTIES = SPECIALTIES.filter((s) => s.group !== 'core4');

// 3-Month Official Periods (Page 6)
export const THREE_MONTH_PERIODS: TrainingPeriod[] = [
  {
    id: '3m_mar_may',
    durationMonths: 3,
    labelAr: '1 مارس – 31 مايو',
    labelEn: 'March 1 – May 31',
    startMonth: 3,
    startDay: 1,
    endMonth: 5,
    endDay: 31,
  },
  {
    id: '3m_jun_aug',
    durationMonths: 3,
    labelAr: '1 يونيو – 31 أغسطس',
    labelEn: 'June 1 – August 31',
    startMonth: 6,
    startDay: 1,
    endMonth: 8,
    endDay: 31,
  },
  {
    id: '3m_sep_nov',
    durationMonths: 3,
    labelAr: '1 سبتمبر – 30 نوفمبر',
    labelEn: 'September 1 – November 30',
    startMonth: 9,
    startDay: 1,
    endMonth: 11,
    endDay: 30,
  },
  {
    id: '3m_dec_feb',
    durationMonths: 3,
    labelAr: '1 ديسمبر – 28 فبراير',
    labelEn: 'December 1 – February 28',
    startMonth: 12,
    startDay: 1,
    endMonth: 2,
    endDay: 28,
    crossesYear: true,
  },
];

// 2-Month Official Periods (Page 7)
export const TWO_MONTH_PERIODS: TrainingPeriod[] = [
  {
    id: '2m_mar_apr',
    durationMonths: 2,
    labelAr: '1 مارس – 30 أبريل',
    labelEn: 'March 1 – April 30',
    startMonth: 3,
    startDay: 1,
    endMonth: 4,
    endDay: 30,
  },
  {
    id: '2m_may_jun',
    durationMonths: 2,
    labelAr: '1 مايو – 30 يونيو',
    labelEn: 'May 1 – June 30',
    startMonth: 5,
    startDay: 1,
    endMonth: 6,
    endDay: 30,
  },
  {
    id: '2m_jul_aug',
    durationMonths: 2,
    labelAr: '1 يوليو – 31 أغسطس',
    labelEn: 'July 1 – August 31',
    startMonth: 7,
    startDay: 1,
    endMonth: 8,
    endDay: 31,
  },
  {
    id: '2m_sep_oct',
    durationMonths: 2,
    labelAr: '1 سبتمبر – 31 أكتوبر',
    labelEn: 'September 1 – October 31',
    startMonth: 9,
    startDay: 1,
    endMonth: 10,
    endDay: 31,
  },
  {
    id: '2m_nov_dec',
    durationMonths: 2,
    labelAr: '1 نوفمبر – 31 ديسمبر',
    labelEn: 'November 1 – December 31',
    startMonth: 11,
    startDay: 1,
    endMonth: 12,
    endDay: 31,
  },
  {
    id: '2m_jan_feb',
    durationMonths: 2,
    labelAr: '1 يناير – 28 فبراير',
    labelEn: 'January 1 – February 28',
    startMonth: 1,
    startDay: 1,
    endMonth: 2,
    endDay: 28,
  },
];

export const ALL_PERIODS = [...THREE_MONTH_PERIODS, ...TWO_MONTH_PERIODS];
export const ALL_PERIOD_IDS = ALL_PERIODS.map((p) => p.id);
export const PERIOD_BY_ID: Record<string, TrainingPeriod> = Object.fromEntries(
  ALL_PERIODS.map((p) => [p.id, p]),
);

export const AVAILABLE_TRAINING_YEARS = [2026, 2027, 2028];

export interface TrainingAvailabilityLike {
  configured?: boolean;
  enabledYears?: number[];
  enabledPeriodsByYear?: Record<string, string[]>;
}

export function getDefaultTrainingAvailability(): {
  configured: boolean;
  enabledYears: number[];
  enabledPeriodsByYear: Record<string, string[]>;
} {
  const enabledPeriodsByYear: Record<string, string[]> = {};
  for (const yr of AVAILABLE_TRAINING_YEARS) {
    enabledPeriodsByYear[String(yr)] = [...ALL_PERIOD_IDS];
  }
  return {
    configured: false,
    enabledYears: [...AVAILABLE_TRAINING_YEARS],
    enabledPeriodsByYear,
  };
}

export function getPeriodsForSpecialty(specialtyId: string): TrainingPeriod[] {
  const spec = SPECIALTY_BY_ID[specialtyId];
  if (!spec) return TWO_MONTH_PERIODS;
  return spec.durationMonths === 3 ? THREE_MONTH_PERIODS : TWO_MONTH_PERIODS;
}

export function getAllowedPeriodsForSpecialtyAndYear(
  specialtyId: string,
  year: number,
  availability?: TrainingAvailabilityLike,
): TrainingPeriod[] {
  const allForSpec = getPeriodsForSpecialty(specialtyId);
  if (!availability || !availability.configured) {
    return allForSpec;
  }
  const enabledYears = Array.isArray(availability.enabledYears)
    ? availability.enabledYears
    : [];
  if (!enabledYears.includes(year)) {
    return [];
  }
  const allowedIds = new Set(
    availability.enabledPeriodsByYear?.[String(year)] ?? [],
  );
  return allForSpec.filter((p) => allowedIds.has(p.id));
}

export function getAllowedYearsForSpecialty(
  specialtyId: string,
  availability?: TrainingAvailabilityLike,
): number[] {
  if (!availability || !availability.configured) {
    return AVAILABLE_TRAINING_YEARS;
  }
  const enabledYears = Array.isArray(availability.enabledYears)
    ? [...availability.enabledYears].sort((a, b) => a - b)
    : [];
  return enabledYears.filter(
    (yr) => getAllowedPeriodsForSpecialtyAndYear(specialtyId, yr, availability).length > 0,
  );
}

export function getSlotKey(specialtyId: string, periodId: string): string {
  return `${specialtyId}__${periodId}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Automatically calculates end date as the end of the Nth month (N=2 or 3)
 * from the given YYYY-MM-DD start date.
 * E.g. 2026-03-01 + 3 months -> 2026-05-31
 *      2026-12-01 + 3 months -> 2027-02-28
 *      2026-03-01 + 2 months -> 2026-04-30
 */
export function calculateAutoEndDate(startDateStr: string, durationMonths: 2 | 3): string {
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) return '';
  const [y, m, d] = startDateStr.split('-').map(Number);
  // End of Nth month when starting on the 1st, or exact day-1 after adding N months
  if (d === 1) {
    // Month index in JS Date is 0-based; day 0 of (m - 1 + durationMonths) gives last day of target month
    const endDate = new Date(Date.UTC(y, m - 1 + durationMonths, 0));
    return `${endDate.getUTCFullYear()}-${pad2(endDate.getUTCMonth() + 1)}-${pad2(endDate.getUTCDate())}`;
  }
  const endDate = new Date(Date.UTC(y, m - 1 + durationMonths, d - 1));
  return `${endDate.getUTCFullYear()}-${pad2(endDate.getUTCMonth() + 1)}-${pad2(endDate.getUTCDate())}`;
}

/**
 * Returns exact YYYY-MM-DD start and end dates for a standard official period & year.
 */
export function getOfficialPeriodDates(
  periodId: string,
  year: number,
): { startDate: string; endDate: string } {
  const period = PERIOD_BY_ID[periodId];
  if (!period) return { startDate: '', endDate: '' };
  const startDate = `${year}-${pad2(period.startMonth)}-${pad2(period.startDay)}`;
  const endYear = period.crossesYear ? year + 1 : year;
  const endDay =
    period.endMonth === 2 && isLeapYear(endYear) ? 29 : period.endDay;
  const endDate = `${endYear}-${pad2(period.endMonth)}-${pad2(endDay)}`;
  return { startDate, endDate };
}

/**
 * Detects whether a custom startDate matches one of the official rotation periods
 * so capacity lookups still work seamlessly.
 */
export function detectPeriodFromStartDate(
  startDateStr: string,
  durationMonths: 2 | 3,
): { periodId: string; year: number } {
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
    return { periodId: 'custom', year: new Date().getFullYear() };
  }
  const [y, m] = startDateStr.split('-').map(Number);
  const periods = durationMonths === 3 ? THREE_MONTH_PERIODS : TWO_MONTH_PERIODS;
  const match = periods.find((p) => p.startMonth === m);
  return { periodId: match ? match.id : 'custom', year: y };
}
