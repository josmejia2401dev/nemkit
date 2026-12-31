'use strict';

const { success, created, paginated } = require('../../internal');
const { securityCountryService } = require('./security-country.service');
const { countryCreateSchema, countryUpdateSchema, countryBulkSchema } = require('./security-country.validator');

const { check } = require('../../validate-request');

class SecurityCountryController {
async listCountries(req, res, next) {
    try {
      const result = await securityCountryService.list(req.query);
      return paginated(res, result.data, result.pagination);
    } catch (error) {
      next(error);
    }
  }

async countryCatalog(_req, res, next) {
    try {
      return success(res, await securityCountryService.catalog());
    } catch (error) {
      next(error);
    }
  }

async createCountry(req, res, next) {
    try {
      const data = check(countryCreateSchema, req.body, req, res);
      if (!data) return;
      const result = await securityCountryService.createMany(data, req.user.id);
      return created(res, result, 'Países permitidos guardados');
    } catch (error) {
      next(error);
    }
  }

async updateCountry(req, res, next) {
    try {
      const data = check(countryUpdateSchema, req.body, req, res);
      if (!data) return;
      const before = await securityCountryService.findById(req.params.id);
      const country = await securityCountryService.updateEntry(req.params.id, data, req.user.id);
      return success(res, country, 'País permitido actualizado');
    } catch (error) {
      next(error);
    }
  }

async bulkCountries(req, res, next) {
    try {
      const data = check(countryBulkSchema, req.body, req, res);
      if (!data) return;
      const result = await securityCountryService.bulk(data, req.user.id);
      return success(res, result, 'Países permitidos actualizados');
    } catch (error) {
      next(error);
    }
  }

async deleteCountry(req, res, next) {
    try {
      const before = await securityCountryService.findById(req.params.id);
      const country = await securityCountryService.removeEntry(req.params.id, req.user.id);
      return success(res, country, 'País permitido eliminado');
    } catch (error) {
      next(error);
    }
  }
}

module.exports = { SecurityCountryController, securityCountryController: new SecurityCountryController() };
