import './style.css';
import {
  evaluateExpression,
  formatCurrencyAmount,
  formatExpressionForView,
  isOperator,
  numberToInputString,
  tokenizeExpression,
} from './calc-engine.js';
import {
  convertAllCurrencies,
  formatTimeHHMM,
  getEffectiveRates,
  loadStoredRateState,
  saveRateState,
  syncExchangeRates,
} from './rates.js';
import {
  addExpenseEntry,
  clearAllExpenses,
  loadExpenses,
  loadSettings,
  removeExpenseEntry,
  saveSettings,
} from './storage.js';

const CURRENCIES = [
  { code: 'KRW', flag: '🇰🇷', name: '원', symbol: '₩' },
  { code: 'CNY', flag: '🇨🇳', name: '위안', symbol: '¥' },
  { code: 'USD', flag: '🇺🇸', name: '달러', symbol: '$' },
];

const QUICK_AMOUNTS = {
  KRW: [
    { label: '+1만원', value: 10000 },
    { label: '+5만원', value: 50000 },
    { label: '+10만원', value: 100000 },
    { label: '+50만원', value: 500000 },
  ],
  CNY: [
    { label: '+10元', value: 10 },
    { label: '+50元', value: 50 },
    { label: '+100元', value: 100 },
    { label: '+200元', value: 200 },
    { label: '+500元', value: 500 },
  ],
  USD: [
    { label: '+10$', value: 10 },
    { label: '+50$', value: 50 },
    { label: '+100$', value: 100 },
  ],
};

const BARGAIN_PHRASES = [
  {
    id: 'ask',
    label: '이 가격 가능한가요?',
    zh: '这个价格可以吗？',
    ko: '이 가격 가능한가요?',
  },
  {
    id: 'cheaper',
    label: '조금 깎아주세요',
    zh: '太贵了，便宜一点吧',
    ko: '너무 비싸요, 조금만 깎아주세요',
  },
  {
    id: 'two',
    label: '두 개 살게요',
    zh: '买两个便宜一点可以吗？',
    ko: '두 개 살 테니 조금 깎아주실 수 있나요?',
  },
];

const EXPENSE_CATEGORIES = ['식사', '쇼핑', '택시', '카페', '기타'];

const settings = loadSettings();
let rateState = loadStoredRateState();
let expenses = loadExpenses();

let activeCurrency = settings.activeCurrency || 'CNY';
let expr = '0';
let justSwitched = false;
let justEvaluated = false;
let networkStatus = rateState.fetchedAt ? 'cached' : 'offline';
let isRefreshing = false;

// 오버레이 상태
let menuOpen = false;
let bargainModalOpen = false;
let bargainModalCny = 0;
let bargainPhraseIdx = 0;
let dutchPeople = 2;
let selectedExpenseCategory = '식사';
let expenseMemoDraft = '';
let toastTimer = null;

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0f172a' : '#f4f6f9');
  }
  try {
    window.AndroidBridge?.setTheme?.(isDark);
  } catch {
    // ignore
  }
}

function haptic() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // ignore
  }
}

function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, 2200);
}

