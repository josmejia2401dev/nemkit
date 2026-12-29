# Geolocalización IP (DB-IP Lite)

Snapshot local de **DB-IP Lite IP to Country** en formato MMDB (`dbip-country-lite.mmdb`).

- Fuente: https://db-ip.com/db/download/ip-to-country-lite
- Licencia: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — atribución **IP Geolocation by DB-IP** (https://db-ip.com).
- Actualización: mensual. Ejecutar `npm run geoip:update` desde la raíz de `nemkit` y confirmar el nuevo snapshot.
- Override: variable de entorno `GEOIP_DBIP_PATH` para usar otro archivo MMDB (pruebas o despliegues externos).
- Resolvedor: `src/packages/adapters/geoip/index.js` (`resolveCountry`, `isAvailable`, `getDatabaseInfo`).

La atribución debe mostrarse en las páginas o aplicaciones que utilicen los resultados del dataset:
`<a href="https://db-ip.com">IP Geolocation by DB-IP</a>`.
