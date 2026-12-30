'use strict';

const net = require('net');
const { DISPOSABLE_EMAIL_DOMAINS } = require('./disposable-domains');
const { isPublicIp } = require('../../../packages/core/security/ip');
const { AUDIT_EVENT, AUDIT_EVENT_TYPES } = require('./security.constants');

const DISPOSABLE_SET = new Set(DISPOSABLE_EMAIL_DOMAINS);

/** Normaliza un correo: minúsculas, sin espacios y sin punto final. */
function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length > 254 ? email.slice(0, 254) : email;
}

/** Devuelve el dominio de un correo ya normalizado. */
function emailDomain(value) {
  const email = normalizeEmail(value);
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return '';
  return email.slice(at + 1).replace(/\.+$/, '').slice(0, 253);
}

/** Normaliza un dominio: minúsculas, sin punto final y sin esquema. */
function normalizeDomain(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .replace(/\.+$/, '')
    .slice(0, 253);
}

/** ¿El dominio pertenece a la semilla de correo temporal? */
function isDisposableDomain(value) {
  const domain = normalizeDomain(value);
  if (!domain) return false;
  if (DISPOSABLE_SET.has(domain)) return true;
  // Cubre subdominios de un dominio desechable conocido.
  for (const candidate of DISPOSABLE_SET) {
    if (domain.endsWith(`.${candidate}`)) return true;
  }
  return false;
}

/** ¿El correo usa un dominio temporal de la semilla? */
function isDisposableEmail(value) {
  return isDisposableDomain(emailDomain(value));
}

/**
 * Normaliza una IP. Acepta IPv4, IPv6 y IPv4 mapeada en IPv6.
 * Devuelve null si no es una IP válida o si es una IP privada/reservada.
 */
function normalizeIp(value) {
  let ip = String(value ?? '').trim().toLowerCase();
  if (!ip) return null;

  // Quita corchetes de IPv6 y la zona de interfaz (fe80::1%eth0).
  ip = ip.replace(/^\[|\]$/g, '').split('%')[0];

  // IPv4 mapeada en IPv6 (::ffff:190.0.0.1).
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) ip = mapped[1];

  if (net.isIP(ip) === 4) return ip;
  if (net.isIP(ip) === 6) return canonicalIpv6(ip);
  return null;
}

/** Convierte un IPv4 a entero sin signo. */
function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, part) => (acc * 256) + Number(part), 0);
}

/** Expande un IPv6 a 8 grupos de 16 bits. */
function expandIpv6(ip) {
  const [head, tail] = ip.includes('::') ? ip.split('::') : [ip, null];
  const headParts = head ? head.split(':').filter(Boolean) : [];
  const tailParts = tail ? tail.split(':').filter(Boolean) : [];
  const missing = 8 - headParts.length - tailParts.length;
  const parts = [...headParts, ...new Array(Math.max(missing, 0)).fill('0'), ...tailParts];
  if (parts.length !== 8) throw new Error(`Invalid IPv6: ${ip}`);
  return parts.map((part) => parseInt(part, 16));
}

/** Representación canónica simple (grupos hexadecimales sin ceros). */
function canonicalIpv6(ip) {
  try {
    return expandIpv6(ip).map((part) => part.toString(16)).join(':');
  } catch {
    return ip;
  }
}

/** Convierte una IP válida a BigInt (IPv4 en 32 bits, IPv6 en 128 bits). */
function ipToBigInt(ip) {
  const version = net.isIP(ip);
  if (version === 4) return { version, value: BigInt(ipv4ToInt(ip)) };
  if (version === 6) {
    const parts = expandIpv6(ip);
    let value = 0n;
    for (const part of parts) value = (value << 16n) | BigInt(part);
    return { version, value };
  }
  return null;
}

/** Valida una IP o un CIDR y devuelve su forma normalizada. */
function normalizeIpBlock(value, kind) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return { error: 'value is required' };

  if (kind === 'cidr') {
    const [address, prefixRaw] = raw.split('/');
    const version = net.isIP(address);
    if (!version) return { error: 'cidr must contain a valid IP address' };
    const max = version === 4 ? 32 : 128;
    if (!/^\d{1,3}$/.test(prefixRaw ?? '')) return { error: 'cidr must include a numeric prefix' };
    const prefix = Number(prefixRaw);
    if (prefix < 0 || prefix > max) return { error: `cidr prefix must be between 0 and ${max}` };
    const ip = normalizeIp(address);
    return { value: `${ip}/${prefix}`, kind: 'cidr' };
  }

  const ip = normalizeIp(raw);
  if (!ip) return { error: 'ip must be a valid IPv4 or IPv6 address' };
  return { value: ip, kind: 'ip' };
}

