'use strict';

const { HttpError, hashPassword, comparePassword, validatePassword } = require('../internal');
const { employeesService } = require('../employees/employees.service');
const { tokensService } = require('../tokens/tokens.service');
const { passwordResetSecurity } = require('../security/guards/password-reset-security');

/**
 * Perfil del EMPLEADO autenticado: consulta y edita sus propios datos y cambia
 * su contraseña. Opera sobre su registro en foundation_employees (no sobre la
 * empresa). El cargo (role) lo administra la empresa, no el empleado.
 */
class EmployeesProfileService {
  async get(employeeId) {
    const employee = await employeesService.findById(employeeId);
    if (!employee) throw HttpError.notFound('Employee not found');
    return {
      id: employee.id,
      name: employee.name,
      email: employee.email,
      phone: employee.phone ?? '',
      role: employee.role,
      documentType: employee.documentType ?? null,
      documentNumber: employee.documentNumber ?? '',
      status: employee.status,
      security: {
        lastLoginAt: employee.security?.lastLoginAt ?? null,
      },
      createdAt: employee.createdAt,
      updatedAt: employee.updatedAt,
    };
  }

  async update(employeeId, data) {
    try {
      const employee = await employeesService.updateById(employeeId, data, employeeId);
      return { name: employee.name, email: employee.email, phone: employee.phone ?? '' };
    } catch (error) {
      if (error?.code === 11000) throw HttpError.conflict('Email already registered');
      throw error;
    }
  }

  async changePassword(employeeId, currentPassword, newPassword, deviceInfo = {}) {
    const employee = await employeesService.findByIdWithPassword(employeeId);
    if (!employee) throw HttpError.badRequest('Current password is incorrect');

    await passwordResetSecurity.assertAllowed({
      email: employee.email,
      ip: deviceInfo.ip ?? null,
      userAgent: deviceInfo.userAgent ?? null,
      turnstileToken: deviceInfo.turnstileToken,
      requestPath: deviceInfo.requestPath ?? '/foundation/employees/profile/password',
      eventType: 'change_password',
    });

    const passwordError = validatePassword(newPassword, {
      email: employee.email,
      fullName: employee.name,
    });
    if (passwordError) throw HttpError.badRequest(passwordError);

    if (!(await comparePassword(currentPassword, employee.passwordHash))) {
      throw HttpError.badRequest('Current password is incorrect');
    }
    const passwordHash = await hashPassword(newPassword);
    await employeesService.updateById(employeeId, {
      passwordHash,
      'security.mustChangePassword': false,
    }, employeeId);
    await tokensService.revokeAllSessions(employeeId);
  }
}

module.exports = { EmployeesProfileService, employeesProfileService: new EmployeesProfileService() };
