import type { GivensRotationStep } from '../api/types';
import { isExactZero, normalizeZero } from './matrix';

/** Cantidad fija de trazos didácticos por cada rotación en la pizarra. */
export const STROKES_PER_ROTATION = 6;

/** Índice de trazo dentro de una rotación de Givens (0 a 5). */
export type WhiteboardStrokeIndex = 0 | 1 | 2 | 3 | 4 | 5;

/** Zona visual de la pizarra a la que se desplaza el lápiz en cada trazo. */
export type PencilZone =
  | 'matrix-circle'
  | 'radius'
  | 'trig'
  | 'rotation-block'
  | 'row-combine'
  | 'zero-check';

/** Cálculo de una columna al combinar la fila pivote y la fila objetivo. */
export interface RowColumnUpdate {
  column: number;
  xBefore: number;
  yBefore: number;
  pivotAfter: number;
  targetAfter: number;
  pivotFormula: string;
  targetFormula: string;
}

/** Contenido textual y de voz asociado a un trazo concreto de la pizarra. */
export interface StrokeNarration {
  index: WhiteboardStrokeIndex;
  shortTitle: string;
  narration: string;
  spokenText: string;
  pencilZone: PencilZone;
}

/** Modelo puro y completo de un paso de Givens para la pizarra y la geometría. */
export interface GivensStepMath {
  stepIndex: number;
  totalSteps: number;
  pivotRow: number;
  targetRow: number;
  column: number;
  beforeMatrix: number[][];
  afterMatrix: number[][];
  a: number;
  b: number;
  radius: number;
  sumOfSquares: number;
  c: number;
  s: number;
  thetaRad: number;
  thetaDeg: number;
  aText: string;
  bText: string;
  radiusText: string;
  sumOfSquaresText: string;
  cText: string;
  sText: string;
  negSText: string;
  angleText: string;
  radiusEquation: string;
  trigEquation: string;
  rowUpdates: RowColumnUpdate[];
  strokes: readonly StrokeNarration[];
}

/** Estado de una celda en el mapa visual de ceros bajo la diagonal. */
export type ZeroMapCellStatus =
  | 'above-or-diag'
  | 'already-zero'
  | 'pending'
  | 'active'
  | 'done';

/** Celda individual del mapa compacto de progreso bajo la diagonal. */
export interface ZeroMapCell {
  row: number;
  col: number;
  status: ZeroMapCellStatus;
  /** Número 1-based de la rotación que anula esta posición, si corresponde. */
  stepNumber?: number;
  /** Índice 0-based en el arreglo rotations para navegación directa. */
  stepIndex?: number;
}

/**
 * Formatea un número con coma decimal y signo menos tipográfico para lectura
 * natural en español dentro de la pizarra manuscrita.
 */
export function formatHandNumber(value: number, maxDecimals = 2): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0';

  const abs = Math.abs(clean);
  const sign = clean < 0 ? '−' : '';

  if (abs >= 1e6 || (abs > 0 && abs < 1e-3)) {
    return `${sign}${abs.toExponential(2).replace('.', ',')}`;
  }

  if (Math.abs(abs - Math.round(abs)) < 1e-9) {
    return `${sign}${Math.round(abs)}`;
  }

  const fixed = Number(abs.toFixed(maxDecimals)).toString().replace('.', ',');
  return `${sign}${fixed}`;
}

/**
 * Formatea coseno o seno (c, s) con hasta 3 decimales y coma decimal
 * para que las cuentas de la pizarra sean claras y compactas.
 */
export function formatTrigNumber(value: number): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0';
  if (Math.abs(clean - 1) < 1e-9) return '1';
  if (Math.abs(clean + 1) < 1e-9) return '−1';

  const sign = clean < 0 ? '−' : '';
  const abs = Math.abs(clean);
  return `${sign}${abs.toFixed(3).replace('.', ',')}`;
}

/** Formatea un ángulo en grados con un decimal y coma decimal (ej. "26,6°"). */
export function formatAngleDeg(deg: number): string {
  const clean = normalizeZero(deg);
  if (Math.abs(clean) < 0.05) return '0°';
  const sign = clean < 0 ? '−' : '';
  return `${sign}${Math.abs(clean).toFixed(1).replace('.', ',')}°`;
}

/** Envuelve bases negativas entre paréntesis antes de elevar al cuadrado: "(−4)²". */
function formatSquareTerm(value: number): string {
  const text = formatHandNumber(value, 2);
  return normalizeZero(value) < 0 ? `(${text})²` : `${text}²`;
}

/** Envuelve factores negativos entre paréntesis en multiplicaciones: "0,832·(−4)". */
function formatFactor(value: number, maxDecimals = 2): string {
  const text = formatHandNumber(value, maxDecimals);
  return normalizeZero(value) < 0 ? `(${text})` : text;
}

