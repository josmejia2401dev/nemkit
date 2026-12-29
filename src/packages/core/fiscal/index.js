'use strict';

/**
 * Utilidades fiscales compartidas por los dominios de venta/compras.
 * No generan documentos electrónicos ni conocen XML/DIAN: solo normalizan
 * impuestos, snapshots y numeración interna para que el MVP guarde los datos
 * que una integración posterior necesitará.
 */

const TAX_TYPES = Object.freeze(['none', 'iva', 'inc', 'bags']);
const TAX_TYPE_LABELS = Object.freeze({
  none: 'Sin impuesto',
  iva: 'IVA',
  inc: 'Impuesto al consumo',
  bags: 'Bolsa plástica',
});

const FINAL_CONSUMER = Object.freeze({
  systemKey: 'final_consumer',
  fullName: 'Consumidor Final',
  documentType: 'FINAL_CONSUMER',
  documentNumber: '222222222222',
});

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeTaxConfig({ taxType, taxRate, priceIncludesTax } = {}) {
  const type = TAX_TYPES.includes(taxType) ? taxType : 'none';
  const rate = type === 'none' ? 0 : Math.min(100, Math.max(0, Number(taxRate) || 0));
  return {
    taxType: type,
    taxRate: roundMoney(rate),
    priceIncludesTax: priceIncludesTax === true,
  };
}

/**
 * Calcula la base y el impuesto de una línea.
 * - priceIncludesTax=false: el impuesto se suma al importe recibido.
 * - priceIncludesTax=true: el impuesto se desagrega del importe recibido.
 */
function calculateLineTax({ lineTotal, taxType, taxRate, priceIncludesTax } = {}) {
  const amount = roundMoney(Number(lineTotal) || 0);
  const config = normalizeTaxConfig({ taxType, taxRate, priceIncludesTax });
  if (config.taxType === 'none' || config.taxRate <= 0) {
    return { ...config, taxBase: amount, taxAmount: 0, lineTotal: amount };
  }
  const rate = config.taxRate / 100;
  if (config.priceIncludesTax) {
    const taxBase = roundMoney(amount / (1 + rate));
    return { ...config, taxBase, taxAmount: roundMoney(amount - taxBase), lineTotal: amount };
  }
  const taxBase = amount;
  const taxAmount = roundMoney(taxBase * rate);
  return { ...config, taxBase, taxAmount, lineTotal: roundMoney(taxBase + taxAmount) };
}

function buildTaxSummary(items = []) {
  const map = new Map();
  for (const item of items) {
    const taxType = TAX_TYPES.includes(item?.taxType) ? item.taxType : 'none';
    if (taxType === 'none') continue;
    const rate = roundMoney(Number(item?.taxRate) || 0);
    const key = `${taxType}|${rate}`;
    const current = map.get(key) ?? { type: taxType, rate, base: 0, amount: 0 };
    current.base = roundMoney(current.base + (Number(item?.taxBase) || 0));
    current.amount = roundMoney(current.amount + (Number(item?.taxAmount) || 0));
    map.set(key, current);
  }
  return [...map.values()];
}

function buildIssuerSnapshot(user = {}) {
  return {
    name: user.companyName || user.fullName || '',
    documentType: user.documentType || '',
    documentNumber: user.documentNumber || '',
    nitVerificationDigit: user.nitVerificationDigit || '',
    phone: user.phone || '',
    email: user.email || '',
    address: user.fiscalAddress || '',
    city: user.fiscalCity || '',
    department: user.fiscalDepartment || '',
    taxRegime: user.taxRegime || '',
    taxResponsibilities: Array.isArray(user.taxResponsibilities) ? [...user.taxResponsibilities] : [],
  };
}

function buildCustomerSnapshot(customer = {}) {
  const isFinalConsumer = customer.isSystem === true
    || customer.systemKey === FINAL_CONSUMER.systemKey
    || customer.documentType === FINAL_CONSUMER.documentType;
  return {
    name: customer.name ?? customer.fullName ?? (isFinalConsumer ? FINAL_CONSUMER.fullName : ''),
    document: customer.document ?? customer.documentNumber ?? '',
    documentType: customer.documentType ?? (isFinalConsumer ? FINAL_CONSUMER.documentType : 'CC'),
    nitVerificationDigit: customer.nitVerificationDigit ?? '',
    phone: customer.phone || '',
    email: customer.email || '',
    address: customer.address ?? customer.fiscalAddress ?? '',
    city: customer.fiscalCity ?? customer.city ?? '',
    department: customer.fiscalDepartment ?? customer.department ?? '',
    isFinalConsumer,
  };
}

function finalConsumerSnapshot() {
  return buildCustomerSnapshot({
    fullName: FINAL_CONSUMER.fullName,
    documentNumber: FINAL_CONSUMER.documentNumber,
    documentType: FINAL_CONSUMER.documentType,
    isSystem: true,
    systemKey: FINAL_CONSUMER.systemKey,
  });
}

function formatInternalNumber(series, sequence) {
  const prefix = String(series || 'CI').trim().toUpperCase();
  return `${prefix}-${String(Number(sequence) || 0).padStart(6, '0')}`;
}

module.exports = {
  TAX_TYPES,
  TAX_TYPE_LABELS,
  FINAL_CONSUMER,
  roundMoney,
  normalizeTaxConfig,
  calculateLineTax,
  buildTaxSummary,
  buildIssuerSnapshot,
  buildCustomerSnapshot,
  finalConsumerSnapshot,
  formatInternalNumber,
};
