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

/** Coordenada de una celda dentro de la grilla (base 0). */
export interface CellCoord {
  row: number;
  col: number;
}

/** Rango rectangular normalizado de celdas (inclusive, base 0). */
export interface CellRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/** Formato detectado al interpretar texto o tabla pegada en el editor. */
export type DetectedMatrixFormat =
  | 'tsv'
  | 'html'
  | 'json'
  | 'matlab'
  | 'latex'
  | 'csv'
  | 'whitespace'
  | 'single';

/** Resultado de interpretar un bloque pegado (puede contener celdas no numéricas). */
export interface ParsedMatrixInput {
  cells: string[][];
  rows: number;
  cols: number;
  format: DetectedMatrixFormat;
}

/** Resultado de aplicar un bloque pegado sobre la grilla actual. */
export interface PasteApplyResult {
  grid: string[][];
  pastedRange: CellRange;
  pastedRows: number;
  pastedCols: number;
  sourceRows: number;
  sourceCols: number;
  truncatedRows: boolean;
  truncatedCols: boolean;
  invalidKeys: Set<string>;
}

/** Resultado de validar un intercambio de bloques en la grilla. */
export type BlockSwapValidation = 'same' | 'valid' | 'out-of-bounds' | 'overlap';

/** Normaliza dos esquinas cualesquiera en un rango rectangular ordenado. */
export function normalizeRange(a: CellCoord, b: CellCoord): CellRange {
  return {
    startRow: Math.min(a.row, b.row),
    endRow: Math.max(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endCol: Math.max(a.col, b.col),
  };
}

/** Indica si una coordenada cae dentro de un rango rectangular. */
export function isCellInRange(row: number, col: number, range: CellRange | null): boolean {
  if (!range) return false;
  return (
    row >= range.startRow &&
    row <= range.endRow &&
    col >= range.startCol &&
    col <= range.endCol
  );
}

/** Indica si el rango cubre exactamente todas las celdas de la grilla. */
export function isFullGridSelected(
  range: CellRange | null,
  rows: number,
  cols: number,
): boolean {
  if (!range || rows <= 0 || cols <= 0) return false;
  return (
    range.startRow === 0 &&
    range.startCol === 0 &&
    range.endRow === rows - 1 &&
    range.endCol === cols - 1
  );
}

/**
 * Indica si toda la grilla está vacía o reiniciada en ceros, para decidir
 * si un bloque pegado debe adoptar exactamente su forma.
 */
export function isGridEmpty(grid: string[][]): boolean {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const trimmed = row[c].trim();
      if (trimmed !== '' && trimmed !== '0') {
        return false;
      }
    }
  }
  return true;
}

function normalizeRawText(raw: string): string {
  return raw
    .replace(/[\u2212\u2013\u2014\uFE63\uFF0D]/g, '-')
    .replace(/[\u00A0\u202F\u2007\u2009]/g, ' ')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n');
}

function isNumericToken(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && Number.isFinite(Number(trimmed));
}

function normalizeCellText(raw: string, allowDecimalComma: boolean): string {
  let text = normalizeRawText(raw).trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).replace(/""/g, '"').trim();
  }
  if (text.length === 0) return '';

  if (allowDecimalComma) {
    if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(text)) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else if (/^[+-]?(?:\d+,\d*|\d*,\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
      text = text.replace(',', '.');
    }
  }

  if (text === '-0') {
    return '0';
  }
  return text;
}

function finalizeParsedRows(rawRows: string[][], allowDecimalComma: boolean): string[][] | null {
  const cleanedRows: string[][] = [];
  let maxCols = 0;

  for (let r = 0; r < rawRows.length; r++) {
    const mapped = rawRows[r].map((cell) => normalizeCellText(cell, allowDecimalComma));
    // Ignorar celdas vacías al final de cada fila (común al copiar desde Excel).
    while (mapped.length > 0 && mapped[mapped.length - 1] === '') {
      mapped.pop();
    }
    if (mapped.length > 0) {
      cleanedRows.push(mapped);
      if (mapped.length > maxCols) {
        maxCols = mapped.length;
      }
    }
  }

  if (cleanedRows.length === 0 || maxCols === 0) {
    return null;
  }

  return cleanedRows.map((row) => {
    if (row.length === maxCols) return row;
    return [...row, ...Array.from({ length: maxCols - row.length }, () => '0')];
  });
}

