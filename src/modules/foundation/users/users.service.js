'use strict';

const { BaseService, HttpError, hashPassword, UniqueNumberUtil, RECORD_STATUS, validatePassword } = require('../internal');
const { UsersRepository } = require('./users.repository');
const { ACCOUNT_TYPE } = require('../foundation.constants');

class UsersService extends BaseService {
  constructor() {
    super(new UsersRepository());
    this.notFoundMessage = 'User not found';
  }

  async getById(id) {
    const user = await this.findById(id);
    if (!user) throw HttpError.notFound('User not found');
    return user;
  }

  /**
   * Registro público: crea el dueño de una cuenta. Su empresa es él mismo,
   * de modo que se convierte en el silo de datos de su propia empresa.
   */
  async create(payload, userId = null) {
    const email = String(payload.email ?? '').trim().toLowerCase();
    if (!email) throw HttpError.badRequest('email is required');
    const existing = await this.repository.findByEmail(email);
    if (existing) throw HttpError.conflict('Email already registered');
    const passwordHash = await hashPassword(payload.password);
    const ownerId = UniqueNumberUtil.generateRaw();
    try {
      return await this.repository.create(
        {
          _id: ownerId,
          userId: ownerId,
          accountType: ACCOUNT_TYPE.COMPANY_OWNER,
          fullName: payload.fullName,
          email,
          phone: payload.phone ?? '',
          documentType: payload.documentType ?? 'CC',
          documentNumber: payload.documentNumber ?? '',
          companyName: payload.companyName ?? '',
          businessType: payload.businessType === 'restaurant' ? 'restaurant' : 'retail',
          passwordHash,
          roles: ['ADMIN'],
          security: { mustChangePassword: false },
          ...(payload.consents
            ? {
              consents: {
                termsAndConditions: {
                  accepted: payload.consents.termsAndConditions?.accepted === true,
                  acceptedAt: payload.consents.termsAndConditions?.acceptedAt ?? null,
                },
                personalDataProcessing: {
                  accepted: payload.consents.personalDataProcessing?.accepted === true,
                  acceptedAt: payload.consents.personalDataProcessing?.acceptedAt ?? null,
                },
              },
              marketingConsent: payload.marketingConsent === true,
              marketingConsentUpdatedAt: payload.marketingConsentUpdatedAt ?? null,
            }
            : {}),
        },
        userId,
      );
    } catch (error) {
      if (error?.code === 11000) throw HttpError.conflict('Email already registered');
      throw error;
    }
  }

  async createEmployeeAccount(payload, actorId, session) {
    const email = String(payload.email ?? '').trim().toLowerCase();
    const fullName = String(payload.fullName ?? '').trim();
    if (!email || !fullName) throw HttpError.badRequest('Employee name and email are required');
    const invalidPassword = validatePassword(payload.password, { email, fullName });
    if (invalidPassword) throw HttpError.badRequest(invalidPassword);
    if (!Number.isInteger(payload.userId) || payload.userId < 1) {
      throw HttpError.badRequest('userId must be a positive integer');
    }
    if (!Number.isInteger(payload.employeeId) || payload.employeeId < 1) {
      throw HttpError.badRequest('employeeId must be a positive integer');
    }
    if (!Array.isArray(payload.roles) || payload.roles.length === 0) {
      throw HttpError.badRequest('At least one user role is required');
    }

    const passwordHash = await hashPassword(payload.password);
    try {
      return await this.repository.createEmployeeAccount({
        _id: UniqueNumberUtil.generateRaw(),
        fullName,
        email,
        passwordHash,
        roles: payload.roles,
        accountType: ACCOUNT_TYPE.EMPLOYEE,
        userId: payload.userId,
        employeeId: payload.employeeId,
        emailVerified: true,
        security: { mustChangePassword: false },
      }, actorId, session);
    } catch (error) {
      if (error?.code === 11000) throw HttpError.conflict('Email already registered');
      throw error;
    }
  }

  async updateEmployeeAccount(id, data, actorId, session) {
    const update = {};
    if (data.roles !== undefined) {
      if (!Array.isArray(data.roles) || data.roles.length === 0) {
        throw HttpError.badRequest('At least one user role is required');
      }
      update.roles = data.roles;
    }
    if (data.recordStatus !== undefined) {
      if (!Object.values(RECORD_STATUS).includes(data.recordStatus)) {
        throw HttpError.badRequest('Invalid user status');
      }
      update.recordStatus = data.recordStatus;
    }
    if (!Object.keys(update).length) return null;
    return this.repository.updateEmployeeAccount(id, update, actorId, session);
  }

