'use strict';

/**
 * Catálogo ISO-3166-1 alpha-2 con nombres en español.
 *
 * Los nombres se resuelven con `Intl.DisplayNames` (ICU incluido en Node), así
 * que no hay una tabla de traducciones que mantener. La lista fija solo sirve
 * para el selector de la UI; un admin también puede escribir el código a mano.
 */
const REGION_CODES = `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(' ');

const REGION_SET = new Set(REGION_CODES);

const display = new Intl.DisplayNames(['es'], { type: 'region' });

/** Alias comunes que no son ISO pero el admin escribe por costumbre. */
const CODE_ALIASES = Object.freeze({
  UK: 'GB',
  EL: 'GR',
});

/** Normaliza un código de país; devuelve cadena vacía si no es válido. */
function normalizeCountryCode(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  const code = CODE_ALIASES[raw] ?? raw;
  if (!/^[A-Z]{2}$/.test(code) || !isKnownCountryCode(code)) return '';
  return code;
}

/** ¿El código existe en ISO-3166-1? */
function isKnownCountryCode(code) {
  return REGION_SET.has(code);
}

/** Nombre legible del país; cadena vacía si no se puede resolver. */
function countryName(code) {
  const upper = String(code ?? '').trim().toUpperCase();
  if (!upper) return '';
  try {
    const name = display.of(upper);
    return name && name !== upper && name !== 'Región desconocida' ? name : '';
  } catch {
    return '';
  }
}

/** Catálogo para el selector: código + nombre, ordenado por nombre. */
function countryCatalog() {
  return REGION_CODES
    .map((code) => ({ code, name: countryName(code) }))
    .filter((item) => item.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

module.exports = {
  REGION_CODES,
  normalizeCountryCode,
  isKnownCountryCode,
  countryName,
  countryCatalog,
};
