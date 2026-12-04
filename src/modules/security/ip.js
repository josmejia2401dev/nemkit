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
 * es una dirección de infraestructura (Docker, loopback, red privada). El
 * primer salto público desde la derecha es el cliente real.
 */
function isTrustedProxy(address) {
  const ip = normalizeIpValue(address);
  return Boolean(ip) && !isPublicIp(ip);
}

/** Cabeceras que el borde (Cloudflare en Render) escribe con la IP del cliente. */
const EDGE_IP_HEADERS = ['cf-connecting-ip', 'true-client-ip'];

/**
 * Rangos publicados por Cloudflare (https://www.cloudflare.com/ips/).
 * Permiten descartar los saltos del borde cuando la cabecera
 * `CF-Connecting-IP` no viene: sin esto, el último salto público de
 * `X-Forwarded-For` sería la IP de Cloudflare y la geocerca vería "US".
 */
const CLOUDFLARE = new net.BlockList();
for (const [address, prefix] of [
  ['173.245.48.0', 20],
  ['103.21.244.0', 22],
  ['103.22.200.0', 22],
  ['103.31.4.0', 22],
  ['141.101.64.0', 18],
  ['108.162.192.0', 18],
  ['190.93.240.0', 20],
  ['188.114.96.0', 20],
  ['197.234.240.0', 22],
  ['198.41.128.0', 17],
  ['162.158.0.0', 15],
  ['104.16.0.0', 13],
  ['104.24.0.0', 14],
  ['172.64.0.0', 13],
  ['131.0.72.0', 22],
]) {
  CLOUDFLARE.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['2400:cb00::', 32],
  ['2606:4700::', 32],
  ['2803:f800::', 32],
  ['2405:b500::', 32],
  ['2405:8100::', 32],
  ['2a06:98c0::', 29],
  ['2c0f:f248::', 32],
]) {
  CLOUDFLARE.addSubnet(address, prefix, 'ipv6');
}

/** ¿La IP pertenece a la red del borde de Cloudflare? */
function isCloudflareIp(value) {
  const ip = normalizeIpValue(value);
  if (!ip) return false;
  return CLOUDFLARE.check(ip, net.isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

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
 * Resuelve la IP real del cliente cuando la petición llega por proxies.
 *
 * Render publica los servicios detrás de Cloudflare (`cdn.cloudflare.net`),
 * así que el último salto de `X-Forwarded-For` es la IP del borde y no la del
 * cliente. Por eso se priorizan `CF-Connecting-IP` y `True-Client-IP`, que el
 * borde sobrescribe y el cliente no puede falsear. Si no existen (Docker,
 * Tailscale) se recorre `X-Forwarded-For` de derecha a izquierda y se toma el
 * primer salto público, descartando los privados de la infraestructura.
 */
function resolveClientIp(req, { trustProxy = true } = {}) {
  const headers = req?.headers ?? {};
  const peer = normalizeIpValue(req?.socket?.remoteAddress) ?? normalizeIpValue(req?.ip);

  if (!trustProxy) return peer;

  for (const header of EDGE_IP_HEADERS) {
    const ip = firstPublicIp(headers[header]);
    if (ip) return ip;
  }

  for (const value of forwardedChain(headers['x-forwarded-for']).reverse()) {
    const ip = normalizeIpValue(value);
    if (isPublicIp(ip) && !isCloudflareIp(ip)) return ip;
  }

  return peer;
}

module.exports = {
  isPublicIp,
  isTrustedProxy,
  normalizeIpValue,
  isCloudflareIp,
  forwardedChain,
  resolveClientIp,
};
