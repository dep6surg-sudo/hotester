import nodemailer from 'nodemailer';

export interface EmailSendResult {
  delivered: boolean;
  mode: 'smtp' | 'resend' | 'preview';
  fallbackReason?: 'not_configured' | 'resend_domain_unverified' | 'provider_error';
}

export function isEmailDeliveryConfigured(): boolean {
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim(),
  );
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  return hasSmtp || hasResend;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendOtpEmail(params: {
  to: string;
  fullName: string;
  otpCode: string;
  purpose: 'email_verify' | 'password_reset';
}): Promise<EmailSendResult> {
  const isVerify = params.purpose === 'email_verify';
  const subject = isVerify
    ? 'رمز التحقق لتفعيل حسابك — بوابة التدريب الإلزامي بطب المنصورة'
    : 'رمز إعادة تعيين كلمة المرور — بوابة التدريب الإلزامي بطب المنصورة';

  const safeName = escapeHtml(params.fullName || 'طبيب الامتياز');
  const safeOtp = escapeHtml(params.otpCode);

  const textBody = isVerify
    ? `مرحباً د. ${params.fullName}،\n\nرمز التحقق لتفعيل حسابك في بوابة التدريب الإلزامي — كلية الطب جامعة المنصورة هو:\n\n${params.otpCode}\n\nصالح لمدة 15 دقيقة. لا تشارك هذا الرمز مع أي شخص.\n\nHello Dr. ${params.fullName},\nYour verification code is: ${params.otpCode} (valid for 15 minutes).`
    : `مرحباً د. ${params.fullName}،\n\nرمز إعادة تعيين كلمة المرور لحسابك في بوابة التدريب الإلزامي — كلية الطب جامعة المنصورة هو:\n\n${params.otpCode}\n\nصالح لمدة 15 دقيقة. إذا لم تطلب إعادة تعيين كلمة المرور يمكنك تجاهل هذه الرسالة.\n\nHello Dr. ${params.fullName},\nYour password reset code is: ${params.otpCode} (valid for 15 minutes).`;

  const htmlBody = `
  <div dir="rtl" style="font-family: Tahoma, Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
    <div style="background: #115e59; color: #ffffff; padding: 20px 24px;">
      <div style="font-size: 16px; font-weight: bold;">بوابة التدريب الإلزامي لأطباء الامتياز</div>
      <div style="font-size: 12px; opacity: 0.9; margin-top: 4px;">كلية الطب — مستشفيات جامعة المنصورة</div>
    </div>
    <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.7;">
      <p style="margin: 0 0 12px;">مرحباً <strong>${safeName}</strong>،</p>
      <p style="margin: 0 0 16px;">
        ${
          isVerify
            ? 'شكراً لإنشاء حسابك. يرجى إدخال رمز التحقق التالي لتفعيل حسابك في البوابة:'
            : 'تلقّينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك. استخدم الرمز التالي لإتمام العملية:'
        }
      </p>
      <div style="text-align: center; margin: 22px 0;">
        <div style="display: inline-block; padding: 14px 28px; background: #f0fdfa; border: 2px dashed #0f766e; border-radius: 10px; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #115e59; font-family: monospace;">
          ${safeOtp}
        </div>
      </div>
      <p style="margin: 0; font-size: 12px; color: #64748b;">
        هذا الرمز صالح لمدة 15 دقيقة فقط لمرة واحدة. لا تشارك الرمز مع أي شخص.
      </p>
    </div>
  </div>`;

  // 1. SMTP via Nodemailer when configured in Secrets
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const smtpFrom = process.env.MAIL_FROM?.trim() || smtpUser;
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure: port === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: params.to,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { delivered: true, mode: 'smtp' };
    } catch (err) {
      console.warn(
        '[Mailer] SMTP delivery failed:',
        err instanceof Error ? err.message : err,
      );
      if (!resendKey) {
        return { delivered: false, mode: 'preview', fallbackReason: 'provider_error' };
      }
    }
  }

  // 2. Resend HTTP API when RESEND_API_KEY is configured in Secrets
  if (resendKey) {
    try {
      const resendFrom =
        process.env.MAIL_FROM?.trim() ||
        'Mansoura Internship Portal <onboarding@resend.dev>';
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [params.to],
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (response.ok) {
        return { delivered: true, mode: 'resend' };
      }
      const errText = await response.text().catch(() => '');
      const isSandboxOrDomainErr =
        response.status === 403 ||
        response.status === 422 ||
        /verify a domain|testing emails|not verified/i.test(errText);
      console.warn(
        `[Mailer] Resend API returned ${response.status} (falling back to OTP preview): ${errText.slice(0, 220)}`,
      );
      return {
        delivered: false,
        mode: 'preview',
        fallbackReason: isSandboxOrDomainErr
          ? 'resend_domain_unverified'
          : 'provider_error',
      };
    } catch (err) {
      console.warn(
        '[Mailer] Resend request failed (falling back to OTP preview):',
        err instanceof Error ? err.message : err,
      );
      return { delivered: false, mode: 'preview', fallbackReason: 'provider_error' };
    }
  }

  // 3. Preview fallback when email secrets are not configured yet
  return { delivered: false, mode: 'preview', fallbackReason: 'not_configured' };
}
