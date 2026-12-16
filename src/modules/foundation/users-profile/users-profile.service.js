'use strict';

const { HttpError, hashPassword, comparePassword } = require('../internal');
const { usersService } = require('../users/users.service');

class ProfileService {
  async get(userId) {
    const user = await usersService.getById(userId);
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      roles: user.roles,
      companyName: user.companyName ?? '',
      businessType: user.businessType ?? 'retail',
      logoUrl: user.companyLogoUrl ?? '',
      whatsapp: user.companyWhatsapp ?? '',
      phone: user.phone ?? '',
      documentType: user.documentType ?? 'CC',
      documentNumber: user.documentNumber ?? '',
      nitVerificationDigit: user.nitVerificationDigit ?? '',
      fiscalAddress: user.fiscalAddress ?? '',
      fiscalCity: user.fiscalCity ?? '',
      fiscalDepartment: user.fiscalDepartment ?? '',
      taxRegime: user.taxRegime ?? '',
      taxResponsibilities: Array.isArray(user.taxResponsibilities) ? user.taxResponsibilities : [],
      invoiceResolutionNumber: user.invoiceResolutionNumber ?? '',
      invoiceResolutionDate: user.invoiceResolutionDate ?? '',
      invoicePrefix: user.invoicePrefix ?? '',
      invoiceRangeFrom: user.invoiceRangeFrom ?? '',
      invoiceRangeTo: user.invoiceRangeTo ?? '',
      invoiceResolutionValidFrom: user.invoiceResolutionValidFrom ?? '',
      invoiceResolutionValidUntil: user.invoiceResolutionValidUntil ?? '',
      security: {
        loginAttempts: user.security?.loginAttempts ?? 0,
        lastLockedAt: user.security?.lastLockedAt ?? null,
        lockedUntil: user.security?.lockedUntil ?? null,
        lastLoginAt: user.security?.lastLoginAt ?? null,
        mustChangePassword: user.security?.mustChangePassword ?? false,
      },
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async update(userId, data) {
    try {
      const update = { ...data };
      if (Object.prototype.hasOwnProperty.call(update, 'logoUrl')) {
        update.companyLogoUrl = update.logoUrl;
        delete update.logoUrl;
      }
      if (Object.prototype.hasOwnProperty.call(update, 'whatsapp')) {
        update.companyWhatsapp = update.whatsapp;
        delete update.whatsapp;
      }
      if (update.invoiceRangeFrom && update.invoiceRangeTo) {
        const from = Number(update.invoiceRangeFrom);
        const to = Number(update.invoiceRangeTo);
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
          throw HttpError.badRequest('invoiceRangeFrom must be a positive integer and not greater than invoiceRangeTo');
        }
      }
      const user = await usersService.updateById(userId, update, userId);
      return {
        fullName: user.fullName,
        email: user.email,
        companyName: user.companyName ?? '',
        businessType: user.businessType ?? 'retail',
        logoUrl: user.companyLogoUrl ?? '',
        whatsapp: user.companyWhatsapp ?? '',
        phone: user.phone ?? '',
        documentType: user.documentType ?? 'CC',
        documentNumber: user.documentNumber ?? '',
        nitVerificationDigit: user.nitVerificationDigit ?? '',
        fiscalAddress: user.fiscalAddress ?? '',
        fiscalCity: user.fiscalCity ?? '',
        fiscalDepartment: user.fiscalDepartment ?? '',
        taxRegime: user.taxRegime ?? '',
        taxResponsibilities: Array.isArray(user.taxResponsibilities) ? user.taxResponsibilities : [],
        invoiceResolutionNumber: user.invoiceResolutionNumber ?? '',
        invoiceResolutionDate: user.invoiceResolutionDate ?? '',
        invoicePrefix: user.invoicePrefix ?? '',
        invoiceRangeFrom: user.invoiceRangeFrom ?? '',
        invoiceRangeTo: user.invoiceRangeTo ?? '',
        invoiceResolutionValidFrom: user.invoiceResolutionValidFrom ?? '',
        invoiceResolutionValidUntil: user.invoiceResolutionValidUntil ?? '',
      };
    } catch (error) {
      if (error?.code === 11000) throw HttpError.conflict('Email already registered');
      throw error;
    }
  }

  async changePassword(userId, currentPassword, newPassword) {
    const user = await usersService.findByIdWithPassword(userId);
    if (!user || !(await comparePassword(currentPassword, user.passwordHash))) {
      throw HttpError.badRequest('Current password is incorrect');
    }

    const passwordHash = await hashPassword(newPassword);
    await usersService.updateById(userId, { passwordHash }, userId);
  }
}

module.exports = { ProfileService, profileService: new ProfileService() };
