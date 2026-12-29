/**
 * GET /api/fx?date=YYYY-MM-DD
 * Proxy & edge-cache latest or historical FX rates (base USD) so the browser
 * stays strictly under CSP `connect-src 'self'` with zero API keys required.
 */

const MIN_HISTORICAL_DATE = '2024-03-02';
const FETCH_TIMEOUT_MS = 6000;
const LATEST_MAX_AGE_SEC = 21600; // 6h
const HIST_MAX_AGE_SEC = 2592000; // 30d (immutable)

function normalizeRatesMap(rawRates) {
  const out = { USD: 1 };
  if (!rawRates || typeof rawRates !== 'object') return out;
  for (const [k, v] of Object.entries(rawRates)) {
    const num = Number(v);
    if (!Number.isFinite(num) || num <= 0) continue;
    const code = String(k || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(code)) continue;
    out[code] = num;
  }
  if (out.TWD && !out.NTD) out.NTD = out.TWD;
  if (out.NTD && !out.TWD) out.TWD = out.NTD;
  return out;
}

function todayUtcYmd() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidYmd(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

async function fetchJsonWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestFromProviders() {
  // Primary: open.er-api.com (daily update, includes TWD)
  try {
    const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD');
    if (data && data.result === 'success' && data.rates && typeof data.rates === 'object') {
      let dateStr = todayUtcYmd();
      if (data.time_last_update_unix) {
        const dt = new Date(Number(data.time_last_update_unix) * 1000);
        if (!Number.isNaN(dt.getTime())) {
          dateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
        }
      }
      const rates = normalizeRatesMap(data.rates);
      if (rates.TWD && rates.JPY) {
        return { base: 'USD', date: dateStr, source: 'open.er-api.com', rates };
      }
    }
  } catch (err) {
    console.warn('FX primary latest provider failed:', err?.message || err);
  }

  // Backup: fawazahmed0 currency-api via jsDelivr CDN
  const backup = await fetchJsonWithTimeout('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
  if (backup && backup.usd && typeof backup.usd === 'object') {
    const dateStr = isValidYmd(backup.date) ? backup.date : todayUtcYmd();
    const rates = normalizeRatesMap(backup.usd);
    if (rates.TWD && rates.JPY) {
      return { base: 'USD', date: dateStr, source: 'currency-api-cdn', rates };
    }
  }

  throw new Error('All latest FX providers failed');
}

async function fetchHistoricalFromProviders(dateStr) {
  const urls = [
    {
      url: `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${dateStr}/v1/currencies/usd.json`,
      source: 'currency-api-cdn'
    },
    {
      url: `https://${dateStr}.currency-api.pages.dev/v1/currencies/usd.json`,
      source: 'currency-api-pages'
    }
  ];

  for (const provider of urls) {
    try {
      const data = await fetchJsonWithTimeout(provider.url);
      if (data && data.usd && typeof data.usd === 'object') {
        const rates = normalizeRatesMap(data.usd);
        if (rates.TWD && rates.JPY) {
          return {
            base: 'USD',
            date: isValidYmd(data.date) ? data.date : dateStr,
            source: provider.source,
            rates
          };
        }
      }
    } catch (err) {
      console.warn(`FX historical provider (${provider.source}, ${dateStr}) failed:`, err?.message || err);
    }
  }
  return null;
}

function buildJsonResponse(payload, maxAgeSec, immutable = false) {
  const cc = immutable
    ? `public, max-age=${maxAgeSec}, immutable`
    : `public, max-age=${maxAgeSec}`;
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cc,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export async function onRequestGet({ request, ctx }) {
  const url = new URL(request.url);
  const requestedDate = (url.searchParams.get('date') || '').trim();
  const force = url.searchParams.get('force') === '1';
  const today = todayUtcYmd();

  const wantsHistorical = Boolean(requestedDate && isValidYmd(requestedDate) && requestedDate < today);
  const canQueryHistorical = wantsHistorical && requestedDate >= MIN_HISTORICAL_DATE;

  const cacheKeyUrl = new URL(url.origin + '/api/fx');
  if (wantsHistorical) cacheKeyUrl.searchParams.set('date', requestedDate);
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });
  const edgeCache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;

  if (edgeCache && !force) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) return hit;
    } catch (_) {}
  }

  try {
    let payload = null;
    let maxAge = LATEST_MAX_AGE_SEC;
    let immutable = false;

    if (canQueryHistorical) {
      const hist = await fetchHistoricalFromProviders(requestedDate);
      if (hist) {
        payload = {
          ...hist,
          isHistorical: true,
          fallbackToLatest: false
        };
        maxAge = HIST_MAX_AGE_SEC;
        immutable = true;
      } else {
        const latest = await fetchLatestFromProviders();
        payload = {
          ...latest,
          requestedDate,
          isHistorical: false,
          fallbackToLatest: true
        };
      }
    } else if (wantsHistorical && requestedDate < MIN_HISTORICAL_DATE) {
      const latest = await fetchLatestFromProviders();
      payload = {
        ...latest,
        requestedDate,
        isHistorical: false,
        fallbackToLatest: true
      };
    } else {
      const latest = await fetchLatestFromProviders();
      payload = {
        ...latest,
        isHistorical: false,
        fallbackToLatest: false
      };
    }

    const res = buildJsonResponse(payload, maxAge, immutable);
    if (edgeCache && ctx && typeof ctx.waitUntil === 'function') {
      try {
        ctx.waitUntil(edgeCache.put(cacheKey, res.clone()));
      } catch (_) {}
    }
    return res;
  } catch (err) {
    console.error('FX endpoint error:', err?.message || err);
    return new Response(
      JSON.stringify({ error: '無法取得最新匯率，請稍後再試' }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      }
    );
  }
}
