'use strict';

const { success, created, paginated, HttpError } = require('../internal');
const { pushService: service } = require('./push.service');
const {
  registerSchema,
  heartbeatSchema,
  deviceIdSchema,
  listQuerySchema,
  sendSchema,
  campaignsQuerySchema,
  inboxQuerySchema,
  campaignIdSchema,
} = require('./push.validator');

function check(schema, data, req, res) {
  const result = schema.check(data ?? {}, req);
  if (result.errorResponse) {
    res.status(400).json(result.errorResponse);
    return null;
  }
  return result.sanitized;
}

/**
 * Identidad del dispositivo a partir de la sesión ya autenticada.
 * Los superadmins de plataforma (sin empresa) no reciben push.
 */
function actorFromRequest(req) {
  const user = req.user ?? {};
  const roles = Array.isArray(user.roles) ? user.roles : [];
  const isEmployee = String(user.type ?? '') === 'employee';
  const isPlatformAccount = roles.includes('SUPERADMIN') && user.userId == null;
  const companyId = isPlatformAccount
    ? null
    : (user.userId ?? (isEmployee ? null : user.id));
  return {
    accountType: isEmployee ? 'employee' : 'user',
    accountId: Number(isEmployee ? (user.employeeId ?? user.id) : user.id),
    companyId: companyId == null ? null : Number(companyId),
    accountName: user.fullName ?? user.name ?? '',
    accountEmail: user.email ?? '',
  };
}

class PushController {
  config(req, res, next) {
    try {
      if (actorFromRequest(req).companyId == null) {
        throw HttpError.forbidden('Push notifications are available for company accounts');
      }
      return success(res, service.getConfig());
    } catch (error) {
      next(error);
    }
  }

  async register(req, res, next) {
    try {
      const body = check(registerSchema, req.body, req, res);
      if (!body) return;
      const result = await service.register(actorFromRequest(req), body, req.headers['user-agent']);
      if (result.created) return created(res, result, 'Dispositivo registrado');
      return success(res, result, 'Dispositivo actualizado');
    } catch (error) {
      next(error);
    }
  }

  async heartbeat(req, res, next) {
    try {
      const body = check(heartbeatSchema, req.body, req, res);
      if (!body) return;
      return success(res, await service.heartbeat(actorFromRequest(req), body.deviceId));
    } catch (error) {
      next(error);
    }
  }

  async listMine(req, res, next) {
    try {
      return success(res, await service.listMine(actorFromRequest(req)));
    } catch (error) {
      next(error);
    }
  }

  async unregister(req, res, next) {
    try {
      const params = check(deviceIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await service.unregisterOwn(actorFromRequest(req), params.id), 'Dispositivo eliminado');
    } catch (error) {
      next(error);
    }
  }

  async inbox(req, res, next) {
    try {
      const query = check(inboxQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.listInbox(actorFromRequest(req), query);
      return success(res, result.data, 'OK', 200, {
        pagination: result.pagination,
        unread: result.unread,
      });
    } catch (error) {
      next(error);
    }
  }

  async markInboxRead(req, res, next) {
    try {
      const params = check(campaignIdSchema, req.params, req, res);
      if (!params) return;
      const result = await service.markInboxRead(actorFromRequest(req), params.campaignId);
      return success(res, result, 'Notificación marcada como leída');
    } catch (error) {
      next(error);
    }
  }

  async markAllInboxRead(req, res, next) {
    try {
      return success(
        res,
        await service.markAllInboxRead(actorFromRequest(req)),
        'Notificaciones marcadas como leídas',
      );
    } catch (error) {
      next(error);
    }
  }

  async deleteInboxItem(req, res, next) {
    try {
      const params = check(campaignIdSchema, req.params, req, res);
      if (!params) return;
      const result = await service.deleteInboxItem(actorFromRequest(req), params.campaignId);
      return success(res, result, 'Notificación eliminada');
    } catch (error) {
      next(error);
    }
  }

  async sysListDevices(req, res, next) {
    try {
      const query = check(listQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.listDevicesForAdmin(query);
      return success(res, result.data, 'OK', 200, {
        pagination: result.pagination,
        summary: result.summary,
      });
    } catch (error) {
      next(error);
    }
  }

  async sysGetDevice(req, res, next) {
    try {
      const params = check(deviceIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await service.getDeviceForAdmin(params.id));
    } catch (error) {
      next(error);
    }
  }

  async sysRevokeDevice(req, res, next) {
    try {
      const params = check(deviceIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await service.revokeDeviceForAdmin(params.id, req.user.id), 'Dispositivo eliminado');
    } catch (error) {
      next(error);
    }
  }

  async sysSend(req, res, next) {
    try {
      const body = check(sendSchema, req.body, req, res);
      if (!body) return;
      if (body.target === 'devices' && !body.deviceIds?.length) {
        return res.status(400).json({
          success: false,
          error: 'Validation Error',
          message: 'Invalid input data',
          errors: [{ field: 'deviceIds', message: 'deviceIds must contain at least one id' }],
        });
      }
      return success(res, await service.sendNotification(body, req.user.id), 'Notificación enviada');
    } catch (error) {
      next(error);
    }
  }

  async sysListCampaigns(req, res, next) {
    try {
      const query = check(campaignsQuerySchema, req.query, req, res);
      if (!query) return;
      const result = await service.listCampaigns(query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

  async sysGetCampaign(req, res, next) {
    try {
      const params = check(deviceIdSchema, req.params, req, res);
      if (!params) return;
      return success(res, await service.getCampaign(params.id));
    } catch (error) {
      next(error);
    }
  }

  async sysDeleteCampaign(req, res, next) {
    try {
      const params = check(deviceIdSchema, req.params, req, res);
      if (!params) return;
      return success(
        res,
        await service.deleteCampaign(params.id, req.user.id),
        'Notificación eliminada',
      );
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { PushController, pushController: new PushController() };