function splitDelimitedLine(line: string, delimiter: ',' | ';'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function tryParseJsonInput(text: string): string[][] | null {
  if (!text.startsWith('[') && !text.startsWith('{')) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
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
    return null;
  }

  const formatJsonCell = (cell: unknown): string => {
    if (typeof cell === 'number') {
      return Number.isFinite(cell) ? String(normalizeZero(cell)) : String(cell);
    }
    if (cell === null || cell === undefined) return '';
    return String(cell);
  };

  if (candidate.every((item) => Array.isArray(item))) {
    const rows = (candidate as unknown[][]).map((row) => row.map(formatJsonCell));
    return finalizeParsedRows(rows, false);
  }

  if (candidate.every((item) => typeof item !== 'object' || item === null)) {
    return finalizeParsedRows([candidate.map(formatJsonCell)], false);
  }

  return null;
}

function tryParseLatexInput(text: string): string[][] | null {
  const hasMatrixEnv = /\\begin\{[a-zA-Z*]*matrix\}/.test(text);
  const hasLatexSep = text.includes('&') || text.includes('\\\\');
  if (!hasMatrixEnv && !hasLatexSep) return null;

  const stripped = text
    .replace(/\\begin\{[a-zA-Z*]*matrix\}/g, '')
    .replace(/\\end\{[a-zA-Z*]*matrix\}/g, '')
    .trim();
  if (stripped.length === 0) return null;

  const rawLines = stripped
    .split(/\\\\(?:\[[^\]]*\])?|\\cr\b|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (rawLines.length === 0) return null;

  const usesAmpersand = rawLines.some((line) => line.includes('&'));
  const rows = rawLines.map((line) =>
    usesAmpersand ? line.split('&') : line.split(/\s+/),
  );
  return finalizeParsedRows(rows, true);
}

