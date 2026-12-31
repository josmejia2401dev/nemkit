'use strict';

const DEFAULT_BUCKETS = Object.freeze([5, 25, 100, 500, 2000, 10000]);

function labelKey(name, labels = {}) {
  const entries = Object.entries(labels)
    .filter(([, value]) => value !== undefined && value !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => [key, String(value)]);
  return `${name}|${JSON.stringify(entries)}`;
}

/** Registro en memoria de contadores, gauges e histogramas para /internal/metrics. */
class MetricsRegistry {
  #counters = new Map();
  #gauges = new Map();
  #histograms = new Map();
  #buckets;

  constructor(options = {}) {
    this.#buckets = Array.isArray(options.buckets) && options.buckets.length
      ? [...options.buckets].sort((a, b) => a - b)
      : [...DEFAULT_BUCKETS];
  }

  counter(name, labels = {}, amount = 1) {
    const key = labelKey(name, labels);
    const current = this.#counters.get(key) ?? { name, labels, value: 0 };
    current.value += Number(amount) || 0;
    this.#counters.set(key, current);
  }

  gauge(name, value, labels = {}) {
    const key = labelKey(name, labels);
    this.#gauges.set(key, { name, labels, value: Number(value) || 0 });
  }

  observe(name, value, labels = {}) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    const key = labelKey(name, labels);
    let current = this.#histograms.get(key);
    if (!current) {
      current = {
        name,
        labels,
        count: 0,
        sum: 0,
        min: numeric,
        max: numeric,
        buckets: this.#buckets.map((le) => ({ le, count: 0 })),
      };
      this.#histograms.set(key, current);
    }
    current.count += 1;
    current.sum += numeric;
    current.min = Math.min(current.min, numeric);
    current.max = Math.max(current.max, numeric);
    for (const bucket of current.buckets) {
      if (numeric <= bucket.le) bucket.count += 1;
    }
  }

  snapshot() {
    return {
      counters: [...this.#counters.values()].map((entry) => ({ ...entry, labels: { ...entry.labels } })),
      gauges: [...this.#gauges.values()].map((entry) => ({ ...entry, labels: { ...entry.labels } })),
      histograms: [...this.#histograms.values()].map((entry) => ({
        ...entry,
        labels: { ...entry.labels },
        avg: entry.count ? entry.sum / entry.count : 0,
        buckets: entry.buckets.map((bucket) => ({ ...bucket })),
      })),
    };
  }

  reset() {
    this.#counters.clear();
    this.#gauges.clear();
    this.#histograms.clear();
  }
}

const metricsRegistry = new MetricsRegistry();

function createMetricsRegistry(options = {}) {
  return new MetricsRegistry(options);
}

module.exports = { MetricsRegistry, metricsRegistry, createMetricsRegistry };
