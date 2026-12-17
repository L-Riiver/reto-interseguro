/** Dimensión mínima permitida en el editor visual. */
export const MIN_MATRIX_DIM = 1;

/** Dimensión máxima permitida en el editor visual (coincide con el límite de pasos de Givens). */
export const MAX_MATRIX_DIM = 10;

/** Tolerancia para marcar las verificaciones numéricas como verificadas. */
export const CHECK_TOLERANCE = 1e-10;

/** Ejemplo precargado de matriz para probar distintos casos de QR. */
export interface PresetMatrix {
  id: string;
  label: string;
  shape: string;
  description: string;
  values: number[][];
}

/** Ejemplos precargados definidos en la especificación del reto. */
export const PRESET_MATRICES: readonly PresetMatrix[] = [
  {
    id: 'tall',
    label: 'Alta',
    shape: '4x3',
    description: 'Más filas que columnas (sobredeterminada)',
    values: [
      [12, -51, 4],
      [6, 167, -68],
      [-4, 24, -41],
      [1, 2, 3],
    ],
  },
  {
    id: 'square',
    label: 'Cuadrada',
    shape: '3x3',
    description: 'Ejemplo clásico con R de valores exactos',
    values: [
      [12, -51, 4],
      [6, 167, -68],
      [-4, 24, -41],
    ],
  },
  {
    id: 'wide',
    label: 'Ancha',
    shape: '2x4',
    description: 'Más columnas que filas (m < n)',
    values: [
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ],
  },
  {
    id: 'diagonal',
    label: 'R diagonal',
    shape: '2x2',
    description: 'Ya es diagonal: 0 rotaciones necesarias',
    values: [
      [3, 0],
      [0, 4],
    ],
  },
];

/** Normaliza -0 de IEEE 754 a 0 para evitar signos negativos espurios en pantalla. */
export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

/** Comprueba si un número es exactamente cero (no un residuo pequeño). */
export function isExactZero(value: number): boolean {
  return value === 0;
}

/** Convierte una matriz numérica en una grilla de cadenas editable. */
export function matrixToGrid(values: number[][]): string[][] {
  return values.map((row) => row.map((cell) => String(normalizeZero(cell))));
}

/** Genera una grilla de ceros de tamaño rows x cols. */
export function createZeroGrid(rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => '0'));
}

/**
 * Redimensiona una grilla preservando las celdas existentes y rellenando
 * las nuevas posiciones con "0".
 */
export function resizeGrid(grid: string[][], rows: number, cols: number): string[][] {
  const clampedRows = Math.max(MIN_MATRIX_DIM, Math.min(MAX_MATRIX_DIM, rows));
  const clampedCols = Math.max(MIN_MATRIX_DIM, Math.min(MAX_MATRIX_DIM, cols));
  return Array.from({ length: clampedRows }, (_, r) =>
    Array.from({ length: clampedCols }, (_, c) => grid[r]?.[c] ?? '0'),
  );
}

/** Resultado de validar y convertir una grilla de texto a matriz numérica. */
export type GridParseResult =
  | { ok: true; values: number[][] }
  | { ok: false; invalidKeys: Set<string>; message: string };

/** Valida que todas las celdas de la grilla contengan números finitos. */
export function parseGrid(grid: string[][]): GridParseResult {
  const invalidKeys = new Set<string>();
  const values: number[][] = [];

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    const parsedRow: number[] = [];
    for (let c = 0; c < row.length; c++) {
      const raw = row[c].trim();
      const num = Number(raw);
      if (raw.length === 0 || !Number.isFinite(num)) {
        invalidKeys.add(`${r}-${c}`);
      } else {
        parsedRow.push(normalizeZero(num));
      }
    }
    values.push(parsedRow);
  }

  if (invalidKeys.size > 0) {
    const count = invalidKeys.size;
    return {
      ok: false,
      invalidKeys,
      message:
        count === 1
          ? 'Hay 1 celda sin un número finito válido. Revisa la celda marcada.'
          : `Hay ${count} celdas sin números finitos válidos. Revisa las celdas marcadas.`,
    };
  }

  return { ok: true, values };
}