function tryParseMatlabInput(text: string): string[][] | null {
  if (text.startsWith('[') && text.endsWith(']')) {
    const inner = text.slice(1, -1).trim().replace(/;+$/, '');
    if (inner.length === 0) return null;

    const rawLines = inner
      .split(/[;\n]+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (rawLines.length === 0) return null;

    const rows = rawLines.map((line) =>
      line
        .split(/[\s,]+/)
        .map((cell) => cell.trim())
        .filter((cell) => cell.length > 0),
    );
    return finalizeParsedRows(rows, false);
  }

  // Sin corchetes: distinguir "1 2; 3 4" (MATLAB) de "1,5; 2,5" (CSV con punto y coma).
  if (!text.includes('\n') && text.includes(';')) {
    const segments = text
      .split(';')
      .map((seg) => seg.trim())
      .filter((seg) => seg.length > 0);
    if (segments.length >= 2) {
      const splitRows = segments.map((seg) =>
        seg.split(/\s+/).filter((token) => token.length > 0),
      );
      const hasMultiColSegment = splitRows.some((row) => row.length >= 2);
      if (hasMultiColSegment) {
        return finalizeParsedRows(splitRows, false);
      }
    }
  }

  return null;
}

function parseHtmlTable(html: string): string[][] | null {
  if (typeof DOMParser === 'undefined' || !/<table\b/i.test(html)) {
    return null;
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;

  const rawRows: string[][] = [];
  const tableRows = Array.from(table.rows);
  for (let r = 0; r < tableRows.length; r++) {
    const cells = Array.from(tableRows[r].cells).map((cell) => cell.textContent ?? '');
    rawRows.push(cells);
  }
  return finalizeParsedRows(rawRows, true);
}

function parsePlainTextMatrix(rawText: string): ParsedMatrixInput | null {
  const normalized = normalizeRawText(rawText).trim();
  if (normalized.length === 0) return null;

  const jsonRows = tryParseJsonInput(normalized);
  if (jsonRows) {
    return { cells: jsonRows, rows: jsonRows.length, cols: jsonRows[0].length, format: 'json' };
  }

  const latexRows = tryParseLatexInput(normalized);
  if (latexRows) {
    return { cells: latexRows, rows: latexRows.length, cols: latexRows[0].length, format: 'latex' };
  }

  const matlabRows = tryParseMatlabInput(normalized);
  if (matlabRows) {
    return {
      cells: matlabRows,
      rows: matlabRows.length,
      cols: matlabRows[0].length,
      format: 'matlab',
    };
  }

  const lines = normalized.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) return null;

  if (lines.some((line) => line.includes('\t'))) {
    const tsvRows = finalizeParsedRows(
      lines.map((line) => line.split('\t')),
      true,
    );
    if (tsvRows) {
      return { cells: tsvRows, rows: tsvRows.length, cols: tsvRows[0].length, format: 'tsv' };
    }
  }

  if (lines.some((line) => line.includes(';'))) {
    const semiRows = finalizeParsedRows(
      lines.map((line) => splitDelimitedLine(line, ';')),
      true,
    );
    if (semiRows) {
      return { cells: semiRows, rows: semiRows.length, cols: semiRows[0].length, format: 'csv' };
    }
  }

  if (lines.some((line) => line.includes(','))) {
    const spaceTokens = lines.map((line) => line.trim().split(/\s+/));
    const hasSpaceColumns = spaceTokens.some((row) => row.length > 1);
    const commasOnlyDecimal = spaceTokens.every((row) =>
      row.every(
        (token) => !token.includes(',') || /^[+-]?\d+,\d+(?:[eE][+-]?\d+)?$/.test(token),
      ),
    );

    if (hasSpaceColumns && commasOnlyDecimal) {
      const spaceDecimalRows = finalizeParsedRows(spaceTokens, true);
      if (spaceDecimalRows) {
        return {
          cells: spaceDecimalRows,
          rows: spaceDecimalRows.length,
          cols: spaceDecimalRows[0].length,
          format: 'whitespace',
        };
      }
    }

    const csvRows = finalizeParsedRows(
      lines.map((line) => splitDelimitedLine(line, ',')),
      false,
    );
    if (csvRows) {
      return { cells: csvRows, rows: csvRows.length, cols: csvRows[0].length, format: 'csv' };
    }
  }

  const spaceRows = lines.map((line) => line.trim().split(/\s+/));
  // Evitar partir frases sin números en varias columnas cuando se pega texto suelto en una celda.
  if (
    spaceRows.length === 1 &&
    spaceRows[0].length > 1 &&
    !spaceRows[0].some((token) => isNumericToken(token))
  ) {
    return { cells: [[normalized]], rows: 1, cols: 1, format: 'single' };
  }

  const finalSpaceRows = finalizeParsedRows(spaceRows, false);
  if (!finalSpaceRows) return null;

  const isSingle = finalSpaceRows.length === 1 && finalSpaceRows[0].length === 1;
  return {
    cells: finalSpaceRows,
    rows: finalSpaceRows.length,
    cols: finalSpaceRows[0].length,
    format: isSingle ? 'single' : 'whitespace',
  };
}

/**
 * Detecta y parsea datos matriciales desde texto plano o HTML de portapapeles:
 * Excel/Sheets/LibreOffice (TSV o tabla HTML), CSV (coma o punto y coma),
 * espacios, JSON, MATLAB/Octave y filas LaTeX.
 */
export function parseMatrixInput(text: string, html?: string): ParsedMatrixInput | null {
  const plain = parsePlainTextMatrix(text);
  if (
    plain &&
    (plain.format === 'tsv' ||
      plain.format === 'json' ||
      plain.format === 'matlab' ||
      plain.format === 'latex')
  ) {
    return plain;
  }

  if (html) {
    const htmlRows = parseHtmlTable(html);
    if (htmlRows) {
      return {
        cells: htmlRows,
        rows: htmlRows.length,
        cols: htmlRows[0].length,
        format: 'html',
      };
    }
  }

  return plain;
}

/**
 * Aplica un bloque pegado sobre la grilla actual: crece automáticamente hasta
 * maxDim, recorta lo que supere el límite y reporta las celdas inválidas pegadas.
 */
export function applyMatrixPaste(
  grid: string[][],
  block: string[][],
  anchor: CellCoord,
  selection: CellRange | null,
  replaceAll: boolean,
  maxDim = MAX_MATRIX_DIM,
): PasteApplyResult {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;
  const sourceRows = block.length;
  const sourceCols = block[0]?.length ?? 1;
  const isSingleValue = sourceRows === 1 && sourceCols === 1;

  const shouldAdoptShape =
    replaceAll ||
    (!isSingleValue && (isGridEmpty(grid) || isFullGridSelected(selection, rows, cols)));

  let startRow: number;
  let startCol: number;
  let nextGrid: string[][];
  let pastedRows: number;
  let pastedCols: number;

  if (shouldAdoptShape) {
    startRow = 0;
    startCol = 0;
    pastedRows = Math.min(sourceRows, maxDim);
    pastedCols = Math.min(sourceCols, maxDim);
    nextGrid = Array.from({ length: pastedRows }, (_, r) =>
      Array.from({ length: pastedCols }, (_, c) => block[r]?.[c] ?? '0'),
    );
  } else if (isSingleValue) {
    startRow = Math.max(0, Math.min(rows - 1, anchor.row));
    startCol = Math.max(0, Math.min(cols - 1, anchor.col));
    pastedRows = 1;
    pastedCols = 1;
    nextGrid = grid.map((row, r) =>
      r === startRow ? row.map((cell, c) => (c === startCol ? block[0][0] : cell)) : [...row],
    );
  } else {
    startRow = Math.max(0, Math.min(maxDim - 1, selection ? selection.startRow : anchor.row));
    startCol = Math.max(0, Math.min(maxDim - 1, selection ? selection.startCol : anchor.col));
    pastedRows = Math.min(sourceRows, maxDim - startRow);
    pastedCols = Math.min(sourceCols, maxDim - startCol);
    const targetRows = Math.max(rows, Math.min(maxDim, startRow + pastedRows));
    const targetCols = Math.max(cols, Math.min(maxDim, startCol + pastedCols));
    nextGrid = resizeGrid(grid, targetRows, targetCols);

    for (let r = 0; r < pastedRows; r++) {
      for (let c = 0; c < pastedCols; c++) {
        nextGrid[startRow + r][startCol + c] = block[r][c];
      }
    }
  }

  const invalidKeys = new Set<string>();
  for (let r = startRow; r < startRow + pastedRows; r++) {
    for (let c = startCol; c < startCol + pastedCols; c++) {
      if (!isNumericToken(nextGrid[r][c])) {
        invalidKeys.add(`${r}-${c}`);
      }
    }
  }

  return {
    grid: nextGrid,
    pastedRange: {
      startRow,
      endRow: startRow + pastedRows - 1,
      startCol,
      endCol: startCol + pastedCols - 1,
    },
    pastedRows,
    pastedCols,
    sourceRows,
    sourceCols,
    truncatedRows: pastedRows < sourceRows,
    truncatedCols: pastedCols < sourceCols,
    invalidKeys,
  };
}

/** Serializa un rango rectangular como texto separado por tabulaciones (compatible con Excel). */
export function serializeRangeToTsv(grid: string[][], range: CellRange): string {
  const lines: string[] = [];
  for (let r = range.startRow; r <= range.endRow; r++) {
    const row = grid[r];
    if (!row) continue;
    const values: string[] = [];
    for (let c = range.startCol; c <= range.endCol; c++) {
      values.push(row[c] ?? '0');
    }
    lines.push(values.join('\t'));
  }
  return lines.join('\n');
}

/** Reinicia a "0" todas las celdas dentro del rango indicado. */
export function clearRangeToZero(grid: string[][], range: CellRange): string[][] {
  return grid.map((row, r) =>
    row.map((cell, c) => (isCellInRange(r, c, range) ? '0' : cell)),
  );
}

/** Valida si un bloque puede intercambiarse con otro bloque del mismo tamaño sin solaparse ni salirse. */
export function validateBlockSwap(
  rows: number,
  cols: number,
  source: CellRange,
  targetTopLeft: CellCoord,
): BlockSwapValidation {
  if (targetTopLeft.row === source.startRow && targetTopLeft.col === source.startCol) {
    return 'same';
  }
  const height = source.endRow - source.startRow + 1;
  const width = source.endCol - source.startCol + 1;
  const targetEndRow = targetTopLeft.row + height - 1;
  const targetEndCol = targetTopLeft.col + width - 1;

  if (
    targetTopLeft.row < 0 ||
    targetTopLeft.col < 0 ||
    targetEndRow >= rows ||
    targetEndCol >= cols
  ) {
    return 'out-of-bounds';
  }

  const overlaps =
    targetTopLeft.row <= source.endRow &&
    targetEndRow >= source.startRow &&
    targetTopLeft.col <= source.endCol &&
    targetEndCol >= source.startCol;

  return overlaps ? 'overlap' : 'valid';
}

/** Intercambia el contenido de dos bloques rectangulares disjuntos del mismo tamaño. */
export function swapBlocks<T>(
  grid: T[][],
  source: CellRange,
  targetTopLeft: CellCoord,
): T[][] {
  const height = source.endRow - source.startRow + 1;
  const width = source.endCol - source.startCol + 1;
  const next = grid.map((row) => [...row]);

  for (let dr = 0; dr < height; dr++) {
    for (let dc = 0; dc < width; dc++) {
      const sr = source.startRow + dr;
      const sc = source.startCol + dc;
      const tr = targetTopLeft.row + dr;
      const tc = targetTopLeft.col + dc;
      const temp = next[sr][sc];
      next[sr][sc] = next[tr][tc];
      next[tr][tc] = temp;
    }
  }
  return next;
}

/** Intercambia el contenido de dos celdas puntuales. */
export function swapCells<T>(grid: T[][], a: CellCoord, b: CellCoord): T[][] {
  if (a.row === b.row && a.col === b.col) return grid;
  const next = grid.map((row) => [...row]);
  const temp = next[a.row][a.col];
  next[a.row][a.col] = next[b.row][b.col];
  next[b.row][b.col] = temp;
  return next;
}

/** Intercambia dos filas completas de una matriz. */
export function swapRows<T>(grid: T[][], rowA: number, rowB: number): T[][] {
  if (rowA === rowB || rowA < 0 || rowB < 0 || rowA >= grid.length || rowB >= grid.length) {
    return grid;
  }
  const next = grid.map((row) => [...row]);
  const temp = next[rowA];
  next[rowA] = next[rowB];
  next[rowB] = temp;
  return next;
}

/** Intercambia dos columnas completas de una matriz. */
export function swapCols<T>(grid: T[][], colA: number, colB: number): T[][] {
  const cols = grid[0]?.length ?? 0;
  if (colA === colB || colA < 0 || colB < 0 || colA >= cols || colB >= cols) {
    return grid;
  }
  return grid.map((row) => {
    const nextRow = [...row];
    const temp = nextRow[colA];
    nextRow[colA] = nextRow[colB];
    nextRow[colB] = temp;
    return nextRow;
  });
}

/** Crea una copia independiente por filas para guardar instantáneas inmutables. */
export function cloneGrid<T>(grid: T[][]): T[][] {
  return grid.map((row) => [...row]);
}

/** Indica si dos grillas tienen las mismas dimensiones y exactamente los mismos valores. */
export function gridsEqual(a: string[][], b: string[][]): boolean {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return false;
    for (let c = 0; c < a[r].length; c++) {
      if (a[r][c] !== b[r][c]) return false;
    }
  }
  return true;
}

