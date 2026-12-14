import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FlaskConical,
  Globe,
  KeyRound,
  LogIn,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ApplicationFormPage } from './components/ApplicationFormPage';
import { AuthModal } from './components/AuthModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { DatabaseAdminPage } from './components/DatabaseAdminPage';
import { DemoDataPage } from './components/DemoDataPage';
import { KpisPage } from './components/KpisPage';
import { MyApplicationsPage } from './components/MyApplicationsPage';
import {
  AdminAccessRequiredCard,
  SettingsPage,
} from './components/SettingsPage';
import { TraineesPage } from './components/TraineesPage';
import { UI_TEXT } from './data/translations';
import {
  DEFAULT_PORTAL_SETTINGS,
  fetchAllApplications,
  fetchAuthStatus,
  fetchCurrentUser,
  fetchPortalSettings,
  logoutAccount,
} from './services/apiService';
import {
  FULL_ADMIN_PERMISSIONS,
  type AdminPermissions,
  type AuthStatusInfo,
  type AuthUser,
  type InternshipApplication,
  type Language,
  type PortalSettings,
} from './types/portal';

type PortalRoute = 'home' | 'applicant' | 'admin';

type PageId =
  | 'form'
  | 'my_apps'
  | 'settings'
  | 'trainees'
  | 'kpis'
  | 'database'
  | 'demo_data';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('muh_lang');
    return saved === 'en' ? 'en' : 'ar';
  });
  const [route, setRoute] = useState<PortalRoute>(() => {
    const path = window.location.pathname.replace(/\/$/, '') || '/';
    return path === '/admin' ? 'admin' : path === '/applicant' ? 'applicant' : 'home';
  });
  const [page, setPage] = useState<PageId>(() =>
    window.location.pathname.replace(/\/$/, '') === '/admin' ? 'settings' : 'form',
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth & Neon DB Status State
  const [authReady, setAuthReady] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusInfo>({
    databaseConfigured: true,
    adminConfigured: false,
    hasEnvAdminPasscode: false,
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [editingApplication, setEditingApplication] =
    useState<InternshipApplication | null>(null);
  const [authModalMode, setAuthModalMode] = useState<
    'applicant_login' | 'applicant_register' | 'admin'
  >('applicant_login');

  const isAdmin = user?.role === 'admin';
  const adminPerms: AdminPermissions | null = isAdmin
    ? user?.permissions || FULL_ADMIN_PERMISSIONS
    : null;
  const canAccessSettings = Boolean(
    adminPerms &&
      (adminPerms.manageWindowSettings ||
        adminPerms.manageAvailability ||
        adminPerms.manageCapacity ||
        adminPerms.manageAccounts),
  );
  const canAccessTrainees = Boolean(adminPerms?.manageTrainees);
  const canAccessKpis = Boolean(adminPerms?.viewKpis);
  const canAccessDatabase = Boolean(adminPerms?.manageDatabase);
  const canAccessDemoData = Boolean(adminPerms?.manageDemoData);

  // Portal Settings & Admin Applications Data
  const [portalSettings, setPortalSettings] = useState<PortalSettings>(
    DEFAULT_PORTAL_SETTINGS,
  );
  const [allApplications, setAllApplications] = useState<
    InternshipApplication[]
  >([]);
  const [loadingApps, setLoadingApps] = useState(false);

  const t = UI_TEXT[lang];

  useEffect(() => {
    const titles = {
      home: lang === 'ar' ? 'بوابة التدريب الإلزامي | كلية الطب - جامعة المنصورة' : 'Mandatory Internship Portal | Mansoura University',
      applicant: lang === 'ar' ? 'بوابة المتقدمين للتدريب الإلزامي | كلية الطب - جامعة المنصورة' : 'Intern Applicant Portal | Mansoura University',
      admin: lang === 'ar' ? 'نظام إدارة التدريب الإلزامي | كلية الطب - جامعة المنصورة' : 'Internship Administration System | Mansoura University',
    };
    document.title = titles[route];
  }, [route, lang]);

  // Sync RTL/LTR & document lang
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('muh_lang', lang);
  }, [lang]);

  const navigateRoute = useCallback((nextRoute: PortalRoute, replace = false) => {
    const nextPath = nextRoute === 'home' ? '/' : `/${nextRoute}`;
    if (window.location.pathname !== nextPath) {
      if (replace) window.history.replaceState({}, '', nextPath);
      else window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
    setMobileMenuOpen(false);
    if (nextRoute === 'applicant') setPage('form');
    if (nextRoute === 'admin') setPage('settings');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname.replace(/\/$/, '') || '/';
      const nextRoute: PortalRoute = path === '/admin' ? 'admin' : path === '/applicant' ? 'applicant' : 'home';
      setRoute(nextRoute);
      setPage(nextRoute === 'admin' ? 'settings' : 'form');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    if (user.role === 'admin' && route === 'applicant') navigateRoute('admin', true);
    if (user.role !== 'admin' && route === 'admin') navigateRoute('applicant', true);
  }, [authReady, user, route, navigateRoute]);

  useEffect(() => {
    if (!authReady || !isAdmin || route !== 'admin' || page !== 'settings' || canAccessSettings) return;
    const firstAllowedPage: PageId | null = canAccessTrainees ? 'trainees'
      : canAccessKpis ? 'kpis'
      : canAccessDatabase ? 'database'
      : canAccessDemoData ? 'demo_data'
      : null;
    if (firstAllowedPage) setPage(firstAllowedPage);
  }, [authReady, isAdmin, route, page, canAccessSettings, canAccessTrainees, canAccessKpis, canAccessDatabase, canAccessDemoData]);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        databaseConfigured: false,
        adminConfigured: false,
        hasEnvAdminPasscode: false,
      });
    }
  }, []);

  // Load auth status & global portal settings on mount
  useEffect(() => {
    let active = true;
    async function init() {
      await refreshAuthStatus();
      try {
        const cfg = await fetchPortalSettings();
        if (active) setPortalSettings(cfg);
      } catch {
        if (active) setPortalSettings(DEFAULT_PORTAL_SETTINGS);
      } finally {
        if (active) setAuthReady(true);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [refreshAuthStatus]);

  const refreshCurrentUser = useCallback(async () => {
    try {
      const fresh = await fetchCurrentUser();
      setUser(fresh);
    } catch {
      // Ignore if session expired
    }
  }, []);

  useEffect(() => {
    if (authReady) void refreshCurrentUser();
  }, [authReady, refreshCurrentUser]);

  const loadAdminApplications = useCallback(async () => {
    if (!isAdmin || (!canAccessTrainees && !canAccessKpis)) return;
    setLoadingApps(true);
    try {
      const list = await fetchAllApplications();
      setAllApplications(list);
    } finally {
      setLoadingApps(false);
    }
  }, [isAdmin, canAccessTrainees, canAccessKpis]);

  useEffect(() => {
    if (authReady && isAdmin && (page === 'trainees' || page === 'kpis')) {
      void loadAdminApplications();
    }
  }, [authReady, isAdmin, page, loadAdminApplications]);

  const openSignInModal = (
    mode: 'applicant_login' | 'applicant_register' | 'admin' = 'applicant_login',
  ) => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleSignOut = () => {
    logoutAccount();
    setUser(null);
    setAllApplications([]);
    setEditingApplication(null);
    setPage('form');
    if (route === 'admin') navigateRoute('home', true);
  };

  const handleNavigate = (nextPage: PageId) => {
    if (nextPage !== 'form') {
      setEditingApplication(null);
    }
    setPage(nextPage);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pageBreadcrumbLabel: Record<PageId, string> = {
    form: t.navForm,
    my_apps: t.navMyApps,
    settings: t.navSettings,
    trainees: t.navTrainees,
    kpis: t.navKpis,
    database: t.navDatabase,
    demo_data: t.navDemoData,
  };

  const applicantNavItems: Array<{
    id: PageId;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'form',
      label: t.navForm,
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'my_apps',
      label: t.navMyApps,
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
    },
  ];

  const allAdminNavItems: Array<{
    id: PageId;
    label: string;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      id: 'settings',
      label: t.navSettings,
      icon: <Settings className="w-4 h-4 shrink-0" />,
      allowed: isAdmin && canAccessSettings,
    },
    {
      id: 'trainees',
      label: t.navTrainees,
      icon: <Users className="w-4 h-4 shrink-0" />,
      allowed: isAdmin && canAccessTrainees,
    },
    {
      id: 'kpis',
      label: t.navKpis,
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      allowed: isAdmin && canAccessKpis,
    },
    {
      id: 'database',
      label: t.navDatabase,
      icon: <Database className="w-4 h-4 shrink-0" />,
      allowed: isAdmin && canAccessDatabase,
    },
    {
      id: 'demo_data',
      label: t.navDemoData,
      icon: <FlaskConical className="w-4 h-4 shrink-0" />,
      allowed: isAdmin && canAccessDemoData,
    },
  ];
  const adminNavItems = allAdminNavItems.filter((item) => item.allowed);

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-white">
      {/* Institutional Brand */}
      <div className="px-5 py-5 border-b border-slate-200 flex items-center gap-3">
        <div
          className="w-10 h-10 rounded-lg bg-teal-800 text-white flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v18" />
            <path d="M5 12h14" />
            <rect x="3" y="3" width="18" height="18" rx="4" />
          </svg>
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 truncate">
            {t.brandShort}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {lang === 'ar' ? 'التدريب الإلزامي' : 'Internship Portal'}
          </div>
        </div>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
        {route === 'applicant' && <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-bold text-slate-400">
            {t.applicantSection}
          </div>
          {applicantNavItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>}

        {route === 'admin' && <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-bold text-slate-400">
            {t.adminSection}
          </div>
          {adminNavItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>}
      </nav>

      {/* Sidebar Footer: Language Switcher & Account */}
      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setLang('ar')}
            className={`py-1.5 text-xs font-bold rounded-md transition-colors ${
              lang === 'ar'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            العربية
          </button>
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`py-1.5 text-xs font-bold rounded-md transition-colors ${
              lang === 'en'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            English
          </button>
        </div>

        {user ? (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-900 flex items-center justify-center text-xs font-bold shrink-0">
                {(user.fullName || user.email || 'U').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {user.fullName || user.email}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {isAdmin ? t.adminRole : t.applicantRole}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setChangePasswordOpen(true)}
                className="inline-flex items-center justify-center gap-1 px-2 py-2 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'ar' ? 'كلمة المرور' : 'Password'}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center justify-center gap-1 px-2 py-2 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>{t.signOut}</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openSignInModal(route === 'admin' ? 'admin' : 'applicant_login')}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{t.signInGoogle}</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Non-blocking Neon Database Configuration Notice */}
      {authReady && !authStatus.databaseConfigured && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2.5 text-xs flex items-center justify-center gap-2">
          <Database className="w-4 h-4 shrink-0 text-amber-800" />
          <span>
            {lang === 'ar'
              ? 'لربط قاعدة بيانات Neon: افتح Settings → Secrets وأضف متغير DATABASE_URL بقيمة Connection String.'
              : 'To connect your Neon database: open Settings → Secrets and set DATABASE_URL to your Neon connection string.'}
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        {route !== 'home' && <aside className="hidden lg:block w-[264px] shrink-0 border-e border-slate-200 sticky top-0 h-screen">
          <SidebarContent />
        </aside>}

        {/* Mobile Drawer Sidebar */}
        {route !== 'home' && mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-[272px] h-full border-e border-slate-200 bg-white relative z-10">
              <div className="absolute top-4 end-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900"
                  aria-label={t.close}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <SidebarContent />
            </div>
            <div
              className="flex-1 bg-slate-950/50"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar */}
          <header className="min-h-14 py-2 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className={`lg:hidden ${route === 'home' ? 'hidden' : ''} p-2 -ms-2 text-slate-600 hover:text-slate-900 rounded-lg`}
                aria-label="Menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
                <span className="font-bold text-slate-900 leading-tight shrink-0">
                  {lang === 'ar' ? (
                    <>
                      الإدارة المركزية للتدريب الإلزامي
                      <br />
                      <span className="text-[11px] sm:text-xs font-semibold text-teal-800">
                        كلية الطب - جامعة المنصورة
                      </span>
                    </>
                  ) : (
                    <>
                      Central Administration for Mandatory Training
                      <br />
                      <span className="text-[11px] sm:text-xs font-semibold text-teal-800">
                        Faculty of Medicine - Mansoura University
                      </span>
                    </>
                  )}
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="text-slate-600 truncate">
                  {route === 'applicant' ? (lang === 'ar' ? 'بوابة المتقدمين للتدريب الإلزامي' : 'Intern Applicant Portal') : route === 'admin' ? (lang === 'ar' ? 'نظام إدارة التدريب الإلزامي' : 'Internship Administration System') : pageBreadcrumbLabel[page]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
              </button>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6">
            {route === 'home' ? (
              <div className="max-w-5xl mx-auto py-10 sm:py-16">
                <div className="text-center mb-10">
                  <div className="mx-auto mb-5 w-16 h-16 rounded-2xl bg-teal-800 text-white flex items-center justify-center shadow-sm">
                    <ClipboardList className="w-8 h-8" />
                  </div>
                  <p className="text-sm font-bold text-teal-800 mb-2">كلية الطب – جامعة المنصورة</p>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">بوابة التدريب الإلزامي</h1>
                  <p className="text-slate-500 mt-3">يرجى اختيار البوابة المناسبة للمتابعة</p>
                </div>
                <div className="grid md:grid-cols-2 gap-5 max-w-3xl mx-auto">
                  <button type="button" onClick={() => navigateRoute('applicant')} className="text-start bg-white border border-slate-200 hover:border-teal-500 hover:shadow-lg rounded-2xl p-6 sm:p-8 transition-all group">
                    <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center mb-5"><FileSpreadsheet className="w-6 h-6" /></div>
                    <h2 className="text-lg font-extrabold text-slate-900 mb-2">بوابة المتقدمين</h2>
                    <p className="text-sm text-slate-500 leading-6">تقديم طلب التدريب الإلزامي، إنشاء حساب، ومتابعة حالة الطلب.</p>
                    <span className="inline-flex mt-6 text-sm font-bold text-teal-800 group-hover:gap-3 gap-2 transition-all">الدخول إلى بوابة المتقدمين <span aria-hidden="true">←</span></span>
                  </button>
                  <button type="button" onClick={() => navigateRoute('admin')} className="text-start bg-white border border-slate-200 hover:border-blue-500 hover:shadow-lg rounded-2xl p-6 sm:p-8 transition-all group">
                    <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center mb-5"><ShieldCheck className="w-6 h-6" /></div>
                    <h2 className="text-lg font-extrabold text-slate-900 mb-2">بوابة الإدارة</h2>
                    <p className="text-sm text-slate-500 leading-6">الدخول المخصص لأفراد الإدارة لإدارة الطلبات والمتدربين والإعدادات.</p>
                    <span className="inline-flex mt-6 text-sm font-bold text-blue-800 group-hover:gap-3 gap-2 transition-all">الدخول إلى بوابة الإدارة <span aria-hidden="true">←</span></span>
                  </button>
                </div>
              </div>
            ) : !authReady ? (
              <div className="max-w-5xl mx-auto py-12 space-y-4">
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
              </div>
            ) : (
              <>
                {route === 'applicant' && page === 'form' && (
                  <ApplicationFormPage
                    lang={lang}
                    user={user}
                    isAdmin={isAdmin}
                    portalSettings={portalSettings}
                    editingApplication={editingApplication}
                    onCancelEdit={() => {
                      setEditingApplication(null);
                      handleNavigate('my_apps');
                    }}
                    onOpenRevision={(app) => {
                      setEditingApplication(app);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onSignIn={() => openSignInModal('applicant_login')}
                    onSubmitted={() => {
                      setEditingApplication(null);
                      handleNavigate('my_apps');
                    }}
                  />
                )}

                {route === 'applicant' && page === 'my_apps' && (
                  <MyApplicationsPage
                    lang={lang}
                    user={user}
                    onSignIn={() => openSignInModal('applicant_login')}
                    onGoToForm={() => {
                      setEditingApplication(null);
                      handleNavigate('form');
                    }}
                    onEditApplication={(app) => {
                      setEditingApplication(app);
                      setPage('form');
                      setMobileMenuOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  />
                )}

                {route === 'admin' && page === 'settings' &&
                  (isAdmin && user && canAccessSettings ? (
                    <SettingsPage
                      lang={lang}
                      adminEmail={user.email || user.username || user.uid}
                      currentUserId={user.uid}
                      permissions={adminPerms || undefined}
                      portalSettings={portalSettings}
                      onSettingsUpdated={setPortalSettings}
                      onSelfUpdated={refreshCurrentUser}
                    />
                  ) : (
                    <AdminAccessRequiredCard
                      lang={lang}
                      signedIn={Boolean(user)}
                      onSignIn={() => openSignInModal('admin')}
                    />
                  ))}

                {route === 'admin' && page === 'trainees' &&
                  (isAdmin && user && canAccessTrainees ? (
                    <TraineesPage
                      lang={lang}
                      adminUid={user.uid}
                      adminEmail={user.email || user.username || user.uid}
                      applications={allApplications}
                      loading={loadingApps}
                      onRefresh={loadAdminApplications}
                    />
                  ) : (
                    <AdminAccessRequiredCard
                      lang={lang}
                      signedIn={Boolean(user)}
                      onSignIn={() => openSignInModal('admin')}
                    />
                  ))}

                {route === 'admin' && page === 'kpis' &&
                  (isAdmin && user && canAccessKpis ? (
                    <KpisPage
                      lang={lang}
                      applications={allApplications}
                      loading={loadingApps}
                    />
                  ) : (
                    <AdminAccessRequiredCard
                      lang={lang}
                      signedIn={Boolean(user)}
                      onSignIn={() => openSignInModal('admin')}
                    />
                  ))}

                {route === 'admin' && page === 'database' &&
                  (isAdmin && user && canAccessDatabase ? (
                    <DatabaseAdminPage
                      lang={lang}
                      onDataChanged={() => {
                        void loadAdminApplications();
                      }}
                    />
                  ) : (
                    <AdminAccessRequiredCard
                      lang={lang}
                      signedIn={Boolean(user)}
                      onSignIn={() => openSignInModal('admin')}
                    />
                  ))}

                {route === 'admin' && page === 'demo_data' &&
                  (isAdmin && user && canAccessDemoData ? (
                    <DemoDataPage
                      lang={lang}
                      onDataChanged={() => {
                        void loadAdminApplications();
                      }}
                    />
                  ) : (
                    <AdminAccessRequiredCard
                      lang={lang}
                      signedIn={Boolean(user)}
                      onSignIn={() => openSignInModal('admin')}
                    />
                  ))}
              </>
            )}
          </main>

          {/* Quiet Institutional Footer */}
          <footer className="border-t border-slate-200 bg-white px-6 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>{t.brandFull}</span>
            <span className="font-mono-tabular">
              © {new Date().getFullYear()} Mansoura University
            </span>
          </footer>
        </div>
      </div>

      {/* Bilingual Intern & Admin Authentication Modal */}
      <AuthModal
        open={authModalOpen}
        lang={lang}
        authStatus={authStatus}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(nextUser) => {
          setUser(nextUser);
          navigateRoute(nextUser.role === 'admin' ? 'admin' : 'applicant', true);
        }}
        onRefreshStatus={refreshAuthStatus}
      />

      {/* Change Own Password Modal (Applicants & Admins) */}
      <ChangePasswordModal
        open={changePasswordOpen}
        lang={lang}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}
