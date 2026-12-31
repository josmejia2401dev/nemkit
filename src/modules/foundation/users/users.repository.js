'use strict';

const { MongoRepository } = require('../internal');
const User = require('./users.model');
const { ACCOUNT_TYPE } = require('../foundation.constants');
const { applyMongoTimeout } = require('../../../packages/adapters/mongo/mongo-query');
const { escapeRegex } = require('../query.utils');

class UsersRepository extends MongoRepository {
  constructor() { super(User); }

  async findByEmail(email) {
    const doc = await this.model.findOne({ email, ...this._baseFilter() }).select('+passwordHash');
    return this.normalizeOutput(doc);
  }

  /**
   * Cuentas afectadas por un bloqueo de correo o dominio. El dominio cubre
   * también subdominios, igual que la lista negra de registro.
   */
  async findByEmailOrDomain({ email = null, domain = null } = {}) {
    const filter = email
      ? { email }
      : { email: { $regex: `@(?:[a-z0-9-]+\\.)*${escapeRegex(domain)}$`, $options: 'i' } };
    const docs = await this._applyTimeout(
      this.model.find({ ...filter, ...this._baseFilter() }).select('_id email').lean(),
    );
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  async findByEmailWithVerification(email) {
    const doc = await this.model
      .findOne({ email, ...this._baseFilter() })
      .select('+emailVerification.codeHash');
    return this.normalizeOutput(doc);
  }

  async setEmailVerification(id, data) {
    const doc = await this.model.findOneAndUpdate(
      { _id: id, ...this._baseFilter() },
      { $set: data },
      { returnDocument: 'after' },
    );
    return this.normalizeOutput(doc);
  }


  async markEmailVerified(id) {
    return this.model.updateOne(
      { _id: id },
      {
        $set: {
          emailVerified: true,
          'emailVerification.codeHash': null,
          'emailVerification.expiresAt': null,
          'emailVerification.attempts': 0,
          'emailVerification.lastSentAt': null,
          'emailVerification.verifiedAt': new Date(),
        },
      },
    );
  }

  async incrementVerificationAttempts(id, maxAttempts = Infinity) {
    const filter = { _id: id, ...this._baseFilter() };
    if (Number.isFinite(maxAttempts)) {
      filter.$or = [
        { 'emailVerification.attempts': { $lt: maxAttempts } },
        { 'emailVerification.attempts': null },
      ];
    }
    const result = await this.model.updateOne(
      filter,
      { $inc: { 'emailVerification.attempts': 1 } },
    );
    return result.modifiedCount > 0;
  }

  async findByIdWithPassword(id) {
    const doc = await this.model.findOne({ _id: id, ...this._baseFilter() }).select('+passwordHash');
    return this.normalizeOutput(doc);
  }

  async findByResetToken(token) {
    const doc = await this.model
      .findOne({ 'security.passwordResetToken': token, ...this._baseFilter() })
      .select('+security.passwordResetToken +security.passwordResetExpires');
    return this.normalizeOutput(doc);
  }

  async updateLoginSecurity(id, data) {
    const doc = await this.model.findOneAndUpdate({ _id: id, ...this._baseFilter() }, data, { returnDocument: 'after' });
    return this.normalizeOutput(doc);
  }

  async incrementLoginAttempts(id) {
    const doc = await this.model.findOneAndUpdate(
      { _id: id, ...this._baseFilter() },
      { $inc: { 'security.loginAttempts': 1 } },
      { returnDocument: 'after' },
    );
    return this.normalizeOutput(doc);
  }

  async findByIds(ids) {
    const docs = await this._applyTimeout(this.model.find({
      _id: { $in: ids },
      ...this._baseFilter(),
    }).lean());
    return docs.map((doc) => this.normalizeOutput(doc));
  }

  /**
   * Listado GLOBAL de usuarios (uso exclusivo del super admin). No acota por
   * empresa. Soporta filtro por rol, por tipo (dueños vs empleados) y búsqueda.
   */
  async listGlobal({ page = 1, limit = 20, search = null, role = null, kind = null } = {}) {
    const criteria = [];
    if (role) criteria.push({ roles: role });
    if (kind === 'owner') {
      criteria.push({ $or: [
        { accountType: ACCOUNT_TYPE.COMPANY_OWNER },
        {
          accountType: null,
          employeeId: null,
          roles: { $nin: ['SUPERADMIN'] },
        },
      ] });
    }
    if (kind === 'employee') criteria.push({ employeeId: { $ne: null } });
    if (kind === 'unassigned_employee') criteria.push({ accountType: ACCOUNT_TYPE.UNASSIGNED_EMPLOYEE });
    if (kind === 'super_admin') criteria.push({ roles: 'SUPERADMIN' });
    const filter = criteria.length ? { $and: criteria } : {};
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { createdAt: -1 },
      search: search ? { value: search, fields: ['fullName', 'email', 'companyName'] } : null,
    });
  }

  /**
   * Listado GLOBAL de empresas: cada empresa ES su usuario dueño (userId === _id).
   * Un usuario dueño no tiene employeeId.
   */
  async listOwners({ page = 1, limit = 20, search = null } = {}) {
    const filter = {
      $and: [{ $or: [
        { accountType: ACCOUNT_TYPE.COMPANY_OWNER },
        {
          accountType: null,
          employeeId: null,
          roles: { $nin: ['SUPERADMIN'] },
        },
      ] }],
    };
    return this.filterAndPaginate(filter, {
      page,
      limit,
      sort: { createdAt: -1 },
      search: search ? { value: search, fields: ['fullName', 'email', 'companyName'] } : null,
    });
  }

  /** Empleados (usuarios de login) de una empresa/empresa dada. */
  async listEmployeesOfUser(userId) {
    const docs = await this.model
      .find({ userId, employeeId: { $ne: null }, ...this._baseFilter() })
      .sort({ createdAt: 1 })
      .lean();
    return docs.map((d) => this.normalizeOutput(d));
  }

  /** Cuenta usuarios de un empresa (dueño + empleados). */
  countByUser(userId) {
    return this.model.countDocuments({ userId, ...this._baseFilter() });
  }

  countByUsers(userIds) {
    if (!userIds.length) return Promise.resolve([]);
    const aggregation = this.model.aggregate([
      { $match: { userId: { $in: userIds }, ...this._baseFilter() } },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
    ]);
    return applyMongoTimeout(aggregation, this.queryTimeoutMs);
  }

}


module.exports = { UsersRepository };
