'use strict';

const { usersService } = require('../users/users.service');
const { feedbackService } = require('../feedback/feedback.service');
const { FEEDBACK_STATUS } = require('../feedback/feedback.constants');
const { employeesService } = require('../employees/employees.service');
const { getMetrics } = require('../context');
const { remembered } = require('../runtime-cache');

class PlatformOverviewService {
  /** Métricas globales de la plataforma para el super administrador. */
  async get() {
    return remembered('sys:overview', 30_000, async () => {
      const metrics = getMetrics();
      const domainSummary = typeof metrics.globalSummary === 'function'
        ? metrics.globalSummary()
        : Promise.resolve({});

      const [owners, users, employees, openFeedback, totalFeedback, domain] = await Promise.all([
        usersService.listOwners({ page: 1, limit: 1 }),
        usersService.listGlobal({ page: 1, limit: 1 }),
        employeesService.globalOverview(),
        feedbackService.countByStatus(FEEDBACK_STATUS.OPEN),
        feedbackService.countAll(),
        domainSummary,
      ]);

      return {
        companies: owners.pagination?.total ?? 0,
        users: users.pagination?.total ?? 0,
        employees,
        feedback: { open: openFeedback, total: totalFeedback },
        ...(domain ?? {}),
      };
    });
  }
}

module.exports = { PlatformOverviewService, platformOverviewService: new PlatformOverviewService() };
