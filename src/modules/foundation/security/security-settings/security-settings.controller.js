'use strict';

const { success } = require('../../internal');
const { securitySettingsService } = require('./security-settings.service');
const { settingsUpdateSchema } = require('./security-settings.validator');
const { ADMIN_ACTION } = require('../security.constants');
const { payload, recordSecurityAction } = require('../security.audit');

class SecuritySettingsController {
async getSettings(_req, res, next) {
    try {
      return success(res, await securitySettingsService.get());
    } catch (error) {
      next(error);
    }
  }

async updateSettings(req, res, next) {
    try {
      const data = payload(settingsUpdateSchema, req, res);
      if (!data) return;
      const before = await securitySettingsService.get();
      const settings = await securitySettingsService.update(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.SETTINGS_UPDATE,
        entity: 'settings',
        before: before.overrides,
        after: settings.overrides,
      });
      return success(res, settings, 'Configuración actualizada');
    } catch (error) {
      next(error);
    }
  }

async resetSettings(req, res, next) {
    try {
      const before = await securitySettingsService.get();
      const settings = await securitySettingsService.reset(req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.SETTINGS_RESET,
        entity: 'settings',
        before: before.overrides,
        after: {},
      });
      return success(res, settings, 'Configuración restaurada al entorno');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecuritySettingsController, securitySettingsController: new SecuritySettingsController() };
