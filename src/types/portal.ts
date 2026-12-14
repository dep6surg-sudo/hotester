export type Language = 'ar' | 'en';

export interface AdminPermissions {
  manageWindowSettings: boolean;
  manageAvailability: boolean;
  manageCapacity: boolean;
  manageAccounts: boolean;
  manageTrainees: boolean;
  viewKpis: boolean;
  manageDatabase: boolean;
  manageDemoData: boolean;
}

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  manageWindowSettings: true,
  manageAvailability: true,
  manageCapacity: true,
  manageAccounts: true,
  manageTrainees: true,
  viewKpis: true,
  manageDatabase: true,
  manageDemoData: true,
};

export interface AuthUser {
  uid: string;
  email: string;
  username?: string;
  fullName: string;
  role: 'admin' | 'applicant';
  jobTitle?: string;
  phone?: string;
  idType?: IdType;
  nationalIdOrPassport?: string;
  universityName?: string;
  emailVerified?: boolean;
  isSuperAdmin?: boolean;
  permissions?: AdminPermissions;
}

export interface AuthStatusInfo {
  databaseConfigured: boolean;
  adminConfigured: boolean;
  hasEnvAdminPasscode: boolean;
  emailDeliveryConfigured?: boolean;
}

export type ApplicationStatus =
  | 'under_review'
  | 'accepted'
  | 'rejected'
  | 'incomplete_documents'
  | 'applicant_revision_required';

export interface ManagedAdminAccount {
  id: string;
  fullName: string;
  jobTitle: string;
  phone: string;
  email: string;
  username: string;
  isSuperAdmin: boolean;
  permissions: AdminPermissions;
  createdAt?: string;
  updatedAt?: string;
}

export interface ManagedApplicantAccount {
  id: string;
  fullName: string;
  email: string;
  username: string;
  idType: IdType;
  nationalIdOrPassport: string;
  universityName: string;
  phone: string;
  emailVerified: boolean;
  createdAt?: string;
  updatedAt?: string;
  applicationsCount: number;
  latestApplication: InternshipApplication | null;
}

export type IdType = 'national_id' | 'passport';
export type UniversityLocation = 'inside_egypt' | 'outside_egypt';
export type UniversityType = 'public' | 'private' | 'national';
export type GradeType = 'excellent' | 'very_good' | 'good' | 'pass';
export type InternshipSystem = '6+1' | '5+2';
export type TrainingYear = 'none' | 'year1' | 'year2';

export type DocumentCategory =
  | 'graduationCertificate'
  | 'personalPhoto'
  | 'nationalIdFront'
  | 'nationalIdBack'
  | 'previousInternshipStatement'
  | 'noteAttachment';

export interface PreviousTrainingEntry {
  specialtyId: string;
  startDate: string;
  endDate: string;
  hospitalName: string;
}

export interface RequestedTrainingEntry {
  specialtyId: string;
  durationMonths: 2 | 3;
  year: number;
  periodId: string;
  startDate: string;
  endDate: string;
}

export interface DocumentReviewState {
  graduationCertificate: boolean;
  personalPhoto: boolean;
  nationalIdFront: boolean;
  nationalIdBack: boolean;
  previousInternshipStatement: boolean;
  noteAttachments: boolean;
}

export interface TrainingAvailabilityConfig {
  configured: boolean;
  enabledYears: number[];
  enabledPeriodsByYear: Record<string, string[]>;
}

export interface PortalSettings {
  isOpen: boolean;
  closeAt: string;
  closedMessageAr: string;
  closedMessageEn: string;
  coverPhotoUrl: string;
  availableTraining?: TrainingAvailabilityConfig;
  updatedAt?: string;
  updatedBy: string;
}

export interface CapacityConfig {
  year: number;
  slots: Record<string, number>;
  occupied: Record<string, number>;
  updatedAt?: string;
  updatedBy: string;
}

export interface InternshipApplication {
  id: string;
  applicantUid: string;
  applicantEmail: string;
  referenceCode: string;
  status: ApplicationStatus;
  fullName: string;
  idType: IdType;
  nationalIdOrPassport: string;
  residenceAddress: string;
  hasLocation: boolean;
  locationLat: number;
  locationLng: number;
  mobilePhone: string;
  universityLocation: UniversityLocation;
  universityType: UniversityType;
  universityName: string;
  graduationYear: string;
  grade: GradeType;
  cumulativeTotal: string;
  internshipSystem: InternshipSystem;
  trainingYear: TrainingYear;
  cumulativePercentage: string;
  declarationAccepted: boolean;
  notes: string;
  photoPreviewUrl: string;
  previousMajorSpecialties: PreviousTrainingEntry[];
  previousOtherSpecialties: PreviousTrainingEntry[];
  requestedSpecialties: RequestedTrainingEntry[];
  totalRequestedMonths: number;
  documentReview: DocumentReviewState;
  allDocumentsVerified: boolean;
  uploadedDocCount?: number;
  uploadedDocCategories?: DocumentCategory[];
  adminNotes: string;
  reviewedBy: string;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DatabaseColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string | null;
}

export interface DatabaseTableMetric {
  tableName: string;
  rowCount: number;
  sizeBytes: number;
  sizePretty: string;
  latestUpdatedAt: string | null;
  columns: DatabaseColumnInfo[];
}

export interface DatabaseOverviewMetrics {
  connected: boolean;
  latencyMs: number;
  serverVersion: string;
  databaseName: string;
  hostHint: string;
  sslEnabled: boolean;
  databaseSizeBytes: number;
  databaseSizePretty: string;
  activeConnections: number;
  pool: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
  totals: {
    applications: number;
    demoApplications: number;
    realApplications: number;
    documents: number;
    users: number;
    capacityYears: number;
  };
  tables: DatabaseTableMetric[];
  checkedAt: string;
}

export interface DatabaseConnectionTestResult {
  ok: boolean;
  pingLatencyMs: number;
  queryLatencyMs: number;
  serverTime: string;
  serverVersion: string;
  error?: string;
}

export interface DemoGenerationCapacitySummary {
  enabledYears: number[];
  totalOpenSlots: number;
  availableCapacityRemaining: number;
  hasConfiguredCapacities: boolean;
  currentDemoCount: number;
}

export interface ApplicationDocumentRecord {
  id: string;
  applicationId: string;
  applicantUid: string;
  category: DocumentCategory;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  dataUrl: string;
  storageKey?: string;
  isPreviewOnly: boolean;
  createdAt?: string;
}

export interface UploadedFileDraft {
  category: DocumentCategory;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  dataUrl: string;
  previewThumbnailUrl?: string;
  isPreviewOnly: boolean;
}

// Validation constants synchronized with server-side Neon PostgreSQL API
export const VALIDATION_LIMITS = {
  MAX_FILE_SIZE_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_NOTE_ATTACHMENTS: 5,
  MAX_TOTAL_MONTHS: 6,
  FULL_NAME_MIN: 3,
  FULL_NAME_MAX: 150,
  NATIONAL_ID_REGEX: /^[0-9]{14}$/,
  PASSPORT_MIN: 5,
  PASSPORT_MAX: 30,
  PHONE_REGEX: /^[0-9]{6,20}$/,
  ADDRESS_MAX: 300,
  UNIVERSITY_NAME_MAX: 150,
  NOTES_MAX: 2000,
  ADMIN_NOTES_MAX: 1500,
} as const;
