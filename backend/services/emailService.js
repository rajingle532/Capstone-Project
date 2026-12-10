const nodemailer = require('nodemailer');

let cachedTransporterKey = '';
let cachedTransporter = null;

function resolveFrontendBaseUrl() {
  const explicit = (process.env.FRONTEND_URL || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const corsFirst = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .find((s) => s && s !== '*');
  if (corsFirst) return corsFirst.replace(/\/+$/, '');
  return 'http://localhost:5173';
}

function getEmailStatus() {
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoApiKey) {
    return {
      emailEnabled: true,
      provider: 'brevo-api',
      from: (process.env.EMAIL_FROM || process.env.SMTP_FROM || 'ByteMed Healthcare <noreply@bytemed.local>').trim(),
    };
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    return {
      emailEnabled: true,
      provider: 'resend',
      from: (process.env.EMAIL_FROM || process.env.SMTP_FROM || 'ByteMed <onboarding@resend.dev>').trim(),
    };
  }

  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  if (smtpUser && smtpPass) {
    const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    return {
      emailEnabled: true,
      provider: 'smtp',
      host: smtpHost,
      port: smtpPort,
      from: (process.env.EMAIL_FROM || process.env.SMTP_FROM || `ByteMed Healthcare <${smtpUser}>`).trim(),
    };
  }

  return {
    emailEnabled: false,
    provider: 'disabled',
    from: null,
  };
}

function getSmtpTransporter() {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  const key = `${host}:${port}:${secure}:${user}:${pass.length}`;
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Sends a transactional email via configured Resend HTTPS API or SMTP (Gmail / Brevo / custom).
 */
async function sendMail({ to, subject, text, html }) {
  const status = getEmailStatus();
  if (!status.emailEnabled) {
    return { sent: false, provider: 'disabled', reason: 'No SMTP or Resend email credentials configured.' };
  }
  if (typeof to === 'string' && to.trim().toLowerCase().endsWith('.invalid')) {
    return { sent: false, provider: 'test-suppressed', reason: 'Suppressed SMTP delivery for RFC .invalid test domain.' };
  }

  try {
    if (status.provider === 'brevo-api') {
      const fromMatch = status.from.match(/^(.+?)\s*<([^>]+)>$/);
      const sender = fromMatch
        ? { name: fromMatch[1].trim(), email: fromMatch[2].trim() }
        : { name: 'ByteMed Healthcare', email: status.from };
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        return { sent: false, provider: 'brevo-api', error: `HTTP ${resp.status}: ${errBody.slice(0, 180)}` };
      }
      return { sent: true, provider: 'brevo-api' };
    }

    if (status.provider === 'resend') {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: status.from,
          to: [to],
          subject,
          text,
          html,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        return { sent: false, provider: 'resend', error: `HTTP ${resp.status}: ${errBody.slice(0, 180)}` };
      }
      return { sent: true, provider: 'resend' };
    }

    const transporter = getSmtpTransporter();
    await transporter.sendMail({
      from: status.from,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, provider: 'smtp' };
  } catch (err) {
    console.warn('[ByteMed Email] Delivery failed:', err.message);
    return { sent: false, provider: status.provider, error: err.message };
  }
}

