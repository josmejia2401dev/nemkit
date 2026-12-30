# nemkit

Toolkit opinionado para construir APIs RESTful con **Node.js + Express + MongoDB**, production-ready, modular y con principios SOLID.

**nem** = Node + Express + Mongo | **kit** = toolkit

## Filosofía

- Mínimas dependencias externas (solo 4: express, mongoose, jsonwebtoken, dotenv)
- Todo lo demás es implementación propia: logger, cache, rate-limiter, validador, crypto, CORS, storage
- Modular: usa solo lo que necesitas
- Legible y mantenible
- Expone las libs base (express, mongoose, jwt) para uso directo

## Instalación

```bash
npm install nemkit
```

## Estructura

```
nemkit/src/
├── packages/                 → Toolkit reutilizable (nunca importa desde modules/)
│   ├── core/                 → Núcleo puro: env, errors, data base, seguridad, resiliencia, helpers...
│   ├── adapters/             → Infraestructura: Mongo, cache, logger, storage, queue, seeds, system
│   └── http/                 → createApp, createServer, BaseController, errors HTTP, middlewares
└── modules/
    └── foundation/           → Auth, usuarios, tokens, empleados, feedback, límites, seguridad y sys
```

El único punto de entrada público es `require('nemkit')` (`src/index.js`). Las carpetas internas `src/packages` y `src/modules` no forman parte del contrato y no deben importarse directamente desde las aplicaciones.

## Marca de empresa y registro

- El dueño de la cuenta puede guardar `companyLogoUrl` (data URL acotada) y `companyWhatsapp` desde el perfil. Ambos se devuelven en `company` al iniciar sesión y en `GET /foundation/users/profile`.
- El registro público usa una lista blanca de países (`foundation_security_countries`), sembrada con `CO` al primer arranque: el frontend detecta el país (geolocalización del navegador → locale → timezone) o muestra un selector de Sudamérica, y solo los países activos pueden registrarse. La geocerca aplica únicamente al registro; login y recuperación aceptan el país como telemetría opcional sin bloquear.
- El índice geográfico por IP (`foundation_security_geo_ips`) mantiene un documento por IP (sin TTL): país efectivo/reportado y fuente, región/locale/timezone, primera/última vez, contadores de eventos/decisiones, `previousCountry`/`countryChangeCount` y campos `manualOverride` preparados para corrección del superadmin. Se consulta como superadmin en `GET /foundation/sys/security/geo/ips` y `/geo/ips/stats`.
- La auditoría de seguridad (`foundation_security_registrations`) diferencia `eventType: registration | login` (incluye login de empresa y de empleado), con motivo `LOGIN_FAILED` para fallos de autenticación. Expone filtro `eventType`, CSV con columna `evento` y purga manual por `ids`, `all` u `olderThanDays` (1–3650) en `POST /foundation/sys/security/registrations/purge`.

## Foundation

`nemkit` incluye un foundation transversal listo para montar en cualquier API.
No arranca servidor, no conecta Mongo y no lee `.env`: el proyecto inyecta su
entorno, logger, planes, contadores y métricas.

```js
const { createFoundation } = require('nemkit');

const foundation = createFoundation({
  env,      // .env normalizado del proyecto
  logger,
  plans,    // catálogo de planes del proyecto
  counters: {
    topics: (userId) => Topic.countDocuments({ userId, recordStatus: 'active' }),
  },
  metrics: {
    globalSummary: async () => ({ notifications: await notificationsService.globalSummary() }),
    companySummary: (userId) => notificationsService.summary(userId),
  },
});

app.use('/api/v1/mi-api/foundation', foundation.router);
```

Devuelve `router`, `models`, `services`, `middlewares`, `seedAdmin()`,
`syncIndexes()` y `constants`. Los modelos usan colecciones `foundation_users`,
`foundation_tokens`, `foundation_employees`, `foundation_feedback` y
`foundation_payments`.

### Límites y pagos

- El catálogo de planes se valida, normaliza y congela con
  `limits/limits.validator.js`; `LimitsService` lo cachea por identidad del
  objeto inyectado (`WeakMap`). Las operaciones `assertCanCreate`,
  `assertCanConsume`, `assertWithinCap` y `recordUsage` validan claves y
  cantidades; un tope en `0` también bloquea.
