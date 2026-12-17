import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  createZeroGrid,
  MAX_MATRIX_DIM,
  matrixToGrid,
  MIN_MATRIX_DIM,
  parseGrid,
  parseMatrixJson,
  PRESET_MATRICES,
  resizeGrid,
} from '../utils/matrix';
import { ClipboardIcon } from './Icons';

interface MatrixEditorProps {
  grid: string[][];
  onChange: (nextGrid: string[][]) => void;
  idPrefix: string;
  title?: string;
  showPresets?: boolean;
  compact?: boolean;
  invalidKeys?: ReadonlySet<string>;
}

const DIMENSION_OPTIONS = Array.from(
  { length: MAX_MATRIX_DIM - MIN_MATRIX_DIM + 1 },
  (_, index) => MIN_MATRIX_DIM + index,
);

/**
 * Editor interactivo de matrices (1 a 10 por lado) con navegación por teclado,
 * pegado de JSON (en panel o directo sobre una celda) y ejemplos precargados.
 */
export function MatrixEditor({
  grid,
  onChange,
  idPrefix,
  title = 'Matriz de entrada A',
  showPresets = false,
  compact = false,
  invalidKeys,
}: MatrixEditorProps) {
  const reducedMotion = useReducedMotion();
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;

  function focusCell(targetRow: number, targetCol: number) {
    const input = inputRefs.current.get(`${targetRow}-${targetCol}`);
    if (input) {
      input.focus();
      input.select();
    }
  }

  function handleDimensionChange(nextRows: number, nextCols: number) {
    onChange(resizeGrid(grid, nextRows, nextCols));
    setStatusMessage(null);
  }

  function handleCellChange(rowIdx: number, colIdx: number, value: string) {
    const next = grid.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : row,
    );
    onChange(next);
  }

  function handleCellKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) {
    const input = event.currentTarget;
    const valueLen = input.value.length;
    const selStart = input.selectionStart;
    const selEnd = input.selectionEnd;
    const allSelected = selStart === 0 && selEnd === valueLen;

    if (event.key === 'ArrowUp' && rowIdx > 0) {
      event.preventDefault();
      focusCell(rowIdx - 1, colIdx);
      return;
    }

    if (event.key === 'ArrowDown' && rowIdx < rows - 1) {
      event.preventDefault();
      focusCell(rowIdx + 1, colIdx);
      return;
    }

    if (event.key === 'ArrowLeft' && (allSelected || (selStart === 0 && selEnd === 0))) {
      if (colIdx > 0) {
        event.preventDefault();
        focusCell(rowIdx, colIdx - 1);
      } else if (rowIdx > 0) {
        event.preventDefault();
        focusCell(rowIdx - 1, cols - 1);
      }
      return;
    }

    if (
      event.key === 'ArrowRight' &&
      (allSelected || (selStart === valueLen && selEnd === valueLen))
    ) {
      if (colIdx < cols - 1) {
        event.preventDefault();
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < rows - 1) {
        event.preventDefault();
        focusCell(rowIdx + 1, 0);
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (colIdx < cols - 1) {
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < rows - 1) {
        focusCell(rowIdx + 1, 0);
      }
    }
  }

  function handleCellPaste(event: ClipboardEvent<HTMLInputElement>) {
    const raw = event.clipboardData.getData('text').trim();
    if (!raw.startsWith('[') && !raw.startsWith('{')) {
      return;
    }
    const parsed = parseMatrixJson(raw);
    if (parsed.ok) {
      event.preventDefault();
      onChange(matrixToGrid(parsed.values));
      setPasteError(null);
      setStatusMessage(
        `Matriz JSON pegada (${parsed.values.length}x${parsed.values[0].length}).`,
      );
    }
  }

  function handleApplyPasteJson() {
    const parsed = parseMatrixJson(pasteText);
    if (!parsed.ok) {
      setPasteError(parsed.error);
      return;
    }
    onChange(matrixToGrid(parsed.values));
    setPasteError(null);
    setPasteOpen(false);
    setPasteText('');
    setStatusMessage(
      `Matriz cargada desde JSON (${parsed.values.length}x${parsed.values[0].length}).`,
    );
  }

  async function handleCopyJson() {
    const parsed = parseGrid(grid);
    if (!parsed.ok) {
      setStatusMessage('Corrige las celdas inválidas antes de copiar JSON.');
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(parsed.values));
      setStatusMessage('JSON copiado al portapapeles.');
    } catch {
      setStatusMessage('No se pudo acceder al portapapeles.');
    }
  }

  function handleClearZeros() {
    onChange(createZeroGrid(rows, cols));
    setStatusMessage('Celdas reiniciadas a cero.');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {!compact && <h2 className="text-base font-semibold text-slate-100">{title}</h2>}
          <span className="font-mono-tabular rounded-md border border-slate-700/80 bg-slate-900/90 px-2 py-0.5 text-xs text-cyan-300">
            {rows}x{cols}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Selector de filas */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#080d16] p-1">
            <label
              htmlFor={`${idPrefix}-rows`}
              className="px-1.5 text-xs font-medium text-slate-400"
            >
              Filas
            </label>
            <button
              type="button"
              onClick={() => handleDimensionChange(rows - 1, cols)}
              disabled={rows <= MIN_MATRIX_DIM}
              aria-label="Reducir filas"
              className="flex h-6 w-6 items-center justify-center rounded-md text-sm text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
            >
              -
            </button>
            <select
              id={`${idPrefix}-rows`}
              value={rows}
              onChange={(event) => handleDimensionChange(Number(event.target.value), cols)}
              className="font-mono-tabular rounded-md bg-slate-900 px-1.5 py-0.5 text-xs font-medium text-slate-100"
            >
              {DIMENSION_OPTIONS.map((dim) => (
                <option key={dim} value={dim}>
                  {dim}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleDimensionChange(rows + 1, cols)}
              disabled={rows >= MAX_MATRIX_DIM}
              aria-label="Aumentar filas"
              className="flex h-6 w-6 items-center justify-center rounded-md text-sm text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
            >
              +
            </button>
          </div>

          {/* Selector de columnas */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#080d16] p-1">
            <label
              htmlFor={`${idPrefix}-cols`}
              className="px-1.5 text-xs font-medium text-slate-400"
            >
              Cols
            </label>
            <button
              type="button"
              onClick={() => handleDimensionChange(rows, cols - 1)}
              disabled={cols <= MIN_MATRIX_DIM}
              aria-label="Reducir columnas"
              className="flex h-6 w-6 items-center justify-center rounded-md text-sm text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
            >
              -
            </button>
            <select
              id={`${idPrefix}-cols`}
              value={cols}
              onChange={(event) => handleDimensionChange(rows, Number(event.target.value))}
              className="font-mono-tabular rounded-md bg-slate-900 px-1.5 py-0.5 text-xs font-medium text-slate-100"
            >
              {DIMENSION_OPTIONS.map((dim) => (
                <option key={dim} value={dim}>
                  {dim}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleDimensionChange(rows, cols + 1)}
              disabled={cols >= MAX_MATRIX_DIM}
              aria-label="Aumentar columnas"
              className="flex h-6 w-6 items-center justify-center rounded-md text-sm text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setPasteOpen((open) => !open);
              setPasteError(null);
            }}
            aria-expanded={pasteOpen}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/90 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-200"
          >
            <ClipboardIcon className="h-3.5 w-3.5" />
            Pegar JSON
          </button>

          <button
            type="button"
            onClick={handleCopyJson}
            className="rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
          >
            Copiar JSON
          </button>

          <button
            type="button"
            onClick={handleClearZeros}
            className="rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
          >
            Ceros
          </button>
        </div>
      </div>

      {showPresets && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Ejemplos:
          </span>
          {PRESET_MATRICES.map((preset) => (
            <motion.button
              key={preset.id}
              type="button"
              onClick={() => {
                onChange(matrixToGrid(preset.values));
                setPasteError(null);
                setStatusMessage(`Ejemplo "${preset.label}" (${preset.shape}) cargado.`);
              }}
              title={preset.description}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0b1220] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:bg-cyan-950/30 hover:text-cyan-100"
            >
              <span>{preset.label}</span>
              <span className="font-mono-tabular rounded bg-slate-800/90 px-1.5 py-0.5 text-[11px] text-slate-400">
                {preset.shape}
              </span>
            </motion.button>
          ))}
        </div>
      )}

      <AnimatePresence>
        {pasteOpen && (
          <motion.div
            key={`${idPrefix}-paste-panel`}
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="rounded-xl border border-slate-700/80 bg-[#080d16] p-3.5">
              <label
                htmlFor={`${idPrefix}-paste-textarea`}
                className="block text-xs font-medium text-slate-300"
              >
                Pega un array de arrays en JSON (o un objeto con la clave matrix)
              </label>
              <textarea
                id={`${idPrefix}-paste-textarea`}
                rows={3}
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                placeholder="[[12, -51, 4], [6, 167, -68], [-4, 24, -41]]"
                className="font-mono-tabular mt-2 w-full rounded-lg border border-slate-700/80 bg-[#050911] p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400"
              />
              {pasteError && (
                <p role="alert" className="mt-1.5 text-xs text-rose-300">
                  {pasteError}
                </p>
              )}
              <div className="mt-2.5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasteOpen(false);
                    setPasteError(null);
                  }}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleApplyPasteJson}
                  className="rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  Aplicar JSON
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grilla de celdas con corchetes matemáticos y transición de layout */}
      <div className="overflow-x-auto pb-1">
        <motion.div
          layout={reducedMotion ? false : true}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
          className="matrix-brackets bg-[#080d16]/70"
        >
          <div
            role="grid"
            aria-label={title}
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(${compact ? '4.1rem' : '4.5rem'}, 1fr))`,
            }}
          >
            {grid.map((row, rowIdx) =>
              row.map((cellValue, colIdx) => {
                const cellKey = `${rowIdx}-${colIdx}`;
                const isInvalid = invalidKeys?.has(cellKey) ?? false;
                return (
                  <motion.div
                    key={cellKey}
                    layout={reducedMotion ? false : 'position'}
                    initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={reducedMotion ? { duration: 0 } : { duration: 0.16 }}
                  >
                    <input
                      ref={(el) => {
                        if (el) {
                          inputRefs.current.set(cellKey, el);
                        } else {
                          inputRefs.current.delete(cellKey);
                        }
                      }}
                      type="text"
                      inputMode="decimal"
                      value={cellValue}
                      aria-label={`${title}, fila ${rowIdx + 1}, columna ${colIdx + 1}`}
                      aria-invalid={isInvalid}
                      onChange={(event) => handleCellChange(rowIdx, colIdx, event.target.value)}
                      onKeyDown={(event) => handleCellKeyDown(event, rowIdx, colIdx)}
                      onPaste={handleCellPaste}
                      onFocus={(event) => event.currentTarget.select()}
                      className={`font-mono-tabular w-full rounded-lg border px-2 py-1.5 text-right text-sm transition-colors ${
                        isInvalid
                          ? 'border-rose-500 bg-rose-950/40 text-rose-100'
                          : 'border-slate-700/80 bg-[#0c1423] text-slate-100 hover:border-slate-600 focus:border-cyan-400 focus:bg-[#101c30]'
                      }`}
                    />
                  </motion.div>
                );
              }),
            )}
          </div>
        </motion.div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>Usa flechas, Enter o Tab para moverte entre celdas; puedes pegar JSON directo.</span>
        {statusMessage && (
          <span role="status" aria-live="polite" className="text-cyan-300">
            {statusMessage}
          </span>
        )}
      </div>
    </div>
  );
}