async function sendVerificationOtpEmail({ to, name, otp }) {
  const safeName = escapeHtml(name || 'there');
  const safeOtp = escapeHtml(otp);
  const subject = 'Verify your ByteMed email address';
  const text = `Hi ${name || 'there'},\n\nYour ByteMed verification code is: ${otp}\n\nThis code expires in 15 minutes. If you did not create a ByteMed account, you can ignore this email.\n`;
  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#F8F9FE;border-radius:16px;border:1px solid #E2E8F0;">
      <div style="background:linear-gradient(135deg,#180C42,#5B2BE0);padding:20px 24px;border-radius:12px;color:#FFFFFF;">
        <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">Byte<span style="color:#DDD6FE;">Med</span></div>
        <div style="font-size:12px;color:#E9D5FF;margin-top:4px;">Community-First Telehealth &amp; AI Triage</div>
      </div>
      <div style="background:#FFFFFF;padding:24px;border-radius:12px;margin-top:16px;border:1px solid #E2E8F0;color:#1E293B;">
        <h2 style="margin:0 0 8px;font-size:18px;color:#0F172A;">Verify your email address</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#475569;">
          Hi ${safeName}, enter the 6-digit code below in ByteMed to verify your account:
        </p>
        <div style="text-align:center;margin:20px 0;padding:16px;background:#F5F3FF;border:1px dashed #8B5CF6;border-radius:10px;font-size:28px;font-weight:800;letter-spacing:8px;color:#5B2BE0;font-family:monospace;">
          ${safeOtp}
        </div>
        <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
          This code expires in <strong>15 minutes</strong>. Never share your verification code with anyone.
        </p>
      </div>
    </div>`;
  return sendMail({ to, subject, text, html });
}

async function sendPasswordResetEmail({ to, name, resetToken, resetOtp }) {
  const baseUrl = resolveFrontendBaseUrl();
  const resetLink = `${baseUrl}/reset-password?token=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(to)}`;
  const safeName = escapeHtml(name || 'there');
  const safeOtp = resetOtp ? escapeHtml(resetOtp) : '';
  const subject = 'Reset your ByteMed password';
  const otpTextBlock = resetOtp
    ? `Enter this 6-digit password reset code in ByteMed (expires in 15 minutes):\n${resetOtp}\n\nOr click this secure link directly:\n`
    : 'Open this link to set a new password (expires in 15 minutes):\n';
  const text = `Hi ${name || 'there'},\n\nWe received a request to reset your ByteMed password.\n\n${otpTextBlock}${resetLink}\n\nIf you did not request this, your password has not been changed.\n`;
  const otpHtmlBlock = safeOtp
    ? `
        <p style="margin:12px 0 8px;font-size:13px;color:#475569;text-align:center;">Or enter this <strong>6-digit verification code</strong> on the Reset Password screen:</p>
        <div style="text-align:center;margin:12px 0 18px;padding:16px;background:#F5F3FF;border:1px dashed #8B5CF6;border-radius:10px;font-size:28px;font-weight:800;letter-spacing:8px;color:#5B2BE0;font-family:monospace;">
          ${safeOtp}
        </div>`
    : '';
  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#F8F9FE;border-radius:16px;border:1px solid #E2E8F0;">
      <div style="background:linear-gradient(135deg,#180C42,#5B2BE0);padding:20px 24px;border-radius:12px;color:#FFFFFF;">
        <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">Byte<span style="color:#DDD6FE;">Med</span></div>
        <div style="font-size:12px;color:#E9D5FF;margin-top:4px;">Account Security Notice</div>
      </div>
      <div style="background:#FFFFFF;padding:24px;border-radius:12px;margin-top:16px;border:1px solid #E2E8F0;color:#1E293B;">
        <h2 style="margin:0 0 8px;font-size:18px;color:#0F172A;">Reset your password</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#475569;">
          Hi ${safeName}, click the button below to choose a new password for your ByteMed account. This link expires in 15 minutes.
        </p>
        <div style="text-align:center;margin:20px 0;">
          <a href="${resetLink}" style="display:inline-block;padding:12px 24px;background:#5B2BE0;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;border-radius:10px;">
            Reset ByteMed Password
          </a>
        </div>
        ${otpHtmlBlock}
        <p style="margin:14px 0 0;font-size:12px;color:#64748B;">
          If you did not request a password reset, you can safely ignore this email. Never share this link or code with anyone.
        </p>
      </div>
    </div>`;
  return sendMail({ to, subject, text, html });
}

module.exports = {
  getEmailStatus,
  resolveFrontendBaseUrl,
  sendMail,
  sendVerificationOtpEmail,
  sendPasswordResetEmail,
};
