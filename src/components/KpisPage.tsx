import React, { useEffect, useMemo, useState } from 'react';
import {
  Filter,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ALL_PERIODS,
  AVAILABLE_TRAINING_YEARS,
  SPECIALTIES,
  SPECIALTY_BY_ID,
} from '../data/specialties';
import {
  GRADE_LABELS,
  STATUS_LABELS,
  UI_TEXT,
  UNIVERSITY_LOCATION_LABELS,
  UNIVERSITY_TYPE_LABELS,
} from '../data/translations';
import { fetchCapacityConfig } from '../services/apiService';
import type {
  CapacityConfig,
  InternshipApplication,
  Language,
} from '../types/portal';
import {
  loadEgyptLocations,
  normalizeArabicSearch,
  type EgyptLocationsDataset,
} from '../utils/egyptLocations';

interface KpisPageProps {
  lang: Language;
  applications: InternshipApplication[];
  loading: boolean;
}

interface GovernorateDef {
  code: string;
  nameAr: string;
  nameEn: string;
  aliases: string[];
}

const CANONICAL_GOVERNORATES: GovernorateDef[] = [
  { code: 'EG-C', nameAr: 'القاهرة', nameEn: 'Cairo', aliases: ['القاهرة', 'cairo', 'مدينة نصر', 'المعادي', 'مصر الجديدة', 'حلوان', 'شبرا', 'التجمع', 'العاصمة الادارية'] },
  { code: 'EG-GZ', nameAr: 'الجيزة', nameEn: 'Giza', aliases: ['الجيزة', 'giza', 'الدقي', 'المهندسين', 'الهرم', '6 اكتوبر', 'الشيخ زايد', 'امبابة'] },
  { code: 'EG-ALX', nameAr: 'الإسكندرية', nameEn: 'Alexandria', aliases: ['الاسكندرية', 'alexandria', 'سموحة', 'المنتزه', 'سيدي جابر', 'برج العرب'] },
  { code: 'EG-DK', nameAr: 'الدقهلية', nameEn: 'Dakahlia', aliases: ['الدقهلية', 'dakahlia', 'المنصورة', 'طلخا', 'ميت غمر', 'السنبلاوين', 'دكرنس', 'بلقاس', 'المنزلة', 'اجا', 'شربين', 'منية النصر', 'الجمالية', 'بني عبيد', 'تمي الامديد', 'نبروه', 'المطرية دقهلية'] },
  { code: 'EG-SHR', nameAr: 'الشرقية', nameEn: 'Sharkia', aliases: ['الشرقية', 'sharkia', 'sharqia', 'الزقازيق', 'العاشر من رمضان', 'بلبيس', 'فاقوس', 'منيا القمح', 'ابو كبير', 'ههيا', 'ديرب نجم'] },
  { code: 'EG-GH', nameAr: 'الغربية', nameEn: 'Gharbia', aliases: ['الغربية', 'gharbia', 'طنطا', 'المحلة الكبرى', 'كفر الزيات', 'زفتى', 'سمنود', 'السنطة', 'بسيون', 'قطور'] },
  { code: 'EG-KB', nameAr: 'القليوبية', nameEn: 'Qalyubia', aliases: ['القليوبية', 'qalyubia', 'بنها', 'شبرا الخيمة', 'قليوب', 'العبور', 'طوخ', 'الخانكة', 'القناطر الخيرية', 'شبين القناطر'] },
  { code: 'EG-MNF', nameAr: 'المنوفية', nameEn: 'Menoufia', aliases: ['المنوفية', 'menoufia', 'monufia', 'شبين الكوم', 'منوف', 'اشمون', 'الباجور', 'قويسنا', 'تلا', 'بركة السبع', 'السادات'] },
  { code: 'EG-BH', nameAr: 'البحيرة', nameEn: 'Beheira', aliases: ['البحيرة', 'beheira', 'دمنهور', 'كفر الدوار', 'ايتاي البارود', 'كوم حمادة', 'رشيد', 'ادكو', 'ابو حمص', 'الدلنجات', 'النوبارية'] },
  { code: 'EG-KFS', nameAr: 'كفر الشيخ', nameEn: 'Kafr El Sheikh', aliases: ['كفر الشيخ', 'kafr el sheikh', 'kafr el-sheikh', 'دسوق', 'فوه', 'مطوبس', 'الحامول', 'بيلا', 'الرياض', 'سيدي سالم', 'قلين', 'بلطيم'] },
  { code: 'EG-DT', nameAr: 'دمياط', nameEn: 'Damietta', aliases: ['دمياط', 'damietta', 'راس البر', 'فارسكور', 'الزرقا', 'كفر سعد', 'كفر البطيخ', 'دمياط الجديدة'] },
  { code: 'EG-PTS', nameAr: 'بورسعيد', nameEn: 'Port Said', aliases: ['بورسعيد', 'port said', 'بورفؤاد'] },
  { code: 'EG-IS', nameAr: 'الإسماعيلية', nameEn: 'Ismailia', aliases: ['الاسماعيلية', 'ismailia', 'فايد', 'التل الكبير', 'القنطرة', 'ابو صوير', 'القصاصين'] },
  { code: 'EG-SUZ', nameAr: 'السويس', nameEn: 'Suez', aliases: ['السويس', 'suez', 'عتاقة', 'الجناين', 'العين السخنة'] },
  { code: 'EG-FYM', nameAr: 'الفيوم', nameEn: 'Fayoum', aliases: ['الفيوم', 'fayoum', 'faiyum', 'سنورس', 'طامية', 'اطسا', 'ابشواي', 'يوسف الصديق'] },
  { code: 'EG-BNS', nameAr: 'بني سويف', nameEn: 'Beni Suef', aliases: ['بني سويف', 'beni suef', 'الواسطى', 'ناصر', 'اهناسيا', 'ببا', 'سمسطا', 'الفشن'] },
  { code: 'EG-MN', nameAr: 'المنيا', nameEn: 'Minya', aliases: ['المنيا', 'minya', 'ملوي', 'سمالوط', 'مغاغة', 'بني مزار', 'مطاي', 'ابو قرقاص', 'دير مواس', 'العدوة'] },
  { code: 'EG-AST', nameAr: 'أسيوط', nameEn: 'Assiut', aliases: ['اسيوط', 'assiut', 'asyut', 'ديروط', 'القوصية', 'منفلوط', 'ابو تيج', 'الغنايم', 'ساحل سليم', 'البداري', 'صدفا', 'ابنوب'] },
  { code: 'EG-SHG', nameAr: 'سوهاج', nameEn: 'Sohag', aliases: ['سوهاج', 'sohag', 'اخميم', 'جرجا', 'طهطا', 'طما', 'المراغة', 'البلينا', 'دار السلام سوهاج', 'جهينة', 'ساقلتة', 'المنشاة'] },
  { code: 'EG-KN', nameAr: 'قنا', nameEn: 'Qena', aliases: ['قنا', 'qena', 'نجع حمادي', 'دشنا', 'قوص', 'نقادة', 'قفط', 'ابو تشت', 'فرشوط', 'الوقف'] },
  { code: 'EG-LX', nameAr: 'الأقصر', nameEn: 'Luxor', aliases: ['الاقصر', 'luxor', 'اسنا', 'ارمنت', 'القرنة', 'الطود', 'البياضية', 'الزينية', 'طيبة الجديدة'] },
  { code: 'EG-ASN', nameAr: 'أسوان', nameEn: 'Aswan', aliases: ['اسوان', 'aswan', 'كوم امبو', 'ادفو', 'دراو', 'نصر النوبة', 'ابو سمبل'] },
  { code: 'EG-BA', nameAr: 'البحر الأحمر', nameEn: 'Red Sea', aliases: ['البحر الاحمر', 'red sea', 'الغردقة', 'سفاجا', 'القصير', 'مرسى علم', 'راس غارب', 'شلاتين', 'حلايب', 'الجونة'] },
  { code: 'EG-WAD', nameAr: 'الوادي الجديد', nameEn: 'New Valley', aliases: ['الوادي الجديد', 'new valley', 'الخارجة', 'الداخلة', 'الفرافرة', 'باريس', 'بلاط'] },
  { code: 'EG-MT', nameAr: 'مطروح', nameEn: 'Matrouh', aliases: ['مطروح', 'matrouh', 'مرسى مطروح', 'العلمين', 'الحمام', 'الضبعة', 'سيوة', 'السلوم', 'سيدي براني', 'النجيلة', 'راس الحكمة'] },
  { code: 'EG-SIN', nameAr: 'شمال سيناء', nameEn: 'North Sinai', aliases: ['شمال سيناء', 'north sinai', 'العريش', 'الشيخ زويد', 'رفح', 'بئر العبد', 'الحسنة', 'نخل'] },
  { code: 'EG-JS', nameAr: 'جنوب سيناء', nameEn: 'South Sinai', aliases: ['جنوب سيناء', 'south sinai', 'شرم الشيخ', 'الطور', 'دهب', 'نويبع', 'طابا', 'سانت كاترين', 'ابو رديس', 'ابو زنيمة', 'راس سدر'] },
];

