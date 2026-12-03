'use strict';

const { BaseService, HttpError, RECORD_STATUS } = require('../../internal');
const { remembered, invalidate, invalidatePrefix, queryHash } = require('../../runtime-cache');
const { BlockedIpRepository } = require('./blocked-ip.repository');
const {
  IP_BLOCK_KINDS,
  BLOCK_STATUS,
  BLOCK_STATUSES,
} = require('../security.constants');
const { normalizeIpBlock, ipMatchesCidr } = require('../security.utils');

class BlockedIpService extends BaseService {
  constructor() {
    super(new BlockedIpRepository());
    this.notFoundMessage = 'Blocked IP not found';
  }

  async list(query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    const filter = {};
    if (query.kind !== undefined) {
      if (!IP_BLOCK_KINDS.includes(query.kind)) {
        throw HttpError.badRequest(`kind must be one of: ${IP_BLOCK_KINDS.join(', ')}`);
      }
      filter.kind = query.kind;
    }
    if (query.status !== undefined) {
      if (!BLOCK_STATUSES.includes(query.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      filter.status = query.status;
    }
    if (query.country !== undefined) {
      filter.country = String(query.country).toUpperCase().slice(0, 2);
    }
    if (query.expired === 'true') {
      filter.expiresAt = { $lte: new Date() };
    } else if (query.expired === 'false') {
      filter.$or = [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }];
    }
    const search = typeof query.search === 'string' && query.search.trim()
      ? { value: query.search.trim(), fields: ['value', 'notes'] }
      : null;

    const key = `security:blocked-ips:list:${queryHash({ page, limit, filter, search })}`;
    return remembered(key, 30_000, () => this.filterAndPaginate(
      filter,
      { page, limit, sort: { createdAt: -1 }, search },
    ));
  }

  async createEntry(data, userId) {
    const prepared = this.#prepare(data);
    const existing = await this.findActive(prepared.kind, prepared.value);
    if (existing) throw HttpError.conflict('This value is already blocked');
    const created = await this.create({
      ...prepared,
      reason: data.reason,
      status: data.status ?? BLOCK_STATUS.ACTIVE,
      country: data.country ? String(data.country).toUpperCase().slice(0, 2) : null,
      notes: String(data.notes ?? '').slice(0, 500),
      expiresAt: this.#parseExpiration(data.expiresAt),
    }, userId);
    this.#invalidateList();
    return created;
  }

  /** Bloqueo activo vigente para un valor ya normalizado. */
  async findActive(kind, value) {
    return this.repository.findOne({
      kind,
      value,
      recordStatus: RECORD_STATUS.ACTIVE,
      status: BLOCK_STATUS.ACTIVE,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    });
  }

  async updateEntry(id, data, userId) {
    const current = await this.#getOrFail(id);
    const update = {};
    if (data.value !== undefined || data.kind !== undefined) {
      const prepared = this.#prepare({
        kind: data.kind ?? current.kind,
        value: data.value ?? current.value,
      });
      update.kind = prepared.kind;
      update.value = prepared.value;
    }
    if (data.status !== undefined) {
      if (!BLOCK_STATUSES.includes(data.status)) {
        throw HttpError.badRequest(`status must be one of: ${BLOCK_STATUSES.join(', ')}`);
      }
      update.status = data.status;
    }
    if (data.reason !== undefined) update.reason = data.reason;
    if (data.country !== undefined) {
      update.country = data.country ? String(data.country).toUpperCase().slice(0, 2) : null;
    }
    if (data.notes !== undefined) update.notes = String(data.notes ?? '').slice(0, 500);
    if (data.expiresAt !== undefined) update.expiresAt = this.#parseExpiration(data.expiresAt);
    if (!Object.keys(update).length) return current;
    const updated = await this.updateById(id, update, userId);
    this.#invalidateList();
    return updated;
  }

  async removeEntry(id, userId) {
    const deleted = await this.softDelete(id, userId);
    this.#invalidateList();
    return deleted;
  }

  /** Devuelve el bloqueo que aplica a la IP, si existe. */
  async findBlocking(ip) {
    const entries = await this.repository.findActiveVigent();
    return entries.find((entry) => (
      entry.kind === 'cidr' ? ipMatchesCidr(ip, entry.value) : entry.value === ip
    )) ?? null;
  }

  countActive() {
    return remembered('security:blocked-ips:count-active', 30_000, () => this.repository.countActive());
  }

  countAll() {
    return remembered('security:blocked-ips:count-all', 30_000, () => this.repository.countDocuments({}));
  }

  #invalidateList() {
    invalidatePrefix('security:blocked-ips:list:');
    invalidate('security:blocked-ips:count-active');
    invalidate('security:blocked-ips:count-all');
  }

  async #getOrFail(id) {
    const entry = await this.findById(id);
    if (!entry) throw HttpError.notFound(this.notFoundMessage);
    return entry;
  }

  #prepare(data) {
    if (!IP_BLOCK_KINDS.includes(data.kind)) {
      throw HttpError.badRequest(`kind must be one of: ${IP_BLOCK_KINDS.join(', ')}`);
    }
    const result = normalizeIpBlock(data.value, data.kind);
    if (result.error) throw HttpError.badRequest(result.error);
    return result;
  }

  #parseExpiration(value) {
    if (value === null || value === undefined || value === '') return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw HttpError.badRequest('expiresAt must be a valid date');
    return date;
  }
}

module.exports = { BlockedIpService, blockedIpService: new BlockedIpService() };
