'use strict';

/**
 * nemkit
 *
 * Single entry point — re-exports all modules.
 *
 * Usage:
 *   const { createApp, createServer, loadEnv, MongoRepository, HttpError, ... } = require('nemkit');
 *
 * All public consumption goes through this entry point. `src/packages` and
 * `src/modules` are internal layout and must not be imported by applications.
 */

const packages = require('./packages');
const foundation = require('./modules/foundation');

// Expose underlying libs for direct access
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const {
  core,
  data,
  http,
  security,
  observability,
  logs,
  cache,
  helpers,
  validators,
  storage,
  queue,
  seeds,
  events,
  system,
  resilience,
  fiscal,
} = packages;

module.exports = {
  // Libs
  express,
  mongoose,
  jwt,

  // Core
  ...core,

  // Data
  ...data,

  // HTTP
  ...http,

  // Security
  ...security,

  // Observability
  ...observability,

  // Logs
  ...logs,

  // Cache
  ...cache,

  // Helpers
  ...helpers,

  // Validators
  ...validators,

  // Storage
  ...storage,

  // Queue
  ...queue,

  // Seeds
  ...seeds,

  // Events
  ...events,

  // System
  ...system,

  // Resilience (reintentos custom de conexión a BD y timeout de request)
  ...resilience,

  // Foundation (opt-in factory; does not start a server or connect Mongo)
  createFoundation: foundation.createFoundation,
  foundation,

  // Fiscal helpers (taxes, snapshots, internal numbering)
  ...fiscal,
  fiscal,

  // Named module access
  modules: { core, data, http, security, observability, logs, cache, helpers, validators, storage, queue, seeds, events, system, resilience, foundation, fiscal },
};
