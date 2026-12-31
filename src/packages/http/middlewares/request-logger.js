'use strict';

const { startSample, endSample } = require('../../adapters/system');
const { RequestContext } = require('../../core/observability/request-context');
const { metricsRegistry } = require('../../core/observability/metrics');

const DEFAULT_SKIP_PATHS = new Set(['/', '/health', '/ready', '/favicon.ico']);

function levelForStatus(statusCode) {
  if (statusCode >= 500) return 'error';
  if (statusCode >= 400) return 'warn';
  return 'info';
}

function outcomeForStatus(statusCode) {
  if (statusCode >= 500) return 'failed';
  if (statusCode >= 400) return 'rejected';
  return 'success';
}

function pathOnly(url) {
  return String(url ?? '').split('?')[0] || '/';
}

function routeTemplate(req) {
  const rawPath = req.route?.path;
  const routePath = Array.isArray(rawPath) ? rawPath[0] : rawPath;
  if (routePath) {
    const base = req.baseUrl ?? '';
    const full = `${base}${routePath === '/' && base ? '' : routePath}` || '/';
    return `${req.method} ${full}`;
  }
  return `${req.method} ${pathOnly(req.originalUrl)}`;
}

function actorFromRequest(req) {
  const user = req.user ?? {};
  let type = RequestContext.getActorType();
  if (!type) {
    if (user.type === 'employee' || user.employeeId != null) type = 'employee';
    else if ((user.roles ?? []).includes('SUPERADMIN')) type = 'superadmin';
    else if (user.id != null) type = 'company';
    else type = 'anonymous';
  }
  const actorId = RequestContext.getActorId() ?? user.actorId ?? user.employeeId ?? user.id ?? null;
  const companyId = RequestContext.getCompanyId() ?? user.userId ?? (type === 'company' ? user.id ?? null : null);
  const employeeId = RequestContext.getEmployeeId()
    ?? user.employeeId
    ?? (type === 'employee' ? actorId : null);
  return { type, id: actorId, companyId, employeeId };
}

function reasonFor(req, res) {
  const locals = res.locals ?? {};
  if (locals.reason) return locals.reason;
  if (res.statusCode === 429) return 'rate_limited';
  if (res.statusCode === 401) return 'unauthorized';
  if (res.statusCode === 403) return 'forbidden';
  return null;
}

function createRequestLogger(options = {}) {
  const logger = options.logger ?? null;
  const enabled = options.enabled !== false;
  const logStart = options.logStart !== false;
  const skipPaths = new Set(options.skipPaths ?? DEFAULT_SKIP_PATHS);
  const sampleRate = Math.min(1, Math.max(0, Number(options.metricsSampleRate ?? 1)));
  const appVersion = options.appVersion ?? null;
  let inFlight = 0;

  const emit = (level, event, fields) => {
    if (!logger) return;
    if (typeof logger.event === 'function') {
      logger.event(level, event, fields);
    } else {
      logger[level]?.(event, { event, ...fields });
    }
  };

  return function requestLogger(req, res, next) {
    if (!enabled || skipPaths.has(req.path)) return next();

    const startedAt = process.hrtime.bigint();
    const sample = sampleRate > 0 && Math.random() <= sampleRate ? startSample() : null;
    const bytesIn = Number(req.headers['content-length'] || 0);
    const method = req.method;
    const path = pathOnly(req.originalUrl);
    const requestId = req.requestId ?? RequestContext.getRequestId();
    const ip = req.ip ?? null;
    const userAgent = typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 512)
      : null;

    inFlight += 1;
    metricsRegistry.gauge('http_requests_in_flight', inFlight);

    if (logStart) {
      emit('info', 'http.request.started', {
        requestId,
        method,
        path,
        route: `${method} ${path}`,
        ip,
        userAgent,
        contentLength: bytesIn,
        appVersion,
      });
    }

    let finished = false;
    const finish = (aborted) => {
      if (finished) return;
      finished = true;
      inFlight = Math.max(0, inFlight - 1);
      metricsRegistry.gauge('http_requests_in_flight', inFlight);

      const durationMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6);
      const statusCode = res.statusCode;
      const route = routeTemplate(req);
      const outcome = aborted ? 'aborted' : outcomeForStatus(statusCode);
      const actor = actorFromRequest(req);
      const bytesOut = Number(res.getHeader('content-length') || 0);
      const heavy = sample ? endSample(sample) : null;
      const errorCode = res.locals?.errorCode ?? null;
      const reason = res.locals?.reason ?? reasonFor(req, res);

      const entry = {
        requestId,
        method,
        path,
        route,
        statusCode,
        outcome,
        reason,
        errorCode,
        errorType: res.locals?.errorType ?? null,
        durationMs,
        bytesIn,
        bytesOut,
        ip,
        userAgent,
        actor,
        appVersion,
        ...(heavy ? {
          responseTimeMs: heavy.responseTimeMs,
          cpuTimeMs: heavy.cpuTimeMs,
          memoryConsumedMb: heavy.memoryConsumedMb,
          maxMemoryMb: heavy.maxMemoryMb,
          totalMemoryConsumedMb: heavy.totalMemoryConsumedMb,
        } : {}),
      };

      const labels = { method, route, status: String(statusCode), outcome };
      metricsRegistry.counter('http_requests_total', labels);
      metricsRegistry.observe('http_request_duration_ms', durationMs, { method, route, status: String(statusCode) });
      if (aborted) {
        metricsRegistry.counter('http_requests_aborted_total', { method, route });
        emit('warn', 'http.request.aborted', entry);
      } else {
        emit(levelForStatus(statusCode), 'http.request.completed', entry);
      }
    };

    res.on('finish', () => finish(false));
    res.on('close', () => {
      if (!res.writableFinished) finish(true);
    });

    next();
  };
}

module.exports = { createRequestLogger };
