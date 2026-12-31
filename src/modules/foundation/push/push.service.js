'use strict';

const crypto = require('crypto');
const dns = require('dns');
const webpush = require('web-push');
const { HttpError, metricsRegistry } = require('../internal');
const { getPushConfig } = require('../context');
const { logEvent } = require('../event-log');
const { PushRepository } = require('./push.repository');
const { PushCampaignsRepository } = require('./push-campaigns.repository');
const { PUSH_ACCOUNT_TYPES } = require('./push.model');
const { isPublicIp } = require('../../../packages/core/security/ip');

const MAX_DEVICES_PER_ACCOUNT = 20;
const MAX_PUSH_PAYLOAD_BYTES = 3800;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const INACTIVE_REASONS = Object.freeze({
  HTTP_404: 'subscription_not_found',
  HTTP_410: 'subscription_expired',
});

function hashEndpoint(endpoint) {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

function normalizeActor(actor) {
  const accountType = actor?.accountType;
  const accountId = Number(actor?.accountId);
  const companyId = actor?.companyId == null ? null : Number(actor.companyId);
  if (!PUSH_ACCOUNT_TYPES.includes(accountType)
    || !Number.isSafeInteger(accountId) || accountId < 1) {
    throw HttpError.forbidden('Push notifications are available for company accounts');
  }
  if (!Number.isSafeInteger(companyId) || companyId < 1) {
    throw HttpError.forbidden('Push notifications are available for company accounts');
  }
  return {
    accountType,
    accountId,
    companyId,
    accountName: String(actor.accountName ?? '').trim().slice(0, 120),
    accountEmail: String(actor.accountEmail ?? '').trim().toLowerCase().slice(0, 254),
  };
}

function deviceStatus(device, onlineThresholdMs, now = Date.now()) {
  if (device.revokedAt) return 'invalid';
  const heartbeat = device.lastHeartbeatAt ? new Date(device.lastHeartbeatAt).getTime() : 0;
  return heartbeat && heartbeat >= now - onlineThresholdMs ? 'online' : 'offline';
}

function presentDevice(device, config, now = Date.now()) {
  if (!device) return null;
  const status = deviceStatus(device, config.onlineThresholdMs, now);
  return {
    id: device.id,
    accountType: device.accountType,
    accountId: device.accountId,
    accountName: device.accountName ?? '',
    accountEmail: device.accountEmail ?? '',
    companyId: device.companyId ?? null,
    label: device.label ?? '',
    platform: device.platform ?? 'other',
    status,
    canReceivePush: status !== 'invalid',
    lastHeartbeatAt: device.lastHeartbeatAt ?? null,
    lastPushAt: device.lastPushAt ?? null,
    lastPushStatus: device.lastPushStatus ?? null,
    failureCount: device.failureCount ?? 0,
    revokedAt: device.revokedAt ?? null,
    revokedReason: device.revokedReason ?? null,
    createdAt: device.createdAt ?? null,
    updatedAt: device.updatedAt ?? null,
  };
}

function presentAdminDevice(device, config, now = Date.now()) {
  const view = presentDevice(device, config, now);
  if (!view) return null;
  return {
    ...view,
    userAgent: device.userAgent ?? '',
    recordStatus: device.recordStatus,
  };
}

function classifyDeliveryError(error) {
  const statusCode = Number(error?.statusCode ?? error?.status ?? 0);
  if (statusCode === 404 || statusCode === 410) {
    const errorCode = `HTTP_${statusCode}`;
    return {
      invalid: true,
      errorCode,
      errorMessage: statusCode === 410
        ? 'La suscripción expiró y fue invalidada'
        : 'La suscripción ya no existe y fue invalidada',
      reason: INACTIVE_REASONS[errorCode],
    };
  }
  const errorCode = statusCode
    ? `HTTP_${statusCode}`
    : String(error?.code ?? error?.name ?? 'PUSH_ERROR').slice(0, 80);
  return {
    invalid: false,
    errorCode,
    errorMessage: statusCode
      ? `El servicio de push respondió ${statusCode}`
      : 'No se pudo contactar el servicio de push',
    reason: null,
  };
}

async function endpointResolvesToPublicIp(endpoint) {
  let hostname;
  try {
    hostname = new URL(endpoint).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  try {
    const addresses = await dns.promises.lookup(hostname, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIp(address));
  } catch {
    return false;
  }
}

async function runInBatches(items, batchSize, worker) {
  const results = [];
  for (let index = 0; index < items.length; index += batchSize) {
    const batch = items.slice(index, index + batchSize);
    const settled = await Promise.all(batch.map(worker));
    results.push(...settled);
  }
  return results;
}

class PushService {
  constructor(repository = new PushRepository(), campaignsRepository = new PushCampaignsRepository()) {
    this.repository = repository;
    this.campaignsRepository = campaignsRepository;
  }

  getConfig() {
    const config = getPushConfig();
    return {
      enabled: config.enabled,
      publicKey: config.enabled ? config.vapidPublicKey : '',
      onlineThresholdMs: config.onlineThresholdMs,
      heartbeatIntervalMs: config.heartbeatIntervalMs,
      maxDevicesPerAccount: MAX_DEVICES_PER_ACCOUNT,
    };
  }

  async register(actorInput, payload, userAgent = '') {
    const actor = normalizeActor(actorInput);
    const config = getPushConfig();
    if (!config.enabled) {
      throw new HttpError(503, 'Web Push is not configured');
    }

    const endpointHash = hashEndpoint(payload.endpoint);
    const existing = await this.repository.findRegistrationByHash(endpointHash);
    if (!existing) {
      const ownDevices = await this.repository.listByAccount(actor.accountType, actor.accountId);
      if (ownDevices.length >= MAX_DEVICES_PER_ACCOUNT) {
        throw HttpError.badRequest(`You can register at most ${MAX_DEVICES_PER_ACCOUNT} devices`);
      }
    }

    const now = new Date();
    const data = {
      accountType: actor.accountType,
      accountId: actor.accountId,
      accountName: actor.accountName,
      accountEmail: actor.accountEmail,
      companyId: actor.companyId,
      endpoint: payload.endpoint,
      endpointHash,
      keys: {
        p256dh: payload.keys.p256dh,
        auth: payload.keys.auth,
      },
      label: payload.label ?? '',
      platform: payload.platform ?? 'other',
      userAgent: String(userAgent ?? '').trim().slice(0, 300),
      lastHeartbeatAt: now,
      lastPushStatus: null,
      failureCount: 0,
      revokedAt: null,
      revokedReason: null,
      recordStatus: 'active',
    };

    const { device, created } = await this.repository.saveRegistration(endpointHash, data, actor.accountId);
    const view = presentDevice(device, config);
    logEvent('info', 'push.device.registered', {
      actor: { type: actor.accountType, id: actor.accountId, companyId: actor.companyId },
      deviceId: device.id,
      created,
      platform: data.platform,
      durationMs: Date.now() - now.getTime(),
    });
    metricsRegistry.counter('push_device_registrations_total', { outcome: created ? 'created' : 'updated' });
    return { device: view, created };
  }

  async heartbeat(actorInput, deviceId) {
    const actor = normalizeActor(actorInput);
    const config = getPushConfig();
    const device = await this.repository.touchHeartbeat(deviceId, actor.accountType, actor.accountId);
    if (!device) throw new HttpError(410, 'Device is no longer registered');
    return { active: true, device: presentDevice(device, config) };
  }

  async listMine(actorInput) {
    const actor = normalizeActor(actorInput);
    const config = getPushConfig();
    const now = Date.now();
    const devices = await this.repository.listByAccount(actor.accountType, actor.accountId);
    return {
      enabled: config.enabled,
      devices: devices.map((device) => presentDevice(device, config, now)),
      serverTime: new Date(now).toISOString(),
      onlineThresholdMs: config.onlineThresholdMs,
    };
  }

  async unregisterOwn(actorInput, deviceId) {
    const actor = normalizeActor(actorInput);
    const removed = await this.repository.removeOwned(deviceId, actor.accountType, actor.accountId);
    if (!removed) throw HttpError.notFound('Device not found');
    logEvent('info', 'push.device.revoked', {
      actor: { type: actor.accountType, id: actor.accountId, companyId: actor.companyId },
      deviceId,
      reason: 'removed_by_user',
    });
    metricsRegistry.counter('push_device_revocations_total', { reason: 'removed_by_user' });
    return { id: deviceId, removed: true };
  }

  async listInbox(actorInput, query = {}) {
    const actor = normalizeActor(actorInput);
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    return this.campaignsRepository.listInbox(actor, { page, limit });
  }

  async markInboxRead(actorInput, campaignId) {
    const actor = normalizeActor(actorInput);
    const delivered = await this.campaignsRepository.hasSentDelivery(actor, campaignId);
    if (!delivered) throw HttpError.notFound('Notification not found');
    const at = new Date();
    const read = await this.campaignsRepository.markInboxRead(actor, campaignId, at);
    return { campaignId, readAt: read?.readAt ?? at };
  }

  async markAllInboxRead(actorInput) {
    const actor = normalizeActor(actorInput);
    return this.campaignsRepository.markAllInboxRead(actor);
  }

  async deleteInboxItem(actorInput, campaignId) {
    const actor = normalizeActor(actorInput);
    const delivered = await this.campaignsRepository.hasSentDelivery(actor, campaignId);
    if (!delivered) throw HttpError.notFound('Notification not found');
    const deletedAt = new Date();
    await this.campaignsRepository.hideInboxItem(actor, campaignId, deletedAt);
    return { campaignId, deleted: true, deletedAt };
  }

  async listDevicesForAdmin(query = {}) {
    const config = getPushConfig();
    const now = Date.now();
    const threshold = new Date(now - config.onlineThresholdMs);
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const status = query.status && query.status !== 'all' ? query.status : null;
    const [result, summary] = await Promise.all([
      this.repository.listAllDevices({
        page,
        limit,
        search: query.search || null,
        status,
        accountType: query.accountType || null,
        platform: query.platform || null,
        onlineThreshold: threshold,
      }),
      this.repository.summary(threshold),
    ]);

    return {
      data: result.data.map((device) => presentAdminDevice(device, config, now)),
      pagination: result.pagination,
      summary: {
        ...summary,
        enabled: config.enabled,
        onlineThresholdMs: config.onlineThresholdMs,
      },
    };
  }

  async getDeviceForAdmin(deviceId) {
    const config = getPushConfig();
    const device = await this.repository.findSafeById(deviceId);
    if (!device) throw HttpError.notFound('Device not found');
    return presentAdminDevice(device, config);
  }

  async revokeDeviceForAdmin(deviceId, actorId) {
    const config = getPushConfig();
    const device = await this.repository.deleteDevice(deviceId, 'removed_by_admin', actorId);
    if (!device) throw HttpError.notFound('Device not found');
    return { ...presentAdminDevice(device, config), removed: true };
  }

  async sendNotification(payload, actorId = null) {
    const startedAt = Date.now();
    const config = getPushConfig();
    if (!config.enabled) throw new HttpError(503, 'Web Push is not configured');

    const devices = await this.resolveDeliveryTargets(payload);
    const url = payload.url ?? '/';
    const tag = payload.tag ?? '';
    const title = payload.title;
    const body = payload.body;

    const payloadShape = { title, body, url, ...(tag ? { tag } : {}), campaignId: 0, sentAt: '' };
    if (Buffer.byteLength(JSON.stringify(payloadShape), 'utf8') > MAX_PUSH_PAYLOAD_BYTES) {
      throw HttpError.badRequest('Notification payload is too large');
    }

    const campaign = await this.campaignsRepository.createCampaign({
      title,
      body,
      url,
      tag,
      targetType: payload.target,
      total: devices.length,
      sent: 0,
      failed: 0,
      invalid: 0,
    }, actorId);

    const sentAt = new Date();
    const payloadString = JSON.stringify({
      ...payloadShape,
      campaignId: campaign.id,
      sentAt: sentAt.toISOString(),
    });

    const outcomes = await runInBatches(devices, config.concurrency, async (device) => {
      const deviceId = device.id;
      let outcome;
      try {
        await this.deliver(device, payloadString, config);
        outcome = { status: 'sent', errorCode: '', errorMessage: '', sentAt };
        await this.repository.recordPushSuccess(deviceId, sentAt).catch((dbError) => {
          logEvent('warn', 'push.delivery.trace_failed', {
            stage: 'record_success', deviceId, error: dbError?.message,
          });
        });
      } catch (error) {
        const classified = classifyDeliveryError(error);
        const status = classified.invalid ? 'invalid' : 'failed';
        outcome = {
          status,
          errorCode: classified.errorCode,
          errorMessage: classified.errorMessage,
          sentAt: null,
        };
        await this.repository.recordPushFailure(deviceId, {
          invalid: classified.invalid,
          reason: classified.reason,
          at: sentAt,
        }).catch((dbError) => {
          logEvent('warn', 'push.delivery.trace_failed', {
            stage: 'record_failure', deviceId, error: dbError?.message,
          });
        });
        logEvent('warn', 'push.delivery.failed', {
          deviceId,
          actor: { type: device.accountType, id: device.accountId, companyId: device.companyId },
          reason: classified.invalid ? 'subscription_invalid' : 'delivery_failed',
          errorCode: classified.errorCode,
          invalid: classified.invalid,
        });
      }
      return {
        deviceId,
        accountType: device.accountType,
        accountId: device.accountId,
        accountName: device.accountName ?? '',
        accountEmail: device.accountEmail ?? '',
        deviceLabel: device.label ?? '',
        ...outcome,
      };
    });

    const counts = { sent: 0, failed: 0, invalid: 0 };
    for (const outcome of outcomes) counts[outcome.status] += 1;

    const updatedCampaign = await this.campaignsRepository.updateCampaign(campaign.id, counts, actorId);
    await this.campaignsRepository.createDeliveries(
      outcomes.map((outcome) => ({ ...outcome, campaignId: campaign.id })),
      actorId,
    ).catch((dbError) => {
      logEvent('warn', 'push.delivery.trace_failed', {
        stage: 'persist_deliveries', campaignId: campaign.id, error: dbError?.message,
      });
    });
    logEvent('info', 'push.campaign.sent', {
      campaignId: campaign.id,
      actorId,
      total: devices.length,
      ...counts,
      durationMs: Date.now() - startedAt,
    });
    metricsRegistry.counter('push_campaigns_total', { outcome: counts.failed || counts.invalid ? 'partial' : 'success' });
    metricsRegistry.counter('push_deliveries_total', { status: 'sent' }, counts.sent);
    metricsRegistry.counter('push_deliveries_total', { status: 'failed' }, counts.failed);
    metricsRegistry.counter('push_deliveries_total', { status: 'invalid' }, counts.invalid);
    return {
      campaign: updatedCampaign,
      results: { total: devices.length, ...counts },
    };
  }

  async listCampaigns(query = {}) {
    return this.campaignsRepository.listCampaigns({
      page: query.page ?? DEFAULT_PAGE,
      limit: query.limit ?? DEFAULT_LIMIT,
    });
  }

  async getCampaign(campaignId) {
    const campaign = await this.campaignsRepository.findCampaignById(campaignId);
    if (!campaign) throw HttpError.notFound('Campaign not found');
    const deliveries = await this.campaignsRepository.listDeliveriesByCampaign(campaignId);
    return { ...campaign, deliveries };
  }

  async deleteCampaign(campaignId, actorId = null) {
    const campaign = await this.campaignsRepository.deleteCampaign(campaignId, actorId);
    if (!campaign) throw HttpError.notFound('Campaign not found');
    return { id: campaign.id, deleted: true };
  }

  async resolveDeliveryTargets(payload) {
    if (payload.target === 'all') {
      const devices = await this.repository.findDeliverableAll();
      if (!devices.length) throw HttpError.badRequest('There are no active devices to notify');
      return devices;
    }

    const ids = [...new Set((payload.deviceIds ?? []).map(Number))];
    if (!ids.length) throw HttpError.badRequest('deviceIds must contain at least one id');
    const devices = await this.repository.findByIdsWithSecrets(ids);
    const deliverable = new Map(
      devices
        .filter((device) => !device.revokedAt && device.recordStatus === 'active')
        .map((device) => [device.id, device]),
    );
    if (deliverable.size !== ids.length) {
      throw HttpError.badRequest('One or more selected devices are not available for push');
    }
    return ids.map((id) => deliverable.get(id));
  }

  async deliver(device, payloadString, config) {
    if (config.transport === 'mock') {
      if (String(device.endpoint).includes('/mock-gone')) {
        const error = new Error('Mock subscription gone');
        error.statusCode = 410;
        throw error;
      }
      if (String(device.endpoint).includes('/mock-fail')) {
        const error = new Error('Mock push service failure');
        error.statusCode = 500;
        throw error;
      }
      return;
    }

    if (!(await endpointResolvesToPublicIp(device.endpoint))) {
      const error = new Error('Push endpoint does not resolve to a public address');
      error.code = 'ENDPOINT_NOT_PUBLIC';
      throw error;
    }

    await webpush.sendNotification(
      {
        endpoint: device.endpoint,
        keys: {
          p256dh: device.keys?.p256dh,
          auth: device.keys?.auth,
        },
      },
      payloadString,
      {
        vapidDetails: {
          subject: config.vapidSubject,
          publicKey: config.vapidPublicKey,
          privateKey: config.vapidPrivateKey,
        },
        TTL: config.ttlSeconds,
        urgency: config.urgency,
        timeout: config.timeoutMs,
      },
    );
  }
}

module.exports = {
  PushService,
  pushService: new PushService(),
  presentDevice,
  presentAdminDevice,
  deviceStatus,
};
