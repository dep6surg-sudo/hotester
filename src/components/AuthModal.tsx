import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  KeyRound,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ApiError,
  checkRegistrationAvailability,
  claimFirstAdmin,
  confirmPasswordReset,
  loginAccount,
  registerApplicant,
  requestPasswordReset,
  resendVerificationOtp,
  verifyEmailOtp,
  type MailFallbackReason,
} from '../services/apiService';
import type { AuthStatusInfo, AuthUser, IdType, Language } from '../types/portal';

interface AuthModalProps {
  open: boolean;
  lang: Language;
  authStatus: AuthStatusInfo;
  initialMode?: 'applicant_login' | 'applicant_register' | 'admin';
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onRefreshStatus: () => Promise<void>;
}

type ModalView =
  | 'applicant_login'
  | 'applicant_register'
  | 'admin'
  | 'verify_otp'
  | 'forgot_request'
  | 'forgot_confirm';

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  lang,
  authStatus,
  initialMode = 'applicant_login',
  onClose,
  onAuthenticated,
  onRefreshStatus,
}) => {
  const [view, setView] = useState<ModalView>(initialMode);
  const [fullName, setFullName] = useState('');
  const [idType, setIdType] = useState<IdType>('national_id');
  const [nationalIdOrPassport, setNationalIdOrPassport] = useState('');
  const [universityName, setUniversityName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // OTP & Reset states
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<'smtp' | 'resend' | 'preview'>('smtp');
  const [fallbackReason, setFallbackReason] = useState<MailFallbackReason | undefined>(
    undefined,
  );
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  // Real-time duplicate availability checks during registration
  const [nationalIdExists, setNationalIdExists] = useState(false);
  const [emailExists, setEmailExists] = useState(false);
  const [checkingNationalId, setCheckingNationalId] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);

  useEffect(() => {
    if (open) {
      setView(initialMode);
      setError(null);
      setInfoBanner(null);
      setPreviewOtp(null);
      setOtpCode('');
      setConfirmEmail('');
      setNationalIdExists(false);
      setEmailExists(false);
    }
  }, [open, initialMode]);

  // Debounced live check for National ID / Passport during registration
  useEffect(() => {
    if (!open || view !== 'applicant_register' || !authStatus.databaseConfigured) {
      setNationalIdExists(false);
      setCheckingNationalId(false);
      return;
    }
    const clean = nationalIdOrPassport.trim();
    const isComplete =
      (idType === 'national_id' && /^[0-9]{14}$/.test(clean)) ||
      (idType === 'passport' && /^[A-Za-z0-9\-/]{5,30}$/.test(clean));

    if (!isComplete) {
      setNationalIdExists(false);
      setCheckingNationalId(false);
      return;
    }

    let cancelled = false;
    setCheckingNationalId(true);
    const timer = window.setTimeout(() => {
      checkRegistrationAvailability({ nationalIdOrPassport: clean })
        .then((res) => {
          if (!cancelled) {
            setNationalIdExists(Boolean(res.nationalIdExists));
          }
        })
        .catch(() => {
          if (!cancelled) setNationalIdExists(false);
        })
        .finally(() => {
          if (!cancelled) setCheckingNationalId(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, view, idType, nationalIdOrPassport, authStatus.databaseConfigured]);

  // Debounced live check for Email during registration
  useEffect(() => {
    if (!open || view !== 'applicant_register' || !authStatus.databaseConfigured) {
      setEmailExists(false);
      setCheckingEmail(false);
      return;
    }
    const cleanEmail = identifier.trim().toLowerCase();
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

    if (!isValidEmail) {
      setEmailExists(false);
      setCheckingEmail(false);
      return;
    }

    let cancelled = false;
    setCheckingEmail(true);
    const timer = window.setTimeout(() => {
      checkRegistrationAvailability({ email: cleanEmail })
        .then((res) => {
          if (!cancelled) {
            setEmailExists(Boolean(res.emailExists));
          }
        })
        .catch(() => {
          if (!cancelled) setEmailExists(false);
        })
        .finally(() => {
          if (!cancelled) setCheckingEmail(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, view, identifier, authStatus.databaseConfigured]);

  if (!open) return null;

  const ar = lang === 'ar';
  const isFirstAdminClaim =
    view === 'admin' &&
    authStatus.databaseConfigured &&
    !authStatus.adminConfigured &&
    !authStatus.hasEnvAdminPasscode;

  const handleMainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoBanner(null);

    if (view === 'applicant_register') {
      const parts = fullName.trim().replace(/\s+/g, ' ').split(' ').filter((p) => p.length >= 2);
      if (parts.length < 4) {
        setError(
          ar
            ? 'يرجى إدخال الاسم رباعياً كاملاً (4 مقاطع على الأقل).'
            : 'Please enter your full quadruple name (4 name parts).',
        );
        return;
      }
      if (idType === 'national_id' && !/^[0-9]{14}$/.test(nationalIdOrPassport.trim())) {
        setError(
          ar
            ? 'الرقم القومي يجب أن يتكون من 14 رقماً إنجليزياً فقط (0-9).'
            : 'National ID must be exactly 14 English digits (0-9).',
        );
        return;
      }
      if (idType === 'passport' && !/^[A-Za-z0-9\-/]{5,30}$/.test(nationalIdOrPassport.trim())) {
        setError(
          ar
            ? 'رقم جواز السفر يجب أن يكون بحروف وأرقام إنجليزية فقط.'
            : 'Passport number must use English letters and digits only.',
        );
        return;
      }
      if (nationalIdExists) {
        setError(
          idType === 'national_id'
            ? ar
              ? 'الرقم القومي مسجل من قبل.'
              : 'This National ID is already registered.'
            : ar
              ? 'رقم جواز السفر مسجل من قبل.'
              : 'This passport number is already registered.',
        );
        return;
      }
      if (emailExists) {
        setError(
          ar
            ? 'البريد الإلكتروني مسجل من قبل.'
            : 'This email address is already registered.',
        );
        return;
      }
      if (confirmEmail.trim().toLowerCase() !== identifier.trim().toLowerCase()) {
        setError(
          ar
            ? 'البريد الإلكتروني وتأكيد البريد الإلكتروني غير متطابقين.'
            : 'Email and confirm email do not match.',
        );
        return;
      }
      if (password.length < 8) {
        setError(
          ar
            ? 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'
            : 'Password must be at least 8 characters.',
        );
        return;
      }
      if (password !== confirmPassword) {
        setError(
          ar ? 'كلمة المرور وتأكيد كلمة المرور غير متطابقتين.' : 'Passwords do not match.',
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      if (view === 'applicant_register') {
        const regRes = await registerApplicant({
          fullName: fullName.trim().replace(/\s+/g, ' '),
          idType,
          nationalIdOrPassport: nationalIdOrPassport.trim(),
          universityName: universityName.trim(),
          email: identifier.trim().toLowerCase(),
          confirmEmail: confirmEmail.trim().toLowerCase(),
          password,
          confirmPassword,
        });
        onAuthenticated(regRes.user);
        setPassword('');
        setConfirmPassword('');
        setConfirmEmail('');
        onClose();
        return;
      }

      if (isFirstAdminClaim) {
        const result = await claimFirstAdmin({
          fullName: fullName.trim(),
          email: identifier.trim(),
          password,
        });
        await onRefreshStatus();
        onAuthenticated(result.user);
        setPassword('');
        onClose();
        return;
      }

      const result = await loginAccount({
        identifier: identifier.trim(),
        password,
        asAdmin: view === 'admin',
      });
      onAuthenticated(result.user);
      setPassword('');
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_NOT_VERIFIED') {
          const targetEmail = identifier.trim().toLowerCase();
          setOtpEmail(targetEmail);
          setOtpCode('');
          setPreviewOtp(null);
          setError(
            ar
              ? 'هذا الحساب بانتظار تفعيل البريد الإلكتروني برمز التحقق (OTP). يمكنك إدخال الرمز أو طلب إعادة إرساله.'
              : 'Your account requires email OTP verification before signing in.',
          );
          setView('verify_otp');
          return;
        }
        if (err.code === 'DATABASE_NOT_CONFIGURED') {
          setError(
            ar
              ? 'يرجى إضافة رابط اتصال Neon في إعدادات Secrets باسم DATABASE_URL أولاً.'
              : 'Please configure DATABASE_URL (Neon connection string) in Secrets first.',
          );
        } else if (err.code === 'EMAIL_EXISTS') {
          setEmailExists(true);
          setError(
            ar
              ? 'البريد الإلكتروني مسجل من قبل. يرجى تسجيل الدخول أو استخدام بريد آخر.'
              : 'This email is already registered. Please sign in.',
          );
        } else if (err.code === 'EMAIL_MISMATCH') {
          setError(
            ar
              ? 'البريد الإلكتروني وتأكيد البريد الإلكتروني غير متطابقين.'
              : 'Email and confirm email do not match.',
          );
        } else if (err.code === 'NATIONAL_ID_EXISTS') {
          setNationalIdExists(true);
          setError(
            idType === 'national_id'
              ? ar
                ? 'الرقم القومي مسجل من قبل. لا يمكن تكرار التسجيل بنفس الرقم القومي.'
                : 'This National ID is already registered.'
              : ar
                ? 'رقم جواز السفر مسجل من قبل.'
                : 'This passport number is already registered.',
          );
        } else if (err.code === 'INVALID_QUADRUPLE_NAME') {
          setError(
            ar
              ? 'يرجى إدخال الاسم رباعياً كاملاً.'
              : 'Please enter your full quadruple name.',
          );
        } else if (err.code === 'WEAK_PASSWORD') {
          setError(
            ar
              ? 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'
              : 'Password must be at least 8 characters.',
          );
        } else if (err.code === 'PASSWORD_MISMATCH') {
          setError(
            ar ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.',
          );
        } else if (err.code === 'NOT_ADMIN') {
          setError(
            ar
              ? 'هذا الحساب لا يمتلك صلاحيات الإدارة.'
              : 'This account does not have administrator privileges.',
          );
        } else {
          setError(
            ar
              ? 'بيانات الدخول غير صحيحة. يرجى التحقق والمحاولة مجدداً.'
              : err.message || 'Invalid credentials. Please try again.',
          );
        }
      } else {
        setError(ar ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await verifyEmailOtp({
        email: otpEmail,
        otpCode: otpCode.trim(),
      });
      onAuthenticated(res.user);
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'OTP_EXPIRED') {
          setError(
            ar
              ? 'انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد.'
              : 'Verification code expired. Please request a new one.',
          );
        } else if (err.code === 'TOO_MANY_ATTEMPTS') {
          setError(
            ar
              ? 'تم تجاوز عدد المحاولات المسموح بها. يرجى طلب رمز تحقق جديد.'
              : 'Too many failed attempts. Please request a new code.',
          );
        } else {
          setError(
            ar ? 'رمز التحقق غير صحيح. يرجى المراجعة والمحاولة.' : err.message,
          );
        }
      } else {
        setError(ar ? 'تعذر التحقق من الرمز.' : 'Verification failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setInfoBanner(null);
    setResending(true);
    try {
      const res = await resendVerificationOtp(otpEmail);
      if (res.deliveryMode) setDeliveryMode(res.deliveryMode);
      setFallbackReason(res.fallbackReason);
      setPreviewOtp(res.previewOtp || null);
      setInfoBanner(
        ar
          ? 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني.'
          : 'A new verification code has been sent to your email.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? 'يرجى الانتظار قليلاً قبل إعادة الإرسال.'
            : 'Please wait briefly before resending.',
      );
    } finally {
      setResending(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoBanner(null);
    setSubmitting(true);
    try {
      const targetEmail = identifier.trim().toLowerCase();
      const res = await requestPasswordReset(targetEmail);
      setOtpEmail(targetEmail);
      if (res.deliveryMode) setDeliveryMode(res.deliveryMode);
      setFallbackReason(res.fallbackReason);
      setPreviewOtp(res.previewOtp || null);
      setOtpCode('');
      setNewResetPassword('');
      setConfirmResetPassword('');
      setView('forgot_confirm');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? 'تعذر إرسال رمز الاستعادة.'
            : 'Failed to send reset code.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newResetPassword.length < 8) {
      setError(
        ar
          ? 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.'
          : 'New password must be at least 8 characters.',
      );
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setError(
        ar ? 'تأكيد كلمة المرور غير متطابق.' : 'Passwords do not match.',
      );
      return;
    }
    setSubmitting(true);
    try {
      await confirmPasswordReset({
        email: otpEmail,
        otpCode: otpCode.trim(),
        newPassword: newResetPassword,
        confirmPassword: confirmResetPassword,
      });
      setIdentifier(otpEmail);
      setPassword('');
      setView('applicant_login');
      setInfoBanner(
        ar
          ? 'تم تعيين كلمة المرور الجديدة بنجاح. يمكنك الآن تسجيل الدخول.'
          : 'Your password has been reset. You can now sign in.',
      );
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'INVALID_OTP'
          ? ar
            ? 'رمز التحقق غير صحيح أو منتهي الصلاحية.'
            : 'Invalid or expired reset code.'
          : err instanceof Error
            ? err.message
            : ar
              ? 'تعذر إعادة تعيين كلمة المرور.'
              : 'Password reset failed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-8 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            {view === 'verify_otp'
              ? ar
                ? 'تفعيل الحساب عبر البريد الإلكتروني (OTP)'
                : 'Email OTP Verification'
              : view === 'forgot_request' || view === 'forgot_confirm'
                ? ar
                  ? 'استعادة كلمة المرور'
                  : 'Reset Forgotten Password'
                : ar
                  ? 'تسجيل الدخول إلى البوابة'
                  : 'Portal Sign In'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label={ar ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!authStatus.databaseConfigured && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 space-y-1.5">
              <div className="flex items-center gap-2 font-bold">
                <Database className="w-4 h-4 shrink-0" />
                <span>
                  {ar
                    ? 'قاعدة بيانات Neon غير مرتبطة بعد'
                    : 'Neon Database Not Connected Yet'}
                </span>
              </div>
              <p className="leading-relaxed">
                {ar
                  ? 'افتح لوحة الإعدادات (Settings → Secrets) وأضف المتغير DATABASE_URL بقيمة Connection String الخاصة بقاعدة بيانات Neon، ثم أعد المحاولة.'
                  : 'Open Settings → Secrets and add DATABASE_URL with your Neon PostgreSQL connection string, then try again.'}
              </p>
            </div>
          )}

          {/* Top Mode Tabs (only on main auth views) */}
          {(view === 'applicant_login' ||
            view === 'applicant_register' ||
            view === 'admin') && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => {
                  setView('applicant_login');
                  setError(null);
                  setInfoBanner(null);
                }}
                className={`py-2 font-bold rounded-md transition-colors ${
                  view === 'applicant_login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ar ? 'دخول متدرب' : 'Intern Login'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('applicant_register');
                  setError(null);
                  setInfoBanner(null);
                }}
                className={`py-2 font-bold rounded-md transition-colors ${
                  view === 'applicant_register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ar ? 'حساب جديد' : 'Register'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('admin');
                  setError(null);
                  setInfoBanner(null);
                }}
                className={`py-2 font-bold rounded-md transition-colors ${
                  view === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ar ? 'الإدارة' : 'Admin'}
              </button>
            </div>
          )}

          {infoBanner && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{infoBanner}</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* ================= VIEW: EMAIL VERIFICATION OTP ================= */}
          {view === 'verify_otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-950 space-y-1.5">
                <div className="flex items-center gap-2 font-bold">
                  <MailCheck className="w-4 h-4 text-teal-800 shrink-0" />
                  <span>
                    {ar
                      ? 'تم إرسال رمز التحقق (OTP) إلى بريدك الإلكتروني'
                      : 'Verification Code (OTP) Sent'}
                  </span>
                </div>
                <p>
                  {ar
                    ? `أدخل الرمز المكون من 6 أرقام المرسل إلى (${otpEmail}) لتفعيل حسابك.`
                    : `Enter the 6-digit code sent to (${otpEmail}) to activate your account.`}
                </p>
              </div>

              {deliveryMode === 'preview' && previewOtp && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 space-y-1.5">
                  <div className="font-bold">
                    {fallbackReason === 'resend_domain_unverified'
                      ? ar
                        ? 'ملاحظة: حساب Resend يعمل في الوضع التجريبي (يرسل خارجياً لبريد صاحب الحساب فقط حتى يتم توثيق نطاق مخصص في resend.com/domains وضبط MAIL_FROM، أو استخدام إعدادات SMTP):'
                        : 'Resend Sandbox Notice: External delivery to other recipients requires verifying a domain at resend.com/domains and setting MAIL_FROM (or configuring SMTP):'
                      : fallbackReason === 'provider_error'
                        ? ar
                          ? 'تعذر الإرسال عبر مزود البريد مؤقتاً — يمكنك إتمام التفعيل باستخدام الرمز المؤقت أدناه:'
                          : 'Email provider temporarily unavailable — complete verification using the temporary code below:'
                        : ar
                          ? 'وضع المعاينة (خدمة البريد SMTP/Resend غير مُعدّة في Secrets بعد):'
                          : 'Preview Mode (SMTP/Resend Secrets not configured yet):'}
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2">
                    <span>{ar ? 'رمز التحقق المؤقت:' : 'Temporary OTP Code:'}</span>
                    <span
                      className="font-mono-tabular text-base font-extrabold tracking-[0.2em] text-teal-900"
                      dir="ltr"
                    >
                      {previewOtp}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'رمز التحقق (6 أرقام بالإنجليزية)' : '6-Digit Verification Code'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  dir="ltr"
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                  }
                  placeholder="123456"
                  className="w-full px-4 py-3 text-center text-lg font-mono-tabular tracking-[0.35em] bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || otpCode.length !== 6}
                className="w-full py-2.5 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting
                  ? ar
                    ? 'جاري التحقق وتفعيل الحساب...'
                    : 'Verifying...'
                  : ar
                    ? 'تأكيد الرمز وتفعيل الحساب'
                    : 'Verify & Activate Account'}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  disabled={resending}
                  onClick={() => void handleResendVerification()}
                  className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  <span>{ar ? 'إعادة إرسال الرمز' : 'Resend OTP'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setView('applicant_login');
                    setError(null);
                  }}
                  className="text-slate-600 hover:text-slate-900 font-medium"
                >
                  {ar ? 'العودة لتسجيل الدخول' : 'Back to Sign In'}
                </button>
              </div>
            </form>
          )}

          {/* ================= VIEW: FORGOT PASSWORD STEP 1 ================= */}
          {view === 'forgot_request' && (
            <form onSubmit={handleForgotRequest} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {ar
                  ? 'أدخل البريد الإلكتروني المسجل لحسابك، وسنرسل لك رمز تحقق مكوناً من 6 أرقام لتعيين كلمة مرور جديدة.'
                  : 'Enter your registered email address and we will send a 6-digit verification code to reset your password.'}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'البريد الإلكتروني المسجل' : 'Registered Email Address'}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting
                  ? ar
                    ? 'جاري إرسال الرمز...'
                    : 'Sending code...'
                  : ar
                    ? 'إرسال رمز استعادة كلمة المرور'
                    : 'Send Password Reset Code'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setView('applicant_login');
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{ar ? 'العودة إلى تسجيل الدخول' : 'Back to Sign In'}</span>
              </button>
            </form>
          )}

          {/* ================= VIEW: FORGOT PASSWORD STEP 2 ================= */}
          {view === 'forgot_confirm' && (
            <form onSubmit={handleForgotConfirm} className="space-y-3.5">
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-950">
                {ar
                  ? `تم إرسال رمز الاستعادة إلى البريد: ${otpEmail}`
                  : `A reset code was sent to: ${otpEmail}`}
              </div>

              {deliveryMode === 'preview' && previewOtp && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 space-y-1.5">
                  {fallbackReason === 'resend_domain_unverified' && (
                    <div className="font-semibold text-[11px] leading-relaxed">
                      {ar
                        ? 'حساب Resend يعمل في الوضع التجريبي (يلزم توثيق نطاق مخصص في Resend أو إعداد SMTP للإرسال لأي بريد خارجي).'
                        : 'Resend is in testing mode (verify a domain in Resend or configure SMTP for arbitrary recipients).'}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {ar ? 'رمز الاستعادة المؤقت:' : 'Temporary Reset OTP:'}
                    </span>
                    <span
                      className="font-mono-tabular text-base font-extrabold tracking-[0.2em] text-teal-900"
                      dir="ltr"
                    >
                      {previewOtp}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'رمز التحقق (6 أرقام إنجليزية)' : '6-Digit Reset Code'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  dir="ltr"
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                  }
                  placeholder="123456"
                  className="w-full px-3.5 py-2.5 text-center font-mono-tabular tracking-[0.3em] bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'كلمة المرور الجديدة (8 أحرف على الأقل)' : 'New Password (min 8 chars)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  dir="ltr"
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {ar ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  dir="ltr"
                  value={confirmResetPassword}
                  onChange={(e) => setConfirmResetPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || otpCode.length !== 6}
                className="w-full py-2.5 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors"
              >
                {submitting
                  ? ar
                    ? 'جاري الحفظ...'
                    : 'Resetting...'
                  : ar
                    ? 'تعيين كلمة المرور الجديدة'
                    : 'Save New Password'}
              </button>
            </form>
          )}

          {/* ================= MAIN LOGIN / REGISTER / ADMIN FORM ================= */}
          {(view === 'applicant_login' ||
            view === 'applicant_register' ||
            view === 'admin') && (
            <>
              {isFirstAdminClaim && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-950 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" />
                  <span>
                    {ar
                      ? 'الإعداد الأول لحساب الإدارة: قم بإنشاء بريد وكلمة مرور مسئول الإدارة لأول مرة (أو أضف ADMIN_PASSCODE في Secrets). يُغلق هذا الإعداد تلقائياً بعد التفعيل.'
                      : 'First-Run Admin Setup: Create the initial administrator credentials (or set ADMIN_PASSCODE in Secrets). This setup locks automatically once claimed.'}
                  </span>
                </div>
              )}

              <form onSubmit={handleMainSubmit} className="space-y-3.5">
                {(view === 'applicant_register' || isFirstAdminClaim) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {view === 'applicant_register'
                        ? ar
                          ? 'الاسم رباعياً *'
                          : 'Full Quadruple Name *'
                        : ar
                          ? 'الاسم الكامل *'
                          : 'Full Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={150}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={
                        view === 'applicant_register'
                          ? ar
                            ? 'مثال: أحمد محمد عبد الرحمن السعيد'
                            : 'e.g. Ahmed Mohamed Abdelrahman Elsayed'
                          : ar
                            ? 'د. أحمد محمد ...'
                            : 'Dr. Ahmed Mohamed'
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                )}

                {view === 'applicant_register' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {ar ? 'نوع الهوية *' : 'ID Type *'}
                        </label>
                        <select
                          value={idType}
                          onChange={(e) => {
                            setIdType(e.target.value as IdType);
                            setNationalIdOrPassport('');
                          }}
                          className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                        >
                          <option value="national_id">
                            {ar ? 'رقم قومي (14 رقم)' : 'National ID (14 digits)'}
                          </option>
                          <option value="passport">
                            {ar ? 'جواز سفر' : 'Passport'}
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {idType === 'national_id'
                            ? ar
                              ? 'الرقم القومي (أرقام إنجليزية) *'
                              : 'National ID (English digits) *'
                            : ar
                              ? 'رقم جواز السفر (بالإنجليزية) *'
                              : 'Passport Number (English) *'}
                        </label>
                        <input
                          type="text"
                          required
                          dir="ltr"
                          inputMode={idType === 'national_id' ? 'numeric' : 'text'}
                          value={nationalIdOrPassport}
                          onChange={(e) => {
                            setNationalIdExists(false);
                            setNationalIdOrPassport(
                              idType === 'national_id'
                                ? e.target.value.replace(/[^0-9]/g, '').slice(0, 14)
                                : e.target.value.replace(/[^A-Za-z0-9\-/]/g, '').slice(0, 30),
                            );
                          }}
                          placeholder={
                            idType === 'national_id' ? '30101011234567' : 'A12345678'
                          }
                          aria-invalid={nationalIdExists}
                          className={`w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-white border rounded-lg focus:outline-none ${
                            nationalIdExists
                              ? 'border-red-500 focus:border-red-600 bg-red-50/40'
                              : 'border-slate-300 focus:border-teal-700'
                          }`}
                        />
                        {checkingNationalId && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {ar ? 'جاري التحقق من عدم التكرار...' : 'Checking availability...'}
                          </p>
                        )}
                        {!checkingNationalId && nationalIdExists && (
                          <p className="mt-1 text-xs font-bold text-red-700 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {idType === 'national_id'
                                ? ar
                                  ? 'الرقم القومي مسجل من قبل'
                                  : 'This National ID is already registered'
                                : ar
                                  ? 'رقم جواز السفر مسجل من قبل'
                                  : 'This Passport Number is already registered'}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {ar ? 'اسم الجامعة *' : 'University Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={150}
                        value={universityName}
                        onChange={(e) => setUniversityName(e.target.value)}
                        placeholder={
                          ar ? 'مثال: جامعة الزقازيق — كلية الطب' : 'e.g. Zagazig University'
                        }
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </>
                )}

                <div
                  className={
                    view === 'applicant_register'
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                      : ''
                  }
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {view === 'admin' && !isFirstAdminClaim
                        ? ar
                          ? 'اسم المستخدم أو البريد الإلكتروني'
                          : 'Username or Email'
                        : view === 'applicant_register'
                          ? ar
                            ? 'البريد الإلكتروني (اسم المستخدم) *'
                            : 'Email Address (Username) *'
                          : ar
                            ? 'البريد الإلكتروني (اسم المستخدم)'
                            : 'Email Address (Username)'}
                    </label>
                    <input
                      type={view === 'admin' && !isFirstAdminClaim ? 'text' : 'email'}
                      required
                      dir="ltr"
                      value={identifier}
                      onChange={(e) => {
                        setEmailExists(false);
                        setIdentifier(e.target.value);
                      }}
                      placeholder={
                        view === 'admin' && !isFirstAdminClaim
                          ? 'username / admin@mans.edu.eg'
                          : 'name@example.com'
                      }
                      aria-invalid={view === 'applicant_register' && emailExists}
                      className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg focus:outline-none ${
                        view === 'applicant_register' && emailExists
                          ? 'border-red-500 focus:border-red-600 bg-red-50/40'
                          : 'border-slate-300 focus:border-teal-700'
                      }`}
                    />
                    {view === 'applicant_register' && checkingEmail && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {ar ? 'جاري التحقق من البريد الإلكتروني...' : 'Checking email availability...'}
                      </p>
                    )}
                    {view === 'applicant_register' && !checkingEmail && emailExists && (
                      <p className="mt-1 text-xs font-bold text-red-700 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {ar
                            ? 'البريد الإلكتروني مسجل من قبل'
                            : 'This email address is already registered'}
                        </span>
                      </p>
                    )}
                  </div>

                  {view === 'applicant_register' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {ar ? 'تأكيد البريد الإلكتروني *' : 'Confirm Email Address *'}
                      </label>
                      <input
                        type="email"
                        required
                        dir="ltr"
                        value={confirmEmail}
                        onChange={(e) => setConfirmEmail(e.target.value)}
                        placeholder="name@example.com"
                        aria-invalid={
                          confirmEmail.trim().length > 0 &&
                          confirmEmail.trim().toLowerCase() !== identifier.trim().toLowerCase()
                        }
                        className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg focus:outline-none ${
                          confirmEmail.trim().length > 0 &&
                          confirmEmail.trim().toLowerCase() !== identifier.trim().toLowerCase()
                            ? 'border-red-500 focus:border-red-600 bg-red-50/40'
                            : 'border-slate-300 focus:border-teal-700'
                        }`}
                      />
                      {confirmEmail.trim().length > 0 &&
                        confirmEmail.trim().toLowerCase() !== identifier.trim().toLowerCase() && (
                          <p className="mt-1 text-xs font-bold text-red-700 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {ar
                                ? 'البريد الإلكتروني غير متطابق'
                                : 'Email addresses do not match'}
                            </span>
                          </p>
                        )}
                    </div>
                  )}
                </div>

                <div
                  className={
                    view === 'applicant_register'
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                      : ''
                  }
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {view === 'admin' && authStatus.hasEnvAdminPasscode
                        ? ar
                          ? 'كلمة المرور أو رمز الإدارة'
                          : 'Password or Admin Passcode'
                        : ar
                          ? 'كلمة المرور'
                          : 'Password'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={view === 'applicant_register' || isFirstAdminClaim ? 8 : 1}
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        view === 'applicant_register' || isFirstAdminClaim
                          ? ar
                            ? '8 أحرف على الأقل'
                            : 'Min 8 characters'
                          : '••••••••'
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  {view === 'applicant_register' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {ar ? 'تأكيد كلمة المرور *' : 'Confirm Password *'}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        dir="ltr"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        aria-invalid={
                          confirmPassword.length > 0 && confirmPassword !== password
                        }
                        className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg focus:outline-none ${
                          confirmPassword.length > 0 && confirmPassword !== password
                            ? 'border-red-500 focus:border-red-600 bg-red-50/40'
                            : 'border-slate-300 focus:border-teal-700'
                        }`}
                      />
                      {confirmPassword.length > 0 && confirmPassword !== password && (
                        <p className="mt-1 text-xs font-bold text-red-700 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {ar ? 'كلمة المرور غير متطابقة' : 'Passwords do not match'}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {view === 'applicant_login' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setView('forgot_request');
                        setError(null);
                        setInfoBanner(null);
                      }}
                      className="text-xs font-semibold text-teal-800 hover:underline"
                    >
                      {ar ? 'نسيت كلمة المرور؟' : 'Forgot Password?'}
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !authStatus.databaseConfigured ||
                    (view === 'applicant_register' &&
                      (nationalIdExists ||
                        emailExists ||
                        checkingNationalId ||
                        checkingEmail ||
                        (confirmEmail.trim().length > 0 &&
                          confirmEmail.trim().toLowerCase() !==
                            identifier.trim().toLowerCase()) ||
                        (confirmPassword.length > 0 && confirmPassword !== password)))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {view === 'applicant_register' ? (
                    <UserPlus className="w-4 h-4" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>
                    {submitting
                      ? ar
                        ? 'جاري المعالجة...'
                        : 'Please wait...'
                      : view === 'applicant_register'
                        ? ar
                          ? 'إنشاء الحساب وتسجيل الدخول'
                          : 'Create Account & Sign In'
                        : isFirstAdminClaim
                          ? ar
                            ? 'تفعيل حساب الإدارة'
                            : 'Claim Admin Account'
                          : view === 'admin'
                            ? ar
                              ? 'دخول لوحة الإدارة'
                              : 'Sign In as Admin'
                            : ar
                              ? 'تسجيل الدخول'
                              : 'Sign In'}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
