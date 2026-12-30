# E2E — `nemkit`

`nemkit` es la librería backend compartida (Express CommonJS + MongoDB). No
expone una API propia desplegable, por lo que sus pruebas son unitarias y de
contrato; la verificación E2E de sus módulos se hace en los consumidores:

* `nemkit-gym-api/tests/e2e/` — auth, RBAC, clientes, límites.
* `nemkit-notify-api/tests/e2e/` — auth, RBAC, API pública de email, límites.

## Pruebas de la librería

```bash
cd nemkit
npm test                  # unitarias + contract (node:test)
npm run test:contract     # snapshot de exports y factory de foundation
```

* `tests/*.test.js` — unitarias existentes (validadores, resiliencia, seguridad).
* `tests/contract/public-api.test.js` — snapshot de los 131 exports y de los 17
  submódulos (`public-api.snapshot.json`). Cualquier eliminación o renombre
  rompe el contrato; los cambios aditivos actualizan el snapshot en el mismo PR.
* `tests/contract/foundation-factory.test.js` — forma contractual de
  `createFoundation`, modelos, servicios y middlewares fundacionales.

## Backlog E2E library-level

* Matriz de compatibilidad consumers ↔ versión de `nemkit` (ver M-05/M-07).
* Harness de integración con Mongo efímero para módulos sin consumidor directo
  (`storage`, `queue`, `events`, `system`).
