/**
 * PomodoroTaskWeb — FX Rates Cache, Historical Lookup & Manual Override Module (Phase 6.2)
 * Zero external dependencies; fetches via same-origin Worker endpoint `/api/fx`.
 */

export const FX_CACHE_KEY = 'ptw_fx_rates_cache_v1';
export const FX_OVERRIDES_KEY = 'ptw_fx_overrides_v1';

const LATEST_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_HIST_CACHE_ENTRIES = 40;

// Built-in last-resort reference rates (base USD) used only when completely offline with zero cache.
export const FALLBACK_USD_RATES = {
  USD: 1,
  TWD: 32.5,
  NTD: 32.5,
  JPY: 155,
  CNY: 7.25,
  EUR: 0.92,
  HKD: 7.78,
  GBP: 0.79,
  KRW: 1400,
  SGD: 1.34,
  AUD: 1.54,
  CAD: 1.4,
  THB: 34.5,
  VND: 25400
};

export function normalizeFxCode(cur) {
  const code = String(cur || 'NTD').trim().toUpperCase();
  if (!code) return 'TWD';
  return code === 'NTD' ? 'TWD' : code;
}

export function resolveTargetFxDate(win, todayStr) {
  if (!win || win.range === 'all' || !win.endDate) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(win.endDate)) return null;
  if (todayStr && win.endDate >= todayStr) return null;
  return win.endDate;
}

function normalizeRatesObject(raw) {
  const out = { USD: 1 };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    out[String(k).toUpperCase()] = n;
  }
  if (out.TWD && !out.NTD) out.NTD = out.TWD;
  if (out.NTD && !out.TWD) out.TWD = out.NTD;
  return out;
}

function readCacheStore() {
  try {
    if (typeof localStorage === 'undefined') return { latest: null, history: {} };
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return { latest: null, history: {} };
    const parsed = JSON.parse(raw);
    return {
      latest: parsed?.latest && parsed.latest.rates ? parsed.latest : null,
      history: parsed?.history && typeof parsed.history === 'object' ? parsed.history : {}
    };
  } catch {
    return { latest: null, history: {} };
  }
}

