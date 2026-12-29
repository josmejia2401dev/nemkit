'use strict';

/**
 * Descarga el snapshot mensual de DB-IP Lite IP to Country (MMDB).
 *
 * Uso:
 *   node scripts/update-geoip.js
 *   node scripts/update-geoip.js --month=2026-12
 *   node scripts/update-geoip.js --month=2026-12 --out=/tmp/country.mmdb
 *
 * Fuente: https://download.db-ip.com/free/dbip-country-lite-YYYY-MM.mmdb.gz
 * Licencia: CC BY 4.0 — atribución "IP Geolocation by DB-IP" (https://db-ip.com).
 */
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const zlib = require('node:zlib');
const { Reader } = require('mmdb-lib');

const DEFAULT_OUT = path.join(__dirname, '..', 'src', 'packages', 'adapters', 'geoip', 'dbip-country-lite.mmdb');

function option(name) {
  const arg = process.argv.find((value) => value.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : null;
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function fetchBuffer(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (redirects <= 0) {
      reject(new Error('Too many redirects'));
      return;
    }
    https.get(url, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        const next = new URL(response.headers.location, url).toString();
        fetchBuffer(next, redirects - 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`Unexpected HTTP ${status} for ${url}`));
        return;
      }
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    }).on('error', reject);
  });
}

async function main() {
  const month = option('month') || currentMonth();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error('month must use YYYY-MM format');
  }
  const out = path.resolve(option('out') || DEFAULT_OUT);
  const url = `https://download.db-ip.com/free/dbip-country-lite-${month}.mmdb.gz`;
  console.log(`Downloading ${url}`);
  const compressed = await fetchBuffer(url);
  const buffer = zlib.gunzipSync(compressed);

  // Valida que el archivo sea un MMDB legible antes de reemplazar el snapshot.
  const reader = new Reader(buffer);
  if (!reader.metadata?.buildEpoch) {
    throw new Error('Downloaded file is not a valid MMDB database');
  }

  const tmp = `${out}.tmp`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, out);
  console.log(`Snapshot saved to ${out}`);
  console.log(`Database build: ${new Date(reader.metadata.buildEpoch).toISOString()} (${buffer.length} bytes)`);
}

main().catch((error) => {
  console.error(`geoip update failed: ${error.message}`);
  process.exit(1);
});