/** Convierte texto matemático visual a una lectura fluida para speechSynthesis en español. */
export function toSpokenSpanish(text: string): string {
  return text
    .replace(/−/g, 'menos ')
    .replace(/×/g, ' por ')
    .replace(/√/g, 'raíz cuadrada de ')
    .replace(/²/g, ' al cuadrado')
    .replace(/°/g, ' grados')
    .replace(/QᵀQ/g, 'Q traspuesta por Q')
    .replace(/✓/g, '');
}

/**
 * Construye toda la información matemática y didáctica de un paso de Givens
 * comparando la matriz anterior con la matriz resultante del paso.
 */
export function buildGivensStepMath(
  step: GivensRotationStep,
  beforeMatrix: number[][],
  stepIndex: number,
  totalSteps: number,
): GivensStepMath {
  const rawA = beforeMatrix[step.pivotRow]?.[step.column];
  const rawB = beforeMatrix[step.targetRow]?.[step.column];
  const hasBeforeValues = typeof rawA === 'number' && typeof rawB === 'number';

  const a = normalizeZero(hasBeforeValues ? rawA : step.c);
  const b = normalizeZero(hasBeforeValues ? rawB : step.s);
  const radius = normalizeZero(Math.hypot(a, b));
  const sumOfSquares = normalizeZero(a * a + b * b);

  // Usa c y s exactos del servidor cuando el radio es nulo; en caso normal coinciden con a/r y b/r.
  const c = normalizeZero(step.c);
  const s = normalizeZero(step.s);
  const thetaRad = radius > 0 ? Math.atan2(b, a) : Math.atan2(s, c);
  const thetaDeg = normalizeZero((thetaRad * 180) / Math.PI);

  const aText = formatHandNumber(a, 2);
  const bText = formatHandNumber(b, 2);
  const radiusText = formatHandNumber(radius, 2);
  const sumOfSquaresText = formatHandNumber(sumOfSquares, 2);
  const cText = formatTrigNumber(c);
  const sText = formatTrigNumber(s);
  const negSText = formatTrigNumber(normalizeZero(-s));
  const angleText = formatAngleDeg(thetaDeg);

  const radiusEquation = `r = √(${formatSquareTerm(a)} + ${formatSquareTerm(b)}) = √${sumOfSquaresText} = ${radiusText}`;
  const trigEquation = `c = ${aText} / ${radiusText} = ${cText}    s = ${bText} / ${radiusText} = ${sText}`;

  const pivotBeforeRow = beforeMatrix[step.pivotRow] ?? [];
  const targetBeforeRow = beforeMatrix[step.targetRow] ?? [];
  const pivotAfterRow = step.r[step.pivotRow] ?? [];
  const targetAfterRow = step.r[step.targetRow] ?? [];
  const colCount = Math.max(pivotAfterRow.length, pivotBeforeRow.length);

  const rowUpdates: RowColumnUpdate[] = [];
  for (let col = step.column; col < colCount; col++) {
    const xBefore = normalizeZero(pivotBeforeRow[col] ?? 0);
    const yBefore = normalizeZero(targetBeforeRow[col] ?? 0);
    const pivotAfter = normalizeZero(pivotAfterRow[col] ?? c * xBefore + s * yBefore);
    const targetAfter =
      col === step.column
        ? 0
        : normalizeZero(targetAfterRow[col] ?? -s * xBefore + c * yBefore);

    const pivotFormula = `${cText}·${formatFactor(xBefore)} + ${formatFactor(s, 3)}·${formatFactor(yBefore)} = ${formatHandNumber(pivotAfter, 2)}`;
    const targetFormula = `${negSText}·${formatFactor(xBefore)} + ${formatFactor(c, 3)}·${formatFactor(yBefore)} = ${formatHandNumber(targetAfter, 2)}`;

    rowUpdates.push({
      column: col,
      xBefore,
      yBefore,
      pivotAfter,
      targetAfter,
      pivotFormula,
      targetFormula,
    });
  }

  const pivotLabel = step.pivotRow + 1;
  const targetLabel = step.targetRow + 1;

  const stroke0Narration = `Queremos que el ${bText} de la fila ${targetLabel} se vuelva 0. Para eso usamos el ${aText} de la fila ${pivotLabel}.`;
  const stroke1Narration = `Calculamos la distancia r desde el origen hasta (${aText}, ${bText}): r = ${radiusText}.`;
  const stroke2Narration = `Dividimos cada número entre el radio para definir el giro: c = ${cText} y s = ${sText}.`;
  const stroke3Narration = `Con c y s armamos el giro de ${angleText}. Girar no cambia el tamaño, solo la dirección.`;
  const stroke4Narration = `Combinamos la fila ${pivotLabel} y la fila ${targetLabel} columna por columna y colocamos los nuevos valores.`;
  const stroke5Narration = 'Listo: un cero más bajo la diagonal.';

  const strokes: readonly StrokeNarration[] = [
    {
      index: 0,
      shortTitle: '1. Elegir a y b',
      narration: stroke0Narration,
      spokenText: toSpokenSpanish(stroke0Narration),
      pencilZone: 'matrix-circle',
    },
    {
      index: 1,
      shortTitle: '2. Calcular el radio',
      narration: stroke1Narration,
      spokenText: toSpokenSpanish(stroke1Narration),
      pencilZone: 'radius',
    },
    {
      index: 2,
      shortTitle: '3. Calcular c y s',
      narration: stroke2Narration,
      spokenText: toSpokenSpanish(stroke2Narration),
      pencilZone: 'trig',
    },
    {
      index: 3,
      shortTitle: '4. Rotación 2×2',
      narration: stroke3Narration,
      spokenText: toSpokenSpanish(stroke3Narration),
      pencilZone: 'rotation-block',
    },
    {
      index: 4,
      shortTitle: '5. Combinar filas',
      narration: stroke4Narration,
      spokenText: toSpokenSpanish(stroke4Narration),
      pencilZone: 'row-combine',
    },
    {
      index: 5,
      shortTitle: '6. Cero listo',
      narration: stroke5Narration,
      spokenText: toSpokenSpanish(stroke5Narration),
      pencilZone: 'zero-check',
    },
  ];

  return {
    stepIndex,
    totalSteps,
    pivotRow: step.pivotRow,
    targetRow: step.targetRow,
    column: step.column,
    beforeMatrix,
    afterMatrix: step.r,
    a,
    b,
    radius,
    sumOfSquares,
    c,
    s,
    thetaRad,
    thetaDeg,
    aText,
    bText,
    radiusText,
    sumOfSquaresText,
    cText,
    sText,
    negSText,
    angleText,
    radiusEquation,
    trigEquation,
    rowUpdates,
    strokes,
  };
}