function writeCacheStore(store) {
  try {
    if (typeof localStorage === 'undefined') return;
    const histEntries = Object.entries(store.history || {})
      .sort((a, b) => ((b[1]?.fetchedAt || 0) - (a[1]?.fetchedAt || 0)))
      .slice(0, MAX_HIST_CACHE_ENTRIES);
    const trimmed = {
      latest: store.latest || null,
      history: Object.fromEntries(histEntries)
    };
    localStorage.setItem(FX_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function makeFallbackSnapshot(requestedDate = null) {
  return {
    base: 'USD',
    date: requestedDate || '離線參考',
    requestedDate,
    isHistorical: false,
    fallbackToLatest: Boolean(requestedDate),
    offlineFallback: true,
    stale: false,
    source: 'built-in',
    rates: { ...FALLBACK_USD_RATES },
    fetchedAt: 0,
    needsFetch: true
  };
}

/**
 * Synchronously return the best available FX snapshot from localStorage cache.
 * Allows instant 0ms rendering without blocking on network requests.
 */
export function getCachedFxSync(date = null) {
  const store = readCacheStore();
  const now = Date.now();
  const reqDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;

  if (reqDate) {
    const hit = store.history?.[reqDate];
    if (hit && hit.rates) {
      return {
        ...hit,
        rates: normalizeRatesObject(hit.rates),
        requestedDate: reqDate,
        offlineFallback: false,
        stale: false,
        needsFetch: false
      };
    }
    if (store.latest && store.latest.rates) {
      return {
        ...store.latest,
        rates: normalizeRatesObject(store.latest.rates),
        requestedDate: reqDate,
        isHistorical: false,
        fallbackToLatest: true,
        offlineFallback: false,
        stale: true,
        needsFetch: true
      };
    }
    return makeFallbackSnapshot(reqDate);
  }

  if (store.latest && store.latest.rates) {
    const fresh = (now - (store.latest.fetchedAt || 0)) < LATEST_TTL_MS;
    return {
      ...store.latest,
      rates: normalizeRatesObject(store.latest.rates),
      requestedDate: null,
      offlineFallback: false,
      stale: !fresh,
      needsFetch: !fresh
    };
  }
  return makeFallbackSnapshot(null);
}

const _inflight = new Map();

/**
 * Fetch latest or historical FX rates from same-origin `/api/fx` with caching and offline fallback.
 */
export async function fetchFxRates({ date = null, forceRefresh = false } = {}) {
  const reqDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const cached = getCachedFxSync(reqDate);
  if (!forceRefresh && !cached.needsFetch) {
    return cached;
  }

  const key = reqDate || '__latest__';
  if (!forceRefresh && _inflight.has(key)) {
    return _inflight.get(key);
  }

  const promise = (async () => {
    try {
      const qs = new URLSearchParams();
      if (reqDate) qs.set('date', reqDate);
      if (forceRefresh) qs.set('force', '1');
      const query = qs.toString();
      const url = query ? `./api/fx?${query}` : './api/fx';
      const res = await fetch(url, { method: 'GET', cache: forceRefresh ? 'no-cache' : 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.rates || typeof data.rates !== 'object') {
        throw new Error('Invalid FX payload');
      }

      const entry = {
        base: 'USD',
        date: String(data.date || reqDate || ''),
        isHistorical: Boolean(data.isHistorical),
        fallbackToLatest: Boolean(data.fallbackToLatest),
        source: String(data.source || 'api'),
        rates: normalizeRatesObject(data.rates),
        fetchedAt: Date.now()
      };

      const store = readCacheStore();
      if (reqDate) {
        store.history[reqDate] = entry;
      } else {
        store.latest = entry;
      }
      writeCacheStore(store);

      return {
        ...entry,
        requestedDate: reqDate,
        offlineFallback: false,
        stale: false,
        needsFetch: false
      };
    } catch (_) {
      return {
        ...cached,
        stale: true,
        needsFetch: false
      };
    } finally {
      _inflight.delete(key);
    }
  })();

  _inflight.set(key, promise);
  return promise;
}

// ---------- Manual Rate Overrides (3C) ----------

export function loadFxOverrides() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(FX_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFxOverrides(map) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FX_OVERRIDES_KEY, JSON.stringify(map || {}));
  } catch {
    // ignore
  }
}

export function setFxOverride(targetCur, fromCur, rate) {
  const num = Number(rate);
  if (!Number.isFinite(num) || num <= 0) return false;
  const tKey = normalizeFxCode(targetCur);
  const fKey = normalizeFxCode(fromCur);
  if (tKey === fKey) return false;
  const map = loadFxOverrides();
  if (!map[tKey] || typeof map[tKey] !== 'object') map[tKey] = {};
  map[tKey][fKey] = num;
  saveFxOverrides(map);
  return true;
}

export function clearFxOverride(targetCur, fromCur) {
  const tKey = normalizeFxCode(targetCur);
  const fKey = normalizeFxCode(fromCur);
  const map = loadFxOverrides();
  if (map[tKey] && map[tKey][fKey] !== undefined) {
    delete map[tKey][fKey];
    if (Object.keys(map[tKey]).length === 0) delete map[tKey];
    saveFxOverrides(map);
  }
}

export function clearAllFxOverrides(targetCur = null) {
  if (!targetCur) {
    saveFxOverrides({});
    return;
  }
  const tKey = normalizeFxCode(targetCur);
  const map = loadFxOverrides();
  if (map[tKey]) {
    delete map[tKey];
    saveFxOverrides(map);
  }
}

// ---------- Conversion & Formatting ----------

/**
 * Convert `amount` from `fromCur` to `toCur`.
 * Manual override (`1 fromCur = overrideRate toCur`) takes highest priority.
 */
export function convertAmount(amount, fromCur, toCur, fxSnapshot = null, overrides = null) {
  const raw = Number(amount) || 0;
  const fRaw = String(fromCur || 'NTD').trim().toUpperCase();
  const tRaw = String(toCur || 'NTD').trim().toUpperCase();
  const fNorm = normalizeFxCode(fRaw);
  const tNorm = normalizeFxCode(tRaw);

  if (fNorm === tNorm) {
    return { ok: true, amount: raw, rate: 1, isManual: false, unsupported: false };
  }

  const ovMap = overrides && typeof overrides === 'object' ? overrides : null;
  const directOv = ovMap?.[tNorm]?.[fNorm] ?? ovMap?.[tRaw]?.[fRaw];
  if (directOv && Number.isFinite(Number(directOv)) && Number(directOv) > 0) {
    const rate = Number(directOv);
    return { ok: true, amount: raw * rate, rate, isManual: true, unsupported: false };
  }

  const rates = fxSnapshot?.rates || FALLBACK_USD_RATES;
  const rFrom = Number(rates[fNorm] ?? rates[fRaw]);
  const rTo = Number(rates[tNorm] ?? rates[tRaw]);
  if (!Number.isFinite(rFrom) || rFrom <= 0 || !Number.isFinite(rTo) || rTo <= 0) {
    return { ok: false, amount: 0, rate: null, isManual: false, unsupported: true };
  }

  const rate = rTo / rFrom;
  return { ok: true, amount: raw * rate, rate, isManual: false, unsupported: false };
}

export function formatFxRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 100) return Number(n.toFixed(1)).toString();
  if (n >= 10) return Number(n.toFixed(2)).toString();
  if (n >= 1) return Number(n.toFixed(3)).toString();
  if (n >= 0.01) return Number(n.toFixed(4)).toString();
  return Number(n.toFixed(6)).toString();
}
