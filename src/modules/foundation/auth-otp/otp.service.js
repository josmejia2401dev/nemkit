'use strict';

const crypto = require('crypto');
const { HttpError } = require('../internal');
const {
  getEnv,
  getProductName,
  getNotifier,
} = require('../context');

const DEFAULT_TTL_MINUTES = 10;
const DEFAULT_LENGTH = 6;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_RESEND_COOLDOWN_SECONDS = 60;

const SPAM_WARNING = 'Si no ves este correo, revisa la carpeta de spam y marca el remitente como seguro.';

/** Configuración efectiva del OTP para el proyecto actual. */
function getOtpConfig() {
  const env = getEnv();
  const ttlMinutes = Math.max(1, Number(env.OTP_TTL_MINUTES) || DEFAULT_TTL_MINUTES);
  const length = Math.min(8, Math.max(4, Number(env.OTP_LENGTH) || DEFAULT_LENGTH));
  const maxAttempts = Math.max(1, Number(env.OTP_MAX_ATTEMPTS) || DEFAULT_MAX_ATTEMPTS);
  const resendCooldownSeconds = Math.max(
    0,
    Number(env.OTP_RESEND_COOLDOWN_SECONDS) || DEFAULT_RESEND_COOLDOWN_SECONDS,
  );

  return {
    ttlMinutes,
    length,
    maxAttempts,
    resendCooldownMs: resendCooldownSeconds * 1000,
    secret: env.OTP_SECRET || env.JWT_SECRET,
  };
}

function hasNotifier() {
  const notifier = getNotifier();
  return Boolean(notifier && typeof notifier.sendEmail === 'function');
}

function assertNotifier() {
  if (!hasNotifier()) {
    throw new HttpError(503, 'Email service is not configured', {
      code: 'EMAIL_NOT_CONFIGURED',
    });
  }
}

function generateCode(length) {
  const max = 10 ** length;
  return String(crypto.randomInt(0, max)).padStart(length, '0');
}

function hashCode(code) {
  const { secret } = getOtpConfig();
  return crypto.createHmac('sha256', secret).update(String(code)).digest('hex');
}

function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createOtp() {
  const config = getOtpConfig();
  const code = generateCode(config.length);
  const expiresAt = new Date(Date.now() + config.ttlMinutes * 60 * 1000);
  return {
    code,
    codeHash: hashCode(code),
    expiresAt,
    ttlMinutes: config.ttlMinutes,
  };
}

async function sendVerificationEmail({ email, fullName, code, expiresAt }) {
  assertNotifier();
  const notifier = getNotifier();
  const productName = getProductName();
  const minutes = Math.max(
    1,
    Math.round((new Date(expiresAt).getTime() - Date.now()) / 60000),
  );
  const name = fullName ? `Hola ${fullName},\n\n` : '';
  const subject = `Tu código de activación de ${productName}`;
  const text = [
    `${name}Tu código de activación es: ${code}`,
    '',
    `Vence en ${minutes} minutos.`,
    '',
    SPAM_WARNING,
    '',
    `Si no solicitaste esta cuenta, ignora este mensaje.`,
  ].join('\n');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;background:#070A08;padding:32px;color:#F3F6F4">
      <div style="max-width:520px;margin:0 auto;background:#0D1310;border:1px solid #1E2A24;border-radius:16px;padding:28px">
        <p style="margin:0 0 8px;color:#7D8A82;font-size:11px;letter-spacing:1.4px;text-transform:uppercase">${productName}</p>
        <h1 style="margin:0 0 12px;font-size:22px;color:#F3F6F4">Activa tu cuenta</h1>
        <p style="margin:0 0 18px;color:#A6B3AB;font-size:14px;line-height:1.6">${name.replace(/\n/g, ' ')}Usa este código para confirmar tu correo:</p>
        <p style="margin:0 0 18px;font-size:36px;font-weight:700;letter-spacing:8px;color:#5FA98C">${code}</p>
        <p style="margin:0 0 18px;color:#A6B3AB;font-size:14px;line-height:1.6">Vence en ${minutes} minutos.</p>
        <p style="margin:0;color:#E0B15F;font-size:13px;line-height:1.6">${SPAM_WARNING}</p>
        <p style="margin:16px 0 0;color:#7D8A82;font-size:12px">Si no solicitaste esta cuenta, ignora este mensaje.</p>
      </div>
    </div>
  `;

  try {
    await notifier.sendEmail({ to: email, subject, text, html });
  } catch (error) {
    throw new HttpError(502, 'Could not send verification email', {
      code: error?.code ?? 'EMAIL_SEND_FAILED',
    });
  }
}

module.exports = {
  SPAM_WARNING,
  getOtpConfig,
  hasNotifier,
  assertNotifier,
  generateCode,
  hashCode,
  safeEqual,
  createOtp,
  sendVerificationEmail,
};