async function copyToClipboard(text, successMsg = '클립보드에 복사했어요') {
  try {
    if (window.AndroidBridge?.copyText) {
      window.AndroidBridge.copyText(text);
      showToast(successMsg);
      return true;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(successMsg);
    return true;
  } catch {
    showToast('복사에 실패했어요');
    return false;
  }
}

function getCurrentValues() {
  const effective = getEffectiveRates(rateState);
  const evalResult = evaluateExpression(expr);
  const activeVal = evalResult.value;
  const converted = convertAllCurrencies(activeVal, activeCurrency, effective);

  const isFeeApplied = settings.includeCardFee && converted.CNY > 200;
  const krwWithFee = isFeeApplied ? Math.round(converted.KRW * 1.03) : Math.round(converted.KRW);
  const cnyOver200 = converted.CNY > 200;
  const feeSavingKrw = cnyOver200 ? Math.round(converted.CNY * effective.cnyKrw * 0.03) : 0;

  return {
    effective,
    evalResult,
    activeVal,
    converted,
    isFeeApplied,
    krwWithFee,
    cnyOver200,
    feeSavingKrw,
  };
}

function formatActiveDisplayText(rawExpr, evalResult) {
  if (!evalResult.hasOperator && !isOperator(rawExpr.slice(-1))) {
    const tokens = tokenizeExpression(rawExpr);
    if (tokens.length === 0) return '0';
    return formatExpressionForView(rawExpr);
  }
  return formatCurrencyAmount(evalResult.value, activeCurrency);
}

function getSplitHintText(cnyAmount, feeSavingKrw) {
  const roundedCny = Math.round(cnyAmount * 100) / 100;
  const remainder = Math.round((roundedCny - 200) * 100) / 100;
  const remText = remainder.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const savingText = feeSavingKrw.toLocaleString('ko-KR');
  if (roundedCny <= 400) {
    return `💡 200+${remText} 나눠 내면 약 ${savingText}원 절약`;
  }
  return `💡 200元 이하로 분할 결제 시 약 ${savingText}원 절약`;
}

function getRateBadgeHtml() {
  const eff = getEffectiveRates(rateState);
  if (eff.isManual) {
    return `<span class="status-dot manual"></span><span>수동 1元=${eff.cnyKrw.toFixed(2)}원</span>`;
  }
  if (isRefreshing) {
    return `<span class="status-dot syncing"></span><span>환율 불러오는 중...</span>`;
  }
  if (networkStatus === 'live') {
    return `<span class="status-dot live"></span><span>실시간 ${formatTimeHHMM(rateState.fetchedAt)}</span>`;
  }
  if (rateState.fetchedAt) {
    const prefix = networkStatus === 'offline' ? '오프라인 캐시' : '캐시';
    return `<span class="status-dot cached"></span><span>${prefix} ${formatTimeHHMM(rateState.fetchedAt)}</span>`;
  }
  return `<span class="status-dot offline"></span><span>오프라인 기준 환율</span>`;
}

function buildShell() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="phone-shell">
      <header class="mini-header">
        <div class="header-left">
          <div class="app-brand">
            <span class="brand-title">위안화 똑똑계산기</span>
            <span class="fee-active-chip" id="header-fee-chip" hidden>카드+3%</span>
          </div>
          <div class="rate-status" id="rate-status"></div>
        </div>
        <div class="header-actions">
          <button type="button" class="icon-btn" id="btn-refresh" aria-label="환율 새로고침" title="환율 새로고침">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
              <polyline points="21 3 21 9 15 9"/>
            </svg>
          </button>
          <button type="button" class="icon-btn" id="btn-copy" aria-label="계산 결과 한 줄 복사" title="결과 복사">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
          </button>
          <button type="button" class="icon-btn menu-btn" id="btn-menu" aria-label="여행 기능 메뉴 열기" title="메뉴">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <line x1="4" y1="7" x2="20" y2="7"/>
              <line x1="4" y1="12" x2="20" y2="12"/>
              <line x1="4" y1="17" x2="20" y2="17"/>
            </svg>
          </button>
        </div>
      </header>

      <main class="currency-stack" id="currency-stack">
        ${CURRENCIES.map(
          (c) => `
          <section class="currency-card" data-currency="${c.code}" role="button" tabindex="0" aria-label="${c.name} (${c.code}) 통화 선택">
            <div class="card-top-row">
              <div class="currency-id">
                <span class="flag" aria-hidden="true">${c.flag}</span>
                <span class="code">${c.code}</span>
                <span class="cname">${c.name}</span>
              </div>
              <div class="card-expr" id="expr-${c.code}"></div>
            </div>
            <div class="card-mid-row">
              <div class="card-rate-sub" id="rate-sub-${c.code}"></div>
              <div class="card-amount-wrap">
                <span class="currency-sym">${c.symbol}</span>
                <span class="card-amount" id="amount-${c.code}">0</span>
              </div>
            </div>
            ${
              c.code === 'CNY'
                ? `<button type="button" class="split-alert-badge" id="split-alert-badge" hidden></button>`
                : ''
            }
          </section>
        `
        ).join('')}
      </main>

      <div class="pinned-toolbar" id="pinned-toolbar" hidden></div>

      <section class="quick-bar" id="quick-bar" aria-label="빠른 금액 추가"></section>

      <section class="keypad" id="keypad" aria-label="계산기 키패드">
        <button type="button" class="key key-func" data-key="C">C</button>
        <button type="button" class="key key-func" data-key="BACK" aria-label="지우기">⌫</button>
        <button type="button" class="key key-func" data-key="%">%</button>
        <button type="button" class="key key-op" data-key="÷">÷</button>

        <button type="button" class="key" data-key="7">7</button>
        <button type="button" class="key" data-key="8">8</button>
        <button type="button" class="key" data-key="9">9</button>
        <button type="button" class="key key-op" data-key="×">×</button>

        <button type="button" class="key" data-key="4">4</button>
        <button type="button" class="key" data-key="5">5</button>
        <button type="button" class="key" data-key="6">6</button>
        <button type="button" class="key key-op" data-key="-">−</button>

        <button type="button" class="key" data-key="1">1</button>
        <button type="button" class="key" data-key="2">2</button>
        <button type="button" class="key" data-key="3">3</button>
        <button type="button" class="key key-op" data-key="+">+</button>

        <button type="button" class="key" data-key="0">0</button>
        <button type="button" class="key" data-key="00">00</button>
        <button type="button" class="key" data-key=".">.</button>
        <button type="button" class="key key-eq" data-key="=">=</button>
      </section>
    </div>

    <div class="sheet-backdrop" id="menu-backdrop" hidden>
      <div class="menu-sheet" id="menu-sheet" role="dialog" aria-modal="true" aria-label="중국 여행 계산기 메뉴">
        <div class="sheet-header">
          <div class="sheet-handle"></div>
          <div class="sheet-title-row">
            <h2>여행 도구 & 설정</h2>
            <button type="button" class="sheet-close" id="btn-menu-close" aria-label="메뉴 닫기">✕</button>
          </div>
        </div>
        <div class="sheet-body" id="menu-body"></div>
      </div>
    </div>

    <div class="bargain-fullscreen" id="bargain-fullscreen" hidden role="dialog" aria-modal="true" aria-label="상인에게 크게 보여주기"></div>

    <div class="toast" id="toast" role="status" aria-live="polite"></div>
  `;
}

function renderMain() {
  const { effective, evalResult, converted, isFeeApplied, krwWithFee, cnyOver200, feeSavingKrw } =
    getCurrentValues();

  // 헤더 상태
  const statusEl = document.getElementById('rate-status');
  if (statusEl) statusEl.innerHTML = getRateBadgeHtml();

  const feeChip = document.getElementById('header-fee-chip');
  if (feeChip) feeChip.hidden = !settings.includeCardFee;

  const refreshBtn = document.getElementById('btn-refresh');
  if (refreshBtn) refreshBtn.classList.toggle('spinning', isRefreshing);

  // 통화 카드 3개 갱신
  for (const c of CURRENCIES) {
    const card = document.querySelector(`.currency-card[data-currency="${c.code}"]`);
    if (!card) continue;
    const isActive = c.code === activeCurrency;
    card.classList.toggle('active', isActive);

    const exprEl = document.getElementById(`expr-${c.code}`);
    const amountEl = document.getElementById(`amount-${c.code}`);
    const rateSubEl = document.getElementById(`rate-sub-${c.code}`);

    // 수식 표시 (활성 카드에서 연산자가 포함된 경우)
    if (exprEl) {
      const showExpr =
        isActive && (evalResult.hasOperator || isOperator(expr.slice(-1)));
      exprEl.textContent = showExpr ? formatExpressionForView(expr) : '';
    }

    // 금액 표시
    if (amountEl) {
      if (isActive) {
        amountEl.textContent = formatActiveDisplayText(expr, evalResult);
      } else if (c.code === 'KRW') {
        amountEl.textContent = formatCurrencyAmount(isFeeApplied ? krwWithFee : converted.KRW, 'KRW');
      } else {
        amountEl.textContent = formatCurrencyAmount(converted[c.code], c.code);
      }
    }

    // 보조 환율 / 수수료 안내
    if (rateSubEl) {
      if (c.code === 'KRW') {
        if (isFeeApplied && activeCurrency !== 'KRW') {
          rateSubEl.textContent = `3% 수수료 포함 (기본 ${formatCurrencyAmount(converted.KRW, 'KRW')}원)`;
        } else if (isFeeApplied && activeCurrency === 'KRW') {
          const withFee = Math.round(converted.KRW * 1.03);
          rateSubEl.textContent = `3% 포함 실청구 약 ${formatCurrencyAmount(withFee, 'KRW')}원`;
        } else {
          const cnyPer1000 = (1000 / effective.cnyKrw).toFixed(2);
          rateSubEl.textContent = `1,000 KRW = ${cnyPer1000} CNY`;
        }
      } else if (c.code === 'CNY') {
        rateSubEl.textContent = `1 CNY = ${effective.cnyKrw.toFixed(2)} KRW`;
      } else {
        rateSubEl.textContent = `1 USD = ${Math.round(effective.usdKrw).toLocaleString('ko-KR')} KRW · ${effective.usdCny.toFixed(2)} CNY`;
      }
    }
  }

  // 200위안 초과 절약 1줄 배지
  const splitBadge = document.getElementById('split-alert-badge');
  if (splitBadge) {
    if (settings.showSplitBadge && cnyOver200) {
      splitBadge.hidden = false;
      splitBadge.textContent = getSplitHintText(converted.CNY, feeSavingKrw);
    } else {
      splitBadge.hidden = true;
    }
  }

  // 미니 고정 툴바 (메뉴에서 사용자가 켠 경우에만 표시)
  const pinnedToolbar = document.getElementById('pinned-toolbar');
  if (pinnedToolbar) {
    if (settings.pinnedTools.length > 0) {
      pinnedToolbar.hidden = false;
      pinnedToolbar.innerHTML = settings.pinnedTools
        .map((tool) => {
          if (tool === 'bargain') {
            return `<button type="button" class="pinned-chip" data-pinned="bargain">🏷️ 흥정 · 크게보기</button>`;
          }
          if (tool === 'dutch') {
            return `<button type="button" class="pinned-chip" data-pinned="dutch">🧾 N빵 · 지출저장</button>`;
          }
          return `<button type="button" class="pinned-chip ${settings.includeCardFee ? 'on' : ''}" data-pinned="fee">💳 카드 3% ${settings.includeCardFee ? 'ON' : 'OFF'}</button>`;
        })
        .join('');
    } else {
      pinnedToolbar.hidden = true;
      pinnedToolbar.innerHTML = '';
    }
  }

  // 빠른 금액 바
  const quickBar = document.getElementById('quick-bar');
  if (quickBar) {
    const items = QUICK_AMOUNTS[activeCurrency] || QUICK_AMOUNTS.CNY;
    quickBar.innerHTML = items
      .map(
        (item) =>
          `<button type="button" class="quick-btn" data-add="${item.value}">${item.label}</button>`
      )
      .join('');
  }

  if (menuOpen) {
    renderMenuBody();
  }
  if (bargainModalOpen) {
    renderBargainModal();
  }
}

function renderMenuBody(scrollToSectionId = null) {
  const body = document.getElementById('menu-body');
  if (!body) return;

  const { effective, converted, cnyOver200, feeSavingKrw } = getCurrentValues();
  const baseCny = converted.CNY > 0 ? converted.CNY : 100;
  const isExample = converted.CNY <= 0;

  const splitRem = Math.max(0, Math.round((baseCny - 200) * 100) / 100);
  const perPersonCny = baseCny / dutchPeople;
  const perPersonKrw = converted.KRW > 0 ? converted.KRW / dutchPeople : (100 * effective.cnyKrw) / dutchPeople;

  // 날짜별 지출 그룹핑
  const grouped = new Map();
  for (const item of expenses) {
    if (!grouped.has(item.date)) grouped.set(item.date, []);
    grouped.get(item.date).push(item);
  }
  const totalAllCny = expenses.reduce((s, e) => s + (Number(e.cny) || 0), 0);
  const totalAllKrw = expenses.reduce((s, e) => s + (Number(e.krw) || 0), 0);

  body.innerHTML = `
    <!-- 1. 시장 흥정 계산기 & 크게 보기 -->
    <section class="menu-card" id="sec-bargain">
      <div class="menu-card-head">
        <h3>🏷️ 시장 흥정 계산기 & 크게 보기</h3>
        <span class="menu-sub">${isExample ? '예시 100元 기준' : `현재 ¥${formatCurrencyAmount(baseCny, 'CNY')} 기준`}</span>
      </div>
      <div class="bargain-grid">
        ${[30, 40, 50]
          .map((pct) => {
            const discounted = Math.round(baseCny * (1 - pct / 100) * 100) / 100;
            const dKrw = Math.round(discounted * effective.cnyKrw);
            return `
              <button type="button" class="bargain-btn" data-bargain-cny="${discounted}">
                <span class="bargain-pct">-${pct}%</span>
                <span class="bargain-cny">¥${formatCurrencyAmount(discounted, 'CNY')}</span>
                <span class="bargain-krw">${dKrw.toLocaleString('ko-KR')}원</span>
              </button>
            `;
          })
          .join('')}
      </div>
      <button type="button" class="primary-action-btn" id="btn-open-bargain-big">
        📢 상인에게 크게 보여주기 (¥${formatCurrencyAmount(converted.CNY > 0 ? converted.CNY : baseCny, 'CNY')})
      </button>
    </section>

    <!-- 2. 200위안 분할 결제 & 수수료 3% 설정 -->
    <section class="menu-card" id="sec-fee">
      <div class="menu-card-head">
        <h3>💳 200위안 분할 결제 & 카드 수수료 3%</h3>
      </div>
      <label class="switch-row">
        <div>
          <div class="switch-title">해외카드 수수료 3% 포함 계산</div>
          <div class="switch-desc">200元 초과 시 원화 환산 금액에 3% 가산</div>
        </div>
        <input type="checkbox" class="toggle-input" id="toggle-card-fee" ${settings.includeCardFee ? 'checked' : ''} />
      </label>
      <label class="switch-row">
        <div>
          <div class="switch-title">메인 200위안 초과 절약 배지</div>
          <div class="switch-desc">200元 초과 시 메인 카드에 1줄 안내 표시</div>
        </div>
        <input type="checkbox" class="toggle-input" id="toggle-split-badge" ${settings.showSplitBadge ? 'checked' : ''} />
      </label>
      <div class="split-guide-box">
        <div class="split-guide-title">
          ${
            cnyOver200
              ? `현재 200元 + ${formatCurrencyAmount(splitRem, 'CNY')}元 분할 시 약 <strong>${feeSavingKrw.toLocaleString('ko-KR')}원</strong> 절약!`
              : `알리페이·위챗페이 해외카드는 1회 200元 이하 결제 시 수수료(3%)가 면제돼요.`
          }
        </div>
        <div class="split-zh-box">
          <div class="split-zh">可以分开付吗？先刷200元</div>
          <div class="split-ko">나눠 결제할게요. 먼저 200위안 결제해 주세요.</div>
        </div>
      </div>
    </section>

    <!-- 3. N빵(더치페이) & 지출 기록장 -->
    <section class="menu-card" id="sec-dutch">
      <div class="menu-card-head">
        <h3>🧾 N빵 계산 & 오늘 지출 기록장</h3>
      </div>
      <div class="dutch-controls">
        <div class="dutch-presets">
          ${[2, 3, 4]
            .map(
              (n) =>
                `<button type="button" class="pill-btn ${dutchPeople === n ? 'active' : ''}" data-dutch-n="${n}">÷${n}</button>`
            )
            .join('')}
        </div>
        <div class="dutch-stepper">
          <button type="button" class="step-btn" id="btn-dutch-minus" aria-label="인원 감소">−</button>
          <span class="step-val">${dutchPeople}명</span>
          <button type="button" class="step-btn" id="btn-dutch-plus" aria-label="인원 증가">+</button>
        </div>
      </div>
      <div class="dutch-result-box">
        <div>
          <div class="dutch-label">1인당 정산 금액 (${dutchPeople}명)</div>
          <div class="dutch-amount">¥${formatCurrencyAmount(perPersonCny, 'CNY')} <span>(${Math.round(perPersonKrw).toLocaleString('ko-KR')}원)</span></div>
        </div>
        <button type="button" class="mini-copy-btn" id="btn-copy-dutch">복사</button>
      </div>

      <div class="expense-form">
        <div class="category-chips">
          ${EXPENSE_CATEGORIES.map(
            (cat) =>
              `<button type="button" class="cat-chip ${selectedExpenseCategory === cat ? 'active' : ''}" data-exp-cat="${cat}">${cat}</button>`
          ).join('')}
        </div>
        <div class="expense-input-row">
          <input type="text" id="input-expense-memo" class="text-input" placeholder="메모 (예: 마라탕, 디디택시)" value="${escapeHtml(expenseMemoDraft)}" maxlength="40" />
          <button type="button" class="save-exp-btn" id="btn-save-expense">오늘 지출에 저장</button>
        </div>
      </div>

      <div class="expense-ledger">
        <div class="ledger-summary">
          <span>누적 지출 <strong>${expenses.length}건</strong> · ¥${formatCurrencyAmount(totalAllCny, 'CNY')} (${Math.round(totalAllKrw).toLocaleString('ko-KR')}원)</span>
          ${
            expenses.length > 0
              ? `<button type="button" class="text-danger-btn" id="btn-clear-expenses">전체 삭제</button>`
              : ''
          }
        </div>
        ${
          expenses.length === 0
            ? `<div class="ledger-empty">저장된 지출 내역이 없어요. 위 버튼으로 여행 지출을 바로 기록해 보세요.</div>`
            : [...grouped.entries()]
                .map(([date, list]) => {
                  const dayCny = list.reduce((s, e) => s + (Number(e.cny) || 0), 0);
                  const dayKrw = list.reduce((s, e) => s + (Number(e.krw) || 0), 0);
                  return `
                    <div class="ledger-day">
                      <div class="ledger-day-head">
                        <span>${date}</span>
                        <span>합계 ¥${formatCurrencyAmount(dayCny, 'CNY')} · ${Math.round(dayKrw).toLocaleString('ko-KR')}원</span>
                      </div>
                      ${list
                        .map(
                          (item) => `
                        <div class="ledger-item">
                          <div class="ledger-item-info">
                            <span class="ledger-cat">${escapeHtml(item.category)}</span>
                            <span class="ledger-memo">${escapeHtml(item.memo || item.category)}</span>
                            <span class="ledger-time">${escapeHtml(item.time)}</span>
                          </div>
                          <div class="ledger-item-right">
                            <span class="ledger-amt">¥${formatCurrencyAmount(item.cny, 'CNY')} <small>(${Math.round(item.krw).toLocaleString('ko-KR')}원)</small></span>
                            <button type="button" class="del-exp-btn" data-del-exp="${item.id}" aria-label="삭제">✕</button>
                          </div>
                        </div>
                      `
                        )
                        .join('')}
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </section>

    <!-- 4. 환율 직접 수정 -->
    <section class="menu-card" id="sec-rate">
      <div class="menu-card-head">
        <h3>⚙️ 환율 직접 수정 (트래블카드 맞춤)</h3>
        <span class="menu-sub">${effective.isManual ? '수동 적용 중' : `자동 (${rateState.source})`}</span>
      </div>
      <div class="manual-rate-row">
        <span class="manual-prefix">1 CNY =</span>
        <input type="number" step="0.01" min="1" max="10000" inputmode="decimal" id="input-manual-rate" class="text-input" value="${effective.cnyKrw.toFixed(2)}" />
        <span class="manual-suffix">KRW</span>
      </div>
      <div class="manual-rate-actions">
        <button type="button" class="secondary-btn" id="btn-apply-manual-rate">수동 환율 적용</button>
        <button type="button" class="ghost-btn" id="btn-reset-auto-rate">자동 환율 복귀</button>
      </div>
    </section>

    <!-- 5. 테마 및 메인 미니 툴바 설정 -->
    <section class="menu-card" id="sec-theme">
      <div class="menu-card-head">
        <h3>🎨 화면 테마 & 미니 툴바</h3>
      </div>
      <div class="theme-toggle-group">
        <button type="button" class="theme-btn ${settings.theme === 'light' ? 'active' : ''}" data-set-theme="light">☀️ 라이트 모드</button>
        <button type="button" class="theme-btn ${settings.theme === 'dark' ? 'active' : ''}" data-set-theme="dark">🌙 다크 모드</button>
      </div>
      <div class="pinned-config">
        <div class="switch-desc">자주 쓰는 기능 최대 2개를 메인 화면에 고정</div>
        <div class="pinned-select-row">
          ${[
            { id: 'bargain', label: '🏷️ 흥정·크게보기' },
            { id: 'dutch', label: '🧾 N빵·지출저장' },
            { id: 'fee', label: '💳 카드 3% 토글' },
          ]
            .map(
              (t) =>
                `<button type="button" class="pill-btn ${settings.pinnedTools.includes(t.id) ? 'active' : ''}" data-toggle-pin="${t.id}">${t.label}</button>`
            )
            .join('')}
        </div>
      </div>
    </section>
  `;

  if (scrollToSectionId) {
    requestAnimationFrame(() => {
      document.getElementById(scrollToSectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

function renderBargainModal() {
  const modal = document.getElementById('bargain-fullscreen');
  if (!modal) return;
  const eff = getEffectiveRates(rateState);
  const krw = Math.round(bargainModalCny * eff.cnyKrw);
  const phrase = BARGAIN_PHRASES[bargainPhraseIdx] || BARGAIN_PHRASES[0];

  modal.innerHTML = `
    <div class="bargain-fs-inner">
      <div class="bargain-fs-top">
        <span class="bargain-fs-badge">상인에게 화면을 보여주세요</span>
        <button type="button" class="bargain-fs-close" id="btn-bargain-close">닫기 ✕</button>
      </div>

      <div class="bargain-fs-center">
        <div class="bargain-fs-price">¥ ${formatCurrencyAmount(bargainModalCny, 'CNY')}</div>
        <div class="bargain-fs-krw">약 ${krw.toLocaleString('ko-KR')}원</div>

        <div class="bargain-fs-adjust">
          <button type="button" class="adj-btn" data-adj="-50">-50元</button>
          <button type="button" class="adj-btn" data-adj="-10">-10元</button>
          <button type="button" class="adj-btn" data-adj="10">+10元</button>
          <button type="button" class="adj-btn" data-adj="50">+50元</button>
        </div>

        <div class="bargain-fs-phrase-card">
          <div class="bargain-fs-zh">${phrase.zh}</div>
          <div class="bargain-fs-ko">${phrase.ko}</div>
          <button type="button" class="speak-btn" id="btn-speak-zh">🔊 중국어로 읽어주기</button>
        </div>

        <div class="bargain-phrase-tabs">
          ${BARGAIN_PHRASES.map(
            (p, idx) =>
              `<button type="button" class="phrase-tab ${idx === bargainPhraseIdx ? 'active' : ''}" data-phrase-idx="${idx}">${p.label}</button>`
          ).join('')}
        </div>
      </div>

      <button type="button" class="bargain-fs-apply" id="btn-bargain-apply">이 금액을 계산기에 적용</button>
    </div>
  `;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function switchCurrency(nextCode) {
  if (nextCode === activeCurrency) return;
  const { converted, evalResult } = getCurrentValues();
  activeCurrency = nextCode;
  settings.activeCurrency = nextCode;
  saveSettings(settings);

  const nextVal = evalResult.value === 0 ? 0 : converted[nextCode];
  expr = nextVal === 0 ? '0' : numberToInputString(nextVal, nextCode);
  justSwitched = true;
  justEvaluated = false;
  haptic();
  renderMain();
}

function handleQuickAdd(addVal) {
  haptic();
  const evalResult = evaluateExpression(expr);
  const current = evalResult.value;
  const next = current === 0 ? addVal : Math.round((current + addVal) * 100) / 100;
  expr = numberToInputString(next, activeCurrency);
  justSwitched = false;
  justEvaluated = false;
  renderMain();
}

function handleKeyInput(key) {
  haptic();

  if (key === 'C') {
    expr = '0';
    justSwitched = false;
    justEvaluated = false;
    renderMain();
    return;
  }

  if (key === 'BACK') {
    if (justEvaluated || justSwitched) {
      expr = '0';
      justEvaluated = false;
      justSwitched = false;
    } else if (expr.length <= 1) {
      expr = '0';
    } else {
      expr = expr.slice(0, -1);
      if (expr === '' || expr === '-') expr = '0';
    }
    renderMain();
    return;
  }

  if (key === '=') {
    const res = evaluateExpression(expr);
    if (res.divideByZero) {
      showToast('0으로 나눌 수 없어요');
      expr = '0';
    } else {
      expr = numberToInputString(res.value, activeCurrency);
    }
    justEvaluated = true;
    justSwitched = false;
    renderMain();
    return;
  }

  if (isOperator(key)) {
    justSwitched = false;
    justEvaluated = false;
    if (isOperator(expr.slice(-1))) {
      expr = expr.slice(0, -1) + key;
    } else {
      expr += key;
    }
    renderMain();
    return;
  }

  if (key === '%') {
    if (!isOperator(expr.slice(-1)) && !expr.endsWith('%')) {
      expr += '%';
      const res = evaluateExpression(expr);
      expr = numberToInputString(res.value, activeCurrency);
      justEvaluated = true;
      justSwitched = false;
      renderMain();
    }
    return;
  }

  // 숫자 또는 소수점
  if (justSwitched || justEvaluated) {
    expr = key === '.' ? '0.' : key === '00' ? '0' : key;
    justSwitched = false;
    justEvaluated = false;
    renderMain();
    return;
  }

  if (key === '.') {
    const tokens = tokenizeExpression(expr);
    const last = tokens[tokens.length - 1] || '';
    if (isOperator(last) || last === '%' || expr.endsWith('%')) {
      if (isOperator(expr.slice(-1))) expr += '0.';
      renderMain();
      return;
    }
    if (last.includes('.')) return;
    expr += '.';
    renderMain();
    return;
  }

  if (key === '00') {
    if (expr === '0') return;
    if (isOperator(expr.slice(-1))) {
      expr += '0';
      renderMain();
      return;
    }
    if (expr.length < 18) expr += '00';
    renderMain();
    return;
  }

  // 일반 숫자 0-9
  if (expr === '0') {
    expr = key;
  } else {
    const tokens = tokenizeExpression(expr);
    const last = tokens[tokens.length - 1] || '';
    if (last === '0' && !isOperator(expr.slice(-1))) {
      expr = expr.slice(0, -1) + key;
    } else if (expr.length < 18) {
      expr += key;
    }
  }
  renderMain();
}

function openMenu(scrollToSectionId = null) {
  menuOpen = true;
  const backdrop = document.getElementById('menu-backdrop');
  if (backdrop) {
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add('open'));
  }
  renderMenuBody(scrollToSectionId);
}

function closeMenu() {
  menuOpen = false;
  const backdrop = document.getElementById('menu-backdrop');
  if (backdrop) {
    backdrop.classList.remove('open');
    backdrop.hidden = true;
  }
}

function openBargainFullscreen() {
  const { converted } = getCurrentValues();
  bargainModalCny = converted.CNY > 0 ? Math.round(converted.CNY * 100) / 100 : 100;
  bargainModalOpen = true;
  const modal = document.getElementById('bargain-fullscreen');
  if (modal) modal.hidden = false;
  renderBargainModal();
}

function closeBargainFullscreen() {
  bargainModalOpen = false;
  const modal = document.getElementById('bargain-fullscreen');
  if (modal) modal.hidden = true;
}

window.__closeTopOverlay = function () {
  if (bargainModalOpen) {
    closeBargainFullscreen();
    return true;
  }
  if (menuOpen) {
    closeMenu();
    return true;
  }
  return false;
};

async function refreshRates(force = false) {
  if (isRefreshing) return;
  isRefreshing = true;
  renderMain();

  const res = await syncExchangeRates(rateState, { force });
  rateState = res.state;
  networkStatus = res.status;
  isRefreshing = false;
  renderMain();

  if (force) {
    if (res.status === 'live') {
      showToast(`실시간 환율 업데이트 완료 (1元 = ${rateState.cnyKrw.toFixed(2)}원)`);
    } else {
      showToast('오프라인 상태 · 저장된 마지막 환율로 계산해요');
    }
  }
}

function bindEvents() {
  // 통화 카드 터치
  document.getElementById('currency-stack')?.addEventListener('click', (e) => {
    const splitBtn = e.target.closest('#split-alert-badge');
    if (splitBtn) {
      e.stopPropagation();
      openMenu('sec-fee');
      return;
    }
    const card = e.target.closest('.currency-card');
    if (card) {
      switchCurrency(card.dataset.currency);
    }
  });

  // 빠른 금액 추가
  document.getElementById('quick-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.quick-btn');
    if (!btn) return;
    const val = Number(btn.dataset.add);
    if (Number.isFinite(val)) handleQuickAdd(val);
  });

  // 미니 고정 툴바
  document.getElementById('pinned-toolbar')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.pinned-chip');
    if (!chip) return;
    const type = chip.dataset.pinned;
    if (type === 'bargain') openMenu('sec-bargain');
    else if (type === 'dutch') openMenu('sec-dutch');
    else if (type === 'fee') {
      settings.includeCardFee = !settings.includeCardFee;
      saveSettings(settings);
      renderMain();
      showToast(settings.includeCardFee ? '해외카드 수수료 3% 포함 ON' : '해외카드 수수료 3% 포함 OFF');
    }
  });

  // 키패드
  document.getElementById('keypad')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.key');
    if (!btn) return;
    handleKeyInput(btn.dataset.key);
  });

  // 헤더 버튼
  document.getElementById('btn-refresh')?.addEventListener('click', () => {
    haptic();
    refreshRates(true);
  });

  document.getElementById('btn-copy')?.addEventListener('click', () => {
    haptic();
    const { effective, converted, isFeeApplied, krwWithFee } = getCurrentValues();
    const krwText = formatCurrencyAmount(isFeeApplied ? krwWithFee : converted.KRW, 'KRW');
    const cnyText = formatCurrencyAmount(converted.CNY, 'CNY');
    const usdText = formatCurrencyAmount(converted.USD, 'USD');
    const feeNote = isFeeApplied ? ' [카드3%포함]' : '';
    const line = `🇨🇳 ¥${cnyText} = 🇰🇷 ${krwText}원${feeNote} / 🇺🇸 $${usdText} (1위안=${effective.cnyKrw.toFixed(2)}원)`;
    copyToClipboard(line, '계산 결과를 복사했어요');
  });

  document.getElementById('btn-menu')?.addEventListener('click', () => {
    haptic();
    openMenu();
  });

  document.getElementById('btn-menu-close')?.addEventListener('click', closeMenu);
  document.getElementById('menu-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'menu-backdrop') closeMenu();
  });

  // 메뉴 내부 이벤트 위임
  document.getElementById('menu-body')?.addEventListener('click', (e) => {
    const bargainBtn = e.target.closest('[data-bargain-cny]');
    if (bargainBtn) {
      const val = Number(bargainBtn.dataset.bargainCny);
      activeCurrency = 'CNY';
      settings.activeCurrency = 'CNY';
      saveSettings(settings);
      expr = numberToInputString(val, 'CNY');
      justSwitched = false;
      justEvaluated = true;
      renderMain();
      showToast(`흥정 금액 ¥${formatCurrencyAmount(val, 'CNY')} 적용!`);
      return;
    }

    if (e.target.closest('#btn-open-bargain-big')) {
      openBargainFullscreen();
      return;
    }

    const dutchBtn = e.target.closest('[data-dutch-n]');
    if (dutchBtn) {
      dutchPeople = Number(dutchBtn.dataset.dutchN) || 2;
      renderMenuBody();
      return;
    }

    if (e.target.closest('#btn-dutch-minus')) {
      dutchPeople = Math.max(2, dutchPeople - 1);
      renderMenuBody();
      return;
    }

    if (e.target.closest('#btn-dutch-plus')) {
      dutchPeople = Math.min(20, dutchPeople + 1);
      renderMenuBody();
      return;
    }

    if (e.target.closest('#btn-copy-dutch')) {
      const { effective, converted } = getCurrentValues();
      const baseCny = converted.CNY > 0 ? converted.CNY : 100;
      const baseKrw = converted.KRW > 0 ? converted.KRW : 100 * effective.cnyKrw;
      const pCny = formatCurrencyAmount(baseCny / dutchPeople, 'CNY');
      const pKrw = Math.round(baseKrw / dutchPeople).toLocaleString('ko-KR');
      copyToClipboard(`총 ¥${formatCurrencyAmount(baseCny, 'CNY')} ÷ ${dutchPeople}명 = 1인당 ¥${pCny} (${pKrw}원)`, 'N빵 정산 문구를 복사했어요');
      return;
    }

    const catChip = e.target.closest('[data-exp-cat]');
    if (catChip) {
      selectedExpenseCategory = catChip.dataset.expCat;
      renderMenuBody();
      return;
    }

    if (e.target.closest('#btn-save-expense')) {
      const { converted, isFeeApplied, krwWithFee } = getCurrentValues();
      if (converted.CNY <= 0) {
        showToast('0보다 큰 금액을 먼저 입력해 주세요');
        return;
      }
      expenses = addExpenseEntry({
        category: selectedExpenseCategory,
        memo: expenseMemoDraft,
        cny: converted.CNY,
        krw: isFeeApplied ? krwWithFee : converted.KRW,
        usd: converted.USD,
      });
      expenseMemoDraft = '';
      renderMenuBody();
      showToast('오늘 지출 기록장에 저장했어요');
      return;
    }

    const delBtn = e.target.closest('[data-del-exp]');
    if (delBtn) {
      expenses = removeExpenseEntry(delBtn.dataset.delExp);
      renderMenuBody();
      showToast('지출 항목을 삭제했어요');
      return;
    }

    if (e.target.closest('#btn-clear-expenses')) {
      expenses = clearAllExpenses();
      renderMenuBody();
      showToast('지출 기록장을 초기화했어요');
      return;
    }

    if (e.target.closest('#btn-apply-manual-rate')) {
      const input = document.getElementById('input-manual-rate');
      const val = Number(input?.value);
      if (!Number.isFinite(val) || val <= 0) {
        showToast('올바른 환율 숫자를 입력해 주세요');
        return;
      }
      rateState = { ...rateState, manualCnyKrw: Math.round(val * 100) / 100 };
      saveRateState(rateState);
      renderMain();
      showToast(`수동 환율 적용 (1元 = ${rateState.manualCnyKrw.toFixed(2)}원)`);
      return;
    }

    if (e.target.closest('#btn-reset-auto-rate')) {
      rateState = { ...rateState, manualCnyKrw: null };
      saveRateState(rateState);
      renderMain();
      showToast('자동 실시간 환율로 복귀했어요');
      return;
    }

    const themeBtn = e.target.closest('[data-set-theme]');
    if (themeBtn) {
      settings.theme = themeBtn.dataset.setTheme;
      saveSettings(settings);
      applyTheme(settings.theme);
      renderMenuBody();
      return;
    }

    const pinBtn = e.target.closest('[data-toggle-pin]');
    if (pinBtn) {
      const toolId = pinBtn.dataset.togglePin;
      if (settings.pinnedTools.includes(toolId)) {
        settings.pinnedTools = settings.pinnedTools.filter((t) => t !== toolId);
      } else {
        if (settings.pinnedTools.length >= 2) {
          settings.pinnedTools.shift();
        }
        settings.pinnedTools.push(toolId);
      }
      saveSettings(settings);
      renderMain();
    }
  });

  document.getElementById('menu-body')?.addEventListener('change', (e) => {
    if (e.target.id === 'toggle-card-fee') {
      settings.includeCardFee = e.target.checked;
      saveSettings(settings);
      renderMain();
    } else if (e.target.id === 'toggle-split-badge') {
      settings.showSplitBadge = e.target.checked;
      saveSettings(settings);
      renderMain();
    }
  });

  document.getElementById('menu-body')?.addEventListener('input', (e) => {
    if (e.target.id === 'input-expense-memo') {
      expenseMemoDraft = e.target.value;
    }
  });

  // 전체화면 흥정 모달 이벤트
  document.getElementById('bargain-fullscreen')?.addEventListener('click', (e) => {
    if (e.target.closest('#btn-bargain-close')) {
      closeBargainFullscreen();
      return;
    }
    const adjBtn = e.target.closest('[data-adj]');
    if (adjBtn) {
      const delta = Number(adjBtn.dataset.adj);
      bargainModalCny = Math.max(1, Math.round((bargainModalCny + delta) * 100) / 100);
      renderBargainModal();
      return;
    }
    const tab = e.target.closest('[data-phrase-idx]');
    if (tab) {
      bargainPhraseIdx = Number(tab.dataset.phraseIdx) || 0;
      renderBargainModal();
      return;
    }
    if (e.target.closest('#btn-speak-zh')) {
      const phrase = BARGAIN_PHRASES[bargainPhraseIdx] || BARGAIN_PHRASES[0];
      try {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(`${bargainModalCny}元，${phrase.zh}`);
          utter.lang = 'zh-CN';
          utter.rate = 0.9;
          window.speechSynthesis.speak(utter);
        } else {
          showToast('음성 출력을 지원하지 않는 환경이에요');
        }
      } catch {
        showToast('음성 출력을 실행할 수 없어요');
      }
      return;
    }
    if (e.target.closest('#btn-bargain-apply')) {
      activeCurrency = 'CNY';
      settings.activeCurrency = 'CNY';
      saveSettings(settings);
      expr = numberToInputString(bargainModalCny, 'CNY');
      justEvaluated = true;
      justSwitched = false;
      closeBargainFullscreen();
      closeMenu();
      renderMain();
      showToast(`¥${formatCurrencyAmount(bargainModalCny, 'CNY')} 적용 완료`);
    }
  });

  // 키보드 지원 (PC 테스트 편의)
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') {
      window.__closeTopOverlay();
      return;
    }
    if (menuOpen || bargainModalOpen) return;
    if (/^[0-9.]$/.test(e.key)) handleKeyInput(e.key);
    else if (e.key === '+') handleKeyInput('+');
    else if (e.key === '-') handleKeyInput('-');
    else if (e.key === '*') handleKeyInput('×');
    else if (e.key === '/') {
      e.preventDefault();
      handleKeyInput('÷');
    } else if (e.key === '%') handleKeyInput('%');
    else if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      handleKeyInput('=');
    } else if (e.key === 'Backspace') handleKeyInput('BACK');
    else if (e.key === 'c' || e.key === 'C') handleKeyInput('C');
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  if (location.hostname.endsWith('.local')) return;
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

applyTheme(settings.theme);
buildShell();
bindEvents();
renderMain();
refreshRates(false);
registerServiceWorker();
