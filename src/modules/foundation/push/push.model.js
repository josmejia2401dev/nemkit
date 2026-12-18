'use strict';

const { mongoose, applyPlatformSchema } = require('../internal');

const ACCOUNT_TYPES = Object.freeze(['user', 'employee']);
const PLATFORMS = Object.freeze(['android', 'ios', 'desktop', 'other']);
const CAMPAIGN_TARGET_TYPES = Object.freeze(['all', 'devices']);
const DELIVERY_STATUSES = Object.freeze(['sent', 'failed', 'invalid']);

/**
 * Suscripción Web Push de un dispositivo. `endpoint` y `keys` son secretos de
 * entrega: se excluyen por defecto de toda consulta y solo se solicitan al
 * momento de enviar. El listado del superadmin nunca los proyecta.
 */
const PushDeviceSchema = applyPlatformSchema({
  accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
  accountId: { type: Number, required: true },
  accountName: { type: String, trim: true, default: '', maxlength: 120 },
  accountEmail: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
  companyId: { type: Number, default: null },
  endpointHash: { type: String, required: true },
  endpoint: { type: String, required: true, select: false, maxlength: 2048 },
  keys: {
    p256dh: { type: String, required: true, select: false, maxlength: 256 },
    auth: { type: String, required: true, select: false, maxlength: 256 },
  },
  label: { type: String, trim: true, default: '', maxlength: 80 },
  platform: { type: String, enum: PLATFORMS, default: 'other' },
  userAgent: { type: String, trim: true, default: '', maxlength: 300 },
  lastHeartbeatAt: { type: Date, default: null },
  lastPushAt: { type: Date, default: null },
  lastPushStatus: { type: String, default: null },
  failureCount: { type: Number, default: 0 },
  revokedAt: { type: Date, default: null },
  revokedReason: { type: String, default: null },
});

PushDeviceSchema.index({ endpointHash: 1 }, { unique: true });
PushDeviceSchema.index({ accountType: 1, accountId: 1, recordStatus: 1 });
PushDeviceSchema.index({ recordStatus: 1, lastHeartbeatAt: -1 });
PushDeviceSchema.index({ recordStatus: 1, createdAt: -1 });
PushDeviceSchema.index({ companyId: 1, recordStatus: 1 });

/** Histórico de campañas push enviadas desde el panel de plataforma. */
const PushCampaignSchema = applyPlatformSchema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 500 },
  url: { type: String, trim: true, default: '/', maxlength: 500 },
  tag: { type: String, trim: true, default: '', maxlength: 64 },
  targetType: { type: String, enum: CAMPAIGN_TARGET_TYPES, required: true },
  total: { type: Number, default: 0 },
  sent: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
  invalid: { type: Number, default: 0 },
});

PushCampaignSchema.index({ createdAt: -1 });

/** Resultado de entrega por dispositivo para trazabilidad de cada campaña. */
const PushDeliverySchema = applyPlatformSchema({
  campaignId: { type: Number, required: true },
  deviceId: { type: Number, required: true },
  deviceLabel: { type: String, trim: true, default: '', maxlength: 80 },
  accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
  accountId: { type: Number, required: true },
  accountName: { type: String, trim: true, default: '', maxlength: 120 },
  accountEmail: { type: String, trim: true, lowercase: true, default: '', maxlength: 254 },
  status: { type: String, enum: DELIVERY_STATUSES, required: true },
  errorCode: { type: String, trim: true, default: '', maxlength: 80 },
  errorMessage: { type: String, trim: true, default: '', maxlength: 300 },
  sentAt: { type: Date, default: null },
});

PushDeliverySchema.index({ campaignId: 1 });
PushDeliverySchema.index({ deviceId: 1, createdAt: -1 });

/**
 * Estado del aviso por cuenta (no por dispositivo): lectura y eliminación de
 * la bandeja para sincronizar web y móvil. `campaignId` referencia la campaña.
 */
const PushReadSchema = applyPlatformSchema({
  accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
  accountId: { type: Number, required: true },
  campaignId: { type: Number, required: true },
  readAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
});

PushReadSchema.index({ accountType: 1, accountId: 1, campaignId: 1 }, { unique: true });
PushReadSchema.index({ accountType: 1, accountId: 1, readAt: -1 });

const PushDevice = mongoose.model('foundation_push_devices', PushDeviceSchema, 'foundation_push_devices');
const PushCampaign = mongoose.model('foundation_push_campaigns', PushCampaignSchema, 'foundation_push_campaigns');
const PushDelivery = mongoose.model('foundation_push_deliveries', PushDeliverySchema, 'foundation_push_deliveries');
const PushRead = mongoose.model('foundation_push_reads', PushReadSchema, 'foundation_push_reads');

module.exports = {
  PushDevice,
  PushCampaign,
  PushDelivery,
  PushRead,
  PUSH_ACCOUNT_TYPES: ACCOUNT_TYPES,
  PUSH_PLATFORMS: PLATFORMS,
  PUSH_CAMPAIGN_TARGET_TYPES: CAMPAIGN_TARGET_TYPES,
  PUSH_DELIVERY_STATUSES: DELIVERY_STATUSES,
};