  findAvailableEmployeeByEmail(email, session = null) {
    return this.repository.findAvailableEmployeeByEmail(String(email ?? '').trim().toLowerCase(), session);
  }

  async associateUnassignedEmployee(id, association, actorId, session) {
    const user = await this.repository.associateUnassignedEmployee(id, {
      accountType: ACCOUNT_TYPE.EMPLOYEE,
      recordStatus: RECORD_STATUS.ACTIVE,
      userId: association.userId,
      employeeId: association.employeeId,
      roles: association.roles,
    }, actorId, session);
    if (!user) throw HttpError.conflict('This account is no longer available for association');
    return user;
  }

  async disassociateEmployee(id, userId, employeeId, actorId, session) {
    const user = await this.repository.disassociateEmployee(id, userId, employeeId, actorId, session);
    if (!user) throw HttpError.conflict('This employee account is no longer associated with this company');
    return user;
  }

  findByEmail(email) { return this.repository.findByEmail(email); }
  findByEmailWithVerification(email) { return this.repository.findByEmailWithVerification(email); }
  findByIdWithPassword(id) { return this.repository.findByIdWithPassword(id); }
  findByResetToken(token) { return this.repository.findByResetToken(token); }
  updateLoginSecurity(id, data) { return this.repository.updateLoginSecurity(id, data); }
  setEmailVerification(id, data) { return this.repository.setEmailVerification(id, data); }
  clearEmailVerification(id) { return this.repository.clearEmailVerification(id); }
  markEmailVerified(id) { return this.repository.markEmailVerified(id); }
  incrementVerificationAttempts(id) { return this.repository.incrementVerificationAttempts(id); }

  // ── Operaciones de plataforma (super admin, globales) ──────────────────
  listGlobal(options) { return this.repository.listGlobal(options); }
  listOwners(options) { return this.repository.listOwners(options); }
  listEmployeesOfUser(userId) { return this.repository.listEmployeesOfUser(userId); }
  countByUser(userId) { return this.repository.countByUser(userId); }
  countByUsers(userIds) { return this.repository.countByUsers(userIds); }
  findByIds(ids) { return this.repository.findByIds(ids); }

  async changePassword(userId, newPlainPassword) {
    const passwordHash = await hashPassword(newPlainPassword);
    return this.updateById(userId, { passwordHash }, userId);
  }
}


function resolveAccountType(user) {
  if (user.accountType && Object.values(ACCOUNT_TYPE).includes(user.accountType)) return user.accountType;
  if (user.employeeId != null) return ACCOUNT_TYPE.EMPLOYEE;
  if (user.roles?.includes('SUPERADMIN')) return ACCOUNT_TYPE.SUPERADMIN;
  return ACCOUNT_TYPE.COMPANY_OWNER;
}

function presentPlatformUser(user, companyName = '', companyBusinessType = null) {
  if (!user) return null;
  const accountType = resolveAccountType(user);
  const isSuperAdmin = accountType === ACCOUNT_TYPE.SUPERADMIN || user.roles?.includes('SUPERADMIN');
  const accountLabel = accountType === ACCOUNT_TYPE.COMPANY_OWNER && isSuperAdmin
    ? 'Titular de empresa · Superadministrador'
    : {
      [ACCOUNT_TYPE.COMPANY_OWNER]: 'Titular de empresa',
      [ACCOUNT_TYPE.EMPLOYEE]: 'Empleado asociado',
      [ACCOUNT_TYPE.UNASSIGNED_EMPLOYEE]: 'Empleado sin asociación',
      [ACCOUNT_TYPE.SUPERADMIN]: 'Superadministrador',
    }[accountType];
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    roles: user.roles ?? [],
    userId: user.userId ?? null,
    companyName: companyName || user.companyName || '',
    businessType: accountType === ACCOUNT_TYPE.EMPLOYEE
      ? companyBusinessType ?? user.businessType ?? 'retail'
      : user.businessType ?? 'retail',
    employeeId: user.employeeId ?? null,
    accountType,
    accountLabel,
    isOwner: accountType === ACCOUNT_TYPE.COMPANY_OWNER,
    isEmployee: accountType === ACCOUNT_TYPE.EMPLOYEE,
    isUnassigned: accountType === ACCOUNT_TYPE.UNASSIGNED_EMPLOYEE,
    isSuperAdmin,
    recordStatus: user.recordStatus,
    security: {
      lastLoginAt: user.security?.lastLoginAt ?? null,
      lockedUntil: user.security?.lockedUntil ?? null,
      mustChangePassword: user.security?.mustChangePassword ?? false,
    },
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

module.exports = { UsersService, usersService: new UsersService(), presentPlatformUser, resolveAccountType };
