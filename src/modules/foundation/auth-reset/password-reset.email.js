'use strict';

const { getEnv, getProductName, getNotifier } = require('../context');
const { logEvent } = require('../event-log');

const SPAM_WARNING = 'Si no ves este correo, revisa la carpeta de spam y marca el remitente como seguro.';

/**
 * Base pública de la web del producto. Se configura en `APP_WEB_URL`; si no
 * está, se usa el primer origen concreto de CORS. Con varios despliegues bajo
 * el mismo gateway, `APP_WEB_URL` debe incluir el prefijo del producto
 * (p. ej. `https://host/inventory`).
 */
function resolveWebUrl() {
  const env = getEnv();
  const configured = String(env.APP_WEB_URL ?? '').trim();
  if (configured) return configured.replace(/\/+$/, '');

  const origin = String(env.CORS_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .find((value) => /^https?:\/\/[^*\s]+$/i.test(value));
  return origin ? origin.replace(/\/+$/, '') : '';
}

function buildResetLink(token, audience) {
  const base = resolveWebUrl();
  if (!base) return null;
  const path = audience === 'employee' ? '/employee/reset-password' : '/reset-password';
  return `${base}${path}?token=${encodeURIComponent(token)}`;
}

/**
 * Envía el correo de recuperación. Devuelve `false` cuando el proyecto no
 * tiene transporte de correo; el flujo responde igual para no revelar cuentas.
 */
async function sendPasswordResetEmail({ email, fullName, token, audience = 'web', expiresAt }) {
  const notifier = getNotifier();
  if (!notifier || typeof notifier.sendEmail !== 'function') {
    logEvent('warn', 'auth.password_reset.email_skipped', { audience, reason: 'notifier_not_configured' });
    return false;
  }

  const productName = getProductName();
  const minutes = Math.max(
    1,
    Math.round((new Date(expiresAt).getTime() - Date.now()) / 60000),
  );
  const greeting = fullName ? `Hola ${fullName},\n\n` : '';
  const link = buildResetLink(token, audience);
  if (!link) {
    logEvent('warn', 'auth.password_reset.email_without_link', { audience, reason: 'app_web_url_missing' });
  }
  const action = link
    ? `Abre este enlace para crear una nueva contraseña (vence en ${minutes} minutos):\n${link}`
    : `Usa este código en la pantalla de recuperación (vence en ${minutes} minutos):\n${token}`;
  const actionHtml = link
    ? `<a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#5FA98C;color:#06110C;font-weight:700;text-decoration:none">Crear nueva contraseña</a>
       <p style="margin:14px 0 0;color:#7D8A82;font-size:12px;word-break:break-all">${link}</p>`
    : `<p style="margin:0;padding:12px 16px;border-radius:10px;background:#131C17;color:#5FA98C;font-size:18px;letter-spacing:1px;word-break:break-all">${token}</p>`;

  const subject = `Restablece tu contraseña de ${productName}`;
  const text = [
    `${greeting}Recibimos una solicitud para restablecer tu contraseña.`,
    '',
    action,
    '',
    SPAM_WARNING,
    '',
    'Si no solicitaste este cambio, ignora este mensaje: tu contraseña sigue igual.',
  ].join('\n');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;background:#070A08;padding:32px;color:#F3F6F4">
      <div style="max-width:520px;margin:0 auto;background:#0D1310;border:1px solid #1E2A24;border-radius:16px;padding:28px">
        <p style="margin:0 0 8px;color:#7D8A82;font-size:11px;letter-spacing:1.4px;text-transform:uppercase">${productName}</p>
        <h1 style="margin:0 0 12px;font-size:22px;color:#F3F6F4">Restablece tu contraseña</h1>
        <p style="margin:0 0 18px;color:#A6B3AB;font-size:14px;line-height:1.6">${greeting.replace(/\n/g, ' ')}Recibimos una solicitud para restablecer tu contraseña.</p>
        ${actionHtml}
        <p style="margin:18px 0 0;color:#E0B15F;font-size:13px;line-height:1.6">${SPAM_WARNING}</p>
        <p style="margin:16px 0 0;color:#7D8A82;font-size:12px">Si no solicitaste este cambio, ignora este mensaje: tu contraseña sigue igual.</p>
      </div>
    </div>
  `;

  await notifier.sendEmail({ to: email, subject, text, html });
  logEvent('info', 'auth.password_reset.email_sent', { audience, hasLink: Boolean(link) });
  return true;
}

module.exports = { buildResetLink, sendPasswordResetEmail };
