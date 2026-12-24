'use strict';

const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;

// Lista corta de contraseñas comunes. Se compara en minúsculas y por igualdad
// exacta: la política ya exige longitud y mezcla de letra + número.
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password12', 'password123', 'password1234',
  'password12345', 'passw0rd', 'passw0rd123', 'p@ssword', 'p@ssword123',
  '123456789', '1234567890', '12345678910', '12345678a', 'a123456789',
  'qwerty', 'qwerty123', 'qwertyuiop', 'qwerty12345', 'q1w2e3r4t5',
  'admin123', 'admin1234', 'admin12345', 'admin123456', 'administrator',
  'welcome123', 'welcome1234', 'letmein123', 'iloveyou123', 'changeme123',
  'abc123456', 'abcdef123', 'secret1234', 'contrasena123', 'contraseña123',
  '1q2w3e4r5t', '123456789a', 'qwertyuiop1', 'adminadmin',
]);

function addCandidate(candidates, value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized.length >= 3) candidates.add(normalized);
}

function addWordTokens(candidates, value) {
  const words = String(value ?? '')
    .toLowerCase()
    .split(/[^a-z0-9ñáéíóúü]+/i)
    .map((word) => word.trim())
    .filter(Boolean);
  for (const word of words) {
    if (word.length >= 3) candidates.add(word);
  }
}

/**
 * Reúne las porciones relevantes de email/nombre que no deben aparecer en la
 * contraseña. Para el correo se usan la dirección completa, su parte local y
 * los tokens de esa parte local (no el dominio, que es genérico).
 */
function collectPersonalCandidates({ email, fullName } = {}) {
  const candidates = new Set();

  if (email) {
    const normalizedEmail = String(email).trim().toLowerCase();
    addCandidate(candidates, normalizedEmail);
    const at = normalizedEmail.indexOf('@');
    const local = at > 0 ? normalizedEmail.slice(0, at) : normalizedEmail;
    addCandidate(candidates, local);
    addWordTokens(candidates, local);
  }

  if (fullName) {
    const normalizedName = String(fullName).trim().toLowerCase();
    addCandidate(candidates, normalizedName);
    addWordTokens(candidates, normalizedName);
  }

  return candidates;
}

/**
 * Valida la política mínima de contraseñas.
 *
 * @param {*} password
 * @param {{ email?: string, fullName?: string }} [context]
 * @returns {string|null} mensaje en inglés si es inválida, `null` si es válida
 */
function validatePassword(password, context = {}) {
  if (typeof password !== 'string') {
    return 'Password must be a string';
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters long`;
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }

  const normalized = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) {
    return 'Password is too common';
  }

  const { email, fullName } = context || {};
  if (!email && !fullName) return null;

  for (const candidate of collectPersonalCandidates({ email, fullName })) {
    if (normalized === candidate) {
      return 'Password must not be the same as your email or name';
    }
    if (normalized.includes(candidate)) {
      return 'Password must not contain your email or name';
    }
    if (candidate.includes(normalized)) {
      return 'Password must not be contained in your email or name';
    }
  }

  return null;
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  COMMON_PASSWORDS,
  validatePassword,
};
