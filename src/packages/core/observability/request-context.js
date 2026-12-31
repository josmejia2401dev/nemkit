'use strict';

const { AsyncLocalStorage } = require('async_hooks');
const asyncLocalStorage = new AsyncLocalStorage();

class RequestContext {
  static middleware() {
    return (req, _res, next) => {
      asyncLocalStorage.run({
        requestId: req.requestId ?? null,
        userId: null,
        tenantId: null,
        actorType: null,
        actorId: null,
        companyId: null,
        employeeId: null,
        route: null,
        method: req.method ?? null,
        parentRequestId: null,
        startedAt: process.hrtime.bigint(),
        startedAtMs: req.requestStartedAt ?? Date.now(),
      }, () => next());
    };
  }

  static getStore() { return asyncLocalStorage.getStore() ?? {}; }
  static getRequestId() { return RequestContext.getStore().requestId ?? null; }
  static getUserId() { return RequestContext.getStore().userId ?? null; }
  static getStartedAtMs() { const value = RequestContext.getStore().startedAtMs; return Number.isFinite(value) ? value : null; }
  static getElapsedMs() { const started = RequestContext.getStartedAtMs(); return started === null ? null : Date.now() - started; }
  static setUserId(id) { const s = asyncLocalStorage.getStore(); if (s) s.userId = id; }
  static getTenantId() { return RequestContext.getStore().tenantId ?? null; }
  static setTenantId(id) { const s = asyncLocalStorage.getStore(); if (s) s.tenantId = id; }
  static getActorType() { return RequestContext.getStore().actorType ?? null; }
  static getActorId() { return RequestContext.getStore().actorId ?? null; }
  static getCompanyId() { return RequestContext.getStore().companyId ?? null; }
  static getEmployeeId() { return RequestContext.getStore().employeeId ?? null; }
  static getRoute() { return RequestContext.getStore().route ?? null; }
  static getMethod() { return RequestContext.getStore().method ?? null; }
  static getParentRequestId() { return RequestContext.getStore().parentRequestId ?? null; }
  static setActor({ type, id, companyId, employeeId } = {}) {
    const s = asyncLocalStorage.getStore();
    if (!s) return;
    if (type !== undefined) s.actorType = type;
    if (id !== undefined) s.actorId = id;
    if (companyId !== undefined) s.companyId = companyId;
    if (employeeId !== undefined) s.employeeId = employeeId;
  }
  static setCompanyId(id) { const s = asyncLocalStorage.getStore(); if (s) s.companyId = id; }
  static setEmployeeId(id) { const s = asyncLocalStorage.getStore(); if (s) s.employeeId = id; }
  static setRoute(route) { const s = asyncLocalStorage.getStore(); if (s) s.route = route; }
  static setParentRequestId(id) { const s = asyncLocalStorage.getStore(); if (s) s.parentRequestId = id; }
  static context() {
    const s = RequestContext.getStore();
    return {
      requestId: s.requestId ?? null,
      userId: s.userId ?? null,
      tenantId: s.tenantId ?? null,
      actorType: s.actorType ?? null,
      actorId: s.actorId ?? null,
      companyId: s.companyId ?? null,
      employeeId: s.employeeId ?? null,
      route: s.route ?? null,
      method: s.method ?? null,
      parentRequestId: s.parentRequestId ?? null,
    };
  }
  static set(key, val) { const s = asyncLocalStorage.getStore(); if (s) s[key] = val; }
  static get(key) { return RequestContext.getStore()[key] ?? null; }
  static run(store, fn) { return asyncLocalStorage.run(store, fn); }
}

module.exports = { RequestContext };
