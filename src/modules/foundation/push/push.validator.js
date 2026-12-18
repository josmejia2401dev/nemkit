'use strict';

const { createValidator } = require('../internal');
const { PUSH_PLATFORMS } = require('./push.model');

const isInteger = (value, field) => (Number.isSafeInteger(value) ? null : `${field} must be an integer`);

function isIpLiteral(hostname) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.startsWith('[') && hostname.endsWith(']')) return true;
  return hostname.includes(':');
}

function validatePushEndpoint(value) {
  if (typeof value !== 'string') return 'endpoint must be a string';
  let url;
  try {
    url = new URL(value);
  } catch {
    return 'endpoint must be a valid URL';
  }
  if (url.protocol !== 'https:') return 'endpoint must use https';
  if (url.username || url.password) return 'endpoint must not include credentials';
  if (url.port && url.port !== '443') return 'endpoint must use the default https port';
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost')
    || hostname.endsWith('.local') || hostname.endsWith('.internal')
    || !hostname.includes('.') || isIpLiteral(hostname)) {
    return 'endpoint host is not allowed';
  }
  return null;
}

const BASE64URL_KEY = /^[A-Za-z0-9_-]+={0,2}$/;

function validateSubscriptionKeys(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'keys must be an object with p256dh and auth';
  }
  const { p256dh, auth } = value;
  if (typeof p256dh !== 'string' || p256dh.length < 40 || p256dh.length > 200 || !BASE64URL_KEY.test(p256dh)) {
    return 'keys.p256dh is invalid';
  }
  if (typeof auth !== 'string' || auth.length < 12 || auth.length > 100 || !BASE64URL_KEY.test(auth)) {
    return 'keys.auth is invalid';
  }
  return null;
}

function validateNotificationUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 500) {
    return 'url is invalid';
  }
  if (value.startsWith('/') && !value.startsWith('//')) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return 'url must be https or an app-relative path';
    if (!url.hostname || isIpLiteral(url.hostname) || url.hostname.toLowerCase() === 'localhost') {
      return 'url host is not allowed';
    }
    return null;
  } catch {
    return 'url must be https or an app-relative path';
  }
}

function validateDeviceIds(value, field, data) {
  if (!Array.isArray(value)) return 'deviceIds must be an array of ids';
  if (value.length === 0) {
    return data?.target === 'devices' ? 'deviceIds must contain at least one id' : null;
  }
  if (value.length > 500) return 'deviceIds must contain at most 500 ids';
  for (const id of value) {
    if (!Number.isSafeInteger(id) || id < 1) return 'deviceIds must contain positive integer ids';
  }
  return null;
}

const registerSchema = createValidator({
  endpoint: {
    type: 'string',
    required: true,
    trim: true,
    minLength: 10,
    maxLength: 2048,
    custom: (value) => validatePushEndpoint(value),
  },
  keys: {
    type: 'object',
    required: true,
    custom: (value) => validateSubscriptionKeys(value),
  },
  label: { type: 'string', trim: true, maxLength: 80 },
  platform: { type: 'string', enum: PUSH_PLATFORMS },
});

const heartbeatSchema = createValidator({
  deviceId: { type: 'number', required: true, toNumber: true, min: 1, custom: isInteger },
});

const deviceIdSchema = createValidator({
  id: { type: 'number', required: true, toNumber: true, min: 1, custom: isInteger },
});

const listQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000, custom: isInteger },
  limit: { type: 'number', toNumber: true, min: 1, max: 100, custom: isInteger },
  search: { type: 'string', trim: true, maxLength: 100 },
  status: { type: 'string', enum: ['all', 'online', 'offline', 'invalid'] },
  accountType: { type: 'string', enum: ['user', 'employee'] },
  platform: { type: 'string', enum: PUSH_PLATFORMS },
});

const sendSchema = createValidator({
  target: { type: 'string', required: true, enum: ['all', 'devices'] },
  deviceIds: {
    type: 'array',
    custom: (value, field, data) => validateDeviceIds(value, field, data),
  },
  title: { type: 'string', required: true, trim: true, minLength: 1, maxLength: 120 },
  body: { type: 'string', required: true, trim: true, minLength: 1, maxLength: 500 },
  url: { type: 'string', trim: true, maxLength: 500, custom: (value) => validateNotificationUrl(value) },
  tag: {
    type: 'string',
    trim: true,
    maxLength: 64,
    pattern: /^[A-Za-z0-9_-]+$/,
    message: 'tag may only contain letters, numbers, hyphens and underscores',
  },
});

const campaignsQuerySchema = createValidator({
  page: { type: 'number', toNumber: true, min: 1, max: 100000, custom: isInteger },
  limit: { type: 'number', toNumber: true, min: 1, max: 100, custom: isInteger },
});

const inboxQuerySchema = campaignsQuerySchema;

const campaignIdSchema = createValidator({
  campaignId: { type: 'number', required: true, toNumber: true, min: 1, custom: isInteger },
});

module.exports = {
  registerSchema,
  heartbeatSchema,
  deviceIdSchema,
  listQuerySchema,
  sendSchema,
  campaignsQuerySchema,
  inboxQuerySchema,
  campaignIdSchema,
  validatePushEndpoint,
  validateSubscriptionKeys,
};
