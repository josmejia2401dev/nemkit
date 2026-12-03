'use strict';

const { success, paginated } = require('../../internal');
const { registrationAuditService } = require('./registration-audit.service');
const { attemptUpdateSchema, attemptBlockSchema, attemptBulkBlockSchema, attemptPurgeSchema } = require('./registration-audit.validator');
const { ADMIN_ACTION } = require('../security.constants');
const { payload, recordSecurityAction } = require('../security.audit');

class RegistrationAuditController {
async listRegistrations(req, res, next) {
    try {
      const result = await registrationAuditService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

async exportRegistrations(req, res, next) {
    try {
      const { csv, rows, truncated } = await registrationAuditService.exportCsv(req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="intentos-registro.csv"');
      res.setHeader('X-Total-Rows', String(rows));
      res.setHeader('X-Truncated', truncated ? 'true' : 'false');
      return res.send(`\uFEFF${csv}`);
    } catch (error) {
      next(error);
    }
  }

async registrationStats(req, res, next) {
    try {
      return success(res, await registrationAuditService.stats(req.query));
    } catch (error) {
      next(error);
    }
  }

async reviewRegistration(req, res, next) {
    try {
      const data = payload(attemptUpdateSchema, req, res);
      if (!data) return;
      const { before, after } = await registrationAuditService.review(
        req.params.id,
        data,
        req.user.id,
      );
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.ATTEMPT_REVIEW,
        entity: 'registration',
        entityId: Number(req.params.id),
        before: { reviewStatus: before.reviewStatus, reviewNotes: before.reviewNotes },
        after: { reviewStatus: after.reviewStatus, reviewNotes: after.reviewNotes },
      });
      return success(res, after, 'Intento actualizado');
    } catch (error) {
      next(error);
    }
  }

async blockRegistration(req, res, next) {
    try {
      const data = payload(attemptBlockSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.blockOne(
        req.params.id,
        data,
        req.user.id,
      );
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.ATTEMPT_BLOCK,
        entity: 'registration',
        entityId: Number(req.params.id),
        after: {
          scope: data.scope,
          blockId: result.block?.blockId ?? null,
          value: result.block?.value ?? null,
          created: result.created,
        },
      });
      return success(res, result.attempt, result.created ? 'Intento bloqueado' : 'Intento vinculado al bloqueo existente');
    } catch (error) {
      next(error);
    }
  }

async unblockRegistration(req, res, next) {
    try {
      const after = await registrationAuditService.unblockOne(req.params.id, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.ATTEMPT_UNBLOCK,
        entity: 'registration',
        entityId: Number(req.params.id),
        after: { decision: after.decision, reasonCode: after.reasonCode },
      });
      return success(res, after, 'Intento desbloqueado');
    } catch (error) {
      next(error);
    }
  }

async bulkBlockRegistrations(req, res, next) {
    try {
      const data = payload(attemptBulkBlockSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.bulkBlock(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.ATTEMPT_BULK_BLOCK,
        entity: 'registration',
        after: { ids: data.ids, ...result },
      });
      return success(res, result, 'Indicadores bloqueados');
    } catch (error) {
      next(error);
    }
  }

async purgeRegistrations(req, res, next) {
    try {
      const data = payload(attemptPurgeSchema, req, res);
      if (!data) return;
      const result = await registrationAuditService.purge(data, req.user.id);
      await recordSecurityAction(req, {
        action: ADMIN_ACTION.ATTEMPT_PURGE,
        entity: 'registration',
        after: result,
      });
      return success(res, result, 'Intentos purgados');
    } catch (error) {
      next(error);
    }
  }

async getRegistration(req, res, next) {
    try {
      return success(res, await registrationAuditService.getDetail(req.params.id));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { RegistrationAuditController, registrationAuditController: new RegistrationAuditController() };
