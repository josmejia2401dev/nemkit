'use strict';

/**
 * @module storage/utils
 *
 * Helpers para servir archivos por HTTP con soporte Range.
 */

/** Arma Content-Disposition con respaldo ASCII y nombre UTF-8 escapado. */
function contentDisposition(disposition, filename) {
  const name = String(filename ?? '');
  const ascii = name.replace(/[\r\n"'\\]/g, '_').replace(/[^\x20-\x7E]/g, '_');
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Sirve un archivo desde cualquier storage (Disk o Memory) con soporte para:
 * - Content-Type automático
 * - Content-Length
 * - Range requests (streaming parcial para video/audio)
 * - Content-Disposition (inline o attachment)
 *
 * @param {Object} req — Express request
 * @param {Object} res — Express response
 * @param {DiskStorage|MemoryStorage} storage — Instancia de storage
 * @param {string} key — Key del archivo
 * @param {Object} [options]
 * @param {string} [options.disposition='inline'] — 'inline' | 'attachment'
 * @param {string} [options.filename] — Nombre para Content-Disposition
 */
const serveFile = (req, res, storage, key, options = {}) => {
  const disposition = options.disposition ?? 'inline';
  const metadata = storage.getMetadata(key);

  if (!metadata) {
    return res.status(404).json({ success: false, message: 'File not found' });
  }

  const mime = metadata.mime ?? 'application/octet-stream';
  const totalSize = metadata.size;
  const filename = options.filename ?? metadata.originalName ?? key;

  // Range header parsing
  const rangeHeader = req.headers.range;

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.sendStatus(416);
    }
    const [, startRaw, endRaw] = match;
    let start;
    let end;
    if (startRaw === '') {
      const suffix = Number(endRaw);
      if (!Number.isSafeInteger(suffix) || suffix <= 0 || totalSize === 0) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.sendStatus(416);
      }
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    } else {
      start = Number(startRaw);
      end = endRaw === '' ? totalSize - 1 : Math.min(Number(endRaw), totalSize - 1);
    }

    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || start >= totalSize || end < start) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.sendStatus(416); // Range Not Satisfiable
    }

    const chunkSize = end - start + 1;
    const { stream } = storage.getStream(key, { start, end });

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', chunkSize);
    res.setHeader('Content-Type', mime);

    stream.pipe(res);
  } else {
    // Full file
    const { stream } = storage.getStream(key);

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', totalSize);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', contentDisposition(disposition, filename));

    stream.pipe(res);
  }
};

/**
 * Convierte un ReadableStream a Buffer.
 * @param {import('stream').Readable} stream
 * @returns {Promise<Buffer>}
 */
const streamToBuffer = async (stream) => {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

module.exports = { serveFile, streamToBuffer };
