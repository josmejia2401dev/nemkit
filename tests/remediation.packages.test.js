'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const dns = require('dns');

const { configureFoundation } = require('../src/modules/foundation/context');
configureFoundation({ env: {}, logger: { info() {}, warn() {}, error() {}, debug() {} } });

const { resolveClientIp } = require('../src/packages/core/security/ip');
const { createValidator } = require('../src/packages/core/validators');
const { loadEnv } = require('../src/packages/core/env-loader');
const { BaseController } = require('../src/packages/http/base-controller');
const { DiskStorage } = require('../src/packages/adapters/storage/disk-storage');
const { createQueue } = require('../src/packages/adapters/queue');
const { UniqueNumberUtil } = require('../src/packages/core/helpers/unique-number.util');
const { customersService } = require('../src/modules/foundation/customers/customers.service');
const { updateSchema: customerUpdate } = require('../src/modules/foundation/customers/customers.validator');
const { updateSchema: supplierUpdate } = require('../src/modules/foundation/suppliers/suppliers.validator');
const { PurePushService } = (() => {
  const { PushService } = require('../src/modules/foundation/push/push.service');
  return { PurePushService: PushService };
})();

const tmpDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

test('NK-005: solo confía en cabeceras de borde si el par es proxy o Cloudflare', () => {
  const publicPeer = {
    headers: { 'cf-connecting-ip': '8.8.8.8' },
    socket: { remoteAddress: '45.1.2.3' },
  };
  assert.equal(resolveClientIp(publicPeer), '45.1.2.3');

  const dockerPeer = {
    headers: { 'cf-connecting-ip': '8.8.8.8' },
    socket: { remoteAddress: '172.17.0.1' },
  };
  assert.equal(resolveClientIp(dockerPeer), '8.8.8.8');

  const cloudflarePeer = {
    headers: { 'cf-connecting-ip': '8.8.8.8' },
    socket: { remoteAddress: '173.245.48.10' },
  };
  assert.equal(resolveClientIp(cloudflarePeer), '8.8.8.8');
});

test('NK-010: allowEmpty limpia campos solo cuando el schema lo permite', () => {
  assert.deepEqual(customerUpdate.check({ address: '' }).sanitized, { address: '' });
  assert.deepEqual(supplierUpdate.check({ phone: '' }).sanitized, { phone: '' });
  assert.deepEqual(createValidator({ address: { type: 'string' } }).check({ address: '' }).sanitized, {});
});

test('NK-013: escapeRegex permite buscar literales con metacaracteres', () => {
  const { escapeRegex } = require('../src/modules/foundation/query.utils');
  assert.equal(escapeRegex('('), '\\(');
  assert.doesNotThrow(() => new RegExp(escapeRegex('(a[1]'), 'i'));
});

test('NK-021: BaseController responde con listSchema en Express 5 y escapa la búsqueda', async () => {
  let capturedSearch = null;
  const controller = new BaseController(
    {
      async filterAndPaginate(_filter, options) {
        capturedSearch = options.search;
        return { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } };
      },
    },
    { listSchema: { page: { type: 'number', toNumber: true }, search: { type: 'string' } } },
  );
  const app = express();
  const router = express.Router();
  controller.registerRoutes(router);
  app.use(router);
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/?page=1&search=(`);
    assert.equal(response.status, 200);
    assert.equal(capturedSearch.value, '\\(');
  } finally {
    server.close();
  }
});

test('NK-022: DiskStorage rechaza escape a directorio hermano', async () => {
  const base = tmpDir('nk-disk-');
  const sibling = `${base}-evil`;
  const storage = new DiskStorage({ basePath: base });
  await assert.rejects(() => storage.save('../base-evil/x.txt', Buffer.from('x')), /traversal/);
  assert.equal(fs.existsSync(sibling), false);
  await storage.save('sub/ok.txt', Buffer.from('ok'));
  assert.equal(await storage.exists('sub/ok.txt'), true);
});

test('NK-023: serveFile soporta rangos sufijo y rechaza rangos inválidos', async () => {
  const { serveFile } = require('../src/packages/adapters/storage/utils');
  const base = tmpDir('nk-range-');
  const storage = new DiskStorage({ basePath: base });
  await storage.save('a.txt', Buffer.from('0123456789'), { originalName: 'mi"archivo.txt' });
  const app = express();
  app.get('/f', (req, res) => serveFile(req, res, storage, 'a.txt', { disposition: 'attachment' }));
  const server = app.listen(0);
  try {
    const url = `http://127.0.0.1:${server.address().port}/f`;
    const suffix = await fetch(url, { headers: { range: 'bytes=-3' } });
    assert.equal(suffix.status, 206);
    assert.equal(await suffix.text(), '789');
    assert.equal(suffix.headers.get('content-range'), 'bytes 7-9/10');

    const invalid = await fetch(url, { headers: { range: 'bytes=abc' } });
    assert.equal(invalid.status, 416);

    const quoted = await fetch(url);
    assert.equal(quoted.status, 200);
    assert.match(quoted.headers.get('content-disposition'), /filename="mi_archivo\.txt"/);
  } finally {
    server.close();
  }
});

