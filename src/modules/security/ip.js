'use strict';

const net = require('node:net');

/**
 * Rangos que nunca identifican a un cliente en Internet: loopback, redes
 * privadas, CGNAT, enlace local, documentación y multicast/reservados.
 *
 * Se usan para dos cosas:
 * - descartar IPs de infraestructura al leer cadenas de proxy;
 * - decidir qué saltos de `X-Forwarded-For` son de confianza.
 */
const NON_PUBLIC = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]) {
  NON_PUBLIC.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
]) {
  NON_PUBLIC.addSubnet(address, prefix, 'ipv6');
}

/** Normaliza una IP (quita corchetes, zona y envoltura IPv4-mapeada). */
function normalizeIpValue(value) {
  let ip = String(value ?? '').trim().toLowerCase();
  if (!ip) return null;
  ip = ip.replace(/^\[|\]$/g, '').split('%')[0];
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) ip = mapped[1];
  return net.isIP(ip) ? ip : null;
}

/** ¿La IP es enrutable públicamente en Internet? */
function isPublicIp(value) {
  const ip = normalizeIpValue(value);
  if (!ip) return false;
  return !NON_PUBLIC.check(ip, net.isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Predicado para `app.set('trust proxy', fn)`: confía en el salto solo cuando
 * es una dirección de infraestructura (Docker, loopback, red privada).
 */
function isTrustedProxy(address) {
  const ip = normalizeIpValue(address);
  return Boolean(ip) && !isPublicIp(ip);
}

/** Cabeceras que el borde (Cloudflare en Render) escribe con la IP del cliente. */
const EDGE_IP_HEADERS = ['cf-connecting-ip', 'true-client-ip'];

/** Divide una cabecera de cadena de proxies en saltos, sin entradas vacías. */
function forwardedChain(header) {
  if (typeof header !== 'string') return [];
  return header
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Primera IP pública de una cabecera (puede traer cadena separada por comas). */
function firstPublicIp(header) {
  for (const value of forwardedChain(header)) {
    const ip = normalizeIpValue(value);
    if (isPublicIp(ip)) return ip;
  }
  return null;
}

/**
 * Resuelve la IP real del cliente.
 *
 * Todas las API se publican detrás de un proxy (Render/Cloudflare, Tailscale o
 * Docker), por eso las cabeceras se consultan siempre. Render publica los
 * servicios detrás de Cloudflare (`cdn.cloudflare.net`), así que el último
 * salto de `X-Forwarded-For` es la IP del borde y no la del cliente: por eso se
 * priorizan `CF-Connecting-IP` y `True-Client-IP`, que el borde sobrescribe y
 * el cliente no puede falsear. Si no existen se recorre `X-Forwarded-For` de
 * derecha a izquierda y se toma el primer salto público.
 */
function resolveClientIp(req) {
  const headers = req?.headers ?? {};
  const peer = normalizeIpValue(req?.socket?.remoteAddress) ?? normalizeIpValue(req?.ip);

  for (const header of EDGE_IP_HEADERS) {
    const ip = firstPublicIp(headers[header]);
    if (ip) return ip;
  }

  for (const value of forwardedChain(headers['x-forwarded-for']).reverse()) {
    const ip = normalizeIpValue(value);
    if (isPublicIp(ip)) return ip;
  }

  return peer;
}

module.exports = {
  isPublicIp,
  isTrustedProxy,
  normalizeIpValue,
  forwardedChain,
  resolveClientIp,
};