const UNSPECIFIED_GOV: GovernorateDef = {
  code: 'UNSPECIFIED',
  nameAr: 'غير محدد / أخرى',
  nameEn: 'Unspecified / Other',
  aliases: [],
};

const GOV_BY_CODE: Record<string, GovernorateDef> = Object.fromEntries(
  [...CANONICAL_GOVERNORATES, UNSPECIFIED_GOV].map((g) => [g.code, g]),
);

const NORMALIZED_GOV_MATCHERS = CANONICAL_GOVERNORATES.map((g) => ({
  def: g,
  normPrimaryAr: normalizeArabicSearch(g.nameAr),
  normPrimaryEn: normalizeArabicSearch(g.nameEn),
  normAliases: g.aliases.map((a) => normalizeArabicSearch(a)),
}));

function resolveGovernorateInfo(
  residenceAddress: string,
  dataset: EgyptLocationsDataset | null,
): { gov: GovernorateDef; districtLabel: string } {
  const raw = (residenceAddress || '').trim();
  if (!raw) return { gov: UNSPECIFIED_GOV, districtLabel: '' };

  const segments = raw
    .split(/\s+—\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const firstSegment = segments[0] || raw;
  const secondSegment = segments[1] || '';

  const cleanedFirst = normalizeArabicSearch(
    firstSegment
      .replace(/^محافظة\s+/i, '')
      .replace(/\s+governorate$/i, '')
      .replace(/^مدينة\s+الأقصر$/i, 'الأقصر'),
  );

  // 1. Exact or direct match on the structured first segment (Governorate)
  if (cleanedFirst) {
    for (const m of NORMALIZED_GOV_MATCHERS) {
      if (
        cleanedFirst === m.normPrimaryAr ||
        cleanedFirst === m.normPrimaryEn ||
        cleanedFirst.includes(m.normPrimaryAr) ||
        cleanedFirst.includes(m.normPrimaryEn)
      ) {
        return { gov: m.def, districtLabel: secondSegment };
      }
    }
  }

  // 2. Match against loaded Egypt locations dataset governorates if available
  const normFull = normalizeArabicSearch(raw);
  if (dataset) {
    for (const g of dataset.governorates) {
      const nAr = normalizeArabicSearch(g.nameAr.replace(/^مدينة\s+/, ''));
      const nEn = normalizeArabicSearch(g.nameEn);
      if ((nAr && normFull.includes(nAr)) || (nEn && normFull.includes(nEn))) {
        const canonical = GOV_BY_CODE[g.code] || {
          code: g.code,
          nameAr: g.nameAr,
          nameEn: g.nameEn,
          aliases: [],
        };
        return { gov: canonical, districtLabel: secondSegment };
      }
    }
  }

  // 3. Fallback: match against canonical names & known major city aliases
  for (const m of NORMALIZED_GOV_MATCHERS) {
    if (
      normFull.includes(m.normPrimaryAr) ||
      normFull.includes(m.normPrimaryEn) ||
      m.normAliases.some((al) => al && normFull.includes(al))
    ) {
      return { gov: m.def, districtLabel: secondSegment };
    }
  }

  return { gov: UNSPECIFIED_GOV, districtLabel: secondSegment };
}

function parsePctNumber(raw: string): number | null {
  const num = parseFloat(String(raw || '').replace(/[^0-9.]/g, ''));
  if (Number.isNaN(num) || num <= 0 || num > 100) return null;
  return num;
}

const STATUS_COLORS: Record<string, string> = {
  accepted: '#15803d',
  under_review: '#0f766e',
  incomplete_documents: '#d97706',
  applicant_revision_required: '#4f46e5',
  rejected: '#dc2626',
};

const GRADE_COLORS = ['#0f766e', '#0284c7', '#475569', '#94a3b8'];

export const KpisPage: React.FC<KpisPageProps> = ({
  lang,
  applications,
  loading,
}) => {
  const t = UI_TEXT[lang];
  const [egyptDataset, setEgyptDataset] = useState<EgyptLocationsDataset | null>(null);

  // Capacity Year Selector (also usable as filter)
  const [selectedYear, setSelectedYear] = useState<number>(
    AVAILABLE_TRAINING_YEARS[0],
  );
  const [capConfig, setCapConfig] = useState<CapacityConfig | null>(null);

  // ================= COMPREHENSIVE ANALYTICS FILTERS =================
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(true);
  const [yearFilter, setYearFilter] = useState<string>('all'); // 'all' | '2026' | '2027' | '2028'
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');
  const [govFilter, setGovFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [systemFilter, setSystemFilter] = useState<string>('all');
  const [trainingYearFilter, setTrainingYearFilter] = useState<string>('all');
  const [univLocFilter, setUnivLocFilter] = useState<string>('all');
  const [univTypeFilter, setUnivTypeFilter] = useState<string>('all');
  const [univNameFilter, setUnivNameFilter] = useState<string>('all');
  const [gradYearFilter, setGradYearFilter] = useState<string>('all');
  const [docsVerifiedFilter, setDocsVerifiedFilter] = useState<string>('all');
  const [idTypeFilter, setIdTypeFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all'); // 'all' | 'real' | 'demo'
  const [minPctFilter, setMinPctFilter] = useState<string>('');
  const [maxPctFilter, setMaxPctFilter] = useState<string>('');
  const [dateFromFilter, setDateFromFilter] = useState<string>('');
  const [dateToFilter, setDateToFilter] = useState<string>('');

  // Load Egypt locations dataset for accurate governorate resolution
  useEffect(() => {
    let active = true;
    loadEgyptLocations()
      .then((ds) => {
        if (active) setEgyptDataset(ds);
      })
      .catch(() => {
        // Fallback canonical table still covers all 27 governorates
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync capacity year when user filters by a specific training year
  useEffect(() => {
    if (yearFilter !== 'all') {
      const y = Number(yearFilter);
      if (AVAILABLE_TRAINING_YEARS.includes(y)) {
        setSelectedYear(y);
      }
    }
  }, [yearFilter]);

  // Reset district filter if governorate changes
  useEffect(() => {
    setDistrictFilter('all');
  }, [govFilter]);

  useEffect(() => {
    let active = true;
    fetchCapacityConfig(selectedYear)
      .then((cfg) => {
        if (active) setCapConfig(cfg);
      })
      .catch(() => {
        if (active) setCapConfig(null);
      });
    return () => {
      active = false;
    };
  }, [selectedYear]);

  // Enrich each application with resolved governorate & district once
  const enrichedApplications = useMemo(() => {
    return applications.map((app) => {
      const { gov, districtLabel } = resolveGovernorateInfo(
        app.residenceAddress,
        egyptDataset,
      );
      return {
        app,
        gov,
        districtLabel,
        pctNum: parsePctNumber(app.cumulativePercentage),
      };
    });
  }, [applications, egyptDataset]);

  // Dynamic dropdown options extracted from all applications
  const filterOptions = useMemo(() => {
    const univSet = new Set<string>();
    const gradSet = new Set<string>();
    const govCounts: Record<string, number> = {};
    const districtsForSelectedGov = new Set<string>();

    for (const item of enrichedApplications) {
      if (item.app.universityName?.trim()) {
        univSet.add(item.app.universityName.trim());
      }
      if (item.app.graduationYear?.trim()) {
        gradSet.add(item.app.graduationYear.trim());
      }
      govCounts[item.gov.code] = (govCounts[item.gov.code] || 0) + 1;
      if (govFilter !== 'all' && item.gov.code === govFilter && item.districtLabel) {
        districtsForSelectedGov.add(item.districtLabel);
      }
    }

    const universities = Array.from(univSet).sort((a, b) =>
      a.localeCompare(b, lang === 'ar' ? 'ar' : 'en'),
    );
    const graduationYears = Array.from(gradSet).sort((a, b) => b.localeCompare(a));

    const governorates = [...CANONICAL_GOVERNORATES, UNSPECIFIED_GOV]
      .filter((g) => g.code !== 'UNSPECIFIED' || (govCounts[g.code] || 0) > 0)
      .map((g) => ({
        ...g,
        count: govCounts[g.code] || 0,
      }))
      .sort((a, b) => b.count - a.count || a.nameAr.localeCompare(b.nameAr, 'ar'));

    const districts = Array.from(districtsForSelectedGov).sort((a, b) =>
      a.localeCompare(b, lang === 'ar' ? 'ar' : 'en'),
    );

    return { universities, graduationYears, governorates, districts };
  }, [enrichedApplications, govFilter, lang]);

  // Apply ALL filters to produce the active dataset for every KPI & chart
  const filteredEnriched = useMemo(() => {
    const minPct = minPctFilter.trim() !== '' ? parseFloat(minPctFilter) : null;
    const maxPct = maxPctFilter.trim() !== '' ? parseFloat(maxPctFilter) : null;
    const fromMs = dateFromFilter ? Date.parse(`${dateFromFilter}T00:00:00`) : null;
    const toMs = dateToFilter ? Date.parse(`${dateToFilter}T23:59:59.999`) : null;

    return enrichedApplications.filter(({ app, gov, districtLabel, pctNum }) => {
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      if (gradeFilter !== 'all' && app.grade !== gradeFilter) return false;
      if (systemFilter !== 'all' && app.internshipSystem !== systemFilter) return false;
      if (trainingYearFilter !== 'all' && app.trainingYear !== trainingYearFilter)
        return false;
      if (univLocFilter !== 'all' && app.universityLocation !== univLocFilter)
        return false;
      if (univTypeFilter !== 'all' && app.universityType !== univTypeFilter)
        return false;
      if (univNameFilter !== 'all' && app.universityName.trim() !== univNameFilter)
        return false;
      if (gradYearFilter !== 'all' && app.graduationYear.trim() !== gradYearFilter)
        return false;
      if (idTypeFilter !== 'all' && app.idType !== idTypeFilter) return false;
      if (docsVerifiedFilter === 'verified' && !app.allDocumentsVerified) return false;
      if (docsVerifiedFilter === 'pending' && app.allDocumentsVerified) return false;
      if (sourceFilter === 'real' && app.isDemo) return false;
      if (sourceFilter === 'demo' && !app.isDemo) return false;
      if (govFilter !== 'all' && gov.code !== govFilter) return false;
      if (districtFilter !== 'all' && districtLabel !== districtFilter) return false;

      if (yearFilter !== 'all') {
        const yr = Number(yearFilter);
        if (!app.requestedSpecialties.some((r) => r.year === yr)) return false;
      }
      if (periodFilter !== 'all') {
        if (!app.requestedSpecialties.some((r) => r.periodId === periodFilter))
          return false;
      }
      if (specialtyFilter !== 'all') {
        if (!app.requestedSpecialties.some((r) => r.specialtyId === specialtyFilter))
          return false;
      }

      if (minPct !== null && !Number.isNaN(minPct)) {
        if (pctNum === null || pctNum < minPct) return false;
      }
      if (maxPct !== null && !Number.isNaN(maxPct)) {
        if (pctNum === null || pctNum > maxPct) return false;
      }

      if (fromMs !== null && !Number.isNaN(fromMs)) {
        const createdMs = app.createdAt ? Date.parse(app.createdAt) : NaN;
        if (Number.isNaN(createdMs) || createdMs < fromMs) return false;
      }
      if (toMs !== null && !Number.isNaN(toMs)) {
        const createdMs = app.createdAt ? Date.parse(app.createdAt) : NaN;
        if (Number.isNaN(createdMs) || createdMs > toMs) return false;
      }

      return true;
    });
  }, [
    enrichedApplications,
    statusFilter,
    gradeFilter,
    systemFilter,
    trainingYearFilter,
    univLocFilter,
    univTypeFilter,
    univNameFilter,
    gradYearFilter,
    idTypeFilter,
    docsVerifiedFilter,
    sourceFilter,
    govFilter,
    districtFilter,
    yearFilter,
    periodFilter,
    specialtyFilter,
    minPctFilter,
    maxPctFilter,
    dateFromFilter,
    dateToFilter,
  ]);

  const filteredApps = useMemo(
    () => filteredEnriched.map((e) => e.app),
    [filteredEnriched],
  );

  // Active filter chips for clear visibility and instant single-click clearing
  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (govFilter !== 'all') {
      const g = GOV_BY_CODE[govFilter];
      chips.push({
        key: 'gov',
        label: `${lang === 'ar' ? 'المحافظة' : 'Governorate'}: ${g ? (lang === 'ar' ? g.nameAr : g.nameEn) : govFilter}`,
        clear: () => setGovFilter('all'),
      });
    }
    if (districtFilter !== 'all') {
      chips.push({
        key: 'dist',
        label: `${lang === 'ar' ? 'المدينة/المركز' : 'City/Center'}: ${districtFilter}`,
        clear: () => setDistrictFilter('all'),
      });
    }
    if (yearFilter !== 'all') {
      chips.push({
        key: 'year',
        label: `${lang === 'ar' ? 'سنة التدريب' : 'Training Year'}: ${yearFilter}`,
        clear: () => setYearFilter('all'),
      });
    }
    if (periodFilter !== 'all') {
      const p = ALL_PERIODS.find((x) => x.id === periodFilter);
      chips.push({
        key: 'period',
        label: `${lang === 'ar' ? 'الفترة' : 'Period'}: ${p ? (lang === 'ar' ? p.labelAr : p.labelEn) : periodFilter}`,
        clear: () => setPeriodFilter('all'),
      });
    }
    if (specialtyFilter !== 'all') {
      const sp = SPECIALTY_BY_ID[specialtyFilter];
      chips.push({
        key: 'spec',
        label: `${lang === 'ar' ? 'التخصص' : 'Specialty'}: ${sp ? (lang === 'ar' ? sp.nameAr : sp.nameEn) : specialtyFilter}`,
        clear: () => setSpecialtyFilter('all'),
      });
    }
    if (statusFilter !== 'all') {
      chips.push({
        key: 'status',
        label: `${t.filterStatus}: ${STATUS_LABELS[statusFilter as keyof typeof STATUS_LABELS]?.[lang] || statusFilter}`,
        clear: () => setStatusFilter('all'),
      });
    }
    if (gradeFilter !== 'all') {
      chips.push({
        key: 'grade',
        label: `${t.filterGrade}: ${GRADE_LABELS[gradeFilter as keyof typeof GRADE_LABELS]?.[lang] || gradeFilter}`,
        clear: () => setGradeFilter('all'),
      });
    }
    if (systemFilter !== 'all') {
      chips.push({
        key: 'sys',
        label: `${t.filterSystem}: ${systemFilter}`,
        clear: () => setSystemFilter('all'),
      });
    }
    if (trainingYearFilter !== 'all') {
      const lbl =
        trainingYearFilter === 'year1'
          ? lang === 'ar'
            ? 'السنة الأولى'
            : 'Year 1'
          : trainingYearFilter === 'year2'
            ? lang === 'ar'
              ? 'السنة الثانية'
              : 'Year 2'
            : lang === 'ar'
              ? 'عام (6+1)'
              : 'General (6+1)';
      chips.push({
        key: 'ty',
        label: `${lang === 'ar' ? 'السنة التدريبية' : 'Internship Year'}: ${lbl}`,
        clear: () => setTrainingYearFilter('all'),
      });
    }
    if (univLocFilter !== 'all') {
      chips.push({
        key: 'uloc',
        label: `${t.filterUnivLoc}: ${UNIVERSITY_LOCATION_LABELS[univLocFilter as keyof typeof UNIVERSITY_LOCATION_LABELS]?.[lang]}`,
        clear: () => setUnivLocFilter('all'),
      });
    }
    if (univTypeFilter !== 'all') {
      chips.push({
        key: 'utype',
        label: `${t.filterUnivType}: ${UNIVERSITY_TYPE_LABELS[univTypeFilter as keyof typeof UNIVERSITY_TYPE_LABELS]?.[lang]}`,
        clear: () => setUnivTypeFilter('all'),
      });
    }
    if (univNameFilter !== 'all') {
      chips.push({
        key: 'uname',
        label: `${lang === 'ar' ? 'الجامعة' : 'University'}: ${univNameFilter}`,
        clear: () => setUnivNameFilter('all'),
      });
    }
    if (gradYearFilter !== 'all') {
      chips.push({
        key: 'gyear',
        label: `${t.graduationYear}: ${gradYearFilter}`,
        clear: () => setGradYearFilter('all'),
      });
    }
    if (docsVerifiedFilter !== 'all') {
      chips.push({
        key: 'docs',
        label: `${lang === 'ar' ? 'المستندات' : 'Documents'}: ${
          docsVerifiedFilter === 'verified' ? t.docsVerified : t.docsPending
        }`,
        clear: () => setDocsVerifiedFilter('all'),
      });
    }
    if (idTypeFilter !== 'all') {
      chips.push({
        key: 'idtype',
        label: `${lang === 'ar' ? 'الهوية' : 'ID'}: ${
          idTypeFilter === 'national_id'
            ? lang === 'ar'
              ? 'رقم قومي'
              : 'National ID'
            : lang === 'ar'
              ? 'جواز سفر'
              : 'Passport'
        }`,
        clear: () => setIdTypeFilter('all'),
      });
    }
    if (sourceFilter !== 'all') {
      chips.push({
        key: 'src',
        label: `${lang === 'ar' ? 'المصدر' : 'Source'}: ${
          sourceFilter === 'real'
            ? lang === 'ar'
              ? 'طلبات حقيقية'
              : 'Real Only'
            : lang === 'ar'
              ? 'بيانات تجريبية'
              : 'Demo Only'
        }`,
        clear: () => setSourceFilter('all'),
      });
    }
    if (minPctFilter.trim() !== '' || maxPctFilter.trim() !== '') {
      chips.push({
        key: 'pct',
        label: `${lang === 'ar' ? 'النسبة التراكمية' : 'Cumulative %'}: ${minPctFilter || '0'}% – ${maxPctFilter || '100'}%`,
        clear: () => {
          setMinPctFilter('');
          setMaxPctFilter('');
        },
      });
    }
    if (dateFromFilter || dateToFilter) {
      chips.push({
        key: 'dates',
        label: `${lang === 'ar' ? 'تاريخ التقديم' : 'Submitted'}: ${dateFromFilter || '...'} → ${dateToFilter || '...'}`,
        clear: () => {
          setDateFromFilter('');
          setDateToFilter('');
        },
      });
    }
    return chips;
  }, [
    govFilter,
    districtFilter,
    yearFilter,
    periodFilter,
    specialtyFilter,
    statusFilter,
    gradeFilter,
    systemFilter,
    trainingYearFilter,
    univLocFilter,
    univTypeFilter,
    univNameFilter,
    gradYearFilter,
    docsVerifiedFilter,
    idTypeFilter,
    sourceFilter,
    minPctFilter,
    maxPctFilter,
    dateFromFilter,
    dateToFilter,
    lang,
    t,
  ]);

  const resetAllFilters = () => {
    setYearFilter('all');
    setPeriodFilter('all');
    setSpecialtyFilter('all');
    setGovFilter('all');
    setDistrictFilter('all');
    setStatusFilter('all');
    setGradeFilter('all');
    setSystemFilter('all');
    setTrainingYearFilter('all');
    setUnivLocFilter('all');
    setUnivTypeFilter('all');
    setUnivNameFilter('all');
    setGradYearFilter('all');
    setDocsVerifiedFilter('all');
    setIdTypeFilter('all');
    setSourceFilter('all');
    setMinPctFilter('');
    setMaxPctFilter('');
    setDateFromFilter('');
    setDateToFilter('');
  };

  // ================= CORE KPI METRICS =================
  const metrics = useMemo(() => {
    const total = filteredApps.length;
    let accepted = 0;
    let underReview = 0;
    let incomplete = 0;
    let revisionRequired = 0;
    let rejected = 0;
    let verifiedDocs = 0;
    let pctSum = 0;
    let pctCount = 0;

    for (const a of filteredApps) {
      if (a.status === 'accepted') accepted += 1;
      else if (a.status === 'under_review') underReview += 1;
      else if (a.status === 'incomplete_documents') incomplete += 1;
      else if (a.status === 'applicant_revision_required') revisionRequired += 1;
      else if (a.status === 'rejected') rejected += 1;

      if (a.allDocumentsVerified) verifiedDocs += 1;
      const pct = parsePctNumber(a.cumulativePercentage);
      if (pct !== null) {
        pctSum += pct;
        pctCount += 1;
      }
    }

    return {
      total,
      accepted,
      underReview,
      incomplete,
      revisionRequired,
      rejected,
      acceptanceRate: total > 0 ? Math.round((accepted / total) * 100) : 0,
      verifiedRate: total > 0 ? Math.round((verifiedDocs / total) * 100) : 0,
      avgPct: pctCount > 0 ? (pctSum / pctCount).toFixed(1) : '0.0',
    };
  }, [filteredApps]);

  // ================= GOVERNORATES & RESIDENCE ANALYTICS =================
  const residenceAnalytics = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        name: string;
        total: number;
        accepted: number;
        underReview: number;
        incomplete: number;
        rejected: number;
        pctSum: number;
        pctCount: number;
      }
    >();

    const districtMap = new Map<string, { name: string; total: number; accepted: number }>();

    let dakahliaCount = 0;
    let otherGovCount = 0;

    for (const { app, gov, districtLabel, pctNum } of filteredEnriched) {
      const existing = map.get(gov.code) || {
        code: gov.code,
        name: lang === 'ar' ? gov.nameAr : gov.nameEn,
        total: 0,
        accepted: 0,
        underReview: 0,
        incomplete: 0,
        rejected: 0,
        pctSum: 0,
        pctCount: 0,
      };
      existing.total += 1;
      if (app.status === 'accepted') existing.accepted += 1;
      else if (app.status === 'under_review') existing.underReview += 1;
      else if (app.status === 'incomplete_documents') existing.incomplete += 1;
      else if (app.status === 'rejected') existing.rejected += 1;
      if (pctNum !== null) {
        existing.pctSum += pctNum;
        existing.pctCount += 1;
      }
      map.set(gov.code, existing);

      if (gov.code === 'EG-DK') dakahliaCount += 1;
      else if (gov.code !== 'UNSPECIFIED') otherGovCount += 1;

      if (govFilter !== 'all' && gov.code === govFilter) {
        const dKey =
          districtLabel || (lang === 'ar' ? 'غير محدد' : 'Unspecified');
        const dRow = districtMap.get(dKey) || { name: dKey, total: 0, accepted: 0 };
        dRow.total += 1;
        if (app.status === 'accepted') dRow.accepted += 1;
        districtMap.set(dKey, dRow);
      }
    }

    const rows = Array.from(map.values())
      .map((r) => ({
        ...r,
        sharePct:
          filteredEnriched.length > 0
            ? Math.round((r.total / filteredEnriched.length) * 1000) / 10
            : 0,
        acceptanceRate: r.total > 0 ? Math.round((r.accepted / r.total) * 100) : 0,
        avgPct: r.pctCount > 0 ? (r.pctSum / r.pctCount).toFixed(1) : '—',
      }))
      .sort((a, b) => b.total - a.total || b.accepted - a.accepted);

    const activeGovCount = rows.filter((r) => r.code !== 'UNSPECIFIED').length;
    const topGov = rows.find((r) => r.code !== 'UNSPECIFIED') || rows[0] || null;
    const districtRows = Array.from(districtMap.values()).sort(
      (a, b) => b.total - a.total,
    );

    return {
      rows,
      activeGovCount,
      topGov,
      dakahliaCount,
      otherGovCount,
      dakahliaPct:
        filteredEnriched.length > 0
          ? Math.round((dakahliaCount / filteredEnriched.length) * 100)
          : 0,
      districtRows,
    };
  }, [filteredEnriched, govFilter, lang]);

  const statusChartData = useMemo(
    () => [
      {
        key: 'accepted',
        name: STATUS_LABELS.accepted[lang],
        value: metrics.accepted,
      },
      {
        key: 'under_review',
        name: STATUS_LABELS.under_review[lang],
        value: metrics.underReview,
      },
      {
        key: 'incomplete_documents',
        name: STATUS_LABELS.incomplete_documents[lang],
        value: metrics.incomplete,
      },
      {
        key: 'applicant_revision_required',
        name: STATUS_LABELS.applicant_revision_required[lang],
        value: metrics.revisionRequired,
      },
      {
        key: 'rejected',
        name: STATUS_LABELS.rejected[lang],
        value: metrics.rejected,
      },
    ],
    [metrics, lang],
  );

  // Demand vs Accepted vs Capacity by Specialty (respecting active filters!)
  const specialtyStats = useMemo(() => {
    const appliedMap: Record<string, number> = {};
    const acceptedMap: Record<string, number> = {};
    const capMap: Record<string, number> = {};

    if (capConfig) {
      for (const [slotKey, maxVal] of Object.entries(capConfig.slots)) {
        const [specId, periodId] = slotKey.split('__');
        if (periodFilter !== 'all' && periodId !== periodFilter) continue;
        if (specialtyFilter !== 'all' && specId !== specialtyFilter) continue;
        capMap[specId] = (capMap[specId] || 0) + (maxVal || 0);
      }
    }

    for (const app of filteredApps) {
      for (const r of app.requestedSpecialties) {
        if (yearFilter !== 'all' && r.year !== Number(yearFilter)) continue;
        if (periodFilter !== 'all' && r.periodId !== periodFilter) continue;
        if (specialtyFilter !== 'all' && r.specialtyId !== specialtyFilter) continue;
        appliedMap[r.specialtyId] = (appliedMap[r.specialtyId] || 0) + 1;
        if (app.status === 'accepted') {
          acceptedMap[r.specialtyId] = (acceptedMap[r.specialtyId] || 0) + 1;
        }
      }
    }

    return SPECIALTIES.map((sp) => ({
      id: sp.id,
      name: lang === 'ar' ? sp.nameAr : sp.nameEn,
      applied: appliedMap[sp.id] || 0,
      accepted: acceptedMap[sp.id] || 0,
      capacity: capMap[sp.id] || 0,
    }))
      .filter((row) => row.applied > 0 || row.capacity > 0)
      .sort((a, b) => b.applied - a.applied || b.capacity - a.capacity);
  }, [filteredApps, capConfig, lang, yearFilter, periodFilter, specialtyFilter]);

  const gradeChartData = useMemo(() => {
    const counts = { excellent: 0, very_good: 0, good: 0, pass: 0 };
    for (const a of filteredApps) {
      counts[a.grade] = (counts[a.grade] || 0) + 1;
    }
    return [
      { key: 'excellent', name: GRADE_LABELS.excellent[lang], value: counts.excellent },
      { key: 'very_good', name: GRADE_LABELS.very_good[lang], value: counts.very_good },
      { key: 'good', name: GRADE_LABELS.good[lang], value: counts.good },
      { key: 'pass', name: GRADE_LABELS.pass[lang], value: counts.pass },
    ];
  }, [filteredApps, lang]);

  const systemAndUnivData = useMemo(() => {
    let sys61 = 0;
    let sys52Y1 = 0;
    let sys52Y2 = 0;
    let inside = 0;
    let outside = 0;
    let pub = 0;
    let priv = 0;
    let nat = 0;
    const univMap = new Map<string, number>();
    const gradMap = new Map<string, number>();

    for (const a of filteredApps) {
      if (a.internshipSystem === '6+1') sys61 += 1;
      else if (a.trainingYear === 'year1') sys52Y1 += 1;
      else sys52Y2 += 1;

      if (a.universityLocation === 'inside_egypt') inside += 1;
      else outside += 1;

      if (a.universityType === 'public') pub += 1;
      else if (a.universityType === 'private') priv += 1;
      else nat += 1;

      if (a.universityName?.trim()) {
        const u = a.universityName.trim();
        univMap.set(u, (univMap.get(u) || 0) + 1);
      }
      if (a.graduationYear?.trim()) {
        const gy = a.graduationYear.trim();
        gradMap.set(gy, (gradMap.get(gy) || 0) + 1);
      }
    }

    const topUniversities = Array.from(univMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    const graduationYears = Array.from(gradMap.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(0, 8);

    return {
      systems: [
        { name: lang === 'ar' ? 'نظام 6+1' : '6+1 System', value: sys61 },
        { name: lang === 'ar' ? '5+2 (سنة 1)' : '5+2 (Year 1)', value: sys52Y1 },
        { name: lang === 'ar' ? '5+2 (سنة 2)' : '5+2 (Year 2)', value: sys52Y2 },
      ],
      locations: [
        { name: UNIVERSITY_LOCATION_LABELS.inside_egypt[lang], value: inside },
        { name: UNIVERSITY_LOCATION_LABELS.outside_egypt[lang], value: outside },
      ],
      univTypes: [
        { name: UNIVERSITY_TYPE_LABELS.public[lang], value: pub },
        { name: UNIVERSITY_TYPE_LABELS.private[lang], value: priv },
        { name: UNIVERSITY_TYPE_LABELS.national[lang], value: nat },
      ],
      topUniversities,
      graduationYears,
    };
  }, [filteredApps, lang]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t.kpisTitle}</h1>
          <p className="text-xs text-slate-500 mt-1 font-mono-tabular">
            {lang === 'ar'
              ? `عرض إحصائيات ${filteredApps.length} من أصل ${applications.length} متقدم`
              : `Showing analytics for ${filteredApps.length} of ${applications.length} applicants`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg border transition-colors ${
              showAdvancedFilters
                ? 'bg-teal-800 text-white border-teal-800'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              {lang === 'ar' ? 'فلاتر التصفية الشاملة' : 'All Analytics Filters'}
            </span>
            {activeFilterChips.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono-tabular rounded bg-white/20 text-current">
                {activeFilterChips.length}
              </span>
            )}
          </button>

          {activeFilterChips.length > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إعادة تعيين الكل' : 'Reset All'}</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1">
            <span className="text-slate-500 font-semibold">
              {lang === 'ar' ? 'سنة السعة:' : 'Capacity Year:'}
            </span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="font-mono-tabular font-bold bg-transparent text-slate-900 focus:outline-none"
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

      {/* ================= COMPREHENSIVE MULTI-DIMENSIONAL FILTER PANEL ================= */}
      {showAdvancedFilters && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Filter className="w-4 h-4 text-teal-700" />
              <span>
                {lang === 'ar'
                  ? 'تصفية الإحصائيات والمؤشرات بجميع الأبعاد المتاحة'
                  : 'Filter Analytics & KPIs Across All Available Dimensions'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              {lang === 'ar'
                ? 'تتحدث كافة الأرقام والرسوم البيانية وتوزيع المحافظات فورياً'
                : 'All KPI cards, charts & governorate stats update instantly'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {/* 1. المحافظة */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'المحافظة (محل الإقامة)' : 'Governorate (Residence)'}
              </label>
              <select
                value={govFilter}
                onChange={(e) => setGovFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">
                  {lang === 'ar' ? 'جميع المحافظات (27)' : 'All Governorates (27)'}
                </option>
                {filterOptions.governorates.map((g) => (
                  <option key={g.code} value={g.code}>
                    {lang === 'ar' ? g.nameAr : g.nameEn} ({g.count})
                  </option>
                ))}
              </select>
            </div>

            {/* 2. المدينة / المركز / القسم (عند اختيار محافظة) */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'المدينة / المركز / القسم' : 'City / Center / Qism'}
              </label>
              <select
                value={districtFilter}
                disabled={govFilter === 'all' || filterOptions.districts.length === 0}
                onChange={(e) => setDistrictFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-400 focus:border-teal-700 focus:outline-none"
              >
                <option value="all">
                  {govFilter === 'all'
                    ? lang === 'ar'
                      ? 'اختر المحافظة أولاً'
                      : 'Select governorate first'
                    : t.allOption}
                </option>
                {filterOptions.districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. حالة الطلب */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.filterStatus}
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="accepted">{STATUS_LABELS.accepted[lang]}</option>
                <option value="under_review">{STATUS_LABELS.under_review[lang]}</option>
                <option value="incomplete_documents">
                  {STATUS_LABELS.incomplete_documents[lang]}
                </option>
                <option value="applicant_revision_required">
                  {STATUS_LABELS.applicant_revision_required[lang]}
                </option>
                <option value="rejected">{STATUS_LABELS.rejected[lang]}</option>
              </select>
            </div>

            {/* 4. التخصص المطلوب */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.filterSpecialty}
              </label>
              <select
                value={specialtyFilter}
                onChange={(e) => setSpecialtyFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                {SPECIALTIES.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {lang === 'ar' ? sp.nameAr : sp.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. سنة التدريب المطلوبة */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'سنة التدريب المطلوبة' : 'Requested Training Year'}
              </label>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                {AVAILABLE_TRAINING_YEARS.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            {/* 6. الفترة التدريبية */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'الفترة التدريبية' : 'Training Period'}
              </label>
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                {ALL_PERIODS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {lang === 'ar' ? p.labelAr : p.labelEn} ({p.durationMonths}{' '}
                    {lang === 'ar' ? 'أشهر' : 'm'})
                  </option>
                ))}
              </select>
            </div>

            {/* 7. التقدير العام */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.filterGrade}
              </label>
              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="excellent">{GRADE_LABELS.excellent[lang]}</option>
                <option value="very_good">{GRADE_LABELS.very_good[lang]}</option>
                <option value="good">{GRADE_LABELS.good[lang]}</option>
                <option value="pass">{GRADE_LABELS.pass[lang]}</option>
              </select>
            </div>

            {/* 8. نظام الامتياز */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.internshipSystem}
              </label>
              <select
                value={systemFilter}
                onChange={(e) => setSystemFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="6+1">6+1</option>
                <option value="5+2">5+2</option>
              </select>
            </div>

            {/* 9. سنة الامتياز (الأولى / الثانية) */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'السنة التدريبية (5+2)' : 'Internship Year (5+2)'}
              </label>
              <select
                value={trainingYearFilter}
                onChange={(e) => setTrainingYearFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="year1">
                  {lang === 'ar' ? 'السنة الأولى' : 'Year 1'}
                </option>
                <option value="year2">
                  {lang === 'ar' ? 'السنة الثانية' : 'Year 2'}
                </option>
                <option value="none">
                  {lang === 'ar' ? 'نظام عام (6+1)' : 'General (6+1)'}
                </option>
              </select>
            </div>

            {/* 10. موقع الجامعة */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.universityLocation}
              </label>
              <select
                value={univLocFilter}
                onChange={(e) => setUnivLocFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="inside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.inside_egypt[lang]}
                </option>
                <option value="outside_egypt">
                  {UNIVERSITY_LOCATION_LABELS.outside_egypt[lang]}
                </option>
              </select>
            </div>

            {/* 11. نوع الجامعة */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.universityType}
              </label>
              <select
                value={univTypeFilter}
                onChange={(e) => setUnivTypeFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="public">{UNIVERSITY_TYPE_LABELS.public[lang]}</option>
                <option value="private">{UNIVERSITY_TYPE_LABELS.private[lang]}</option>
                <option value="national">{UNIVERSITY_TYPE_LABELS.national[lang]}</option>
              </select>
            </div>

            {/* 12. اسم الجامعة */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.universityName}
              </label>
              <select
                value={univNameFilter}
                onChange={(e) => setUnivNameFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">
                  {t.allOption} ({filterOptions.universities.length})
                </option>
                {filterOptions.universities.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            {/* 13. سنة التخرج */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {t.graduationYear}
              </label>
              <select
                value={gradYearFilter}
                onChange={(e) => setGradYearFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                {filterOptions.graduationYears.map((gy) => (
                  <option key={gy} value={gy}>
                    {gy}
                  </option>
                ))}
              </select>
            </div>

            {/* 14. مراجعة المستندات */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'حالة مراجعة المستندات' : 'Document Verification'}
              </label>
              <select
                value={docsVerifiedFilter}
                onChange={(e) => setDocsVerifiedFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="verified">{t.docsVerified}</option>
                <option value="pending">{t.docsPending}</option>
              </select>
            </div>

            {/* 15. نوع الهوية */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'نوع الهوية' : 'ID Type'}
              </label>
              <select
                value={idTypeFilter}
                onChange={(e) => setIdTypeFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="national_id">
                  {lang === 'ar' ? 'بطاقة الرقم القومي' : 'National ID'}
                </option>
                <option value="passport">
                  {lang === 'ar' ? 'جواز سفر' : 'Passport'}
                </option>
              </select>
            </div>

            {/* 16. مصدر البيانات (حقيقي / تجريبي) */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {lang === 'ar' ? 'مصدر السجل' : 'Record Source'}
              </label>
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="all">{t.allOption}</option>
                <option value="real">
                  {lang === 'ar' ? 'الطلبات الحقيقية فقط' : 'Real Applications Only'}
                </option>
                <option value="demo">
                  {lang === 'ar' ? 'البيانات التجريبية فقط' : 'Demo Records Only'}
                </option>
              </select>
            </div>

            {/* 17. النسبة المئوية التراكمية (من - إلى) */}
            <div className="sm:col-span-2 grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'النسبة التراكمية من (%)' : 'Min Cumulative %'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={minPctFilter}
                  onChange={(e) => setMinPctFilter(e.target.value)}
                  placeholder="0"
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'النسبة التراكمية إلى (%)' : 'Max Cumulative %'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={maxPctFilter}
                  onChange={(e) => setMaxPctFilter(e.target.value)}
                  placeholder="100"
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            {/* 18. تاريخ التقديم (من - إلى) */}
            <div className="sm:col-span-2 grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'تاريخ التقديم من' : 'Submitted From'}
                </label>
                <input
                  type="date"
                  value={dateFromFilter}
                  onChange={(e) => setDateFromFilter(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'تاريخ التقديم إلى' : 'Submitted To'}
                </label>
                <input
                  type="date"
                  value={dateToFilter}
                  onChange={(e) => setDateToFilter(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono-tabular focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Active Filter Tags */}
          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
              <span className="text-[11px] font-semibold text-slate-500 me-1">
                {lang === 'ar' ? 'الفلاتر المفعلة:' : 'Active filters:'}
              </span>
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.clear}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-teal-50 text-teal-900 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3 text-teal-700" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KPI Strip — 8 Interactive Tabular Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard
          label={t.kpiTotal}
          value={String(metrics.total)}
          accent="text-slate-900"
          active={statusFilter === 'all'}
          onClick={() => setStatusFilter('all')}
        />
        <KpiCard
          label={t.kpiAccepted}
          value={String(metrics.accepted)}
          accent="text-emerald-700"
          active={statusFilter === 'accepted'}
          onClick={() =>
            setStatusFilter((prev) => (prev === 'accepted' ? 'all' : 'accepted'))
          }
        />
        <KpiCard
          label={t.kpiUnderReview}
          value={String(metrics.underReview)}
          accent="text-teal-800"
          active={statusFilter === 'under_review'}
          onClick={() =>
            setStatusFilter((prev) =>
              prev === 'under_review' ? 'all' : 'under_review',
            )
          }
        />
        <KpiCard
          label={t.kpiIncomplete}
          value={String(metrics.incomplete)}
          accent="text-amber-700"
          active={statusFilter === 'incomplete_documents'}
          onClick={() =>
            setStatusFilter((prev) =>
              prev === 'incomplete_documents' ? 'all' : 'incomplete_documents',
            )
          }
        />
        <KpiCard
          label={t.kpiRejected}
          value={String(metrics.rejected)}
          accent="text-red-700"
          active={statusFilter === 'rejected'}
          onClick={() =>
            setStatusFilter((prev) => (prev === 'rejected' ? 'all' : 'rejected'))
          }
        />
        <KpiCard
          label={t.kpiAcceptanceRate}
          value={`${metrics.acceptanceRate}%`}
          accent="text-emerald-700"
        />
        <KpiCard
          label={t.kpiVerifiedRate}
          value={`${metrics.verifiedRate}%`}
          accent="text-teal-800"
          active={docsVerifiedFilter === 'verified'}
          onClick={() =>
            setDocsVerifiedFilter((prev) =>
              prev === 'verified' ? 'all' : 'verified',
            )
          }
        />
        <KpiCard
          label={t.kpiAvgPct}
          value={`${metrics.avgPct}%`}
          accent="text-slate-900"
        />
      </div>

      {/* ================= RESIDENCE / GOVERNORATES ANALYTICS SECTION ================= */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-teal-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {lang === 'ar'
                  ? 'إحصائيات ومؤشرات محل الإقامة (توزيع المحافظات)'
                  : 'Residence & Governorates Distribution Analytics'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {lang === 'ar'
                  ? 'اضغط على أي محافظة للتصفية المباشرة وعرض توزيع المراكز والمدن داخلها'
                  : 'Click any governorate row to filter and inspect city/center distribution inside it'}
              </p>
            </div>
          </div>

          {govFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setGovFilter('all')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
            >
              <X className="w-3.5 h-3.5" />
              <span>
                {lang === 'ar' ? 'إلغاء تصفية المحافظة' : 'Clear Governorate Filter'}
              </span>
            </button>
          )}
        </div>

        {/* 4 Geographic Summary Mini-KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg">
            <div className="text-[11px] text-slate-500">
              {lang === 'ar' ? 'المحافظات الممثلة' : 'Represented Governorates'}
            </div>
            <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-1">
              {residenceAnalytics.activeGovCount}{' '}
              <span className="text-xs font-normal text-slate-400">/ 27</span>
            </div>
          </div>

          <div className="p-3.5 bg-teal-50/60 border border-teal-200/80 rounded-lg">
            <div className="text-[11px] text-teal-800 font-semibold">
              {lang === 'ar' ? 'أعلى محافظة تقديماً' : 'Top Governorate'}
            </div>
            <div className="text-base font-bold text-slate-900 mt-1 truncate">
              {residenceAnalytics.topGov ? residenceAnalytics.topGov.name : '—'}
            </div>
            {residenceAnalytics.topGov && (
              <div className="text-[11px] font-mono-tabular text-teal-800">
                {residenceAnalytics.topGov.total}{' '}
                {lang === 'ar' ? 'متقدم' : 'applicants'} (
                {residenceAnalytics.topGov.sharePct}%)
              </div>
            )}
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg">
            <div className="text-[11px] text-slate-500">
              {lang === 'ar' ? 'من محافظة الدقهلية' : 'From Dakahlia'}
            </div>
            <div className="text-xl font-bold font-mono-tabular text-teal-800 mt-1">
              {residenceAnalytics.dakahliaCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                ({residenceAnalytics.dakahliaPct}%)
              </span>
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg">
            <div className="text-[11px] text-slate-500">
              {lang === 'ar' ? 'من باقي المحافظات' : 'From Other Governorates'}
            </div>
            <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-1">
              {residenceAnalytics.otherGovCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                (
                {metrics.total > 0
                  ? Math.round((residenceAnalytics.otherGovCount / metrics.total) * 100)
                  : 0}
                %)
              </span>
            </div>
          </div>
        </div>

        {/* Governorates Bar Chart */}
        {residenceAnalytics.rows.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            {lang === 'ar'
              ? 'لا توجد بيانات متطابقة مع الفلاتر الحالية لعرض توزيع المحافظات.'
              : 'No matching applications for the current filters.'}
          </p>
        ) : (
          <>
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={residenceAnalytics.rows.slice(0, 15)}
                  margin={{ top: 10, right: 20, left: 0, bottom: 45 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11 }}
                    angle={-25}
                    textAnchor="end"
                    interval={0}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="total"
                    name={lang === 'ar' ? 'إجمالي المتقدمين' : 'Total Applicants'}
                    fill="#0f766e"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="accepted"
                    name={t.acceptedLabel}
                    fill="#15803d"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* City / Center Drill-Down when a Governorate is Selected */}
            {govFilter !== 'all' && residenceAnalytics.districtRows.length > 0 && (
              <div className="p-4 bg-teal-50/40 border border-teal-200/80 rounded-xl space-y-3">
                <h3 className="text-xs font-bold text-teal-900">
                  {lang === 'ar'
                    ? `توزيع المدن والمراكز والأقسام داخل محافظة ${GOV_BY_CODE[govFilter]?.nameAr || ''}`
                    : `City / Center / Qism Breakdown inside ${GOV_BY_CODE[govFilter]?.nameEn || ''}`}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {residenceAnalytics.districtRows.map((d) => {
                    const pct =
                      metrics.total > 0 ? Math.round((d.total / metrics.total) * 100) : 0;
                    return (
                      <button
                        key={d.name}
                        type="button"
                        onClick={() =>
                          setDistrictFilter((prev) =>
                            prev === d.name ? 'all' : d.name,
                          )
                        }
                        className={`text-start p-2.5 rounded-lg border text-xs transition-colors ${
                          districtFilter === d.name
                            ? 'bg-teal-800 text-white border-teal-800'
                            : 'bg-white border-slate-200 hover:border-teal-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{d.name}</span>
                          <span className="font-mono-tabular font-bold shrink-0">
                            {d.total} ({pct}%)
                          </span>
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 font-mono-tabular ${
                            districtFilter === d.name
                              ? 'text-teal-100'
                              : 'text-emerald-700'
                          }`}
                        >
                          {lang === 'ar' ? 'مقبول:' : 'Accepted:'} {d.accepted}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Detailed Governorates Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-start px-4 py-2.5 font-bold">
                      {lang === 'ar' ? 'المحافظة' : 'Governorate'}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {lang === 'ar' ? 'المتقدمون' : 'Applicants'}
                    </th>
                    <th className="text-start px-4 py-2.5 font-bold min-w-[140px]">
                      {lang === 'ar' ? 'النسبة من الإجمالي' : 'Share %'}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {STATUS_LABELS.accepted[lang]}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {STATUS_LABELS.under_review[lang]}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {STATUS_LABELS.incomplete_documents[lang]}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {STATUS_LABELS.rejected[lang]}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {lang === 'ar' ? 'نسبة القبول' : 'Accept Rate'}
                    </th>
                    <th className="text-end px-4 py-2.5 font-bold">
                      {lang === 'ar' ? 'متوسط %' : 'Avg %'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {residenceAnalytics.rows.map((row) => {
                    const isSelected = govFilter === row.code;
                    return (
                      <tr
                        key={row.code}
                        onClick={() =>
                          setGovFilter((prev) =>
                            prev === row.code ? 'all' : row.code,
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-teal-50/80'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-bold text-slate-900">
                          {row.name}
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular font-bold text-slate-900">
                          {row.total}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-700 rounded-full"
                                style={{ width: `${Math.min(100, row.sharePct)}%` }}
                              />
                            </div>
                            <span className="font-mono-tabular text-slate-600 w-10 text-end">
                              {row.sharePct}%
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular font-semibold text-emerald-700">
                          {row.accepted}
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular text-teal-800">
                          {row.underReview}
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular text-amber-700">
                          {row.incomplete}
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular text-red-700">
                          {row.rejected}
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular font-semibold text-slate-800">
                          {row.acceptanceRate}%
                        </td>
                        <td className="px-4 py-2.5 text-end font-mono-tabular text-slate-700">
                          {row.avgPct === '—' ? '—' : `${row.avgPct}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Row 1: Status Distribution + Academic Grades */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">{t.chartStatusTitle}</h2>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusChartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={88}
                  paddingAngle={2}
                >
                  {statusChartData.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={STATUS_COLORS[entry.key] || '#64748b'}
                    />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">{t.chartGradeTitle}</h2>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={gradeChartData}
                margin={{ top: 10, right: 20, left: 0, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {gradeChartData.map((_, idx) => (
                    <Cell key={idx} fill={GRADE_COLORS[idx % GRADE_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Demand vs Accepted vs Capacity by Specialty */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            {t.chartSpecialtyTitle} ({selectedYear})
          </h2>
          <span className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'مقارنة إجمالي الطلبات والمقبولين بالسعة التدريبية المحددة'
              : 'Comparison of total applications, accepted interns, and configured capacity'}
          </span>
        </div>

        {specialtyStats.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            {lang === 'ar'
              ? 'لا توجد بيانات تخصصات مسجلة وفق الفلاتر المحددة.'
              : 'No specialty demand or capacity data matches the active filters.'}
          </p>
        ) : (
          <div className="h-80 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={specialtyStats.slice(0, 12)}
                margin={{ top: 10, right: 20, left: 0, bottom: 40 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11 }}
                  angle={-20}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar
                  dataKey="applied"
                  name={t.appliedLabel}
                  fill="#0284c7"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="accepted"
                  name={t.acceptedLabel}
                  fill="#15803d"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="capacity"
                  name={t.capacityLabel}
                  fill="#cbd5e1"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Row 3: System, University Location & University Type */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <BreakdownCard
          title={t.internshipSystem}
          items={systemAndUnivData.systems}
          total={metrics.total}
        />
        <BreakdownCard
          title={t.universityLocation}
          items={systemAndUnivData.locations}
          total={metrics.total}
        />
        <BreakdownCard
          title={t.universityType}
          items={systemAndUnivData.univTypes}
          total={metrics.total}
        />
      </div>

      {/* Row 3B: Top Universities & Graduation Years Breakdown */}
      {(systemAndUnivData.topUniversities.length > 0 ||
        systemAndUnivData.graduationYears.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <BreakdownCard
            title={
              lang === 'ar'
                ? 'توزيع المتقدمين حسب الجامعة (الأكثر تقديماً)'
                : 'Top Universities Breakdown'
            }
            items={systemAndUnivData.topUniversities}
            total={metrics.total}
            onSelectItem={(name) =>
              setUnivNameFilter((prev) => (prev === name ? 'all' : name))
            }
            selectedItem={univNameFilter}
          />
          <BreakdownCard
            title={
              lang === 'ar'
                ? 'توزيع المتقدمين حسب سنة التخرج'
                : 'Applicants by Graduation Year'
            }
            items={systemAndUnivData.graduationYears}
            total={metrics.total}
            onSelectItem={(name) =>
              setGradYearFilter((prev) => (prev === name ? 'all' : name))
            }
            selectedItem={gradYearFilter}
          />
        </div>
      )}

      {/* Row 4: Specialty Capacity Utilization Table */}
      {specialtyStats.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              {lang === 'ar'
                ? `تفصيل إشغال السعة التدريبية حسب التخصص (${selectedYear})`
                : `Specialty Capacity Utilization Breakdown (${selectedYear})`}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-start px-5 py-3 font-bold">{t.specialty}</th>
                  <th className="text-end px-5 py-3 font-bold">{t.appliedLabel}</th>
                  <th className="text-end px-5 py-3 font-bold">{t.acceptedLabel}</th>
                  <th className="text-end px-5 py-3 font-bold">{t.capacityLabel}</th>
                  <th className="text-end px-5 py-3 font-bold">
                    {lang === 'ar' ? 'نسبة الإشغال' : 'Utilization'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {specialtyStats.map((row) => {
                  const util =
                    row.capacity > 0
                      ? Math.min(100, Math.round((row.accepted / row.capacity) * 100))
                      : 0;
                  const sp = SPECIALTY_BY_ID[row.id];
                  return (
                    <tr
                      key={row.id}
                      onClick={() =>
                        setSpecialtyFilter((prev) =>
                          prev === row.id ? 'all' : row.id,
                        )
                      }
                      className={`cursor-pointer transition-colors ${
                        specialtyFilter === row.id
                          ? 'bg-teal-50/70'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="px-5 py-2.5 font-semibold text-slate-900">
                        {row.name}{' '}
                        <span className="text-slate-400 font-normal font-mono-tabular">
                          ({sp?.durationMonths}m)
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-end font-mono-tabular text-slate-700">
                        {row.applied}
                      </td>
                      <td className="px-5 py-2.5 text-end font-mono-tabular font-semibold text-emerald-700">
                        {row.accepted}
                      </td>
                      <td className="px-5 py-2.5 text-end font-mono-tabular text-slate-700">
                        {row.capacity > 0 ? row.capacity : '—'}
                      </td>
                      <td className="px-5 py-2.5 text-end font-mono-tabular">
                        {row.capacity > 0 ? (
                          <div className="inline-flex items-center gap-2">
                            <div className="w-20 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  util >= 90
                                    ? 'bg-red-600'
                                    : util >= 70
                                      ? 'bg-amber-600'
                                      : 'bg-teal-700'
                                }`}
                                style={{ width: `${util}%` }}
                              />
                            </div>
                            <span className="w-9 text-end font-semibold text-slate-800">
                              {util}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string;
  accent: string;
  active?: boolean;
  onClick?: () => void;
}> = ({ label, value, accent, active, onClick }) => {
  const interactive = Boolean(onClick);
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (interactive && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick?.();
        }
      }}
      className={`bg-white border rounded-xl p-5 space-y-1.5 transition-colors ${
        active
          ? 'border-teal-600 ring-1 ring-teal-600/30 bg-teal-50/20'
          : 'border-slate-200'
      } ${interactive ? 'cursor-pointer hover:border-teal-400' : ''}`}
    >
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl font-bold font-mono-tabular ${accent}`}>{value}</div>
    </div>
  );
};

const BreakdownCard: React.FC<{
  title: string;
  items: Array<{ name: string; value: number }>;
  total: number;
  selectedItem?: string;
  onSelectItem?: (name: string) => void;
}> = ({ title, items, total, selectedItem, onSelectItem }) => (
  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
    <h3 className="text-sm font-bold text-slate-900">{title}</h3>
    <div className="space-y-3">
      {items.map((item) => {
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        const isSelected = selectedItem === item.name;
        return (
          <div
            key={item.name}
            onClick={onSelectItem ? () => onSelectItem(item.name) : undefined}
            className={`space-y-1 rounded-md p-1 -m-1 transition-colors ${
              onSelectItem ? 'cursor-pointer hover:bg-slate-50' : ''
            } ${isSelected ? 'bg-teal-50/70' : ''}`}
          >
            <div className="flex items-center justify-between text-xs gap-2">
              <span
                className={`font-medium truncate ${
                  isSelected ? 'text-teal-900 font-bold' : 'text-slate-700'
                }`}
              >
                {item.name}
              </span>
              <span className="font-mono-tabular text-slate-900 font-semibold shrink-0">
                {item.value} ({pct}%)
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-700 rounded-full"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  </div>
);
