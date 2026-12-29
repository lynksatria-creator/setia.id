import { randomInt } from 'node:crypto';
import nodemailer from 'nodemailer';
import { AppError } from '../errors/AppError.js';
import { config, isDevelopment } from '../config.js';

export async function deliverOtp(email: string): Promise<{ code: string; delivery: 'email' | 'development-console' }> {
  const smtpValues = [config.smtpHost, config.smtpUser, config.smtpPassword, config.smtpFrom];
  const smtpConfigured = smtpValues.every(Boolean)
    && Number.isInteger(config.smtpPort)
    && config.smtpPort > 0
    && config.smtpPort <= 65535;

  if (config.smtpSettingsProvided && !smtpConfigured) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'SMTP email delivery is incompletely configured');
  }
  if (!smtpConfigured && !isDevelopment) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Email delivery provider is not configured');
  }

  const code = smtpConfigured ? randomInt(0, 1_000_000).toString().padStart(6, '0') : '123456';
  if (smtpConfigured) {
    const transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: { user: config.smtpUser, pass: config.smtpPassword }
    });
    try {
      await transporter.sendMail({
        from: config.smtpFrom,
        to: email,
        subject: 'Kode verifikasi Setia LIVE',
        text: `Kode verifikasi Anda: ${code}. Kode berlaku selama ${Math.ceil(config.otpTtlSeconds / 60)} menit. Jika Anda tidak meminta kode ini, abaikan email ini.`,
        html: `<p>Kode verifikasi Setia LIVE Anda:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p><p>Kode berlaku selama ${Math.ceil(config.otpTtlSeconds / 60)} menit. Jika Anda tidak meminta kode ini, abaikan email ini.</p>`
      });
    } catch (error) {
      console.error('OTP email delivery failed:', error instanceof Error ? error.message : 'Unknown SMTP error');
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Email could not be sent. Check SMTP settings and try again.');
    }
    return { code, delivery: 'email' };
  }

  console.info(`[development OTP] ${email}: ${code}`);
  return { code, delivery: 'development-console' };
}
