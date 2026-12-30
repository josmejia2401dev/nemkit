'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Seeder,
  createSeeder,
  SeedRunner,
  createSeedRunner,
  runSeedCli,
} = require('../src');
const { parseArgs } = require('../src/packages/adapters/seeds/seed-cli');

const silentLogger = {
  info() { return true; },
  warn() { return true; },
  error() { return true; },
  log() { return true; },
};

function createFakeModel(initial = []) {
  const docs = new Map(initial.map((doc) => [JSON.stringify(doc.__key ?? doc.code ?? doc._id), doc]));
  const writes = [];
  const keyOf = (doc) => JSON.stringify(doc.__key ?? doc.code ?? doc._id);
  return {
    modelName: 'FakeSeed',
    docs,
    writes,
    findOne(filter) {
      return {
        lean: async () => {
          for (const doc of docs.values()) {
            if (Object.entries(filter).every(([key, value]) => doc[key] === value)) return doc;
          }
          return null;
        },
      };
    },
    find() {
      return {
        lean: async () => [...docs.values()],
      };
    },
    async bulkWrite(operations) {
      writes.push(operations);
      for (const operation of operations) {
        if (operation.insertOne) {
          const doc = operation.insertOne.document;
          docs.set(keyOf(doc), doc);
        } else if (operation.updateOne) {
          for (const doc of docs.values()) {
            if (Object.entries(operation.updateOne.filter).every(([key, value]) => doc[key] === value)) {
              Object.assign(doc, operation.updateOne.update.$set);
            }
          }
        } else if (operation.deleteOne) {
          for (const [key, doc] of docs.entries()) {
            if (Object.entries(operation.deleteOne.filter).every(([k, v]) => doc[k] === v)) docs.delete(key);
          }
        }
      }
    },
  };
}

test('Seeder hace upsert idempotente y respeta dryRun', async () => {
  const model = createFakeModel([{ code: 'A', name: 'Viejo' }]);
  const seeder = createSeeder({ logger: silentLogger, matchKey: 'code' });

  const dry = await seeder.run(model, [{ code: 'A', name: 'Nuevo' }], { dryRun: true });
  assert.deepEqual(dry, { inserted: 0, updated: 1, skipped: 0, deleted: 0 });
  assert.equal(model.docs.get(JSON.stringify('A')).name, 'Viejo');

  const first = await seeder.run(model, [
    { code: 'A', name: 'Nuevo' },
    { code: 'B', name: 'Nuevo B' },
  ]);
  assert.deepEqual(first, { inserted: 1, updated: 1, skipped: 0, deleted: 0 });
  assert.equal(model.docs.get(JSON.stringify('A')).name, 'Nuevo');
  assert.equal(model.docs.get(JSON.stringify('B')).name, 'Nuevo B');

  const second = await seeder.run(model, [
    { code: 'A', name: 'Nuevo' },
    { code: 'B', name: 'Nuevo B' },
  ]);
  assert.deepEqual(second, { inserted: 0, updated: 0, skipped: 2, deleted: 0 });
});

test('SeedRunner ordena pasos, pasa contexto/dryRun y resume resultados', async () => {
  const calls = [];
  const foundation = { models: { Demo: {} }, services: { demo: {} } };
  const runner = createSeedRunner({ foundation, logger: silentLogger });

  runner.register([
    {
      key: 'b',
      order: 20,
      async run(ctx) {
        calls.push(['b', ctx.foundation, ctx.seeder instanceof Seeder, ctx.dryRun]);
        return { inserted: 2 };
      },
    },
    {
      key: 'a',
      order: 10,
      async run(ctx) {
        calls.push(['a', ctx.foundation, ctx.seeder instanceof Seeder, ctx.dryRun]);
        return { inserted: 1 };
      },
    },
  ]);

  const summary = await runner.run({ dryRun: true, environment: 'development' });
  assert.deepEqual(calls.map(([key]) => key), ['a', 'b']);
  assert.equal(calls[0][1], foundation);
  assert.equal(calls[0][2], true);
  assert.equal(calls[0][3], true);
  assert.equal(summary.length, 2);
  assert.equal(summary[0].key, 'a');
  assert.equal(summary[0].status, 'ok');
  assert.deepEqual(summary[0].result, { inserted: 1 });
  assert.equal(typeof summary[0].durationMs, 'number');
  assert.equal(summary[1].key, 'b');
});

test('SeedRunner valida claves únicas y función run', () => {
  const runner = createSeedRunner({ logger: silentLogger });
  assert.throws(() => runner.register({ key: '', run() {} }), /non-empty "key"/);
  assert.throws(() => runner.register({ key: 'sin-run' }), /requires a "run\(ctx\)"/);
  runner.register({ key: 'dup', run() {} });
  assert.throws(() => runner.register({ key: 'dup', run() {} }), /duplicate seed key "dup"/);
});

