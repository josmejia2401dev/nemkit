'use strict';

const { BaseService, HttpError, RECORD_STATUS, UniqueNumberUtil, hashPassword, validatePassword } = require('../internal');
const { EmployeesRepository } = require('./employees.repository');
const { tokensService } = require('../tokens/tokens.service');
const { usersService } = require('../users/users.service');
const { limitsService } = require('../limits/limits.service');
const { remembered, invalidatePrefix, queryHash } = require('../runtime-cache');
const { paginationOptions, positiveInteger } = require('../query.utils');
const {
  EMPLOYEE_ROLE_TO_USER_ROLES,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUS,
  EMPLOYEE_STATUSES,
} = require('../foundation.constants');

const UPDATABLE_FIELDS = Object.freeze([
  'name', 'documentType', 'documentNumber', 'phone', 'role', 'hireDate', 'status', 'photo',
]);

class EmployeesService extends BaseService {
  constructor() {
    super(new EmployeesRepository());
    this.notFoundMessage = 'Employee not found';
  }

  async list(userId, query = {}) {
    const { page, limit, search } = paginationOptions(query);
    const filter = { userId, recordStatus: RECORD_STATUS.ACTIVE };
    const status = query.status ?? EMPLOYEE_STATUS.ACTIVE;

    if (status !== 'all') filter.status = status;

    if (query.role !== undefined) {
      if (!EMPLOYEE_ROLES.includes(query.role)) {
        throw HttpError.badRequest(`role must be one of: ${EMPLOYEE_ROLES.join(', ')}`);
      }
      filter.role = query.role;
    }
    return this.filterAndPaginate(filter, {
      page,
      limit,
      ...(search ? { search: { value: search, fields: ['name', 'documentNumber', 'email', 'phone'] } } : {}),
      sort: { name: 1 },
    });
  }

  /** Lista ligera de empleados activos para selectores (quién vende, quién entrega). */
  async options(userId, query = {}) {
    const filter = { userId, status: EMPLOYEE_STATUS.ACTIVE, recordStatus: RECORD_STATUS.ACTIVE };
    if (query.role !== undefined) {
      if (!EMPLOYEE_ROLES.includes(query.role)) {
        throw HttpError.badRequest(`role must be one of: ${EMPLOYEE_ROLES.join(', ')}`);
      }
      filter.role = query.role;
    }
    const key = `employees:options:${userId}:${queryHash(filter)}`;
    return remembered(key, 60_000, async () => {
      const employees = await this.repository.findOptions(filter);
      return employees.map((e) => ({ id: e._id, name: e.name, role: e.role }));
    });
  }

  async getOwned(id, userId) {
    const employeeId = positiveInteger(id, 'employeeId');
    const employee = await this.findOne({ _id: employeeId, userId, recordStatus: RECORD_STATUS.ACTIVE });
    if (!employee) throw HttpError.notFound('Employee not found');
    return employee;
  }

  /**
   * Resuelve el empresa (empresa) de un empleado autenticado. Usado por el
   * scoping: garantiza que el empleado siga activo y asociado.
   */
  async resolveUserForAccount(employeeId) {
    const employee = await this.repository.findActiveSelf(positiveInteger(employeeId, 'employeeId'));
    if (!employee) throw HttpError.forbidden('This employee account is inactive or no longer associated');
    return employee.userId;
  }

  /**
   * Crea un empleado con su login propio. Email único global entre empleados.
   */
  async create(data, userId, actorId = userId) {
    const { password, ...employeeData } = data;
    const email = String(employeeData.email ?? '').trim().toLowerCase();
    employeeData.email = email;

    if (!email) throw HttpError.badRequest('email is required to create the employee login');
    const passwordError = validatePassword(password, {
      email,
      fullName: employeeData.name,
    });
    if (passwordError) throw HttpError.badRequest(passwordError);
    if (!EMPLOYEE_ROLE_TO_USER_ROLES[employeeData.role]) {
      throw HttpError.badRequest('Invalid employee role');
    }
    // El correo no puede chocar con una cuenta de empresa (users).
    const companyWithEmail = await usersService.findByEmail(email);
    if (companyWithEmail) throw HttpError.conflict('Email already registered');

    const passwordHash = await hashPassword(password);
    try {
      return await limitsService.withLimitSlot(userId, 'employees', async () => {
        const employee = await this.repository.create({
          _id: UniqueNumberUtil.generateRaw(),
          userId,
          ...employeeData,
          passwordHash,
          security: { mustChangePassword: false },
        }, actorId);
        this.#invalidateOptions();
        return employee;
      });
    } catch (error) {
      if (error?.code === 11000) {
        if (String(error?.message ?? '').includes('documentNumber')) {
          throw HttpError.conflict('Employee document number already exists');
        }
        throw HttpError.conflict('Email already registered');
      }
      throw error;
    }
  }

