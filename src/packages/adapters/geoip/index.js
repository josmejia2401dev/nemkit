'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Reader } = require('mmdb-lib');
const { normalizeIpValue } = require('../../core/security/ip');

/**
 * Resolvedor local de país basado en DB-IP Lite IP to Country (MMDB).
 *
 * El snapshot se actualiza mensualmente con `npm run geoip:update`. Se lee una
 * sola vez en memoria y se consulta en microsegundos, sin depender de red en
 * el flujo de autenticación.
 *
 * Licencia de los datos: CC BY 4.0 — atribución "IP Geolocation by DB-IP"
 * (https://db-ip.com). Ver `DBIP-LICENSE` junto al snapshot.
 */
const DEFAULT_DB_PATH = path.join(__dirname, 'dbip-country-lite.mmdb');
const ATTRIBUTION = 'IP Geolocation by DB-IP';

let reader = null;
let loadedPath = null;
let unavailable = false;

function resolveDatabasePath() {
  const configured = String(process.env.GEOIP_DBIP_PATH ?? '').trim();
  return configured || DEFAULT_DB_PATH;
}

function loadReader() {
  const dbPath = resolveDatabasePath();
  if (reader && loadedPath === dbPath) return reader;
  if (unavailable && loadedPath === dbPath) return null;

  loadedPath = dbPath;
  unavailable = false;
  try {
    const buffer = fs.readFileSync(dbPath);
    reader = new Reader(buffer);
    return reader;
  } catch {
    reader = null;
    unavailable = true;
    return null;
  }
}

/** ¿El snapshot MMDB local está disponible para consultas? */
function isAvailable() {
  return Boolean(loadReader());
}

/** Metadatos del snapshot activo (útil para diagnóstico). */
function getDatabaseInfo() {
  const instance = loadReader();
  if (!instance) return null;
  try {
    return {
      source: 'dbip-lite',
      path: resolveDatabasePath(),
      buildEpoch: instance.metadata?.buildEpoch ?? null,
      databaseType: instance.metadata?.databaseType ?? null,
      ipVersion: instance.metadata?.ipVersion ?? null,
      attribution: ATTRIBUTION,
    };
  } catch {
    return null;
  }
}

function extractCountryCode(record) {
  if (!record || typeof record !== 'object') return null;
  const raw = record.country?.iso_code
    ?? record.country_code
    ?? record.countryCode
    ?? record.country?.isoCode;
  const code = String(raw ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/**
 * Resuelve el país ISO 3166-1 alpha-2 de una IP pública.
 *
 * @param {string|null|undefined} ip
 * @returns {{ country: string, source: 'dbip-lite' } | null}
 */
function resolveCountry(ip) {
  const normalized = normalizeIpValue(ip);
  if (!normalized) return null;
  const instance = loadReader();
  if (!instance) return null;
  try {
    const record = instance.get(normalized);
    const country = extractCountryCode(record);
    return country ? { country, source: 'dbip-lite' } : null;
  } catch {
    return null;
  }
}

/** Solo para pruebas: fuerza recarga del snapshot o cambio de ruta. */
function clearCache() {
  reader = null;
  loadedPath = null;
  unavailable = false;
}

module.exports = {
  ATTRIBUTION,
  DEFAULT_DB_PATH,
  clearCache,
  getDatabaseInfo,
  isAvailable,
  resolveCountry,
};
