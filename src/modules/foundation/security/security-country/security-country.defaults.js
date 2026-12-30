'use strict';

/**
 * Lista blanca de países por defecto.
 *
 * Se materializa en la base al primer arranque con `seedSecurityCountries` y
 * se usa como respaldo si la lectura de la base falla: el registro nunca queda
 * abierto por un error de Mongo.
 */
const DEFAULT_ALLOWED_COUNTRIES = Object.freeze(['CO']);

module.exports = { DEFAULT_ALLOWED_COUNTRIES };
