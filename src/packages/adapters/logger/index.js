'use strict';

const fs = require('fs');
const path = require('path');

/**
 * @module logs
 *
 * Logger propio de alto rendimiento con:
 * - Niveles estándar: error, warn, info, http, debug, trace
 * - Formato JSON estructurado (production) o colorizado (development)
 * - Rotación de archivos por fecha con límites de tamaño/retención
 * - Child loggers (contexto adicional por request/módulo)
 * - Transports configurables: console, file, custom
 * - Timestamps ISO
 * - Supresión por nivel mínimo
 */

const LOG_LEVELS = Object.freeze({
  fatal: 0,
  error: 1,
  warn: 2,
  info: 3,
  http: 4,
  debug: 5,
  trace: 6,
});

const DEFAULT_REDACT_KEYS = Object.freeze([
  'password', 'currentpassword', 'newpassword', 'passwordhash',
  'token', 'accesstoken', 'refreshtoken', 'resettoken',
  'authorization', 'cookie', 'set-cookie', 'x-csrf-token', 'x-internal-token',
  'csrftoken', 'otp', 'otpcode', 'verificationcode', 'secret',
  'apikey', 'p256dh', 'privatekey', 'passphrase',
]);

const COLORS = Object.freeze({
  fatal: '\x1b[41m\x1b[37m',
  error: '\x1b[31m',
  warn: '\x1b[33m',
  info: '\x1b[36m',
  http: '\x1b[35m',
  debug: '\x1b[90m',
  trace: '\x1b[90m',
  reset: '\x1b[0m',
});

class Logger {
  #level;
  #levelNum;
  #transports;
  #defaultMeta;
  #environment;
  #appName;
  #logsPath;
  #maxFileSize;
  #maxFiles;
  #currentFileStream = null;
  #currentFileDate = null;
  #rotateEnabled;
  #contextProvider;
  #redact;
  #redactKeys;
  #maxStringLength;
  #maxDepth;

