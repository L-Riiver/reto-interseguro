import { diagnoseFromR } from './diagnostics';
import { normalizeZero, parseMatrixInput } from './matrix';

/** Grado de polinomio admitido para el ajuste por mínimos cuadrados. */
export type PolynomialDegree = 1 | 2 | 3;

/** Punto numérico observado (X, Y). */
export interface DataPoint {
  x: number;
  y: number;
}

/** Punto proyectado hacia periodos futuros. */
export interface ProjectedPoint {
  x: number;
  y: number;
}

/** Fila editable en la tabla de entrada del módulo de tendencias. */
export interface TrendRow {
  id: string;
  x: string;
  y: string;
}

/** Cantidad mínima de observaciones para ejecutar el ajuste. */
export const MIN_TREND_POINTS = 3;

/** Cantidad máxima de observaciones admitidas por el editor. */
export const MAX_TREND_POINTS = 100;

/** Cantidad máxima de periodos futuros a proyectar. */
export const MAX_PROJECTION_PERIODS = 12;

/** Periodos proyectados por defecto. */
export const DEFAULT_PROJECTION_PERIODS = 3;

/** Etiqueta obligatoria del conjunto de datos ilustrativo. */
export const SAMPLE_SERIES_LABEL =
  'Ejemplo ilustrativo: siniestros reportados por mes (datos ficticios)';

/** Serie ficticia de 12 meses con tendencia creciente y variación mensual realista. */
export const SAMPLE_CLAIMS_SERIES: readonly DataPoint[] = [
  { x: 1, y: 42 },
  { x: 2, y: 47 },
  { x: 3, y: 45 },
  { x: 4, y: 53 },
  { x: 5, y: 58 },
  { x: 6, y: 56 },
  { x: 7, y: 65 },
  { x: 8, y: 71 },
  { x: 9, y: 69 },
  { x: 10, y: 78 },
  { x: 11, y: 84 },
  { x: 12, y: 89 },
];

const SINGULAR_MODEL_MESSAGE =
  'Los datos no permiten este modelo: prueba uno más simple o agrega más puntos.';

