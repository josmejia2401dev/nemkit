'use strict';

/**
 * Helpers para resolver valores que cambian según la plataforma.
 *
 * Render inyecta `RENDER=true` en todos sus runtimes. El servidor local
 * (host o docker compose) no lo define, así que el mismo `.env` puede llevar
 * ambos endpoints sin adivinar el entorno por hostnames o IPs.
 */
function isRender(runtimeEnv = process.env) {
  return String(runtimeEnv.RENDER ?? '').trim().toLowerCase() === 'true';
}

function resolveNodeName({ configured, runtimeEnv = process.env } = {}) {
  const name = String(configured ?? '').trim();
  if (name) return name;
  return isRender(runtimeEnv) ? 'render' : 'local';
}

function resolveLocalOrRenderUrl({ configured, local, render, runtimeEnv = process.env } = {}) {
  const explicit = String(configured ?? '').trim();
  if (explicit) return explicit;
  const selected = isRender(runtimeEnv) ? render : local;
  return String(selected ?? '').trim();
}

module.exports = { isRender, resolveNodeName, resolveLocalOrRenderUrl };
