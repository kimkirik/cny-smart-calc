/**
 * 무료 환율 API 이중 백업 조회 + 30분 localStorage 캐시 + 오프라인 폴백 + 수동 환율 수정
 */

const STORAGE_KEY = 'cny_smart_calc_rates_v1';
export const CACHE_TTL_MS = 30 * 60 * 1000; // 30분

export const DEFAULT_RATES = {
  cnyKrw: 199.72,
  usdKrw: 1342.28,
  fetchedAt: 0,
  source: '내장 기준 환율',
};

export function loadStoredRateState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        cnyKrw: DEFAULT_RATES.cnyKrw,
        usdKrw: DEFAULT_RATES.usdKrw,
        fetchedAt: 0,
        source: DEFAULT_RATES.source,
        manualCnyKrw: null,
      };
    }
    const parsed = JSON.parse(raw);
    const cnyKrw = Number(parsed.cnyKrw);
    const usdKrw = Number(parsed.usdKrw);
    const manualCnyKrw =
      parsed.manualCnyKrw != null && Number(parsed.manualCnyKrw) > 0
        ? Number(parsed.manualCnyKrw)
        : null;

    return {
      cnyKrw: Number.isFinite(cnyKrw) && cnyKrw > 0 ? cnyKrw : DEFAULT_RATES.cnyKrw,
      usdKrw: Number.isFinite(usdKrw) && usdKrw > 0 ? usdKrw : DEFAULT_RATES.usdKrw,
      fetchedAt: Number(parsed.fetchedAt) || 0,
      source: typeof parsed.source === 'string' && parsed.source ? parsed.source : DEFAULT_RATES.source,
      manualCnyKrw,
    };
  } catch {
    return {
      cnyKrw: DEFAULT_RATES.cnyKrw,
      usdKrw: DEFAULT_RATES.usdKrw,
      fetchedAt: 0,
      source: DEFAULT_RATES.source,
      manualCnyKrw: null,
    };
  }
}

export function saveRateState(state) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        cnyKrw: state.cnyKrw,
        usdKrw: state.usdKrw,
        fetchedAt: state.fetchedAt,
        source: state.source,
        manualCnyKrw: state.manualCnyKrw ?? null,
      })
    );
  } catch {
    // 저장 공간 제한 시 무시
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromPrimary() {
  const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/KRW');
  const cnyPerKrw = Number(data?.rates?.CNY);
  const usdPerKrw = Number(data?.rates?.USD);
  if (!(cnyPerKrw > 0) || !(usdPerKrw > 0)) {
    throw new Error('Invalid primary rate payload');
  }
  return {
    cnyKrw: 1 / cnyPerKrw,
    usdKrw: 1 / usdPerKrw,
    source: 'open.er-api.com',
  };
}

async function fetchFromBackupCdn() {
  const data = await fetchJsonWithTimeout(
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/krw.json'
  );
  const cnyPerKrw = Number(data?.krw?.cny);
  const usdPerKrw = Number(data?.krw?.usd);
  if (!(cnyPerKrw > 0) || !(usdPerKrw > 0)) {
    throw new Error('Invalid jsdelivr rate payload');
  }
  return {
    cnyKrw: 1 / cnyPerKrw,
    usdKrw: 1 / usdPerKrw,
    source: 'currency-api (CDN)',
  };
}

async function fetchFromBackupPages() {
  const data = await fetchJsonWithTimeout(
    'https://latest.currency-api.pages.dev/v1/currencies/krw.json'
  );
  const cnyPerKrw = Number(data?.krw?.cny);
  const usdPerKrw = Number(data?.krw?.usd);
  if (!(cnyPerKrw > 0) || !(usdPerKrw > 0)) {
    throw new Error('Invalid pages.dev rate payload');
  }
  return {
    cnyKrw: 1 / cnyPerKrw,
    usdKrw: 1 / usdPerKrw,
    source: 'currency-api (Pages)',
  };
}

export function isCacheFresh(state, now = Date.now()) {
  if (!state?.fetchedAt) return false;
  return now - state.fetchedAt < CACHE_TTL_MS;
}

/**
 * 필요 시(30분 경과 또는 강제 새로고침) 실시간 환율 조회
 */
export async function syncExchangeRates(currentState, { force = false } = {}) {
  const now = Date.now();
  if (!force && isCacheFresh(currentState, now)) {
    return {
      state: currentState,
      status: 'cached',
      updated: false,
    };
  }

  const providers = [fetchFromPrimary, fetchFromBackupCdn, fetchFromBackupPages];
  for (const provider of providers) {
    try {
      const result = await provider();
      const nextState = {
        ...currentState,
        cnyKrw: Math.round(result.cnyKrw * 10000) / 10000,
        usdKrw: Math.round(result.usdKrw * 10000) / 10000,
        fetchedAt: Date.now(),
        source: result.source,
      };
      saveRateState(nextState);
      return {
        state: nextState,
        status: 'live',
        updated: true,
      };
    } catch {
      // 다음 백업 API 시도
    }
  }

  return {
    state: currentState,
    status: 'offline',
    updated: false,
  };
}

export function getEffectiveRates(state) {
  const cnyKrw = state.manualCnyKrw && state.manualCnyKrw > 0 ? state.manualCnyKrw : state.cnyKrw;
  const usdKrw = state.usdKrw > 0 ? state.usdKrw : DEFAULT_RATES.usdKrw;
  const usdCny = usdKrw / cnyKrw;
  return {
    cnyKrw,
    usdKrw,
    usdCny,
    isManual: Boolean(state.manualCnyKrw && state.manualCnyKrw > 0),
  };
}

/**
 * 기준 통화 금액을 KRW / CNY / USD 3개 통화로 동시 변환
 */
export function convertAllCurrencies(amount, fromCurrency, rates) {
  const safe = Number.isFinite(amount) ? amount : 0;
  let krw = 0;
  let cny = 0;
  let usd = 0;

  if (fromCurrency === 'KRW') {
    krw = safe;
    cny = safe / rates.cnyKrw;
    usd = safe / rates.usdKrw;
  } else if (fromCurrency === 'CNY') {
    cny = safe;
    krw = safe * rates.cnyKrw;
    usd = krw / rates.usdKrw;
  } else {
    usd = safe;
    krw = safe * rates.usdKrw;
    cny = krw / rates.cnyKrw;
  }

  return { KRW: krw, CNY: cny, USD: usd };
}

export function formatTimeHHMM(ts) {
  if (!ts) return '저장된 환율';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '저장된 환율';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm} 기준`;
}