/** ¿La IP cae dentro del CIDR? */
function ipMatchesCidr(ip, cidr) {
  const parsedIp = ipToBigInt(normalizeIp(ip));
  if (!parsedIp) return false;
  const [address, prefixRaw] = String(cidr ?? '').split('/');
  const parsedCidr = ipToBigInt(normalizeIp(address));
  if (!parsedCidr || parsedCidr.version !== parsedIp.version) return false;
  const prefix = Number(prefixRaw);
  const bits = parsedIp.version === 4 ? 32 : 128;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return false;
  const shift = BigInt(bits - prefix);
  return (parsedIp.value >> shift) === (parsedCidr.value >> shift);
}

/** Clave de subred para rate limiting: /24 en IPv4 y /64 en IPv6. */
function subnetKey(ip) {
  const normalized = normalizeIp(ip);
  const parsed = ipToBigInt(normalized);
  if (!parsed) return null;
  const bits = parsed.version === 4 ? 32 : 128;
  const prefix = parsed.version === 4 ? 24 : 64;
  const shift = BigInt(bits - prefix);
  const network = parsed.value >> shift;
  if (parsed.version === 4) {
    const n = Number(network);
    return `${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}.0/24`;
  }
  return `${network.toString(16)}::/${prefix}`;
}

/** Deriva el tipo de evento desde la ruta histórica cuando el campo no existía. */
function auditEventTypeFromPath(requestPath) {
  const path = String(requestPath ?? '');
  if (path.includes('/login')) return AUDIT_EVENT.LOGIN;
  if (path.includes('/forgot-password') || path.includes('/reset-password') || path.includes('/change-password')) {
    return AUDIT_EVENT.PASSWORD_RESET;
  }
  return AUDIT_EVENT.REGISTRATION;
}

/** Normaliza el tipo de evento: explícito válido o derivado de `requestPath`. */
function resolveAuditEventType(eventType, requestPath) {
  return AUDIT_EVENT_TYPES.includes(eventType)
    ? eventType
    : auditEventTypeFromPath(requestPath);
}

/** Normaliza un código ISO 3166-1 alpha-2 a mayúsculas; inválido -> null. */
function normalizeCountryCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/** Recorta texto libre para almacenarlo en auditoría. */
function truncate(value, max) {
  if (value === null || value === undefined) return null;
  return String(value).slice(0, max);
}

/** Convierte valores de entorno a booleano. */
function toBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

/** Convierte valores de entorno a lista separada por comas. */
function toList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Convierte valores de entorno a entero positivo. */
function toPositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Decide si un país puede registrarse.
 *
 * Solo existe lista blanca: la entrada activa en `foundation_security_countries`
 * es el permiso. Un país sin regla, o una IP cuyo país no se puede resolver, se
 * rechaza.
 *
 * @param {Set<string>|string[]} allowedCountries códigos ISO-3166 alpha-2 permitidos
 * @param {string|null} country ISO-3166 alpha-2 resuelto
 * @returns {'allow'|'reject'}
 */
function resolveCountryDecision(allowedCountries, country) {
  const code = String(country ?? '').trim().toUpperCase();
  if (!code) return 'reject';
  const allowed = allowedCountries instanceof Set
    ? allowedCountries
    : new Set(allowedCountries ?? []);
  return allowed.has(code) ? 'allow' : 'reject';
}

module.exports = {
  DISPOSABLE_EMAIL_DOMAINS,
  normalizeCountryCode,
  resolveCountryDecision,
  normalizeEmail,
  emailDomain,
  normalizeDomain,
  isDisposableDomain,
  isDisposableEmail,
  normalizeIp,
  isPublicIp,
  normalizeIpBlock,
  ipMatchesCidr,
  subnetKey,
  auditEventTypeFromPath,
  resolveAuditEventType,
  truncate,
  toBoolean,
  toList,
  toPositiveInt,
};