test('NK-024: env-loader con comentario tras comilla no se traga variables', () => {
  const dir = tmpDir('nk-env-');
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'NK_TEST_A="x" # nota\nNK_TEST_B=2\nNK_TEST_C="y"\nNK_TEST_D="multi\nline"\n');
  for (const key of ['NK_TEST_A', 'NK_TEST_B', 'NK_TEST_C', 'NK_TEST_D']) delete process.env[key];
  const values = loadEnv(
    { NK_TEST_A: {}, NK_TEST_B: {}, NK_TEST_C: {}, NK_TEST_D: {} },
    { envFile: file },
  );
  assert.deepEqual(values, { NK_TEST_A: 'x', NK_TEST_B: '2', NK_TEST_C: 'y', NK_TEST_D: 'multi\nline' });
  for (const key of ['NK_TEST_A', 'NK_TEST_B', 'NK_TEST_C', 'NK_TEST_D']) delete process.env[key];
});

test('NK-025: cola con processor síncrono que lanza y recuperación de job activo', async () => {
  const failing = createQueue('sync-fail', { maxRetries: 1, retryDelayMs: 1 });
  const failed = new Promise((resolve) => failing.once('failed', (job) => resolve(job)));
  failing.process(() => { throw new Error('boom'); });
  failing.add({ n: 1 });
  const failedJob = await failed;
  assert.equal(failedJob.error, 'boom');
  failing.destroy();

  const dir = tmpDir('nk-queue-');
  const first = createQueue('recover', { persistenceDir: dir });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  first.process(() => gate);
  const job = first.add({ n: 2 });
  const file = path.join(dir, 'recover.queue.json');
  for (let i = 0; i < 50; i += 1) {
    if (fs.existsSync(file)) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(persisted.waiting.some((item) => item.id === job.id), true);

  const second = createQueue('recover', { persistenceDir: dir });
  const completed = new Promise((resolve) => second.once('completed', (done) => resolve(done)));
  second.process(() => {});
  const doneJob = await completed;
  assert.equal(doneJob.id, job.id);
  second.destroy();
  first.destroy();
  release();
});

test('NK-026: push no envía a un endpoint que resuelve a IP privada', async () => {
  const originalLookup = dns.promises.lookup;
  dns.promises.lookup = async () => [{ address: '127.0.0.1', family: 4 }];
  try {
    const service = new PurePushService({});
    await assert.rejects(
      () => service.deliver(
        { endpoint: 'https://127.0.0.1.nip.io/x' },
        '{}',
        { transport: 'webpush' },
      ),
      /public address/,
    );
  } finally {
    dns.promises.lookup = originalLookup;
  }
});

test('NK-027: ulid mantiene formato y no depende de Math.random', () => {
  const originalRandom = Math.random;
  Math.random = () => { throw new Error('Math.random no debe usarse'); };
  try {
    assert.match(UniqueNumberUtil.ulid(), /^[0-9A-HJKMNP-TV-Z]{26}$/);
  } finally {
    Math.random = originalRandom;
  }
});

test('NK-011: update de empleado valida email contra cuentas de empresa y el índice', async () => {
  const { EmployeesService } = require('../src/modules/foundation/employees/employees.service');
  const { usersService } = require('../src/modules/foundation/users/users.service');
  const originalFind = usersService.findByEmail;
  usersService.findByEmail = async (email) => (email === 'owner@x.com' ? { id: 1 } : null);
  try {
    const service = new EmployeesService();
    service.getOwned = async () => ({ id: 10, email: 'emp@x.com', role: 'ADMIN' });
    service.updateById = async (_id, data) => ({ id: 10, ...data });

    await assert.rejects(
      () => service.update(10, { name: 'Emp', email: 'Owner@X.com' }, 3, 3),
      (error) => error.statusCode === 409 && error.message === 'Email already registered',
    );

    service.updateById = async () => {
      const error = new Error('dup');
      error.code = 11000;
      error.keyPattern = { email: 1 };
      throw error;
    };
    await assert.rejects(
      () => service.update(10, { name: 'Emp', email: 'otro@x.com' }, 3, 3),
      (error) => error.statusCode === 409 && error.message === 'Email already registered',
    );

    service.updateById = async () => {
      const error = new Error('dup');
      error.code = 11000;
      error.keyPattern = { documentNumber: 1 };
      throw error;
    };
    await assert.rejects(
      () => service.update(10, { name: 'Emp' }, 3, 3),
      (error) => error.statusCode === 409 && /document number/.test(error.message),
    );
  } finally {
    usersService.findByEmail = originalFind;
  }
});

test('NK-042: csvRow escapa comillas y conserva las 13 columnas', () => {
  const { CSV_HEADER, csvRow } = require('../src/modules/foundation/security/registration-audit/registration-audit.csv');
  assert.equal(CSV_HEADER.length, 13);
  const line = csvRow({
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    email: 'a"b',
    captchaRequired: true,
    captchaSuccess: true,
  });
  assert.equal(line.split(',').length, 13);
  assert.match(line, /"a""b"/);
});
