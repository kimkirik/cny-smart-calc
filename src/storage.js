/**
 * 사용자 설정 및 지출 기록장 localStorage 관리
 */

const SETTINGS_KEY = 'cny_smart_calc_settings_v1';
const EXPENSES_KEY = 'cny_smart_calc_expenses_v1';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  includeCardFee: false,
  showSplitBadge: true,
  pinnedTools: [], // 최대 2개: 'bargain' | 'dutch' | 'fee'
  activeCurrency: 'CNY',
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const theme = parsed.theme === 'dark' ? 'dark' : 'light';
    const activeCurrency = ['KRW', 'CNY', 'USD'].includes(parsed.activeCurrency)
      ? parsed.activeCurrency
      : 'CNY';
    const pinnedTools = Array.isArray(parsed.pinnedTools)
      ? parsed.pinnedTools.filter((t) => ['bargain', 'dutch', 'fee'].includes(t)).slice(0, 2)
      : [];

    return {
      theme,
      includeCardFee: Boolean(parsed.includeCardFee),
      showSplitBadge: parsed.showSplitBadge !== false,
      pinnedTools,
      activeCurrency,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadExpenses() {
  try {
    const raw = localStorage.getItem(EXPENSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveExpenses(list) {
  try {
    localStorage.setItem(EXPENSES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function getTodayDateString(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTimeString(dateObj = new Date()) {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function addExpenseEntry({ category, memo, cny, krw, usd }) {
  const now = new Date();
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: getTodayDateString(now),
    time: getTimeString(now),
    category: category || '기타',
    memo: (memo || '').trim(),
    cny: Math.round(cny * 100) / 100,
    krw: Math.round(krw),
    usd: Math.round(usd * 100) / 100,
    createdAt: now.getTime(),
  };
  const list = [entry, ...loadExpenses()];
  saveExpenses(list);
  return list;
}

export function removeExpenseEntry(id) {
  const list = loadExpenses().filter((item) => item.id !== id);
  saveExpenses(list);
  return list;
}

export function clearAllExpenses() {
  saveExpenses([]);
  return [];
}