const SUPERSCRIPT_MAP: Record<string, string> = {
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

function toSuperscript(text: string): string {
  return text
    .split('')
    .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

/** Crea las filas editables iniciales correspondientes a la serie ilustrativa. */
export function createSampleTrendRows(): TrendRow[] {
  return SAMPLE_CLAIMS_SERIES.map((point, index) => ({
    id: `sample-${index + 1}`,
    x: String(point.x),
    y: String(point.y),
  }));
}

/**
 * Construye la matriz de diseño polinomial A de dimensión n × (grado + 1),
 * donde cada fila contiene [1, x, x², ..., x^grado].
 */
export function buildDesignMatrix(x: readonly number[], degree: PolynomialDegree): number[][] {
  const cols = degree + 1;
  return x.map((xi) => {
    const row = new Array<number>(cols);
    let power = 1;
    for (let col = 0; col < cols; col++) {
      row[col] = normalizeZero(power);
      power *= xi;
    }
    return row;
  });
}

/**
 * Resuelve el problema de mínimos cuadrados min ||A·β - y||₂ a partir de Q y R.
 * Funciona tanto con QR reducida (Q m×p, R p×p) como completa (Q m×m, R m×p),
 * usando únicamente las primeras p columnas de Q y las primeras p filas de R.
 */
export function solveLeastSquares(
  q: number[][],
  r: number[][],
  y: readonly number[],
  p: number,
): number[] {
  const m = y.length;
  if (p < 1 || m < p || q.length < m || r.length < p) {
    throw new Error(SINGULAR_MODEL_MESSAGE);
  }

  for (let i = 0; i < m; i++) {
    if ((q[i]?.length ?? 0) < p) {
      throw new Error(SINGULAR_MODEL_MESSAGE);
    }
  }
  for (let i = 0; i < p; i++) {
    if ((r[i]?.length ?? 0) < p) {
      throw new Error(SINGULAR_MODEL_MESSAGE);
    }
  }

  // Reutilizamos la tolerancia del diagnóstico para detectar pivotes prácticamente nulos.
  const diagnosis = diagnoseFromR(r, m, p);
  if (diagnosis.isZeroMatrix) {
    throw new Error(SINGULAR_MODEL_MESSAGE);
  }
  for (let k = 0; k < p; k++) {
    const diag = r[k][k];
    if (!Number.isFinite(diag) || Math.abs(diag) <= diagnosis.tolerance) {
      throw new Error(SINGULAR_MODEL_MESSAGE);
    }
  }

  // c = Qᵀ·y usando solo las primeras p columnas de Q.
  const c = new Array<number>(p).fill(0);
  for (let col = 0; col < p; col++) {
    let sum = 0;
    for (let row = 0; row < m; row++) {
      sum += q[row][col] * y[row];
    }
    c[col] = sum;
  }

  // Sustitución hacia atrás en el bloque triangular superior p×p de R.
  const beta = new Array<number>(p).fill(0);
  for (let i = p - 1; i >= 0; i--) {
    let rhs = c[i];
    for (let j = i + 1; j < p; j++) {
      rhs -= r[i][j] * beta[j];
    }
    const solved = rhs / r[i][i];
    if (!Number.isFinite(solved)) {
      throw new Error(SINGULAR_MODEL_MESSAGE);
    }
    beta[i] = normalizeZero(solved);
  }

  return beta;
}

/** Evalúa un polinomio β₀ + β₁·x + β₂·x² + ... en x usando el esquema de Horner. */
export function evaluatePolynomial(beta: readonly number[], x: number): number {
  let acc = 0;
  for (let i = beta.length - 1; i >= 0; i--) {
    acc = acc * x + beta[i];
  }
  return normalizeZero(acc);
}

/** Calcula los residuos (y real menos y estimado) para cada observación. */
export function computeResiduals(y: readonly number[], yHat: readonly number[]): number[] {
  return y.map((yi, index) => normalizeZero(yi - (yHat[index] ?? 0)));
}

/**
 * Calcula el coeficiente de determinación R² entre los valores observados y estimados.
 * Devuelve un valor en [0, 1] cuando el modelo incluye intercepto.
 */
export function rSquared(y: readonly number[], yHat: readonly number[]): number {
  const n = y.length;
  if (n === 0) return 0;

  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumY += y[i];
  }
  const meanY = sumY / n;

  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const diffTot = y[i] - meanY;
    const diffRes = y[i] - (yHat[i] ?? 0);
    ssTot += diffTot * diffTot;
    ssRes += diffRes * diffRes;
  }

  if (ssTot === 0) {
    return ssRes <= Number.EPSILON * Math.max(1, meanY * meanY) * n ? 1 : 0;
  }

  const raw = 1 - ssRes / ssTot;
  return Math.max(0, Math.min(1, raw));
}

/**
 * Calcula el error típico de los residuos: sqrt(sum(r²) / (n - p)).
 * Devuelve 0 cuando los grados de libertad son 0 (interpolación exacta).
 */
export function residualStandardError(
  residuals: readonly number[],
  parameterCount: number,
): number {
  const df = residuals.length - parameterCount;
  if (df <= 0) return 0;

  let sumSq = 0;
  for (let i = 0; i < residuals.length; i++) {
    sumSq += residuals[i] * residuals[i];
  }
  return Math.sqrt(sumSq / df);
}

/**
 * Proyecta los próximos `periods` valores a partir del mayor X observado,
 * avanzando con la mediana del paso entre observaciones consecutivas.
 */
export function buildProjectionPoints(
  xValues: readonly number[],
  beta: readonly number[],
  periods: number,
): ProjectedPoint[] {
  const count = Math.max(0, Math.min(MAX_PROJECTION_PERIODS, Math.floor(periods)));
  if (count === 0 || xValues.length === 0) return [];

  const sortedX = [...xValues].sort((a, b) => a - b);
  const positiveDiffs: number[] = [];
  for (let i = 1; i < sortedX.length; i++) {
    const diff = sortedX[i] - sortedX[i - 1];
    if (diff > 0) {
      positiveDiffs.push(diff);
    }
  }

  let step = 1;
  if (positiveDiffs.length > 0) {
    positiveDiffs.sort((a, b) => a - b);
    const mid = Math.floor(positiveDiffs.length / 2);
    step =
      positiveDiffs.length % 2 === 1
        ? positiveDiffs[mid]
        : (positiveDiffs[mid - 1] + positiveDiffs[mid]) / 2;
  }

  const maxX = sortedX[sortedX.length - 1];
  const projected: ProjectedPoint[] = [];
  for (let k = 1; k <= count; k++) {
    const nextX = normalizeZero(Number((maxX + step * k).toPrecision(12)));
    projected.push({
      x: nextX,
      y: evaluatePolynomial(beta, nextX),
    });
  }
  return projected;
}