test('SeedRunner filtra por only, skip, phase y environments', async () => {
  const executed = [];
  const makeStep = (key, order, extra = {}) => ({
    key,
    order,
    phase: extra.phase ?? 'base',
    ...(extra.environments ? { environments: extra.environments } : {}),
    async run() { executed.push(key); },
  });
  const runner = createSeedRunner({ logger: silentLogger });
  runner.register([
    makeStep('base-a', 10, { phase: 'base' }),
    makeStep('catalog', 20, { phase: 'catalog' }),
    makeStep('demo', 90, { phase: 'demo', environments: ['development', 'test'] }),
  ]);

  await runner.run({ environment: 'development', only: 'catalog,demo' });
  assert.deepEqual(executed, ['catalog', 'demo']);

  executed.length = 0;
  await runner.run({ environment: 'test', skip: ['catalog'] });
  assert.deepEqual(executed, ['base-a', 'demo']);

  executed.length = 0;
  await runner.run({ environment: 'production', allowProduction: true });
  assert.deepEqual(executed, ['base-a', 'catalog']);

  executed.length = 0;
  await runner.run({ environment: 'development', phase: 'catalog' });
  assert.deepEqual(executed, ['catalog']);
});

test('SeedRunner bloquea production sin allowProduction y ejecuta guard', async () => {
  let ran = false;
  const runner = createSeedRunner({ logger: silentLogger });
  runner.register({ key: 'one', run() { ran = true; } });

  await assert.rejects(
    () => runner.run({ environment: 'production' }),
    (error) => error.code === 'SEED_PRODUCTION_BLOCKED',
  );
  assert.equal(ran, false);

  await runner.run({ environment: 'production', allowProduction: true });
  assert.equal(ran, true);

  const guarded = createSeedRunner({
    logger: silentLogger,
    guard: async () => false,
  });
  guarded.register({ key: 'x', run() {} });
  await assert.rejects(
    () => guarded.run({ environment: 'development' }),
    (error) => error.code === 'SEED_GUARD_REJECTED',
  );
});

test('SeedRunner aplica failFast y devuelve resumen con error cuando se continúa', async () => {
  const ran = [];
  const runner = createSeedRunner({ logger: silentLogger });
  runner.register([
    { key: 'ok', order: 1, run() { ran.push('ok'); } },
    { key: 'fail', order: 2, run() { ran.push('fail'); throw new Error('boom'); } },
    { key: 'after', order: 3, run() { ran.push('after'); } },
  ]);

  await assert.rejects(
    () => runner.run({ environment: 'development' }),
    (error) => error.code === 'SEED_STEP_FAILED'
      && error.stepKey === 'fail'
      && error.results.length === 2
      && error.results[1].status === 'error',
  );
  assert.deepEqual(ran, ['ok', 'fail']);

  ran.length = 0;
  const summary = await runner.run({ environment: 'development', failFast: false });
  assert.deepEqual(ran, ['ok', 'fail', 'after']);
  assert.deepEqual(summary.map((item) => item.status), ['ok', 'error', 'ok']);
  assert.equal(summary[1].error, 'boom');
});

test('SeedRunner es una clase exportada y foundation expone seedSteps builtin', async () => {
  assert.equal(typeof SeedRunner, 'function');
  const { configureFoundation } = require('../src/modules/foundation/context');
  configureFoundation({ env: { TURNSTILE_SECRET_KEY: 'test-secret' }, logger: silentLogger });
  const { createFoundationSeedSteps } = require('../src/modules/foundation/seeds/builtin-seeds');
  const steps = createFoundationSeedSteps();
  assert.deepEqual(steps.map((step) => step.key), [
    'foundation.admin',
    'foundation.security-countries',
  ]);
  assert.deepEqual(steps.map((step) => step.order), [10, 20]);
  for (const step of steps) {
    assert.equal(step.phase, 'base');
    assert.equal(typeof step.run, 'function');
  }
  const dryRunner = createSeedRunner({ logger: silentLogger }).register(steps);
  const summary = await dryRunner.run({ dryRun: true, environment: 'development' });
  assert.deepEqual(summary.map((item) => item.status), ['ok', 'ok']);
  assert.deepEqual(summary[0].result, { dryRun: true, skipped: true });
});

test('parseArgs y runSeedCli manejan flags, dry-run, JSON y errores', async () => {
  assert.deepEqual(parseArgs(['--dry-run', '--only=a,b', '--skip', 'c', '--phase=catalog', '--env=test', '--no-fail-fast']), {
    dryRun: true,
    only: 'a,b',
    skip: 'c',
    phase: 'catalog',
    environment: 'test',
    allowProduction: false,
    failFast: false,
    json: false,
    help: false,
  });
  assert.throws(() => parseArgs(['--desconocido']), /unknown option/);

  const output = [];
  const cliLogger = {
    info() {},
    warn() {},
    error(...args) { output.push(args.join(' ')); },
    log(...args) { output.push(args.join(' ')); },
  };

  const runner = createSeedRunner({ logger: silentLogger });
  runner.register({ key: 'ok', run() { return { seeded: 1 }; } });

  const ok = await runSeedCli(runner, ['--dry-run', '--json'], {
    logger: cliLogger,
    output: cliLogger,
    setExitCode: false,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.results[0].key, 'ok');
  assert.match(output.join('\n'), /"dryRun": true/);

  output.length = 0;
  const failing = createSeedRunner({ logger: silentLogger });
  failing.register({ key: 'bad', run() { throw new Error('fallo'); } });
  const failed = await runSeedCli(failing, [], {
    logger: cliLogger,
    output: cliLogger,
    setExitCode: false,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.results[0].status, 'error');
  assert.match(output.join('\n'), /fallo/);
});
