import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Briefcase,
  Check,
  Edit3,
  Eye,
  GraduationCap,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { SPECIALTY_BY_ID } from '../data/specialties';
import { GRADE_LABELS, STATUS_LABELS } from '../data/translations';
import {
  ApiError,
  createAdminUser,
  deleteManagedUser,
  fetchManagedUsers,
  updateManagedUser,
} from '../services/apiService';
import {
  FULL_ADMIN_PERMISSIONS,
  type AdminPermissions,
  type IdType,
  type Language,
  type ManagedAdminAccount,
  type ManagedApplicantAccount,
} from '../types/portal';

interface UserAccountsPanelProps {
  lang: Language;
  currentUserId: string;
  onSelfUpdated?: () => Promise<void>;
}

const EMPTY_PERMISSIONS: AdminPermissions = {
  manageWindowSettings: false,
  manageAvailability: false,
  manageCapacity: false,
  manageAccounts: false,
  manageTrainees: false,
  viewKpis: false,
  manageDatabase: false,
  manageDemoData: false,
};

const PERMISSION_META: Array<{
  key: keyof AdminPermissions;
  group: 'settings' | 'operations';
  ar: string;
  en: string;
}> = [
  {
    key: 'manageWindowSettings',
    group: 'settings',
    ar: 'التحكم في باب التقديم وصورة الغلاف',
    en: 'Portal Window & Cover Photo',
  },
  {
    key: 'manageAvailability',
    group: 'settings',
    ar: 'إدارة السنوات والفترات التدريبية المتاحة',
    en: 'Available Years & Periods',
  },
  {
    key: 'manageCapacity',
    group: 'settings',
    ar: 'إدارة السعات التدريبية',
    en: 'Training Capacities',
  },
  {
    key: 'manageAccounts',
    group: 'settings',
    ar: 'إدارة حسابات المستخدمين والصلاحيات',
    en: 'User Accounts & Permissions',
  },
  {
    key: 'viewKpis',
    group: 'operations',
    ar: 'عرض الإحصائيات والمؤشرات (KPIs)',
    en: 'View Analytics & KPIs',
  },
  {
    key: 'manageTrainees',
    group: 'operations',
    ar: 'إدارة ومراجعة طلبات المتدربين',
    en: 'Manage & Review Trainees',
  },
  {
    key: 'manageDatabase',
    group: 'operations',
    ar: 'إدارة قاعدة البيانات والنسخ الاحتياطي',
    en: 'Database & Backups',
  },
  {
    key: 'manageDemoData',
    group: 'operations',
    ar: 'إدارة البيانات التجريبية',
    en: 'Demo Data Studio',
  },
];

