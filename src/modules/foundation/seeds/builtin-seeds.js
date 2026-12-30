'use strict';

const { seedAdminUser } = require('./admin-seed');
const { seedSecurityCountries } = require('./security-country-seed');

/**
 * Definiciones estándar de seeds de foundation para registrar en SeedRunner.
 * Mantienen las funciones públicas `foundation.seedAdmin` y
 * `foundation.seedSecurityCountries` sin cambios.
 */
function createFoundationSeedSteps() {
  return [
    {
      key: 'foundation.admin',
      order: 10,
      phase: 'base',
      description: 'Super administrador inicial y normalización de tipos de cuenta',
      run: (ctx) => {
        if (ctx?.dryRun) return { dryRun: true, skipped: true };
        return seedAdminUser();
      },
    },
    {
      key: 'foundation.security-countries',
      order: 20,
      phase: 'base',
      description: 'Países permitidos por defecto',
      run: (ctx) => {
        if (ctx?.dryRun) return { dryRun: true, skipped: true };
        return seedSecurityCountries();
      },
    },
  ];
}

module.exports = { createFoundationSeedSteps };
