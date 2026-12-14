import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, MapPin, Search, X } from 'lucide-react';
import type { Language } from '../types/portal';
import {
  formatEgyptAddress,
  loadEgyptLocations,
  searchEgyptLocations,
  type EgyptAddressSelection,
  type EgyptLocationsDataset,
  type EgyptSearchResult,
} from '../utils/egyptLocations';

interface EgyptAddressPickerProps {
  lang: Language;
  selection: EgyptAddressSelection;
  onChange: (
    nextSelection: EgyptAddressSelection,
    formattedAddress: string,
  ) => void;
}

export const EgyptAddressPicker: React.FC<EgyptAddressPickerProps> = ({
  lang,
  selection,
  onChange,
}) => {
  const ar = lang === 'ar';
  const [dataset, setDataset] = useState<EgyptLocationsDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchText, setSearchText] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    loadEgyptLocations()
      .then((ds) => {
        if (active) {
          setDataset(ds);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(
            ar
              ? 'تعذر تحميل قاعدة بيانات مناطق ومحافظات مصر.'
              : 'Failed to load Egypt administrative regions database.',
          );
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [ar]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(ev.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedGovernorate = useMemo(
    () =>
      dataset && selection.governorateCode
        ? dataset.byGovCode[selection.governorateCode] || null
        : null,
    [dataset, selection.governorateCode],
  );

  const districts = useMemo(
    () => selectedGovernorate?.districts || [],
    [selectedGovernorate],
  );

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.id === selection.districtId) || null,
    [districts, selection.districtId],
  );

  const areas = useMemo(
    () => selectedDistrict?.areas || [],
    [selectedDistrict],
  );

  const searchResults = useMemo(() => {
    if (!dataset || searchText.trim().length < 2) return [];
    return searchEgyptLocations(dataset, searchText, 24);
  }, [dataset, searchText]);

  const formattedPreview = useMemo(
    () => formatEgyptAddress(dataset, selection, lang),
    [dataset, selection, lang],
  );

  const emitChange = (next: EgyptAddressSelection) => {
    const formatted = formatEgyptAddress(dataset, next, lang);
    onChange(next, formatted);
  };

  const handleSelectSearchResult = (item: EgyptSearchResult) => {
    const next: EgyptAddressSelection = {
      governorateCode: item.governorate.code,
      districtId: item.district?.id || '',
      areaId: item.area?.id || '',
      streetDetails: selection.streetDetails,
    };
    setSearchText('');
    setDropdownOpen(false);
    emitChange(next);
  };

  const handleGovernorateChange = (code: string) => {
    const next: EgyptAddressSelection = {
      governorateCode: code,
      districtId: '',
      areaId: '',
      streetDetails: selection.streetDetails,
    };
    emitChange(next);
  };

  const handleDistrictChange = (districtId: string) => {
    const next: EgyptAddressSelection = {
      ...selection,
      districtId,
      areaId: '',
    };
    emitChange(next);
  };

  const handleAreaChange = (areaId: string) => {
    const next: EgyptAddressSelection = {
      ...selection,
      areaId,
    };
    emitChange(next);
  };

  const handleStreetChange = (streetDetails: string) => {
    const next: EgyptAddressSelection = {
      ...selection,
      streetDetails,
    };
    emitChange(next);
  };

  const levelBadge = (level: EgyptSearchResult['level']) => {
    if (level === 'governorate') {
      return {
        text: ar ? 'محافظة' : 'Governorate',
        cls: 'bg-teal-50 text-teal-900 border-teal-200',
      };
    }
    if (level === 'district') {
      return {
        text: ar ? 'مدينة / مركز' : 'City / Center',
        cls: 'bg-sky-50 text-sky-900 border-sky-200',
      };
    }
    return {
      text: ar ? 'قرية / منطقة' : 'Village / Area',
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  };

  return (
    <div className="md:col-span-2 bg-slate-50/70 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-teal-800 shrink-0" />
          <span className="text-sm font-bold text-slate-900">
            {ar ? 'محل الإقامة (محافظات ومدن وقرى مصر)' : 'Residence Address (Egypt Administrative Divisions)'}{' '}
            <span className="text-red-600">*</span>
          </span>
        </div>
        {dataset && (
          <span className="text-[11px] text-slate-500 font-mono-tabular">
            {ar
              ? `${dataset.governorates.length} محافظة · ${dataset.totalDistricts} مدينة/مركز · ${dataset.totalAreas.toLocaleString('en-US')} قرية/منطقة`
              : `${dataset.governorates.length} Governorates · ${dataset.totalDistricts} Cities · ${dataset.totalAreas.toLocaleString('en-US')} Areas`}
          </span>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
          <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
          <span>
            {ar
              ? 'جاري تحميل بيانات جميع محافظات ومدن وقرى مصر...'
              : 'Loading Egypt governorates, cities, and villages...'}
          </span>
        </div>
      )}

      {loadError && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {loadError}
        </div>
      )}

      {!loading && dataset && (
        <>
          {/* Smart Search Box across all 6,108 Egyptian administrative regions */}
          <div ref={searchBoxRef} className="relative">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {ar
                ? 'بحث سريع بجزء من اسم المحافظة أو المدينة أو المركز أو القرية أو المنطقة'
                : 'Quick search by partial Governorate, City/Center, District, or Village name'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setDropdownOpen(false);
                }}
                placeholder={
                  ar
                    ? 'اكتب مثلاً: المنصوره، طلخا، توريل، زقازيق، اسكندريه، المعادي...'
                    : 'Type e.g. Mansoura, Talkha, Zagazig, Maadi, Nasr City...'
                }
                className="w-full ps-9 pe-9 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setDropdownOpen(false);
                  }}
                  className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={ar ? 'مسح البحث' : 'Clear search'}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {ar
                ? 'يدعم البحث الذكي تلقائياً تساوي الحروف (أ = إ = ا) و(ي = ى) و(ذ = ز) و(ه = ة في آخر الكلمة).'
                : 'Smart search normalizes Arabic letter variants (أ=إ=ا, ي=ى, ذ=ز, word-final ه=ة).'}
            </p>

            {/* Search Dropdown */}
            {dropdownOpen && searchText.trim().length >= 2 && (
              <div className="absolute z-40 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-72 overflow-y-auto divide-y divide-slate-100">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-500 text-center">
                    {ar
                      ? 'لا توجد نتائج مطابقة لهذا الاسم في قاعدة بيانات مصر.'
                      : 'No matching regions found in the Egypt divisions database.'}
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const badge = levelBadge(item.level);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleSelectSearchResult(item)}
                        className="w-full text-start px-3.5 py-2.5 hover:bg-teal-50/70 transition-colors flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {ar ? item.labelAr : item.labelEn}
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {ar ? item.breadcrumbAr : item.breadcrumbEn}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border shrink-0 whitespace-nowrap ${badge.cls}`}
                        >
                          {badge.text}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* 3-Level Cascading Selectors: Governorate -> City/Center -> Area/Village */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {/* 1. Governorate */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {ar ? '1. المحافظة' : '1. Governorate'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <select
                value={selection.governorateCode}
                onChange={(e) => handleGovernorateChange(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              >
                <option value="">
                  {ar ? '— اختر المحافظة —' : '— Select Governorate —'}
                </option>
                {dataset.governorates.map((g) => (
                  <option key={g.code} value={g.code}>
                    {ar ? g.nameAr : g.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. City / Markaz / Qism */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {ar ? '2. المدينة / المركز / القسم' : '2. City / Center / District'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <select
                value={selection.districtId}
                disabled={!selectedGovernorate}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {!selectedGovernorate
                    ? ar
                      ? 'اختر المحافظة أولاً'
                      : 'Select governorate first'
                    : ar
                      ? `— اختر المدينة / المركز (${districts.length}) —`
                      : `— Select City / Center (${districts.length}) —`}
                </option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {ar ? d.nameAr : d.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Village / Area / Shiyakha */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {ar ? '3. المنطقة / القرية / الشياخة' : '3. Area / Village / Neighborhood'}
              </label>
              <select
                value={selection.areaId}
                disabled={!selectedDistrict || areas.length === 0}
                onChange={(e) => handleAreaChange(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {!selectedDistrict
                    ? ar
                      ? 'اختر المدينة أو المركز أولاً'
                      : 'Select city / center first'
                    : areas.length === 0
                      ? ar
                        ? 'لا توجد تقسيمات فرعية إضافية'
                        : 'No further sub-areas'
                      : ar
                        ? `— اختر المنطقة / القرية (${areas.length}) —`
                        : `— Select Area / Village (${areas.length}) —`}
                </option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {ar ? a.nameAr : a.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional Street / Building Details */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {ar
                ? 'تفاصيل إضافية للعنوان (الشارع / رقم العقار / علامة مميزة)'
                : 'Additional Street / Building Details'}{' '}
              <span className="font-normal text-slate-500">
                ({ar ? 'اختياري' : 'Optional'})
              </span>
            </label>
            <input
              type="text"
              maxLength={140}
              value={selection.streetDetails}
              onChange={(e) => handleStreetChange(e.target.value)}
              placeholder={
                ar
                  ? 'مثال: شارع الجمهورية — برج الأطباء — الدور الثالث'
                  : 'e.g., El-Gomhoria St., Building 12, Floor 3'
              }
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
            />
          </div>

          {/* Formatted Address Preview */}
          {formattedPreview && (
            <div className="flex items-start gap-2 bg-white border border-teal-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-800">
              <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="font-semibold text-teal-900">
                  {ar ? 'العنوان المسجل: ' : 'Selected Address: '}
                </span>
                <span className="break-words">{formattedPreview}</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