- **Pagos/facturación:** el titular `ADMIN` consulta
  `GET /foundation/payments/instructions`, `GET /foundation/payments` y
  `GET /foundation/payments/:id`. El superadmin consulta
  `GET /foundation/sys/payments` y `GET /foundation/sys/payments/:id`.
- `payments/instructions` devuelve número Nequi desde `PAYMENT_NEQUI_PHONE`
  (inyectado en el `env` del proyecto) y la referencia de pago tomada del
  token/sesión (`userId ?? id`). Si el número está vacío responde
  `configured: false`.
- No hay endpoint HTTP de escritura. El futuro sistema de pagos registra
  movimientos con `services.payments.register(data, actorId)`, que valida el
  payload, resuelve la empresa titular y guarda un snapshot del dueño.

## Uso rápido

```js
const { createApp, createServer, loadEnv, MongoClient, createLogger, requestIdMiddleware } = require('nemkit');

const env = loadEnv({
  PORT: { type: 'number', default: 3000 },
  MONGODB_URI: { required: true },
});

const logger = createLogger({ level: 'info', appName: 'my-api' });
const mongo = new MongoClient({ uri: env.MONGODB_URI, logger });
const app = createApp({ logger });

app.use(requestIdMiddleware);

// ... rutas ...

createServer({ app, mongo, logger, port: env.PORT });
```

## Módulos

### core

```js
const { createApp, createServer, loadEnv, MongoClient } = require('nemkit');
```

### data (Repository + Service)

```js
const { MongoRepository, BaseService } = require('nemkit');

class UsersRepository extends MongoRepository {
  constructor() { super(UserModel); }
}

class UsersService extends BaseService {
  constructor() { super(new UsersRepository()); }
}
```

### http (Controller + Errors + Response)

```js
const { BaseController, HttpError, success, created, paginated } = require('nemkit');

class UsersController extends BaseController {
  constructor() {
    super(usersService, { createSchema: { name: { type: 'string', required: true } } });
    this.searchFields = ['name', 'email'];
  }
}
```

### security

```js
const { JwtManager, createAuthMiddleware, createCorsMiddleware, createRateLimiter, hashPassword, comparePassword } = require('nemkit');
```

### validators

```js
const { createValidator } = require('nemkit');

const userValidator = createValidator({
  name:  { type: 'string', required: true, trim: true, minLength: 2 },
  email: { type: 'email', required: true, lowercase: true },
  age:   { type: 'number', min: 18 },
});

router.post('/users', userValidator.middleware(), controller.create);
```

### storage (3 Modos: Memoria, Disco Directo, Disco por Chunks)

```js
const { DiskStorage, MemoryStorage, serveFile } = require('nemkit');

const disk = new DiskStorage({ basePath: './uploads' });

// 1. Guardado en disco normal (Buffer, Stream o Path)
await disk.save('videos/intro.mp4', buffer, { mime: 'video/mp4' });

// 2. Guardado en disco por chunks (Multipart / Resumable upload)
const { uploadId } = await disk.initChunkUpload('videos/large.mp4', { totalChunks: 10 });
await disk.saveChunk(uploadId, 0, chunkBuffer);
// ... recibir resto de chunks ...
const fileMeta = await disk.completeChunkUpload(uploadId);

// 3. Servir con Range support (video/audio streaming)
app.get('/files/:key(*)', (req, res) => serveFile(req, res, disk, req.params.key));
```

### cache

```js
const { createCache } = require('nemkit');

const cache = createCache({ maxSize: 5000, defaultTtlMs: 60000, policy: 'LRU' });
const data = await cache.getOrSet('users:list', () => db.find({}));
```

### queue

