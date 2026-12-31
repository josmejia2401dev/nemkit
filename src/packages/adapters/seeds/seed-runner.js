'use strict';

const { createSeeder } = require('./seeder');
const { createLogger } = require('../logger');

const DEFAULT_ORDER = 100;

function normalizeKeyList(value) {
  if (value === undefined || value === null || value === '') return null;
  const items = Array.isArray(value) ? value : String(value).split(',');
  const keys = items.map((item) => String(item).trim()).filter(Boolean);
  return keys.length ? new Set(keys) : null;
}

function normalizeStep(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('SeedRunner: seed step must be an object');
  }
  const key = typeof raw.key === 'string' ? raw.key.trim() : '';
  if (!key) throw new Error('SeedRunner: seed step requires a non-empty "key"');
  if (typeof raw.run !== 'function') {
    throw new Error(`SeedRunner: seed step "${key}" requires a "run(ctx)" function`);
  }
  const order = Number.isFinite(raw.order) ? raw.order : DEFAULT_ORDER;
  const phase = typeof raw.phase === 'string' && raw.phase.trim()
    ? raw.phase.trim()
    : 'base';
  const environments = Array.isArray(raw.environments) && raw.environments.length
    ? raw.environments.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
    : null;
  return {
    key,
    order,
    phase,
    environments: environments && environments.length ? environments : null,
    description: typeof raw.description === 'string' ? raw.description : '',
    run: raw.run,
  };
}

/**
 * Orquestador estándar de seeds para proyectos Nemkit.
 *
 * Ejecuta pasos registrados en orden, con filtros por key/fase/entorno,
 * dry-run, protección de producción y resumen por paso. No requiere tabla de
 * tracking: cada paso debe ser idempotente (usar `Seeder` o servicios con
 * upsert).
 */
class SeedRunner {
  #foundation;
  #logger;
  #allowProduction;
  #guard;
  #failFast;
  #steps = [];
  #seeder;

  constructor(options = {}) {
    this.#foundation = options.foundation ?? null;
    this.#logger = options.logger ?? createLogger({ appName: 'nemkit-seeds', fileEnabled: false, environment: process.env.NODE_ENV });
    this.#allowProduction = options.allowProduction === true;
    this.#guard = typeof options.guard === 'function' ? options.guard : null;
    this.#failFast = options.failFast !== false;
    this.#seeder = options.seeder ?? createSeeder({ logger: this.#logger });
  }

  /** Registra uno o varios pasos; las keys deben ser únicas. */
  register(input) {
    const list = Array.isArray(input) ? input : [input];
    for (const raw of list) {
      const step = normalizeStep(raw);
      if (this.#steps.some((existing) => existing.key === step.key)) {
        throw new Error(`SeedRunner: duplicate seed key "${step.key}"`);
      }
      this.#steps.push(step);
    }
    return this;
  }

  /** Pasos registrados ordenados por `order` (útil para diagnóstico/tests). */
  list() {
    return this.#ordered().map((step) => ({ ...step }));
  }

  #ordered() {
    return [...this.#steps].sort((a, b) => a.order - b.order);
  }

  async run(options = {}) {
    const environment = String(
      options.environment ?? process.env.NODE_ENV ?? 'development',
    ).trim().toLowerCase() || 'development';
    const dryRun = options.dryRun === true;
    const force = options.force === true;
    const failFast = options.failFast ?? this.#failFast;
    const allowProduction = options.allowProduction === true || this.#allowProduction;

    if (environment === 'production' && !allowProduction) {
      const error = new Error(
        'SeedRunner: refusing to run seeds in production (pass allowProduction/--allow-production explicitly)',
      );
      error.code = 'SEED_PRODUCTION_BLOCKED';
      throw error;
    }

    const only = normalizeKeyList(options.only);
    const skip = normalizeKeyList(options.skip);
    const phase = options.phase ? String(options.phase).trim() : null;

    const selected = this.#ordered().filter((step) => {
      if (only && !only.has(step.key)) return false;
      if (skip && skip.has(step.key)) return false;
      if (phase && step.phase !== phase) return false;
      if (step.environments && !step.environments.includes(environment)) return false;
      return true;
    });

    const logger = this.#logger;
    const baseContext = {
      foundation: this.#foundation,
      models: this.#foundation?.models ?? {},
      services: this.#foundation?.services ?? {},
      seeder: this.#seeder,
      logger,
      environment,
      dryRun,
      force,
    };

    if (this.#guard) {
      const allowed = await this.#guard(baseContext);
      if (allowed === false) {
        const error = new Error('SeedRunner: guard rejected seed execution');
        error.code = 'SEED_GUARD_REJECTED';
        throw error;
      }
    }

    if (!selected.length) {
      if (typeof logger?.event === 'function') logger.event('info', 'seeds.runner.empty', {});
      else logger?.info?.('seeds.runner.empty', { event: 'seeds.runner.empty' });
      return [];
    }

    const results = [];
    for (const step of selected) {
      const startedAt = Date.now();
      try {
        const result = await step.run({ ...baseContext, step });
        const durationMs = Date.now() - startedAt;
        results.push({ key: step.key, status: 'ok', durationMs, result: result ?? null });
        if (typeof logger?.event === 'function') logger.event('info', 'seeds.step.succeeded', { key: step.key, durationMs, dryRun });
        else logger?.info?.(`seeds.step.succeeded ${step.key}`, { event: 'seeds.step.succeeded', durationMs, dryRun });
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const message = error?.message ?? String(error);
        const entry = { key: step.key, status: 'error', durationMs, error: message };
        results.push(entry);
        if (typeof logger?.event === 'function') logger.event('error', 'seeds.step.failed', { key: step.key, durationMs, error: message });
        else logger?.error?.(`seeds.step.failed ${step.key}: ${message}`, { event: 'seeds.step.failed', durationMs });
        if (failFast) {
          const seedError = new Error(`SeedRunner: step "${step.key}" failed: ${message}`);
          seedError.code = 'SEED_STEP_FAILED';
          seedError.stepKey = step.key;
          seedError.results = results;
          seedError.cause = error;
          throw seedError;
        }
      }
    }
    return results;
  }
}

function createSeedRunner(options = {}) {
  return new SeedRunner(options);
}

module.exports = {
  SeedRunner,
  createSeedRunner,
  normalizeKeyList,
};