/**
 * Formatea un número con cifras significativas en estilo español (coma decimal),
 * usando notación científica legible solo para magnitudes extremas.
 */
export function formatSignificantSpanish(value: number, sigFigs = 4): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0';
  if (!Number.isFinite(clean)) return String(clean);

  const abs = Math.abs(clean);
  if (abs >= 1e6 || abs < 1e-4) {
    const [mantissaRaw, expRaw] = clean.toExponential(sigFigs - 1).split('e');
    const mantissa = mantissaRaw.replace(/\.?0+$/, '').replace('.', ',');
    const exp = Number(expRaw);
    return `${mantissa} × 10${toSuperscript(String(exp))}`;
  }

  const precise = Number(clean.toPrecision(sigFigs));
  const plain = String(precise);
  if (plain.includes('e') || plain.includes('E')) {
    const [mantissaRaw, expRaw] = precise.toExponential(sigFigs - 1).split('e');
    const mantissa = mantissaRaw.replace(/\.?0+$/, '').replace('.', ',');
    return `${mantissa} × 10${toSuperscript(String(Number(expRaw)))}`;
  }

  return plain.replace('.', ',');
}

/**
 * Construye una ecuación polinomial legible en español con 4 cifras significativas,
 * por ejemplo "y = 12,4 + 3,1·x" o "y = 1·x²".
 */
export function formatPolynomialEquation(beta: readonly number[], sigFigs = 4): string {
  if (beta.length === 0) return 'y = 0';

  let maxAbs = 0;
  for (let i = 0; i < beta.length; i++) {
    const abs = Math.abs(beta[i]);
    if (abs > maxAbs) maxAbs = abs;
  }
  if (maxAbs === 0) return 'y = 0';

  // Oculta residuos de redondeo numérico (como 1e-16 en y = x²) para no ensuciar la fórmula.
  const zeroCutoff = maxAbs * 1e-10;
  const parts: string[] = [];

  for (let power = 0; power < beta.length; power++) {
    const coef = beta[power];
    if (Math.abs(coef) <= zeroCutoff) continue;

    const absText = formatSignificantSpanish(Math.abs(coef), sigFigs);
    let variablePart = '';
    if (power === 1) {
      variablePart = '·x';
    } else if (power > 1) {
      variablePart = `·x${toSuperscript(String(power))}`;
    }

    const term = `${absText}${variablePart}`;
    if (parts.length === 0) {
      parts.push(coef < 0 ? `-${term}` : term);
    } else {
      parts.push(coef < 0 ? `- ${term}` : `+ ${term}`);
    }
  }

  return parts.length > 0 ? `y = ${parts.join(' ')}` : 'y = 0';
}

/** Formatea R² como porcentaje claro para mensajes al usuario (por ejemplo "94 %"). */
export function formatRSquaredPercent(r2: number): string {
  const pct = Math.max(0, Math.min(100, r2 * 100));
  if (pct >= 99.95) return '100 %';
  if (pct >= 99) {
    return `${pct.toFixed(1).replace('.', ',')} %`;
  }
  if (pct < 1 && pct > 0) {
    return `${pct.toFixed(1).replace('.', ',')} %`;
  }
  return `${Math.round(pct)} %`;
}

/** Resultado de validar las filas editables de la tabla de tendencias. */
export type TrendRowsValidation =
  | { ok: true; points: DataPoint[] }
  | { ok: false; invalidKeys: Set<string>; message: string };

/**
 * Valida las filas editables (modo X e Y o solo Y) y devuelve los puntos numéricos
 * listos para construir la matriz de diseño.
 */
