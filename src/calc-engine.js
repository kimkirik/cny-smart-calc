/**
 * 안전한 사칙연산(+ - × ÷ %) 파서 및 포매팅 엔진 (eval 미사용)
 */

const OP_CHARS = new Set(['+', '-', '×', '÷']);

export function isOperator(ch) {
  return OP_CHARS.has(ch);
}

/**
 * 입력 문자열을 토큰 배열로 분리
 * 예: "120+45.5×2%" -> ["120", "+", "45.5", "×", "2", "%"]
 */
export function tokenizeExpression(expr) {
  const clean = String(expr || '')
    .replace(/\s+/g, '')
    .replace(/\*/g, '×')
    .replace(/\//g, '÷')
    .replace(/−/g, '-');

  const tokens = [];
  let numBuf = '';

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      numBuf += ch;
    } else if (ch === '-' && (i === 0 || OP_CHARS.has(clean[i - 1]))) {
      // 음수 부호
      numBuf += ch;
    } else if (OP_CHARS.has(ch) || ch === '%') {
      if (numBuf !== '') {
        tokens.push(numBuf);
        numBuf = '';
      }
      tokens.push(ch);
    }
  }
  if (numBuf !== '') {
    tokens.push(numBuf);
  }
  return tokens;
}

/**
 * 수식 문자열을 실시간 평가
 * 끝에 연산자가 붙은 경우("120+")에는 앞부분("120")까지 안전 평가
 */
export function evaluateExpression(expr) {
  const tokens = tokenizeExpression(expr);
  if (tokens.length === 0) {
    return { ok: true, value: 0, hasOperator: false, divideByZero: false };
  }

  const hasOperator = tokens.some((t, idx) => idx > 0 && (OP_CHARS.has(t) || t === '%'));

  // 끝에 불완전한 연산자가 붙어 있으면 제거 후 평가
  const trimmed = [...tokens];
  while (trimmed.length > 0 && OP_CHARS.has(trimmed[trimmed.length - 1])) {
    trimmed.pop();
  }
  if (trimmed.length === 0) {
    return { ok: true, value: 0, hasOperator, divideByZero: false };
  }

  // 단항 % 먼저 결합하지 않고, 이항 연산 중 %는 직전 항 기준 백분율 지원
  // 예: 100 - 30% => 100 - 30 = 70, 단독 50% => 0.5
  const values = [];
  const ops = [];

  for (let i = 0; i < trimmed.length; i++) {
    const t = trimmed[i];
    if (OP_CHARS.has(t)) {
      ops.push(t);
    } else if (t === '%') {
      if (values.length > 0) {
        const lastVal = values[values.length - 1];
        const prevOp = ops[ops.length - 1];
        if ((prevOp === '+' || prevOp === '-') && values.length >= 2) {
          const baseVal = values[values.length - 2];
          values[values.length - 1] = baseVal * (lastVal / 100);
        } else {
          values[values.length - 1] = lastVal / 100;
        }
      }
    } else {
      const n = Number(t);
      values.push(Number.isFinite(n) ? n : 0);
    }
  }

  if (values.length === 0) {
    return { ok: true, value: 0, hasOperator, divideByZero: false };
  }

  // 1차 패스: ×, ÷ 우선 계산
  const reducedValues = [values[0]];
  const reducedOps = [];
  let divideByZero = false;

  for (let i = 0; i < ops.length && i + 1 < values.length; i++) {
    const op = ops[i];
    const rhs = values[i + 1];
    if (op === '×' || op === '÷') {
      const lhs = reducedValues.pop();
      if (op === '÷') {
        if (rhs === 0) {
          divideByZero = true;
          reducedValues.push(0);
        } else {
          reducedValues.push(lhs / rhs);
        }
      } else {
        reducedValues.push(lhs * rhs);
      }
    } else {
      reducedOps.push(op);
      reducedValues.push(rhs);
    }
  }

  // 2차 패스: +, - 계산
  let result = reducedValues[0];
  for (let i = 0; i < reducedOps.length && i + 1 < reducedValues.length; i++) {
    const op = reducedOps[i];
    const rhs = reducedValues[i + 1];
    result = op === '+' ? result + rhs : result - rhs;
  }

  if (!Number.isFinite(result)) {
    return { ok: false, value: 0, hasOperator, divideByZero };
  }

  // 부동소수점 오차 보정 (예: 0.1 + 0.2)
  const rounded = Math.round(result * 1e8) / 1e8;
  return { ok: !divideByZero, value: rounded, hasOperator, divideByZero };
}

/**
 * 숫자 문자열(예: "12345.60")에 천 단위 콤마 적용 (소수점 입력 중 보존)
 */
export function formatNumericToken(token) {
  if (!token) return '0';
  if (token === '-') return '-';
  const isNeg = token.startsWith('-');
  const raw = isNeg ? token.slice(1) : token;
  const dotIdx = raw.indexOf('.');
  const intPart = dotIdx >= 0 ? raw.slice(0, dotIdx) : raw;
  const decPart = dotIdx >= 0 ? raw.slice(dotIdx) : '';
  const intFormatted = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (isNeg ? '-' : '') + intFormatted + decPart;
}

/**
 * 수식 문자열 보기 좋게 포매팅 (예: "1200+450" -> "1,200 + 450")
 */
export function formatExpressionForView(expr) {
  const tokens = tokenizeExpression(expr);
  if (tokens.length === 0) return '0';
  return tokens
    .map((t) => {
      if (OP_CHARS.has(t)) return ` ${t} `;
      if (t === '%') return '%';
      return formatNumericToken(t);
    })
    .join('')
    .trim();
}

/**
 * 통화별 표시용 금액 포매팅
 */
export function formatCurrencyAmount(value, currency) {
  const safe = Number.isFinite(value) ? value : 0;
  if (currency === 'KRW') {
    const rounded = Math.round(safe);
    return rounded.toLocaleString('ko-KR');
  }
  const fixed = Math.round(safe * 100) / 100;
  if (Math.abs(fixed) < 1e-9) return '0';
  return fixed.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/**
 * 편집 중인 숫자를 입력 문자열로 정규화 (예: 1234.5 -> "1234.5")
 */
export function numberToInputString(value, currency) {
  const safe = Number.isFinite(value) ? value : 0;
  if (currency === 'KRW') {
    return String(Math.round(safe));
  }
  const fixed = Math.round(safe * 100) / 100;
  if (Math.abs(fixed) < 1e-9) return '0';
  return String(fixed);
}