/** Indica si el rango cubre una o más filas completas de extremo a extremo. */
export function isFullRowSelection(range: CellRange | null, cols: number): boolean {
  if (!range || cols <= 0) return false;
  return range.startCol === 0 && range.endCol === cols - 1;
}

/** Indica si el rango cubre una o más columnas completas de extremo a extremo. */
export function isFullColSelection(range: CellRange | null, rows: number): boolean {
  if (!range || rows <= 0) return false;
  return range.startRow === 0 && range.endRow === rows - 1;
}

/**
 * Comprueba si el resultado parseado contiene suficientes valores numéricos para
 * considerarlo una matriz y no texto suelto arrastrado por accidente.
 */
export function isRecognizableMatrixData(parsed: ParsedMatrixInput): boolean {
  let totalNonEmpty = 0;
  let numericCount = 0;

  for (let r = 0; r < parsed.cells.length; r++) {
    const row = parsed.cells[r];
    for (let c = 0; c < row.length; c++) {
      const trimmed = row[c].trim();
      if (trimmed.length === 0) continue;
      totalNonEmpty += 1;
      if (isNumericToken(trimmed)) {
        numericCount += 1;
      }
    }
  }

  if (totalNonEmpty === 0 || numericCount === 0) return false;
  if (parsed.rows === 1 && parsed.cols === 1) {
    return numericCount === 1;
  }
  // En una sola fila separada por espacios, evitar aceptar frases como "Paso 1".
  if (parsed.format === 'whitespace' && parsed.rows === 1) {
    return numericCount === totalNonEmpty;
  }
  return numericCount * 2 >= totalNonEmpty;
}

