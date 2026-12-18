/** Nivel de estabilidad numérica de una matriz según su factorización QR. */
export type DiagnosisLevel = 'ok' | 'attention' | 'critical';

/** Diagnóstico numérico en lenguaje claro calculado a partir de la diagonal de R. */
export interface MatrixDiagnosis {
  rows: number;
  cols: number;
  minDim: number;
  tolerance: number;
  rank: number;
  fullRank: boolean;
  isZeroMatrix: boolean;
  isWide: boolean;
  conditionEstimate: number;
  weakColumns: number[];
  level: DiagnosisLevel;
  messages: string[];
}

const WEAK_COLUMN_RATIO = 1e-8;
const ATTENTION_COND_THRESHOLD = 1e3;
const CRITICAL_COND_THRESHOLD = 1e10;
const MAX_SENSITIVITY_PERCENT = 1e6;

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '-': '⁻',
};

function toSuperscript(value: number): string {
  return String(value)
    .split('')
    .map((ch) => SUPERSCRIPT_DIGITS[ch] ?? ch)
    .join('');
}

function formatThousandsInteger(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatDecimalSpanish(value: number, maxDecimals: number): string {
  const fixed = value.toFixed(maxDecimals);
  const trimmed = fixed.replace(/\.?0+$/, '');
  return trimmed.replace('.', ',');
}

function formatColumnNumbers(zeroBasedIndices: readonly number[]): string {
  const oneBased = zeroBasedIndices.map((idx) => String(idx + 1));
  if (oneBased.length === 1) return oneBased[0];
  if (oneBased.length === 2) return `${oneBased[0]} y ${oneBased[1]}`;
  return `${oneBased.slice(0, -1).join(', ')} y ${oneBased[oneBased.length - 1]}`;
}

function formatSensitivityPercent(percent: number): string {
  if (percent >= 100) {
    return formatThousandsInteger(percent);
  }
  return formatDecimalSpanish(percent, 1);
}

/**
 * Formatea una estimación del número de condición en notación española legible
 * (sin depender de la configuración regional del navegador).
 */
export function formatConditionEstimate(conditionEstimate: number): string {
  if (!Number.isFinite(conditionEstimate)) {
    return '∞';
  }
  if (conditionEstimate < 10) {
    return formatDecimalSpanish(conditionEstimate, 2);
  }
  if (conditionEstimate < 1e3) {
    return formatDecimalSpanish(conditionEstimate, 1);
  }
  if (conditionEstimate < 1e6) {
    return formatThousandsInteger(conditionEstimate);
  }
  const exp = Math.floor(Math.log10(conditionEstimate));
  const mantissa = conditionEstimate / Math.pow(10, exp);
  return `${formatDecimalSpanish(mantissa, 1)} × 10${toSuperscript(exp)}`;
}

/**
 * Número de condición en norma 1 del bloque triangular superior p×p de R.
 * El cociente de la diagonal solo es una cota inferior y puede quedarse muy corto
 * (por ejemplo, potencias de años en un ajuste cúbico parecen "estables"). Como
 * cond(A) = cond(R) en norma 2 y p es pequeño, invertir R por sustitución es barato
 * y da una estimación fiel (la norma 1 difiere de la 2 a lo sumo en un factor p).
 */
function triangularCondition1(r: number[][], p: number): number {
  let normR = 0;
  for (let j = 0; j < p; j++) {
    let col = 0;
    for (let i = 0; i <= j; i++) col += Math.abs(r[i]?.[j] ?? 0);
    normR = Math.max(normR, col);
  }
  // Columna j de R⁻¹: resuelve R·x = e_j hacia atrás (solo filas 0..j son no nulas).
  let normInv = 0;
  for (let j = 0; j < p; j++) {
    const x = new Array<number>(p).fill(0);
    for (let i = j; i >= 0; i--) {
      let s = i === j ? 1 : 0;
      for (let k = i + 1; k <= j; k++) s -= (r[i]?.[k] ?? 0) * x[k];
      x[i] = s / (r[i]?.[i] ?? 0);
    }
    const col = x.reduce((acc, v) => acc + Math.abs(v), 0);
    if (!Number.isFinite(col)) return Number.POSITIVE_INFINITY;
    normInv = Math.max(normInv, col);
  }
  return normR * normInv;
}

/**
 * Diagnostica el rango efectivo, las columnas débiles y la sensibilidad aproximada
 * de una matriz a partir de la diagonal de su factor R (funciona en modo completo y reducido).
 */
export function diagnoseFromR(r: number[][], rows: number, cols: number): MatrixDiagnosis {
  const safeRows = Math.max(0, rows);
  const safeCols = Math.max(0, cols);
  const minDim = Math.min(safeRows, safeCols);
  const isWide = safeCols > safeRows;

  // Solo la diagonal principal hasta min(m, n) determina el rango y la cota de condición.
  const diag: number[] = [];
  let maxDiag = 0;
  let minDiag = Number.POSITIVE_INFINITY;

  for (let k = 0; k < minDim; k++) {
    const raw = r[k]?.[k] ?? 0;
    const absVal = Number.isFinite(raw) ? Math.abs(raw) : 0;
    diag.push(absVal);
    if (absVal > maxDiag) maxDiag = absVal;
    if (absVal < minDiag) minDiag = absVal;
  }

  const isZeroMatrix = maxDiag === 0;
  const tolerance = Math.max(safeRows, safeCols) * Number.EPSILON * maxDiag;

  let rank = 0;
  const weakColumns: number[] = [];
  for (let k = 0; k < minDim; k++) {
    const absVal = diag[k];
    if (!isZeroMatrix && absVal > tolerance) {
      rank += 1;
    }
    if (isZeroMatrix || absVal <= tolerance || absVal / maxDiag < WEAK_COLUMN_RATIO) {
      weakColumns.push(k);
    }
  }

  const fullRank = minDim > 0 && rank === minDim;
  const conditionEstimate =
    isZeroMatrix || minDim === 0 || minDiag <= tolerance
      ? Number.POSITIVE_INFINITY
      : Math.max(maxDiag / minDiag, triangularCondition1(r, minDim));

  let level: DiagnosisLevel;
  if (isZeroMatrix || !fullRank || conditionEstimate > CRITICAL_COND_THRESHOLD) {
    level = 'critical';
  } else if (conditionEstimate >= ATTENTION_COND_THRESHOLD) {
    level = 'attention';
  } else {
    level = 'ok';
  }

  const messages: string[] = [];
  if (isZeroMatrix) {
    messages.push('Todos los valores son cero.');
  } else {
    if (level === 'ok') {
      messages.push(
        'La matriz es estable: pequeños cambios en los datos apenas cambian el resultado.',
      );
    }

    if (!fullRank || weakColumns.length > 0) {
      if (weakColumns.length === 1) {
        const colIdx = weakColumns[0];
        if (colIdx === 0) {
          messages.push('La columna 1 casi no aporta información: sus valores son casi cero.');
        } else {
          messages.push(
            `La columna ${colIdx + 1} casi no aporta información: se puede obtener a partir de las columnas anteriores.`,
          );
        }
      } else if (weakColumns.length > 1) {
        messages.push(
          `Las columnas ${formatColumnNumbers(weakColumns)} casi no aportan información: se pueden obtener a partir de las columnas anteriores.`,
        );
      }
    }

    if (Number.isFinite(conditionEstimate) && conditionEstimate >= ATTENTION_COND_THRESHOLD) {
      const impact = Math.min(conditionEstimate * 0.1, MAX_SENSITIVITY_PERCENT);
      messages.push(
        `La matriz es sensible: un error de 0,1 % en los datos puede cambiar el resultado hasta en un ${formatSensitivityPercent(impact)} %.`,
      );
    }

    if (isWide) {
      const dependentCount = safeCols - safeRows;
      messages.push(
        dependentCount === 1
          ? 'Hay más columnas que filas: al menos 1 columna depende de las otras.'
          : `Hay más columnas que filas: al menos ${dependentCount} columnas dependen de las otras.`,
      );
    }
  }

  return {
    rows: safeRows,
    cols: safeCols,
    minDim,
    tolerance,
    rank,
    fullRank,
    isZeroMatrix,
    isWide,
    conditionEstimate,
    weakColumns,
    level,
    messages,
  };
}