/**
 * Construye el mapa compacto de ceros bajo la diagonal indicando el orden
 * de las rotaciones y cuáles están pendientes, en curso o completadas.
 */
export function buildZeroMap(
  initialMatrix: number[][],
  rotations: readonly GivensRotationStep[],
  activeStepIndex: number,
  isFinished: boolean,
): ZeroMapCell[][] {
  const rows = initialMatrix.length;
  const cols = initialMatrix[0]?.length ?? 0;

  const stepByCoord = new Map<string, number>();
  for (let i = 0; i < rotations.length; i++) {
    const rot = rotations[i];
    stepByCoord.set(`${rot.targetRow}-${rot.column}`, i);
  }

  const grid: ZeroMapCell[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowCells: ZeroMapCell[] = [];
    for (let c = 0; c < cols; c++) {
      if (r <= c) {
        rowCells.push({ row: r, col: c, status: 'above-or-diag' });
        continue;
      }

      const assignedIdx = stepByCoord.get(`${r}-${c}`);
      if (assignedIdx === undefined) {
        const val = initialMatrix[r]?.[c] ?? 0;
        rowCells.push({
          row: r,
          col: c,
          status: isExactZero(val) ? 'already-zero' : 'done',
        });
        continue;
      }

      let status: ZeroMapCellStatus = 'pending';
      if (isFinished || assignedIdx < activeStepIndex) {
        status = 'done';
      } else if (assignedIdx === activeStepIndex) {
        status = 'active';
      }

      rowCells.push({
        row: r,
        col: c,
        status,
        stepNumber: assignedIdx + 1,
        stepIndex: assignedIdx,
      });
    }
    grid.push(rowCells);
  }

  return grid;
}

/**
 * Multiplica dos matrices compatibles (m×k y k×n) para mostrar visualmente
 * la comprobación final Q × R = A en la pizarra.
 */
export function multiplyMatrices(left: number[][], right: number[][]): number[][] {
  const m = left.length;
  const k = left[0]?.length ?? 0;
  const n = right[0]?.length ?? 0;
  if (m === 0 || k === 0 || n === 0) return [];

  const result: number[][] = [];
  for (let i = 0; i < m; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      let acc = 0;
      for (let p = 0; p < k; p++) {
        acc += (left[i]?.[p] ?? 0) * (right[p]?.[j] ?? 0);
      }
      // Limpia residuos de coma flotante menores a 1e-12 para mostrar enteros limpios.
      const rounded = Math.abs(acc) < 1e-12 ? 0 : acc;
      row.push(normalizeZero(rounded));
    }
    result.push(row);
  }
  return result;
}

/**
 * Elige la mejor voz disponible en español para `speechSynthesis`.
 * Prioriza es-PE, luego es-419, es-ES y finalmente cualquier variante es-*.
 */
export function selectSpanishVoice(
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const normalized = voices.map((voice) => ({
    voice,
    lang: voice.lang.toLowerCase().replace('_', '-'),
  }));

  const preferredPrefixes = ['es-pe', 'es-419', 'es-es', 'es-mx', 'es-co', 'es'];
  for (const prefix of preferredPrefixes) {
    const match = normalized.find(
      (entry) => entry.lang === prefix || entry.lang.startsWith(`${prefix}-`),
    );
    if (match) {
      return match.voice;
    }
  }

  return null;
}

/** Narración final cuando todas las rotaciones terminaron y se verifica Q × R = A. */
export const FINAL_WHITEBOARD_NARRATION =
  'Lo que queda arriba es R (triangular). Las rotaciones juntas forman Q.';
