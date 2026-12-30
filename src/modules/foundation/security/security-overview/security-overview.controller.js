'use strict';

const { success } = require('../../internal');
const { registrationAuditService } = require('../registration-audit/registration-audit.service');
const { blockedEmailService } = require('../blocked-emails/blocked-emails.service');
const { blockedIpService } = require('../blocked-ips/blocked-ips.service');
const { securityCountryService } = require('../security-country/security-country.service');

class SecurityOverviewController {
async summary(_req, res, next) {
    try {
      const [audit, blockedEmails, blockedIps, countries] = await Promise.all([
        registrationAuditService.summary(),
        Promise.all([blockedEmailService.countActive(), blockedEmailService.countAll()]),
        Promise.all([blockedIpService.countActive(), blockedIpService.countAll()]),
        securityCountryService.list({ page: 1, limit: 1 }),
      ]);
      return success(res, {
        ...audit,
        blockedEmails: { active: blockedEmails[0], total: blockedEmails[1] },
        blockedIps: { active: blockedIps[0], total: blockedIps[1] },
        countries: { total: countries.pagination?.total ?? 0 },
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityOverviewController, securityOverviewController: new SecurityOverviewController() };