  async update(id, data, userId, actorId = userId) {
    const employeeId = positiveInteger(id, 'employeeId');
    const current = await this.getOwned(employeeId, userId);
    if (!UPDATABLE_FIELDS.some((f) => data[f] !== undefined)) {
      throw HttpError.badRequest('At least one updatable field is required');
    }
    if (data.role !== undefined && !EMPLOYEE_ROLE_TO_USER_ROLES[data.role]) {
      throw HttpError.badRequest('Invalid employee role');
    }
    if (data.email !== undefined && String(data.email).trim().toLowerCase() !== current.email) {
      data.email = String(data.email).trim().toLowerCase();
      const companyWithEmail = await usersService.findByEmail(data.email);
      if (companyWithEmail) throw HttpError.conflict('Email already registered');
    }
    try {
      const employee = await this.updateById(employeeId, data, actorId);
      // Si cambia el rol o se inactiva, revocar las sesiones activas del empleado
      // para que un token viejo no conserve permisos o acceso indebidos.
      const roleChanged = data.role !== undefined && data.role !== current.role;
      const deactivated = data.status === EMPLOYEE_STATUS.INACTIVE;
      if (roleChanged || deactivated) {
        await tokensService.revokeAllSessions(employeeId);
      }
      this.#invalidateOptions();
      return employee;
    } catch (error) {
      if (error?.code === 11000) {
        if (error?.keyPattern?.email) throw HttpError.conflict('Email already registered');
        throw HttpError.conflict('Employee document number already exists');
      }
      throw error;
    }
  }

  /** Baja lógica del empleado: pierde acceso al sistema. */
  async remove(id, userId, actorId = userId) {
    const employeeId = positiveInteger(id, 'employeeId');
    await this.getOwned(employeeId, userId);
    const employee = await this.softDelete(employeeId, actorId);
    await tokensService.revokeAllSessions(employeeId);
    this.#invalidateOptions();
    return employee;
  }

  async resetPassword(id, userId, newPassword, actorId = userId) {
    const employeeId = positiveInteger(id, 'employeeId');
    const employee = await this.getOwned(employeeId, userId);
    const passwordError = validatePassword(newPassword, {
      email: employee.email,
      fullName: employee.name,
    });
    if (passwordError) throw HttpError.badRequest(passwordError);

    const passwordHash = await hashPassword(newPassword);
    await this.updateById(employeeId, {
      passwordHash,
      'security.mustChangePassword': false,
      'security.loginAttempts': 0,
      'security.lockedUntil': null,
      'security.passwordResetToken': null,
      'security.passwordResetExpires': null,
    }, actorId);
    await tokensService.revokeAllSessions(employeeId);
    return { employeeId };
  }

  async changePassword(employeeId, newPlainPassword) {
    const passwordHash = await hashPassword(newPlainPassword);
    return this.updateById(employeeId, { passwordHash }, employeeId);
  }

  // ── Consultas para el panel de plataforma (super admin) ────────────────
  async listByUser(userId, { includeDeleted = false } = {}) {
    const filter = { userId };
    if (!includeDeleted) filter.recordStatus = RECORD_STATUS.ACTIVE;

    const result = await this.filterAndPaginate(
      filter,
      { page: 1, limit: 500, sort: { name: 1 }, includeDeleted },
    );
    return result.data;
  }

  listGlobal(query = {}) {
    return this.repository.listGlobal(query);
  }

  globalOverview() {
    return this.repository.globalOverview();
  }

  countByUser(userId) {
    return this.repository.countDocuments({ userId, recordStatus: RECORD_STATUS.ACTIVE });
  }

  async countByUsers(userIds) {
    if (!userIds.length) return [];
    return this.repository.aggregate([
      { $match: { userId: { $in: userIds }, recordStatus: RECORD_STATUS.ACTIVE } },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
    ]);
  }

  #invalidateOptions() {
    invalidatePrefix('employees:options:');
  }

  // Accesos directos al repositorio para el flujo de autenticación.
  findByEmailWithPassword(email) { return this.repository.findByEmailWithPassword(email); }
  findByIdWithPassword(id) { return this.repository.findByIdWithPassword(id); }
  findByResetToken(token) { return this.repository.findByResetToken(token); }
  updateLoginSecurity(id, data) { return this.repository.updateLoginSecurity(id, data); }
  incrementLoginAttempts(id) { return this.repository.incrementLoginAttempts(id); }
}


/** Presenta un empleado con la forma pública usada por plataforma. */
function presentEmployee(employee, companyName = '', businessType = 'retail') {
  return {
    id: employee.id ?? employee._id,
    fullName: employee.name,
    email: employee.email,
    roles: [String(employee.role ?? '').toUpperCase()],
    phone: employee.phone ?? '',
    documentType: employee.documentType ?? '',
    documentNumber: employee.documentNumber ?? '',
    role: employee.role,
    isOwner: false,
    isEmployee: true,
    status: employee.status,
    recordStatus: employee.recordStatus,
    userId: employee.userId,
    companyName: companyName || `Empresa #${employee.userId}`,
    businessType,
    createdAt: employee.createdAt,
  };
}

module.exports = { EmployeesService, employeesService: new EmployeesService(), presentEmployee };