  /**
   * @param {Object} [options]
   * @param {string} [options.level='info']
   * @param {string} [options.environment='development']
   * @param {string} [options.appName='app']
   * @param {Object} [options.defaultMeta={}]
   * @param {string} [options.logsPath='./logs']
   * @param {number} [options.maxFileSizeMb=20]
   * @param {number} [options.maxFiles=30]
   * @param {boolean} [options.fileEnabled=true]
   * @param {boolean} [options.consoleEnabled=true]
   * @param {Function[]} [options.customTransports=[]]
   * @param {Function} [options.contextProvider] — () => ({ requestId, userId }); adjunta correlación automática por log
   */
  constructor(options = {}) {
    this.#level = options.level ?? 'info';
    this.#levelNum = LOG_LEVELS[this.#level] ?? LOG_LEVELS.info;
    this.#environment = options.environment ?? 'development';
    this.#appName = options.appName ?? 'app';
    this.#defaultMeta = options.defaultMeta ?? {};
    this.#logsPath = options.logsPath ?? './logs';
    this.#maxFileSize = (options.maxFileSizeMb ?? 20) * 1024 * 1024;
    this.#maxFiles = options.maxFiles ?? 30;
    this.#rotateEnabled = options.fileEnabled !== false;
    this.#contextProvider = typeof options.contextProvider === 'function' ? options.contextProvider : null;
    this.#redact = options.redact !== false;
    this.#redactKeys = new Set((options.redactKeys ?? DEFAULT_REDACT_KEYS).map((key) => String(key).toLowerCase()));
    this.#maxStringLength = options.maxStringLength ?? 2000;
    this.#maxDepth = options.maxDepth ?? 6;

    this.#transports = [];

    if (options.consoleEnabled !== false) {
      this.#transports.push((entry) => this.#writeConsole(entry));
    }

    if (this.#rotateEnabled) {
      this.#ensureLogsDir();
      // #ensureLogsDir may disable file logging if no writable dir is available.
      if (this.#rotateEnabled) {
        this.#transports.push((entry) => this.#writeFile(entry));
      }
    }

    if (options.customTransports?.length) {
      options.customTransports.forEach((t) => this.#transports.push(t));
    }

    // Capturar warnings y errores no manejados del proceso
    if (options.captureProcessEvents !== false) {
      process.on('warning', (warning) => {
        this.warn(warning.message, { name: warning.name, stack: warning.stack });
      });

      process.on('uncaughtException', (err) => {
        this.error('Uncaught exception', { error: err.message, stack: err.stack });
      });

      process.on('unhandledRejection', (reason) => {
        const msg = reason instanceof Error ? reason.message : String(reason);
        const stack = reason instanceof Error ? reason.stack : undefined;
        this.error('Unhandled rejection', { error: msg, stack });
      });
    }
  }

  error(message, meta = {}) { this.#log('error', message, meta); }
  warn(message, meta = {}) { this.#log('warn', message, meta); }

  /**
   * Loguea un error fatal y termina el proceso con exit code 1.
   * Usar para errores irrecuperables en bootstrap (DB no conecta, config inválida, etc.)
   * @param {string} message
   * @param {Object} [meta]
   */
  fatal(message, meta = {}) {
    this.#log('fatal', message, meta);
    // Dar tiempo al stream de archivo para escribir antes de morir
    setTimeout(() => process.exit(1), 100);
  }
  info(message, meta = {}) { this.#log('info', message, meta); }
  http(message, meta = {}) { this.#log('http', message, meta); }
  debug(message, meta = {}) { this.#log('debug', message, meta); }
  trace(message, meta = {}) { this.#log('trace', message, meta); }

  /** Evento estructurado con nombre estable (`dominio.entidad.accion`). */
  event(level, eventName, meta = {}) {
    const safeLevel = LOG_LEVELS[level] === undefined ? 'info' : level;
    this.#log(safeLevel, eventName, { ...meta, event: eventName });
  }

  child(childMeta = {}) {
    const parent = this;
    const merged = { ...this.#defaultMeta, ...childMeta };
    return {
      fatal: (msg, meta = {}) => parent.#log('fatal', msg, { ...merged, ...meta }),
      error: (msg, meta = {}) => parent.#log('error', msg, { ...merged, ...meta }),
      warn: (msg, meta = {}) => parent.#log('warn', msg, { ...merged, ...meta }),
      info: (msg, meta = {}) => parent.#log('info', msg, { ...merged, ...meta }),
      http: (msg, meta = {}) => parent.#log('http', msg, { ...merged, ...meta }),
      debug: (msg, meta = {}) => parent.#log('debug', msg, { ...merged, ...meta }),
      trace: (msg, meta = {}) => parent.#log('trace', msg, { ...merged, ...meta }),
      event: (level, eventName, meta = {}) => parent.#log(
        LOG_LEVELS[level] === undefined ? 'info' : level,
        eventName,
        { ...merged, ...meta, event: eventName },
      ),
      child: (extraMeta) => parent.child({ ...merged, ...extraMeta }),
    };
  }

  setLevel(level) {
    if (LOG_LEVELS[level] === undefined) throw new Error(`Invalid log level: ${level}`);
    this.#level = level;
    this.#levelNum = LOG_LEVELS[level];
  }

  getLevel() { return this.#level; }

  destroy() {
    if (this.#currentFileStream) {
      this.#currentFileStream.end();
      this.#currentFileStream = null;
    }
  }

  // --- Private ---

  #log(level, message, meta) {
    const levelNum = LOG_LEVELS[level];
    if (levelNum === undefined || levelNum > this.#levelNum) return;

    const context = this.#contextProvider ? (this.#contextProvider() ?? {}) : {};

    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.#appName,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      ...this.#defaultMeta,
      ...meta,
    };

    // Correlación automática con el contexto de la solicitud actual.
    for (const [key, value] of Object.entries(context)) {
      if (value != null && entry[key] == null) entry[key] = value;
    }

    if (meta.error instanceof Error) {
      entry.error = meta.error.message;
      entry.stack = meta.error.stack;
    }

    const safeEntry = this.#redact ? this.#sanitizeEntry(entry) : entry;
    for (const transport of this.#transports) {
      try { transport(safeEntry); } catch { /* transports must never break */ }
    }
  }

  #sanitizeEntry(entry) {
    const result = {};
    for (const [key, value] of Object.entries(entry)) {
      if (this.#redactKeys.has(key.toLowerCase())) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = this.#sanitizeValue(value, 0, new WeakSet());
      }
    }
    return result;
  }

  #sanitizeValue(value, depth, seen) {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      return value.length > this.#maxStringLength
        ? `${value.slice(0, this.#maxStringLength)}…[truncated]`
        : value;
    }
    if (typeof value !== 'object') return value;
    if (value instanceof Date) return value;
    if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
    if (depth >= this.#maxDepth) return '[MaxDepth]';
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    if (Array.isArray(value)) {
      return value.slice(0, 100).map((item) => this.#sanitizeValue(item, depth + 1, seen));
    }
    if (value instanceof Error) {
      return {
        name: value.name,
        message: this.#sanitizeValue(value.message, depth + 1, seen),
        stack: this.#sanitizeValue(value.stack, depth + 1, seen),
      };
    }
    const result = {};
    for (const [key, nested] of Object.entries(value)) {
      if (this.#redactKeys.has(key.toLowerCase())) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = this.#sanitizeValue(nested, depth + 1, seen);
      }
    }
    return result;
  }

  #writeConsole(entry) {
    if (this.#environment === 'development') {
      const color = COLORS[entry.level] ?? COLORS.reset;
      const { timestamp, level, service, message, ...rest } = entry;
      const metaStr = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';
      process.stdout.write(`${color}[${level.toUpperCase().padEnd(5)}]${COLORS.reset} ${timestamp.slice(11, 23)} ${message}${metaStr}\n`);
    } else {
      process.stdout.write(JSON.stringify(entry) + '\n');
    }
  }

  #writeFile(entry) {
    const today = this.#getDateStr();

    if (this.#currentFileDate !== today) {
      if (this.#currentFileStream) this.#currentFileStream.end();
      this.#currentFileStream = this.#openFileStream(today);
      this.#currentFileDate = today;
      this.#cleanOldFiles();
    }

    if (this.#currentFileStream && this.#currentFileStream.bytesWritten >= this.#maxFileSize) {
      this.#currentFileStream.end();
      this.#currentFileStream = this.#openFileStream(today, true);
    }

    if (this.#currentFileStream) {
      this.#currentFileStream.write(JSON.stringify(entry) + '\n');
    }
  }

  #openFileStream(dateStr, rotated = false) {
    const suffix = rotated ? `-${Date.now()}` : '';
    const filePath = path.join(this.#logsPath, `${this.#appName}-${dateStr}${suffix}.log`);
    return fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
  }

  #cleanOldFiles() {
    try {
      const files = fs.readdirSync(this.#logsPath)
        .filter((f) => f.startsWith(this.#appName) && f.endsWith('.log'))
        .sort();
      if (files.length > this.#maxFiles) {
        const toDelete = files.slice(0, files.length - this.#maxFiles);
        toDelete.forEach((f) => { try { fs.unlinkSync(path.join(this.#logsPath, f)); } catch { /* ignore */ } });
      }
    } catch { /* directory may not exist yet */ }
  }

  #ensureLogsDir() {
    try {
      fs.mkdirSync(this.#logsPath, { recursive: true });
      return;
    } catch (err) {
      // The configured path could not be created (permissions, invalid path,
      // read-only filesystem, etc.). Fall back to ./logs relative to the CWD.
      const fallback = path.resolve(process.cwd(), 'logs');

      // Avoid an infinite/confusing message if the configured path already was ./logs
      if (path.resolve(this.#logsPath) !== fallback) {
        process.stderr.write(
          `[logger] Could not use logs path "${this.#logsPath}" (${err.code ?? err.message}). Falling back to "${fallback}".\n`
        );
      }

      try {
        fs.mkdirSync(fallback, { recursive: true });
        this.#logsPath = fallback;
      } catch {
        // Even the fallback failed — disable file logging and keep console only.
        // Logging must never break application startup.
        this.#rotateEnabled = false;
        process.stderr.write('[logger] File logging disabled — writing to console only.\n');
      }
    }
  }

  #getDateStr() {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Factory.
 * @param {Object} [options]
 * @returns {Logger}
 */
function createLogger(options = {}) {
  return new Logger(options);
}

module.exports = { Logger, createLogger, LOG_LEVELS };
