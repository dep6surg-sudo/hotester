import type { Language } from '../types/portal';

export interface EgyptArea {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface EgyptDistrict {
  id: string;
  nameAr: string;
  nameEn: string;
  areas: EgyptArea[];
}

export interface EgyptGovernorate {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  districts: EgyptDistrict[];
}

export interface EgyptAddressSelection {
  governorateCode: string;
  districtId: string;
  areaId: string;
  streetDetails: string;
}

export interface EgyptSearchResult {
  key: string;
  level: 'governorate' | 'district' | 'area';
  governorate: EgyptGovernorate;
  district?: EgyptDistrict;
  area?: EgyptArea;
  labelAr: string;
  labelEn: string;
  breadcrumbAr: string;
  breadcrumbEn: string;
}

interface RawCompactPayload {
  attribution?: string;
  g: Array<{
    id: number;
    c: string;
    a: string;
    e: string;
    d: Array<{
      i: string;
      a: string;
      e: string;
      v: Array<[string, string, string]>;
    }>;
  }>;
}

interface IndexedLocationEntry {
  result: EgyptSearchResult;
  normNameAr: string;
  normNameEn: string;
  normFullAr: string;
  normFullEn: string;
}

/**
 * Arabic & English smart normalization for Egyptian place search:
 * - أ = إ = آ = ٱ = ا
 * - ي = ى
 * - ذ = ز
 * - ه = ة at the end of a word
 * - Strips Arabic diacritics (tashkeel) and tatweel
 */
export function normalizeArabicSearch(input: string): string {
  if (!input) return '';
  return input
    .trim()
    .toLowerCase()
    // Remove Arabic diacritics (harakat) and tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Unify Alef variants: أ = إ = آ = ٱ = ا
    .replace(/[أإآٱ]/g, 'ا')
    // Unify Yeh / Alef Maksura: ي = ى
    .replace(/ى/g, 'ي')
    // Unify Thal / Zain: ذ = ز
    .replace(/ذ/g, 'ز')
    // Unify Teh Marbuta and Heh at the end of a word: ه = ة (word-final)
    .replace(/[ةه](?=$|[\s\-–—/،,.()])/g, 'ه')
    // Normalize punctuation and collapse whitespace
    .replace(/[ـ\-–—/،,.()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface EgyptLocationsDataset {
  governorates: EgyptGovernorate[];
  byGovCode: Record<string, EgyptGovernorate>;
  searchIndex: IndexedLocationEntry[];
  totalDistricts: number;
  totalAreas: number;
}

let cachedPromise: Promise<EgyptLocationsDataset> | null = null;

function buildDataset(payload: RawCompactPayload): EgyptLocationsDataset {
  const governorates: EgyptGovernorate[] = [];
  const byGovCode: Record<string, EgyptGovernorate> = {};
  const searchIndex: IndexedLocationEntry[] = [];
  let totalDistricts = 0;
  let totalAreas = 0;

  for (const rawGov of payload.g) {
    const districts: EgyptDistrict[] = [];
    const gov: EgyptGovernorate = {
      id: rawGov.id,
      code: rawGov.c,
      nameAr: rawGov.a,
      nameEn: rawGov.e,
      districts,
    };

    const normGovAr = normalizeArabicSearch(gov.nameAr);
    const normGovEn = normalizeArabicSearch(gov.nameEn);

    searchIndex.push({
      result: {
        key: `gov:${gov.code}`,
        level: 'governorate',
        governorate: gov,
        labelAr: gov.nameAr,
        labelEn: gov.nameEn,
        breadcrumbAr: `محافظة ${gov.nameAr}`,
        breadcrumbEn: `${gov.nameEn} Governorate`,
      },
      normNameAr: normGovAr,
      normNameEn: normGovEn,
      normFullAr: normGovAr,
      normFullEn: normGovEn,
    });

    for (const rawDist of rawGov.d || []) {
      totalDistricts += 1;
      const areas: EgyptArea[] = [];
      const dist: EgyptDistrict = {
        id: rawDist.i,
        nameAr: rawDist.a,
        nameEn: rawDist.e,
        areas,
      };
      districts.push(dist);

      const normDistAr = normalizeArabicSearch(dist.nameAr);
      const normDistEn = normalizeArabicSearch(dist.nameEn);

      searchIndex.push({
        result: {
          key: `dist:${dist.id}`,
          level: 'district',
          governorate: gov,
          district: dist,
          labelAr: dist.nameAr,
          labelEn: dist.nameEn,
          breadcrumbAr: `${gov.nameAr} — ${dist.nameAr}`,
          breadcrumbEn: `${gov.nameEn} — ${dist.nameEn}`,
        },
        normNameAr: normDistAr,
        normNameEn: normDistEn,
        normFullAr: `${normGovAr} ${normDistAr}`,
        normFullEn: `${normGovEn} ${normDistEn}`,
      });

      for (const rawArea of rawDist.v || []) {
        totalAreas += 1;
        const area: EgyptArea = {
          id: rawArea[0],
          nameAr: rawArea[1],
          nameEn: rawArea[2],
        };
        areas.push(area);

        const normAreaAr = normalizeArabicSearch(area.nameAr);
        const normAreaEn = normalizeArabicSearch(area.nameEn);

        searchIndex.push({
          result: {
            key: `area:${area.id}`,
            level: 'area',
            governorate: gov,
            district: dist,
            area,
            labelAr: area.nameAr,
            labelEn: area.nameEn,
            breadcrumbAr: `${gov.nameAr} — ${dist.nameAr} — ${area.nameAr}`,
            breadcrumbEn: `${gov.nameEn} — ${dist.nameEn} — ${area.nameEn}`,
          },
          normNameAr: normAreaAr,
          normNameEn: normAreaEn,
          normFullAr: `${normGovAr} ${normDistAr} ${normAreaAr}`,
          normFullEn: `${normGovEn} ${normDistEn} ${normAreaEn}`,
        });
      }
    }

    governorates.push(gov);
    byGovCode[gov.code] = gov;
  }

  return {
    governorates,
    byGovCode,
    searchIndex,
    totalDistricts,
    totalAreas,
  };
}

export function loadEgyptLocations(): Promise<EgyptLocationsDataset> {
  if (!cachedPromise) {
    cachedPromise = fetch('/data/egypt-locations.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load Egypt locations (${res.status})`);
        }
        return res.json() as Promise<RawCompactPayload>;
      })
      .then(buildDataset)
      .catch((err) => {
        cachedPromise = null;
        throw err;
      });
  }
  return cachedPromise;
}

export function searchEgyptLocations(
  dataset: EgyptLocationsDataset,
  rawQuery: string,
  limit = 20,
): EgyptSearchResult[] {
  const normQuery = normalizeArabicSearch(rawQuery);
  if (!normQuery) return [];

  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return [];

  const scored: Array<{ score: number; result: EgyptSearchResult }> = [];

  for (const entry of dataset.searchIndex) {
    const matchesAr = tokens.every((tk) => entry.normFullAr.includes(tk));
    const matchesEn = !matchesAr && tokens.every((tk) => entry.normFullEn.includes(tk));
    if (!matchesAr && !matchesEn) continue;

    const primaryName = matchesAr ? entry.normNameAr : entry.normNameEn;
    let score = 10;

    if (primaryName === normQuery) {
      score += 120;
    } else if (primaryName.startsWith(normQuery)) {
      score += 80;
    } else if (primaryName.includes(normQuery)) {
      score += 50;
    } else if (tokens.every((tk) => primaryName.includes(tk))) {
      score += 35;
    }

    // Slight preference for governorate > district > area when scores tie
    if (entry.result.level === 'governorate') score += 18;
    else if (entry.result.level === 'district') score += 10;

    scored.push({ score, result: entry.result });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.result.labelAr.length - b.result.labelAr.length;
  });

  return scored.slice(0, limit).map((s) => s.result);
}

/**
 * Formats a clean human-readable residence address string from structured Egypt selection.
 */
export function formatEgyptAddress(
  dataset: EgyptLocationsDataset | null,
  selection: EgyptAddressSelection,
  lang: Language,
): string {
  if (!dataset || !selection.governorateCode) {
    return selection.streetDetails.trim();
  }
  const gov = dataset.byGovCode[selection.governorateCode];
  if (!gov) return selection.streetDetails.trim();

  const dist = gov.districts.find((d) => d.id === selection.districtId);
  const area = dist?.areas.find((a) => a.id === selection.areaId);

  const parts: string[] = [];
  if (lang === 'ar') {
    parts.push(`محافظة ${gov.nameAr}`);
    if (dist) parts.push(dist.nameAr);
    if (area) parts.push(area.nameAr);
  } else {
    parts.push(`${gov.nameEn} Governorate`);
    if (dist) parts.push(dist.nameEn);
    if (area) parts.push(area.nameEn);
  }

  const street = selection.streetDetails.trim();
  if (street) parts.push(street);

  return parts.join(' — ');
}