```js
const { createQueue } = require('nemkit');

const emailQueue = createQueue('emails', {
  concurrency: 3,
  maxRetries: 3,
  retryDelayMs: 1000,
  backoffMultiplier: 2,
  jobTimeoutMs: 30000,
});

emailQueue.process(async (job) => {
  await sendEmail(job.data.to, job.data.template);
});

emailQueue.add({ to: 'user@mail.com', template: 'welcome' });
emailQueue.add({ to: 'vip@mail.com', template: 'alert' }, { priority: 'high' });

emailQueue.on('completed', (job) => logger.info('Done', { jobId: job.id }));
emailQueue.on('dead', (job) => logger.error('Dead', { jobId: job.id }));
```

### seeds

**Primitiva `Seeder`** (upsert idempotente por `matchKey`, JSON, dry-run):

```js
const { createSeeder } = require('nemkit');

const seeder = createSeeder({ logger });

// Upsert por _id
await seeder.run(RoleModel, [
  { _id: 1, name: 'Admin', code: 'ADMIN', permissions: ['users.read', 'users.write'] },
  { _id: 2, name: 'User', code: 'USER', permissions: ['profile.read'] },
]);

// Upsert por campo custom
await seeder.run(CatalogModel, catalogs, { matchKey: 'code' });

// Desde archivo JSON
await seeder.runFromFile(CatalogModel, './seeds/catalogs.json', { matchKey: 'code' });

// Dry run (simula sin ejecutar)
await seeder.run(RoleModel, data, { dryRun: true });
```

**Orquestador estándar `SeedRunner` + CLI** (sin tabla de tracking; cada paso
debe ser idempotente):

```js
// src/seeds/index.js
'use strict';

const { createSeedRunner, runSeedCli } = require('nemkit');
const { foundation } = require('../config/foundation');
const logger = require('../config/logger');

const runner = createSeedRunner({ foundation, logger });
runner.register(foundation.seedSteps); // foundation.admin, foundation.security-countries
runner.register(require('./steps'));   // pasos propios del proyecto en orden

runSeedCli(runner);
```

Layout recomendado por proyecto:

```text
src/seeds/
├── index.js
├── steps/
│   ├── 20-catalogs.js
│   └── 90-demo.js
└── data/
    └── catalogs.json
```

Un paso estándar:

```js
module.exports = {
  key: 'catalogs',
  order: 20,
  phase: 'base',
  environments: ['development', 'test', 'production'],
  description: 'Catálogos iniciales',
  async run(ctx) {
    // ctx: foundation, models, services, seeder, logger, environment, dryRun, force, step
    return ctx.seeder.runFromFile(
      ctx.models.Catalog,
      require.resolve('../data/catalogs.json'),
      { matchKey: 'code', dryRun: ctx.dryRun },
    );
  },
};
```

CLI (`"seed": "node src/seeds/index.js"`):

```bash
npm run seed                         # respeta environments/fases
npm run seed -- --dry-run
npm run seed -- --only=catalogs,plans
npm run seed -- --skip=demo --phase=base
npm run seed -- --env=production --allow-production
npm run seed -- --json --no-fail-fast
```

- `production` queda bloqueado salvo `--allow-production`/`allowProduction: true`.
- `runner.run()` devuelve resumen por paso (`key`, `status`, `durationMs`, `result`).
- `foundation.seedSteps` expone los seeds base (`foundation.admin`,
  `foundation.security-countries`) para registrar sin duplicar lógica.

### logs

```js
const { createLogger } = require('nemkit');

const logger = createLogger({ level: 'info', appName: 'my-api', logsPath: './logs' });
logger.info('Server started', { port: 3000 });

const childLog = logger.child({ requestId: '01ABC', module: 'auth' });
childLog.warn('Token expired');
```

### Libs expuestas

```js
const { express, mongoose, jwt, dotenv } = require('nemkit');

const router = express.Router();
const Schema = mongoose.Schema;
```

## Dependencias

| Paquete | Razón |
|---------|-------|
| `express` | HTTP framework |
| `mongoose` | ODM MongoDB |
| `jsonwebtoken` | JWT sign/verify |
| `dotenv` | Carga .env |

Todo lo demás es **nativo de Node.js**: crypto (scrypt), streams, fs, async_hooks.

## Requisitos

- Node.js >= 20.0.0
- MongoDB >= 6.0

## Licencia

MIT
