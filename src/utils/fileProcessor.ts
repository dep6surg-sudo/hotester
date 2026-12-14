import {
  GRADE_LABELS,
  STATUS_LABELS,
  UNIVERSITY_LOCATION_LABELS,
  UNIVERSITY_TYPE_LABELS,
} from '../data/translations';
import { SPECIALTY_BY_ID } from '../data/specialties';
import {
  VALIDATION_LIMITS,
  type DocumentCategory,
  type InternshipApplication,
  type Language,
  type UploadedFileDraft,
} from '../types/portal';

export function isAcceptedFileType(file: File): boolean {
  if (file.type === 'application/pdf') return true;
  if (file.type.startsWith('image/')) return true;
  const lower = file.name.toLowerCase();
  return /\.(pdf|png|jpe?g|webp|gif|bmp|heic|heif|tiff?)$/.test(lower);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

/**
 * Compresses an image file/dataUrl into a clean JPEG within maxDim and byte budget
 * so it stays crisp for admin document review while fitting well under Firestore's 1MB limit.
 */
export async function compressImageDataUrl(
  rawDataUrl: string,
  maxDimension: number,
  maxChars: number,
  initialQuality = 0.78,
): Promise<string> {
  const img = await loadImage(rawDataUrl);
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDimension || height > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl.slice(0, maxChars);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = initialQuality;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (result.length > maxChars && quality > 0.35) {
    quality -= 0.1;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  if (result.length > maxChars) {
    const shrink = Math.sqrt(maxChars / result.length) * 0.9;
    canvas.width = Math.max(160, Math.round(width * shrink));
    canvas.height = Math.max(160, Math.round(height * shrink));
    const ctx2 = canvas.getContext('2d');
    if (ctx2) {
      ctx2.fillStyle = '#ffffff';
      ctx2.fillRect(0, 0, canvas.width, canvas.height);
      ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
      result = canvas.toDataURL('image/jpeg', 0.6);
    }
  }

  return result;
}

export async function processUploadedFile(
  file: File,
  category: DocumentCategory,
  lang: Language,
): Promise<{ draft?: UploadedFileDraft; error?: string }> {
  if (!isAcceptedFileType(file)) {
    return {
      error:
        lang === 'ar'
          ? 'صيغة الملف غير مدعومة. يرجى رفع ملف PDF أو صورة (JPG, PNG وغيرها).'
          : 'Unsupported file format. Please upload a PDF or an image (JPG, PNG, etc.).',
    };
  }

  if (file.size > VALIDATION_LIMITS.MAX_FILE_SIZE_BYTES) {
    return {
      error:
        lang === 'ar'
          ? 'حجم الملف يتجاوز الحد الأقصى المسموح به (10 ميجابايت).'
          : 'File size exceeds the maximum allowed limit (10 MB).',
    };
  }

  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const rawDataUrl = await readAsDataUrl(file);

  if (isPdf) {
    // Store full PDF inline in subcollection if <= ~520KB (base64 <= 700,000 chars);
    // larger valid PDFs up to 10MB store verified metadata cleanly without exceeding Firestore's 1MB doc cap.
    const fitsInline = rawDataUrl.length <= 700_000;
    return {
      draft: {
        category,
        fileName: file.name.slice(0, 195),
        mimeType: 'application/pdf',
        fileSizeBytes: file.size,
        dataUrl: fitsInline ? rawDataUrl : '',
        isPreviewOnly: !fitsInline,
      },
    };
  }

  // Image file: compress for crisp review storage + thumbnail for personalPhoto
  try {
    const compressed = await compressImageDataUrl(rawDataUrl, 1100, 620_000, 0.8);
    let previewThumbnailUrl: string | undefined;
    if (category === 'personalPhoto') {
      previewThumbnailUrl = await compressImageDataUrl(rawDataUrl, 360, 95_000, 0.78);
    }
    return {
      draft: {
        category,
        fileName: file.name.slice(0, 195),
        mimeType: 'image/jpeg',
        fileSizeBytes: file.size,
        dataUrl: compressed,
        previewThumbnailUrl,
        isPreviewOnly: false,
      },
    };
  } catch {
    return {
      error:
        lang === 'ar'
          ? 'تعذر معالجة الصورة. يرجى اختيار صورة صالحة.'
          : 'Could not process image. Please select a valid image file.',
    };
  }
}

export async function processCoverPhotoFile(
  file: File,
  lang: Language,
): Promise<{ dataUrl?: string; error?: string }> {
  const isImageMime =
    file.type.startsWith('image/') && file.type !== 'image/svg+xml';
  const isImageExt = /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name);

  if (!isImageMime && !isImageExt) {
    return {
      error:
        lang === 'ar'
          ? 'يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).'
          : 'Please choose a valid image file (JPG, PNG, or WebP).',
    };
  }

  if (file.size > VALIDATION_LIMITS.MAX_FILE_SIZE_BYTES) {
    return {
      error:
        lang === 'ar'
          ? 'حجم الصورة يتجاوز الحد الأقصى المسموح به (10 ميجابايت).'
          : 'Image size exceeds the maximum allowed limit (10 MB).',
    };
  }

  try {
    const rawDataUrl = await readAsDataUrl(file);
    const compressed = await compressImageDataUrl(rawDataUrl, 1600, 900_000, 0.85);
    return { dataUrl: compressed };
  } catch {
    return {
      error:
        lang === 'ar'
          ? 'تعذر قراءة أو معالجة صورة الغلاف. يرجى اختيار صورة أخرى.'
          : 'Could not process cover photo. Please select another image.',
    };
  }
}

export function exportApplicationsToCsv(
  applications: InternshipApplication[],
  lang: Language,
): void {
  const headers =
    lang === 'ar'
      ? [
          'الرقم المرجعي',
          'الحالة',
          'الاسم رباعي',
          'نوع الهوية',
          'رقم الهوية / الجواز',
          'رقم الهاتف',
          'محل الإقامة',
          'اسم الجامعة',
          'مكان الجامعة',
          'نوع الجامعة',
          'سنة التخرج',
          'التقدير',
          'المجموع التراكمي',
          'النسبة المئوية',
          'نظام الامتياز',
          'سنة التدريب',
          'التخصصات المطلوبة',
          'إجمالي الأشهر',
          'مراجعة المستندات',
          'ملاحظات الإدارة',
        ]
      : [
          'Reference',
          'Status',
          'Full Name',
          'ID Type',
          'ID / Passport Number',
          'Mobile Phone',
          'Residence Address',
          'University Name',
          'University Location',
          'University Type',
          'Graduation Year',
          'Grade',
          'Cumulative Total',
          'Cumulative %',
          'System',
          'Training Year',
          'Requested Specialties',
          'Total Months',
          'Docs Verified',
          'Admin Notes',
        ];

  const escapeCsv = (val: string | number | boolean) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = applications.map((app) => {
    const specSummary = app.requestedSpecialties
      .map((r) => {
        const sp = SPECIALTY_BY_ID[r.specialtyId];
        const name = sp ? (lang === 'ar' ? sp.nameAr : sp.nameEn) : r.specialtyId;
        return `${name} (${r.startDate} -> ${r.endDate})`;
      })
      .join(' | ');

    return [
      app.referenceCode,
      STATUS_LABELS[app.status][lang],
      app.fullName,
      app.idType === 'national_id'
        ? lang === 'ar'
          ? 'رقم قومي'
          : 'National ID'
        : lang === 'ar'
          ? 'جواز سفر'
          : 'Passport',
      `="${app.nationalIdOrPassport}"`,
      `="${app.mobilePhone}"`,
      app.residenceAddress,
      app.universityName,
      UNIVERSITY_LOCATION_LABELS[app.universityLocation][lang],
      UNIVERSITY_TYPE_LABELS[app.universityType][lang],
      app.graduationYear,
      GRADE_LABELS[app.grade][lang],
      app.cumulativeTotal,
      app.cumulativePercentage,
      app.internshipSystem,
      app.trainingYear === 'none'
        ? '-'
        : app.trainingYear === 'year1'
          ? lang === 'ar'
            ? 'السنة الأولى'
            : 'Year 1'
          : lang === 'ar'
            ? 'السنة الثانية'
            : 'Year 2',
      specSummary,
      app.totalRequestedMonths,
      app.allDocumentsVerified
        ? lang === 'ar'
          ? 'تمت المراجعة'
          : 'Verified'
        : lang === 'ar'
          ? 'قيد المراجعة'
          : 'Pending',
      app.adminNotes || '',
    ].map(escapeCsv);
  });

  // UTF-8 BOM ensures Excel renders Arabic text cleanly
  const csvContent =
    '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `mansoura-internship-trainees-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