/** Resultado de parsear un texto JSON pegado por el usuario. */
export type JsonMatrixParseResult =
  | { ok: true; values: number[][] }
  | { ok: false; error: string };

/**
 * Parsea un JSON de array de arrays (`[[1, 2], [3, 4]]`) o un objeto
 * `{"matrix": [[...]]}` validando rectangularidad, números finitos y tamaño.
 */
export function parseMatrixJson(raw: string, maxDim = MAX_MATRIX_DIM): JsonMatrixParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Pega un JSON con formato [[1, 2], [3, 4]].' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'El texto no es un JSON válido.' };
  }

  let candidate: unknown = parsed;
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    'matrix' in parsed
  ) {
    candidate = (parsed as { matrix: unknown }).matrix;
  }

  if (!Array.isArray(candidate) || candidate.length === 0) {
    return { ok: false, error: 'Se espera un array de filas no vacío, como [[1, 2], [3, 4]].' };
  }

  if (candidate.length > maxDim) {
    return {
      ok: false,
      error: `El editor admite hasta ${maxDim} filas (recibió ${candidate.length}).`,
    };
  }

  let expectedCols = 0;
  const values: number[][] = [];

  for (let r = 0; r < candidate.length; r++) {
    const row = candidate[r];
    if (!Array.isArray(row) || row.length === 0) {
      return { ok: false, error: `La fila ${r + 1} debe ser un array no vacío de números.` };
    }
    if (r === 0) {
      expectedCols = row.length;
      if (expectedCols > maxDim) {
        return {
          ok: false,
          error: `El editor admite hasta ${maxDim} columnas (recibió ${expectedCols}).`,
        };
      }
    } else if (row.length !== expectedCols) {
      return {
        ok: false,
        error: `Todas las filas deben tener el mismo largo (fila 1 tiene ${expectedCols}, fila ${r + 1} tiene ${row.length}).`,
      };
    }

    const numericRow: number[] = [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (typeof cell !== 'number' || !Number.isFinite(cell)) {
        return {
          ok: false,
          error: `El valor en fila ${r + 1}, columna ${c + 1} debe ser un número finito.`,
        };
      }
      numericRow.push(normalizeZero(cell));
    }
    values.push(numericRow);
  }

  return { ok: true, values };
}

/** Formatea un número de matriz de forma legible (4 a 6 decimales, enteros limpios y 0 exacto). */
export function formatMatrixNumber(value: number, decimals: 4 | 6 = 4): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0';
  const abs = Math.abs(clean);
  if (abs >= 1e7 || abs < 1e-4) {
    return clean.toExponential(decimals === 6 ? 4 : 3);
  }
  if (Math.abs(clean - Math.round(clean)) < 1e-12 && abs < 1e12) {
    return String(Math.round(clean));
  }
  return clean.toFixed(decimals);
}

/** Formatea un valor numérico con precisión completa para atributos title y depuración. */
export function formatFullPrecision(value: number): string {
  const clean = normalizeZero(value);
  return String(clean);
}

/** Formatea normas de error en notación científica compacta. */
export function formatScientific(value: number): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0.00e+0';
  return clean.toExponential(2);
}

/** Formatea valores de estadísticas con claridad y sin ceros decimales innecesarios. */
export function formatStatValue(value: number): string {
  const clean = normalizeZero(value);
  if (clean === 0) return '0';
  const abs = Math.abs(clean);
  if (abs >= 1e9 || abs < 1e-4) {
    return clean.toExponential(4);
  }
  if (Math.abs(clean - Math.round(clean)) < 1e-12) {
    return Math.round(clean).toLocaleString('es-PE');
  }
  return Number(clean.toFixed(5)).toString();
}

/** Convierte segundos restantes en un contador mm:ss. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
