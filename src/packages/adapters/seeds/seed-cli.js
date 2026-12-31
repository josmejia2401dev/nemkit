'use strict';

const { createLogger } = require('../logger');

const USAGE = `Uso: node src/seeds/index.js [opciones]

Opciones:
  --dry-run                 Simula sin ejecutar cambios
  --only=clave1,clave2      Ejecuta solo esas seeds
  --skip=clave1             Omite esas seeds
  --phase=base              Ejecuta solo seeds de esa fase
  --env=development         Entorno para filtrar seeds
  --allow-production        Permite ejecutar con entorno production
  --no-fail-fast            Continúa tras un error y reporta el resumen
  --json                    Imprime el resumen en JSON
  --help, -h                Muestra esta ayuda
`;

function parseArgs(argv = []) {
  const options = {
    dryRun: false,
    only: null,
    skip: null,
    phase: null,
    environment: null,
    allowProduction: false,
    failFast: true,
    json: false,
    help: false,
  };

  const readValue = (arg, name, index) => {
    if (arg.startsWith(`${name}=`)) return { value: arg.slice(name.length + 1), nextIndex: index };
    if (arg === name) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`SeedCli: missing value for ${name}`);
      }
      return { value, nextIndex: index + 1 };
    }
    return null;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === '--dry-run') { options.dryRun = true; continue; }
    if (arg === '--allow-production') { options.allowProduction = true; continue; }
    if (arg === '--json') { options.json = true; continue; }
    if (arg === '--no-fail-fast' || arg === '--continue-on-error') { options.failFast = false; continue; }
    if (arg === '--help' || arg === '-h') { options.help = true; continue; }

    let matched = null;
    if ((matched = readValue(arg, '--only', i))) {
      options.only = matched.value; i = matched.nextIndex; continue;
    }
    if ((matched = readValue(arg, '--skip', i))) {
      options.skip = matched.value; i = matched.nextIndex; continue;
    }
    if ((matched = readValue(arg, '--phase', i))) {
      options.phase = matched.value; i = matched.nextIndex; continue;
    }
    if ((matched = readValue(arg, '--env', i)) || (matched = readValue(arg, '--environment', i))) {
      options.environment = matched.value; i = matched.nextIndex; continue;
    }
    throw new Error(`SeedCli: unknown option "${arg}"`);
  }
  return options;
}

async function runSeedCli(runner, argv = process.argv.slice(2), cliOptions = {}) {
  if (!runner || typeof runner.run !== 'function') {
    throw new TypeError('runSeedCli: runner with run(options) is required');
  }
  const logger = cliOptions.logger
    ?? createLogger({ appName: 'nemkit-seeds', fileEnabled: false, environment: process.env.NODE_ENV });
  const output = cliOptions.output ?? logger;
  const log = (...args) => {
    if (typeof output.log === 'function') output.log(...args);
    else if (typeof output.info === 'function') output.info(args.join(' '));
  };
  const logError = (...args) => {
    if (typeof logger.error === 'function') logger.error(args.join(' '));
  };
  const setExitCode = cliOptions.setExitCode !== false;

  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    logError(error.message);
    if (setExitCode) process.exitCode = 1;
    return { ok: false, error, results: [] };
  }

  if (parsed.help) {
    log(USAGE);
    return { ok: true, help: true, results: [] };
  }

  const environment = parsed.environment
    ?? String(process.env.NODE_ENV ?? 'development').trim().toLowerCase();
  const runOptions = {
    dryRun: parsed.dryRun,
    only: parsed.only,
    skip: parsed.skip,
    phase: parsed.phase,
    environment: parsed.environment ?? undefined,
    allowProduction: parsed.allowProduction,
    failFast: parsed.failFast,
  };

  try {
    const results = await runner.run(runOptions);
    if (parsed.json) {
      log(JSON.stringify({ ok: true, environment, dryRun: parsed.dryRun, results }, null, 2));
    } else {
      log(`[seeds] entorno=${environment} dryRun=${parsed.dryRun}`);
      for (const item of results) {
        log(`  ok  ${item.key} (${item.durationMs} ms)`);
      }
    }
    if (setExitCode) process.exitCode = 0;
    return { ok: true, results };
  } catch (error) {
    const results = Array.isArray(error?.results) ? error.results : [];
    if (parsed.json) {
      log(JSON.stringify({
        ok: false,
        environment,
        dryRun: parsed.dryRun,
        error: error.message,
        results,
      }, null, 2));
    } else {
      log(`[seeds] entorno=${environment} dryRun=${parsed.dryRun}`);
      for (const item of results) {
        if (item.status === 'ok') log(`  ok  ${item.key} (${item.durationMs} ms)`);
        else logError(`  error ${item.key}: ${item.error}`);
      }
      logError(`[seeds] ${error.message}`);
    }
    if (setExitCode) process.exitCode = 1;
    return { ok: false, error, results };
  }
}

module.exports = {
  USAGE,
  parseArgs,
  runSeedCli,
};