export const UserAccountsPanel: React.FC<UserAccountsPanelProps> = ({
  lang,
  currentUserId,
  onSelfUpdated,
}) => {
  const ar = lang === 'ar';
  const [subTab, setSubTab] = useState<'admins' | 'applicants'>('admins');
  const [admins, setAdmins] = useState<ManagedAdminAccount[]>([]);
  const [applicants, setApplicants] = useState<ManagedApplicantAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Admin modal state
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<ManagedAdminAccount | null>(null);
  const [admFullName, setAdmFullName] = useState('');
  const [admJobTitle, setAdmJobTitle] = useState('');
  const [admPhone, setAdmPhone] = useState('');
  const [admEmail, setAdmEmail] = useState('');
  const [admUsername, setAdmUsername] = useState('');
  const [admPassword, setAdmPassword] = useState('');
  const [admPermissions, setAdmPermissions] = useState<AdminPermissions>({
    ...FULL_ADMIN_PERMISSIONS,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Applicant edit modal state
  const [editingApplicant, setEditingApplicant] =
    useState<ManagedApplicantAccount | null>(null);
  const [appFullName, setAppFullName] = useState('');
  const [appEmail, setAppEmail] = useState('');
  const [appIdType, setAppIdType] = useState<IdType>('national_id');
  const [appIdNum, setAppIdNum] = useState('');
  const [appUniv, setAppUniv] = useState('');
  const [appPhone, setAppPhone] = useState('');
  const [appVerified, setAppVerified] = useState(true);
  const [appNewPassword, setAppNewPassword] = useState('');
  const [savingApplicant, setSavingApplicant] = useState(false);

  // Applicant profile viewer modal
  const [viewingApplicant, setViewingApplicant] =
    useState<ManagedApplicantAccount | null>(null);

  // Delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchManagedUsers();
      setAdmins(data.admins);
      setApplicants(data.applicants);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? 'تعذر تحميل حسابات المستخدمين.'
            : 'Failed to load user accounts.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const openCreateAdmin = () => {
    setEditingAdmin(null);
    setAdmFullName('');
    setAdmJobTitle('');
    setAdmPhone('');
    setAdmEmail('');
    setAdmUsername('');
    setAdmPassword('');
    setAdmPermissions({
      ...EMPTY_PERMISSIONS,
      viewKpis: true,
      manageTrainees: true,
    });
    setModalError(null);
    setAdminModalOpen(true);
  };

  const openEditAdmin = (acc: ManagedAdminAccount) => {
    setEditingAdmin(acc);
    setAdmFullName(acc.fullName);
    setAdmJobTitle(acc.jobTitle || '');
    setAdmPhone(acc.phone || '');
    setAdmEmail(acc.email || '');
    setAdmUsername(acc.username || acc.email || '');
    setAdmPassword('');
    setAdmPermissions({ ...acc.permissions });
    setModalError(null);
    setAdminModalOpen(true);
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setSavingAdmin(true);
    try {
      if (editingAdmin) {
        await updateManagedUser(editingAdmin.id, {
          fullName: admFullName.trim(),
          jobTitle: admJobTitle.trim(),
          phone: admPhone.trim(),
          email: admEmail.trim(),
          username: admUsername.trim(),
          password: admPassword || undefined,
          permissions: admPermissions,
        });
        showToast(
          ar ? 'تم تحديث بيانات حساب الإدارة بنجاح.' : 'Admin account updated successfully.',
        );
        if (editingAdmin.id === currentUserId && onSelfUpdated) {
          await onSelfUpdated();
        }
      } else {
        await createAdminUser({
          fullName: admFullName.trim(),
          jobTitle: admJobTitle.trim(),
          phone: admPhone.trim() || undefined,
          email: admEmail.trim() || undefined,
          username: admUsername.trim(),
          password: admPassword,
          permissions: admPermissions,
        });
        showToast(
          ar ? 'تم إنشاء حساب الإدارة الجديد بنجاح.' : 'New admin account created successfully.',
        );
      }
      setAdminModalOpen(false);
      await loadUsers();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'ACCOUNT_EXISTS') {
          setModalError(
            ar
              ? 'اسم المستخدم أو البريد الإلكتروني مسجل لحساب آخر.'
              : 'Username or email is already in use.',
          );
        } else if (err.code === 'INVALID_USERNAME') {
          setModalError(
            ar
              ? 'اسم المستخدم يجب أن يكون من 3 إلى 64 حرفاً إنجليزياً أو أرقاماً (a-z, 0-9, . _ @ -).'
              : 'Username must be 3-64 English letters, digits, or . _ @ -.',
          );
        } else if (err.code === 'WEAK_PASSWORD') {
          setModalError(
            ar
              ? 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.'
              : 'Password must be at least 8 characters.',
          );
        } else {
          setModalError(err.message);
        }
      } else {
        setModalError(ar ? 'تعذر حفظ الحساب.' : 'Failed to save account.');
      }
    } finally {
      setSavingAdmin(false);
    }
  };

  const openEditApplicant = (acc: ManagedApplicantAccount) => {
    setEditingApplicant(acc);
    setAppFullName(acc.fullName);
    setAppEmail(acc.email || acc.username);
    setAppIdType(acc.idType || 'national_id');
    setAppIdNum(acc.nationalIdOrPassport || '');
    setAppUniv(acc.universityName || '');
    setAppPhone(acc.phone || acc.latestApplication?.mobilePhone || '');
    setAppVerified(acc.emailVerified);
    setAppNewPassword('');
    setModalError(null);
  };

  const handleSaveApplicant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingApplicant) return;
    setModalError(null);
    setSavingApplicant(true);
    try {
      await updateManagedUser(editingApplicant.id, {
        fullName: appFullName.trim(),
        email: appEmail.trim().toLowerCase(),
        idType: appIdType,
        nationalIdOrPassport: appIdNum.trim(),
        universityName: appUniv.trim(),
        phone: appPhone.trim(),
        emailVerified: appVerified,
        password: appNewPassword || undefined,
      });
      setEditingApplicant(null);
      showToast(
        ar ? 'تم تحديث بيانات حساب المتقدم بنجاح.' : 'Applicant account updated successfully.',
      );
      await loadUsers();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_EXISTS') {
          setModalError(
            ar
              ? 'البريد الإلكتروني مستخدم بالفعل لحساب آخر.'
              : 'Email is already registered to another user.',
          );
        } else if (err.code === 'INVALID_EMAIL') {
          setModalError(
            ar
              ? 'اسم المستخدم للمتقدم يجب أن يكون بريداً إلكترونياً صحيحاً.'
              : 'Applicant username must be a valid email address.',
          );
        } else if (err.code === 'INVALID_NATIONAL_ID') {
          setModalError(
            ar
              ? 'الرقم القومي يجب أن يتكون من 14 رقماً إنجليزياً فقط.'
              : 'National ID must be 14 English digits.',
          );
        } else {
          setModalError(err.message);
        }
      } else {
        setModalError(ar ? 'تعذر حفظ التعديلات.' : 'Failed to save changes.');
      }
    } finally {
      setSavingApplicant(false);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    setDeletingId(userId);
    setError(null);
    try {
      await deleteManagedUser(userId);
      setConfirmDeleteId(null);
      showToast(ar ? 'تم حذف الحساب بنجاح.' : 'Account deleted successfully.');
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? 'تعذر حذف الحساب.'
            : 'Failed to delete account.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return admins;
    return admins.filter((a) =>
      [a.fullName, a.jobTitle, a.username, a.email, a.phone]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [admins, search]);

  const filteredApplicants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return applicants;
    return applicants.filter((a) =>
      [
        a.fullName,
        a.email,
        a.username,
        a.nationalIdOrPassport,
        a.universityName,
        a.latestApplication?.residenceAddress || '',
        a.latestApplication?.referenceCode || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [applicants, search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-800" />
            <span>{ar ? 'إدارة حسابات المستخدمين والصلاحيات' : 'User Accounts & Permissions'}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {ar
              ? 'إدارة حسابات الإدارة وصلاحياتهم في الإعدادات والمؤشرات، وعرض وتعديل حسابات المتقدمين (أطباء الامتياز) وبياناتهم.'
              : 'Manage administrator accounts and granular permissions, plus view and edit intern applicant accounts.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {toast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              <Check className="w-3.5 h-3.5" />
              {toast}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{ar ? 'تحديث' : 'Refresh'}</span>
          </button>
          {subTab === 'admins' && (
            <button
              type="button"
              onClick={openCreateAdmin}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{ar ? 'إضافة حساب إدارة' : 'Add Admin Account'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-slate-100 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setSubTab('admins')}
            className={`px-4 py-2 font-bold rounded-md transition-colors flex items-center gap-2 ${
              subTab === 'admins'
                ? 'bg-white text-teal-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>{ar ? 'حسابات الإدارة' : 'Admin Accounts'}</span>
            <span className="font-mono-tabular text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">
              {admins.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('applicants')}
            className={`px-4 py-2 font-bold rounded-md transition-colors flex items-center gap-2 ${
              subTab === 'applicants'
                ? 'bg-white text-teal-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>{ar ? 'حسابات المتقدمين' : 'Applicant Accounts'}</span>
            <span className="font-mono-tabular text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">
              {applicants.length}
            </span>
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'admins'
                ? ar
                  ? 'بحث بالاسم أو الوظيفة أو اسم المستخدم...'
                  : 'Search name, job title, username...'
                : ar
                  ? 'بحث بالاسم، البريد، الرقم القومي، الجامعة...'
                  : 'Search name, email, ID, university...'
            }
            className="w-full ps-9 pe-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="h-44 bg-slate-50 border border-slate-200 rounded-xl animate-pulse" />
      ) : subTab === 'admins' ? (
        /* ================= ADMIN ACCOUNTS TABLE ================= */
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'الاسم والوظيفة' : 'Name & Job Title'}
                </th>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'اسم المستخدم والتواصل' : 'Username & Contact'}
                </th>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'الصلاحيات الممنوحة' : 'Granted Permissions'}
                </th>
                <th className="text-end px-4 py-3 font-bold">
                  {ar ? 'إجراءات' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredAdmins.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    {ar ? 'لا توجد حسابات إدارة مطابقة.' : 'No matching admin accounts.'}
                  </td>
                </tr>
              ) : (
                filteredAdmins.map((acc) => {
                  const granted = PERMISSION_META.filter((p) => acc.permissions[p.key]);
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span>{acc.fullName}</span>
                          {acc.isSuperAdmin && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-900 border border-teal-200">
                              {ar ? 'مدير رئيسي' : 'Super Admin'}
                            </span>
                          )}
                          {acc.id === currentUserId && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {ar ? 'حسابك' : 'You'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                          <Briefcase className="w-3 h-3" />
                          <span>{acc.jobTitle || (ar ? 'مسؤول إدارة' : 'Administrator')}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3 space-y-0.5">
                        <div className="font-mono-tabular font-semibold text-slate-800" dir="ltr">
                          @{acc.username}
                        </div>
                        {acc.email && (
                          <div className="text-[11px] text-slate-500 flex items-center gap-1" dir="ltr">
                            <Mail className="w-3 h-3" />
                            <span>{acc.email}</span>
                          </div>
                        )}
                        {acc.phone && (
                          <div className="text-[11px] text-slate-500 font-mono-tabular flex items-center gap-1" dir="ltr">
                            <Phone className="w-3 h-3" />
                            <span>{acc.phone}</span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 max-w-md">
                          {granted.length === PERMISSION_META.length ? (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
                              {ar ? 'كافة الصلاحيات (كامل)' : 'Full Access (All)'}
                            </span>
                          ) : granted.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              {ar ? 'بدون صلاحيات' : 'No permissions'}
                            </span>
                          ) : (
                            granted.map((g) => (
                              <span
                                key={g.key}
                                className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                              >
                                {ar ? g.ar : g.en}
                              </span>
                            ))
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditAdmin(acc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{ar ? 'تعديل' : 'Edit'}</span>
                          </button>
                          {acc.id !== currentUserId &&
                            (confirmDeleteId === acc.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === acc.id}
                                  onClick={() => void handleDeleteUser(acc.id)}
                                  className="px-2 py-1.5 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-md"
                                >
                                  {ar ? 'تأكيد' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1.5 text-[11px] text-slate-600 bg-slate-100 rounded-md"
                                >
                                  {ar ? 'إلغاء' : 'Cancel'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(acc.id)}
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-md border border-transparent hover:border-red-200"
                                title={ar ? 'حذف الحساب' : 'Delete Account'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* ================= APPLICANT ACCOUNTS TABLE ================= */
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'المتقدم (الاسم والهوية)' : 'Applicant (Name & ID)'}
                </th>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'اسم المستخدم (البريد الإلكتروني)' : 'Username (Email)'}
                </th>
                <th className="text-start px-4 py-3 font-bold">
                  {ar ? 'بيانات البروفايل والاستمارات' : 'Profile & Applications'}
                </th>
                <th className="text-end px-4 py-3 font-bold">
                  {ar ? 'إجراءات' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredApplicants.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    {ar
                      ? 'لا توجد حسابات متقدمين مسجلة حالياً.'
                      : 'No applicant accounts found.'}
                  </td>
                </tr>
              ) : (
                filteredApplicants.map((app) => {
                  const latest = app.latestApplication;
                  return (
                    <tr key={app.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 space-y-0.5">
                        <div className="font-bold text-slate-900">{app.fullName}</div>
                        {app.nationalIdOrPassport && (
                          <div className="text-[11px] font-mono-tabular text-slate-600" dir="ltr">
                            {app.idType === 'passport'
                              ? ar
                                ? 'جواز سفر: '
                                : 'Passport: '
                              : ar
                                ? 'رقم قومي: '
                                : 'ID: '}
                            {app.nationalIdOrPassport}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500">
                          {app.universityName || latest?.universityName || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 space-y-1">
                        <div className="font-mono-tabular font-semibold text-slate-800" dir="ltr">
                          {app.email}
                        </div>
                        <div>
                          {app.emailVerified ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <BadgeCheck className="w-3 h-3" />
                              {ar ? 'بريد مُفعّل' : 'Verified'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <AlertCircle className="w-3 h-3" />
                              {ar ? 'بانتظار التحقق' : 'Pending OTP'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 space-y-1">
                        {latest ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-tabular font-semibold text-teal-900">
                                {latest.referenceCode}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {STATUS_LABELS[latest.status]?.[lang] || latest.status}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                ({app.applicationsCount}{' '}
                                {ar ? 'استمارة' : app.applicationsCount === 1 ? 'app' : 'apps'})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[240px]">
                                {latest.residenceAddress || '—'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {GRADE_LABELS[latest.grade]?.[lang]} —{' '}
                              <span className="font-mono-tabular">
                                {latest.cumulativePercentage} ({latest.cumulativeTotal})
                              </span>
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {ar
                              ? 'لم يقم بإرسال استمارة تقديم بعد'
                              : 'No application submitted yet'}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingApplicant(app)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                            title={ar ? 'عرض البروفايل' : 'View Profile'}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{ar ? 'البروفايل' : 'Profile'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditApplicant(app)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{ar ? 'تعديل' : 'Edit'}</span>
                          </button>
                          {confirmDeleteId === app.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === app.id}
                                onClick={() => void handleDeleteUser(app.id)}
                                className="px-2 py-1.5 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-md"
                              >
                                {ar ? 'تأكيد' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 text-[11px] text-slate-600 bg-slate-100 rounded-md"
                              >
                                {ar ? 'إلغاء' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(app.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md border border-transparent hover:border-red-200"
                              title={ar ? 'حذف الحساب' : 'Delete Account'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ================= MODAL: CREATE / EDIT ADMIN ACCOUNT ================= */}
      {adminModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-8 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-800" />
                <span>
                  {editingAdmin
                    ? ar
                      ? 'تعديل حساب الإدارة والصلاحيات'
                      : 'Edit Admin Account & Permissions'
                    : ar
                      ? 'إضافة حساب إدارة جديد'
                      : 'Create New Admin Account'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setAdminModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdmin} className="p-5 space-y-4">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'الاسم الكامل *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={admFullName}
                    onChange={(e) => setAdmFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'الوظيفة *' : 'Job Title *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={admJobTitle}
                    onChange={(e) => setAdmJobTitle(e.target.value)}
                    placeholder={ar ? 'مثال: مشرف شؤون الامتياز' : 'e.g. Internship Coordinator'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'رقم الهاتف (اختياري)' : 'Phone Number (Optional)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={admPhone}
                    onChange={(e) => setAdmPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)'}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={admEmail}
                    onChange={(e) => setAdmEmail(e.target.value)}
                    placeholder="admin@mans.edu.eg"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'اسم المستخدم *' : 'Username *'}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={admUsername}
                    onChange={(e) =>
                      setAdmUsername(e.target.value.replace(/[^a-zA-Z0-9._@-]/g, '').toLowerCase())
                    }
                    placeholder="coordinator_1"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingAdmin
                      ? ar
                        ? 'كلمة مرور جديدة (اتركه فارغاً للإبقاء على الحالية)'
                        : 'New Password (leave blank to keep current)'
                      : ar
                        ? 'كلمة المرور * (8 أحرف على الأقل)'
                        : 'Password * (min 8 chars)'}
                  </label>
                  <input
                    type="password"
                    required={!editingAdmin}
                    minLength={editingAdmin ? 0 : 8}
                    dir="ltr"
                    value={admPassword}
                    onChange={(e) => setAdmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              {/* Permissions Matrix */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">
                    {ar ? 'الصلاحيات الممنوحة في الإعدادات والمؤشرات' : 'Granted Settings & KPIs Permissions'}
                  </h4>
                  {!editingAdmin?.isSuperAdmin && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setAdmPermissions({ ...FULL_ADMIN_PERMISSIONS })}
                        className="text-teal-800 hover:underline font-semibold"
                      >
                        {ar ? 'تحديد الكل' : 'Select All'}
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setAdmPermissions({ ...EMPTY_PERMISSIONS })}
                        className="text-slate-600 hover:underline"
                      >
                        {ar ? 'إلغاء الكل' : 'Clear All'}
                      </button>
                    </div>
                  )}
                </div>

                {editingAdmin?.isSuperAdmin ? (
                  <p className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
                    {ar
                      ? 'هذا الحساب هو المدير الرئيسي للنظام ويمتلك كافة الصلاحيات بشكل دائم.'
                      : 'This is the primary Super Administrator account and retains full permissions.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {PERMISSION_META.map((perm) => {
                      const checked = admPermissions[perm.key];
                      const lockedSelf =
                        editingAdmin?.id === currentUserId &&
                        perm.key === 'manageAccounts';
                      return (
                        <label
                          key={perm.key}
                          className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                            checked
                              ? 'bg-white border-teal-600 text-teal-950'
                              : 'bg-white/60 border-slate-200 text-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={lockedSelf}
                            onChange={(e) =>
                              setAdmPermissions((prev) => ({
                                ...prev,
                                [perm.key]: e.target.checked,
                              }))
                            }
                            className="w-4 h-4 accent-teal-800 rounded shrink-0"
                          />
                          <span>{ar ? perm.ar : perm.en}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="px-5 py-2 text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg"
                >
                  {savingAdmin
                    ? ar
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : editingAdmin
                      ? ar
                        ? 'حفظ التعديلات'
                        : 'Save Changes'
                      : ar
                        ? 'إنشاء الحساب'
                        : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT APPLICANT ACCOUNT ================= */}
      {editingApplicant && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-8 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-teal-800" />
                <span>{ar ? 'تعديل حساب المتقدم وكلمة المرور' : 'Edit Applicant Account'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingApplicant(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveApplicant} className="p-5 space-y-3.5">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'الاسم الكامل *' : 'Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={appFullName}
                  onChange={(e) => setAppFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'اسم المستخدم (يجب أن يكون بريداً إلكترونياً) *' : 'Username (Must be Email) *'}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={appEmail}
                  onChange={(e) => setAppEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'نوع الهوية' : 'ID Type'}
                  </label>
                  <select
                    value={appIdType}
                    onChange={(e) => setAppIdType(e.target.value as IdType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="national_id">{ar ? 'رقم قومي' : 'National ID'}</option>
                    <option value="passport">{ar ? 'جواز سفر' : 'Passport'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {appIdType === 'national_id'
                      ? ar
                        ? 'الرقم القومي (14 رقم إنجليزي)'
                        : 'National ID (14 digits)'
                      : ar
                        ? 'رقم جواز السفر (إنجليزي)'
                        : 'Passport Number'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={appIdNum}
                    onChange={(e) =>
                      setAppIdNum(
                        appIdType === 'national_id'
                          ? e.target.value.replace(/[^0-9]/g, '').slice(0, 14)
                          : e.target.value.replace(/[^A-Za-z0-9\-/]/g, '').slice(0, 30),
                      )
                    }
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'اسم الجامعة' : 'University Name'}
                  </label>
                  <input
                    type="text"
                    value={appUniv}
                    onChange={(e) => setAppUniv(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ar ? 'رقم الهاتف' : 'Phone'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={appPhone}
                    onChange={(e) => setAppPhone(e.target.value.replace(/[^0-9+\-\s]/g, ''))}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar
                    ? 'تعيين كلمة مرور جديدة (اختياري — اتركه فارغاً للإبقاء على الحالية)'
                    : 'Reset Password (optional — leave blank to keep current)'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={appNewPassword}
                  onChange={(e) => setAppNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={appVerified}
                  onChange={(e) => setAppVerified(e.target.checked)}
                  className="w-4 h-4 accent-teal-800 rounded"
                />
                <span>
                  {ar
                    ? 'تفعيل البريد الإلكتروني للحساب (السماح بتسجيل الدخول مباشرة)'
                    : 'Email Verified (allow immediate sign-in)'}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingApplicant(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingApplicant}
                  className="px-5 py-2 text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg"
                >
                  {savingApplicant
                    ? ar
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : ar
                      ? 'حفظ التعديلات'
                      : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLICANT PROFILE VIEWER ================= */}
      {viewingApplicant && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-8 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserIcon className="w-4 h-4 text-teal-800" />
                <span>
                  {ar ? 'ملف البروفايل الكامل للمتقدم' : 'Applicant Full Profile'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setViewingApplicant(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <span className="text-slate-500 block">{ar ? 'الاسم الرباعي' : 'Full Name'}</span>
                  <span className="font-bold text-slate-900">{viewingApplicant.fullName}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">
                    {ar ? 'اسم المستخدم (البريد الإلكتروني)' : 'Username (Email)'}
                  </span>
                  <span className="font-mono-tabular font-semibold text-slate-900" dir="ltr">
                    {viewingApplicant.email}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">
                    {viewingApplicant.idType === 'passport'
                      ? ar
                        ? 'رقم جواز السفر'
                        : 'Passport'
                      : ar
                        ? 'الرقم القومي'
                        : 'National ID'}
                  </span>
                  <span className="font-mono-tabular font-semibold text-slate-900" dir="ltr">
                    {viewingApplicant.nationalIdOrPassport || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{ar ? 'الجامعة' : 'University'}</span>
                  <span className="font-semibold text-slate-900">
                    {viewingApplicant.universityName ||
                      viewingApplicant.latestApplication?.universityName ||
                      '—'}
                  </span>
                </div>
              </div>

              {viewingApplicant.latestApplication ? (
                <div className="space-y-3">
                  <h4 className="font-bold text-slate-900 border-b border-slate-200 pb-2">
                    {ar
                      ? `بيانات آخر استمارة مرسلة (${viewingApplicant.latestApplication.referenceCode})`
                      : `Latest Submitted Application (${viewingApplicant.latestApplication.referenceCode})`}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 border border-slate-200 rounded-lg">
                      <span className="text-slate-500 block">{ar ? 'محل الإقامة' : 'Residence'}</span>
                      <span className="font-semibold text-slate-900">
                        {viewingApplicant.latestApplication.residenceAddress || '—'}
                      </span>
                    </div>
                    <div className="p-3 border border-slate-200 rounded-lg">
                      <span className="text-slate-500 block">{ar ? 'رقم الموبايل' : 'Mobile'}</span>
                      <span className="font-mono-tabular font-semibold text-slate-900" dir="ltr">
                        {viewingApplicant.latestApplication.mobilePhone}
                      </span>
                    </div>
                    <div className="p-3 border border-slate-200 rounded-lg">
                      <span className="text-slate-500 block">
                        {ar ? 'سنة التخرج والتقدير' : 'Graduation & Grade'}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {viewingApplicant.latestApplication.graduationYear} —{' '}
                        {GRADE_LABELS[viewingApplicant.latestApplication.grade]?.[lang]}
                      </span>
                    </div>
                    <div className="p-3 border border-slate-200 rounded-lg">
                      <span className="text-slate-500 block">
                        {ar ? 'المجموع التراكمي والنسبة' : 'Cumulative Total & %'}
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {viewingApplicant.latestApplication.cumulativeTotal} (
                        {viewingApplicant.latestApplication.cumulativePercentage})
                      </span>
                    </div>
                  </div>

                  <div className="p-3 border border-slate-200 rounded-lg space-y-1.5">
                    <span className="text-slate-500 block font-semibold">
                      {ar ? 'التخصصات المطلوبة' : 'Requested Specialties'}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {viewingApplicant.latestApplication.requestedSpecialties.map((r, i) => {
                        const sp = SPECIALTY_BY_ID[r.specialtyId];
                        return (
                          <span
                            key={i}
                            className="px-2.5 py-1 rounded bg-teal-50 text-teal-950 border border-teal-200 font-semibold"
                          >
                            {sp ? (ar ? sp.nameAr : sp.nameEn) : r.specialtyId} ({r.startDate} →{' '}
                            {r.endDate})
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-slate-500 text-center py-4">
                  {ar
                    ? 'لم يقم هذا المتقدم بإرسال أية استمارات تقديم حتى الآن.'
                    : 'This applicant has not submitted any applications yet.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