export function parseTrendRows(
  rows: readonly TrendRow[],
  yOnlyMode: boolean,
): TrendRowsValidation {
  if (rows.length < MIN_TREND_POINTS) {
    return {
      ok: false,
      invalidKeys: new Set(),
      message: `Agrega al menos ${MIN_TREND_POINTS} puntos para calcular la tendencia.`,
    };
  }
  if (rows.length > MAX_TREND_POINTS) {
    return {
      ok: false,
      invalidKeys: new Set(),
      message: `Se admiten hasta ${MAX_TREND_POINTS} puntos como máximo.`,
    };
  }

  const invalidKeys = new Set<string>();
  const points: DataPoint[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const xRaw = yOnlyMode ? String(i + 1) : row.x.trim().replace(',', '.');
    const yRaw = row.y.trim().replace(',', '.');
    const xNum = Number(xRaw);
    const yNum = Number(yRaw);

    let rowValid = true;
    if (!yOnlyMode && (xRaw.length === 0 || !Number.isFinite(xNum))) {
      invalidKeys.add(`${row.id}-x`);
      rowValid = false;
    }
    if (yRaw.length === 0 || !Number.isFinite(yNum)) {
      invalidKeys.add(`${row.id}-y`);
      rowValid = false;
    }

    if (rowValid) {
      points.push({ x: normalizeZero(xNum), y: normalizeZero(yNum) });
    }
  }

  if (invalidKeys.size > 0) {
    const count = invalidKeys.size;
    return {
      ok: false,
      invalidKeys,
      message:
        count === 1
          ? 'Hay 1 celda sin un número válido. Revisa el campo marcado.'
          : `Hay ${count} celdas sin números válidos. Revisa los campos marcados.`,
    };
  }

  return { ok: true, points };
}

/** Resultado de interpretar texto o tabla pegada para el módulo de tendencias. */
export type SeriesPasteResult =
  | {
      ok: true;
      rows: TrendRow[];
      yOnly: boolean;
      truncated: boolean;
      sourceCount: number;
    }
  | { ok: false; error: string };

function isFiniteCell(value: string): boolean {
  const cleaned = value.trim().replace(',', '.');
  return cleaned.length > 0 && Number.isFinite(Number(cleaned));
}

/**
 * Reutiliza el parseo matricial existente (`parseMatrixInput`) para interpretar datos
 * pegados de 2 columnas (X, Y) o 1 columna (solo Y, asignando X = 1, 2, 3...).
 */
export function parseSeriesInput(text: string, html?: string): SeriesPasteResult {
  const parsed = parseMatrixInput(text, html);
  if (!parsed) {
    return {
      ok: false,
      error: 'No encontramos datos para cargar. Pega columnas desde Excel o números separados por comas.',
    };
  }

  let cells = parsed.cells;
  // Si el usuario pegó una fila horizontal de 3+ valores de Y, la transponemos a columna única.
  if (cells.length === 1 && cells[0].length >= MIN_TREND_POINTS) {
    cells = cells[0].map((val) => [val]);
  }

  const cols = cells[0]?.length ?? 0;
  if (cols !== 1 && cols !== 2) {
    return {
      ok: false,
      error: `Se esperan 1 columna (Y) o 2 columnas (X e Y), pero el texto tiene ${cols} columnas.`,
    };
  }

  // Si la primera fila contiene encabezados de texto (por ejemplo "Mes" y "Siniestros"), se omite.
  if (
    cells.length >= 2 &&
    cells[0].every((cell) => !isFiniteCell(cell)) &&
    cells[1].every((cell) => isFiniteCell(cell))
  ) {
    cells = cells.slice(1);
  }

  if (cells.length < MIN_TREND_POINTS) {
    return {
      ok: false,
      error: `Se necesitan al menos ${MIN_TREND_POINTS} puntos (recibimos ${cells.length}).`,
    };
  }

  const sourceCount = cells.length;
  const truncated = sourceCount > MAX_TREND_POINTS;
  const limited = truncated ? cells.slice(0, MAX_TREND_POINTS) : cells;
  const stamp = Date.now();
  const yOnly = cols === 1;

  const rows: TrendRow[] = limited.map((row, index) => ({
    id: `pasted-${stamp}-${index}`,
    x: yOnly ? String(index + 1) : row[0],
    y: yOnly ? row[0] : row[1],
  }));

  return {
    ok: true,
    rows,
    yOnly,
    truncated,
    sourceCount,
  };
}