/** Elimina las filas indicadas conservando al menos MIN_MATRIX_DIM filas. */
export function deleteRows<T>(grid: T[][], rowIndices: Iterable<number>): T[][] {
  const toRemove = new Set(rowIndices);
  if (toRemove.size === 0) return grid;
  const next = grid.filter((_, r) => !toRemove.has(r)).map((row) => [...row]);
  if (next.length < MIN_MATRIX_DIM || next.length === grid.length) {
    return grid;
  }
  return next;
}

/** Elimina las columnas indicadas conservando al menos MIN_MATRIX_DIM columnas. */
export function deleteCols<T>(grid: T[][], colIndices: Iterable<number>): T[][] {
  const cols = grid[0]?.length ?? 0;
  const toRemove = new Set(colIndices);
  if (toRemove.size === 0 || cols === 0) return grid;
  let remaining = 0;
  for (let c = 0; c < cols; c++) {
    if (!toRemove.has(c)) remaining += 1;
  }
  if (remaining < MIN_MATRIX_DIM || remaining === cols) {
    return grid;
  }
  return grid.map((row) => row.filter((_, c) => !toRemove.has(c)));
}

/** Inserta una fila nueva en la posición indicada respetando el límite MAX_MATRIX_DIM. */
export function insertRowAt<T>(
  grid: T[][],
  index: number,
  createCell: (colIdx: number) => T,
): T[][] {
  if (grid.length >= MAX_MATRIX_DIM) return grid;
  const cols = grid[0]?.length ?? 1;
  const safeIndex = Math.max(0, Math.min(grid.length, index));
  const newRow = Array.from({ length: cols }, (_, c) => createCell(c));
  const next = grid.map((row) => [...row]);
  next.splice(safeIndex, 0, newRow);
  return next;
}

/** Inserta una columna nueva en la posición indicada respetando el límite MAX_MATRIX_DIM. */
export function insertColAt<T>(
  grid: T[][],
  index: number,
  createCell: (rowIdx: number) => T,
): T[][] {
  const cols = grid[0]?.length ?? 0;
  if (cols >= MAX_MATRIX_DIM) return grid;
  const safeIndex = Math.max(0, Math.min(cols, index));
  return grid.map((row, r) => {
    const nextRow = [...row];
    nextRow.splice(safeIndex, 0, createCell(r));
    return nextRow;
  });
}

/** Convierte segundos restantes en un contador mm:ss. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
