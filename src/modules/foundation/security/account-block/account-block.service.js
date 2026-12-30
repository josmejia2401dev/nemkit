'use strict';

const { getLogger } = require('../../context');

/**
 * Efectos colaterales de un bloqueo de correo/dominio sobre cuentas existentes:
 * revoca todas sus sesiones para que un usuario bloqueado no pueda seguir
 * operando con tokens ya emitidos. Los repositorios y el servicio de tokens se
 * cargan de forma diferida para no crear ciclos con `internal`.
 */
class AccountBlockService {
  async revokeSessionsForBlock({ kind, value } = {}) {
    const target = normalizeTarget(kind, value);
    if (!target) return { accounts: 0, sessionsRevoked: 0 };

    const accounts = await this.#findAccounts(target);
    if (!accounts.length) return { accounts: 0, sessionsRevoked: 0 };

    const { tokensService } = require('../../tokens/tokens.service');
    let sessionsRevoked = 0;

    for (const account of accounts) {
      try {
        const result = await tokensService.revokeAllSessions(account.id);
        sessionsRevoked += Number(result?.deletedCount ?? 0);
      } catch (error) {
        // El bloqueo debe prevalecer aunque falle la revocación de un token.
        try {
          getLogger().warn('Session revocation after block failed', {
            accountId: account.id,
            type: account.type,
            error: error?.message,
          });
        } catch { /* logger no disponible */ }
      }
    }

    return { accounts: accounts.length, sessionsRevoked };
  }

  async #findAccounts({ email, domain }) {
    const { UsersRepository } = require('../../users/users.repository');
    const { EmployeesRepository } = require('../../employees/employees.repository');
    const [users, employees] = await Promise.all([
      new UsersRepository().findByEmailOrDomain({ email, domain }),
      new EmployeesRepository().findByEmailOrDomain({ email, domain }),
    ]);

    return [
      ...users.map((item) => ({ id: item.id, type: 'user' })),
      ...employees.map((item) => ({ id: item.id, type: 'employee' })),
    ];
  }
}

function normalizeTarget(kind, value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return null;
  if (kind === 'email') return { email: normalized, domain: null };
  if (kind === 'domain') return { email: null, domain: normalized };
  return null;
}

module.exports = { AccountBlockService, accountBlockService: new AccountBlockService() };
