import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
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
import { ClipboardIcon, CopyIcon, MinusIcon, PlusIcon, ResetIcon } from './Icons';

interface MatrixEditorProps {
  grid: string[][];
  onChange: (nextGrid: string[][]) => void;
  idPrefix: string;
  title?: string;
  showPresets?: boolean;
  compact?: boolean;
  invalidKeys?: ReadonlySet<string>;
  headerLeading?: ReactNode;
  extraActions?: ReactNode;
}

const DIMENSION_OPTIONS = Array.from(
  { length: MAX_MATRIX_DIM - MIN_MATRIX_DIM + 1 },
  (_, index) => MIN_MATRIX_DIM + index,
);

function matchesPreset(grid: string[][], presetValues: number[][]): boolean {
  if (grid.length !== presetValues.length) return false;
  for (let r = 0; r < presetValues.length; r++) {
    if (grid[r]?.length !== presetValues[r].length) return false;
    for (let c = 0; c < presetValues[r].length; c++) {
      const parsed = Number(grid[r][c].trim());
      if (!Number.isFinite(parsed) || parsed !== presetValues[r][c]) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Editor interactivo de matrices (1 a 10 por lado) con navegación por teclado,
 * pegado o copiado en JSON y ejemplos precargados en tema claro corporativo.
 */
export function MatrixEditor({
  grid,
  onChange,
  idPrefix,
  title = 'Matriz de entrada A',
  showPresets = false,
  compact = false,
  invalidKeys,
  headerLeading,
  extraActions,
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
        `Matriz pegada (${parsed.values.length}×${parsed.values[0].length}).`,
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
      `Matriz cargada (${parsed.values.length}×${parsed.values[0].length}).`,
    );
  }

  async function handleCopyJson() {
    const parsed = parseGrid(grid);
    if (!parsed.ok) {
      setStatusMessage('Corrige las celdas marcadas antes de copiar.');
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
    <div className="flex flex-col gap-4">
      {/* Cabecera: título o nombre, dimensiones y utilidades compactas */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {headerLeading ?? (
            !compact && (
              <h2 className="font-headline text-headline-md text-on-surface">{title}</h2>
            )
          )}
          <span className="font-mono-tabular rounded-full bg-secondary-container px-2.5 py-0.5 text-mono-sm text-on-secondary-container">
            {rows}×{cols}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPasteOpen((open) => !open);
              setPasteError(null);
            }}
            aria-expanded={pasteOpen}
            title="Pegar JSON"
            aria-label={`Pegar JSON en ${title}`}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors duration-150 cursor-pointer ${
              pasteOpen
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary'
            }`}
          >
            <ClipboardIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleCopyJson}
            title="Copiar JSON"
            aria-label={`Copiar JSON de ${title}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-primary hover:text-primary cursor-pointer"
          >
            <CopyIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleClearZeros}
            title="Reiniciar a ceros"
            aria-label={`Reiniciar ${title} a ceros`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-error hover:text-error cursor-pointer"
          >
            <ResetIcon className="h-4 w-4" />
          </button>

          {extraActions}
        </div>
      </div>

      {/* Controles de filas y columnas */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-input border border-outline-variant bg-surface-container-low px-2 py-1">
          <label
            htmlFor={`${idPrefix}-rows`}
            className="pr-1 font-label text-label-sm text-on-surface-variant"
          >
            Filas
          </label>
          <button
            type="button"
            onClick={() => handleDimensionChange(rows - 1, cols)}
            disabled={rows <= MIN_MATRIX_DIM}
            aria-label={`Disminuir filas de ${title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-on-surface transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <MinusIcon className="h-3.5 w-3.5" />
          </button>
          <select
            id={`${idPrefix}-rows`}
            value={rows}
            onChange={(event) => handleDimensionChange(Number(event.target.value), cols)}
            className="font-mono-tabular rounded-sm bg-transparent px-1 py-0.5 text-center text-mono-md text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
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
            aria-label={`Aumentar filas de ${title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-on-surface transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <PlusIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="inline-flex items-center gap-1 rounded-input border border-outline-variant bg-surface-container-low px-2 py-1">
          <label
            htmlFor={`${idPrefix}-cols`}
            className="pr-1 font-label text-label-sm text-on-surface-variant"
          >
            Cols
          </label>
          <button
            type="button"
            onClick={() => handleDimensionChange(rows, cols - 1)}
            disabled={cols <= MIN_MATRIX_DIM}
            aria-label={`Disminuir columnas de ${title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-on-surface transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <MinusIcon className="h-3.5 w-3.5" />
          </button>
          <select
            id={`${idPrefix}-cols`}
            value={cols}
            onChange={(event) => handleDimensionChange(rows, Number(event.target.value))}
            className="font-mono-tabular rounded-sm bg-transparent px-1 py-0.5 text-center text-mono-md text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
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
            aria-label={`Aumentar columnas de ${title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-on-surface transition-colors hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
          >
            <PlusIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Ejemplos rápidos */}
      {showPresets && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ejemplos rápidos">
          {PRESET_MATRICES.map((preset) => {
            const active = matchesPreset(grid, preset.values);
            const displayLabel = preset.id === 'diagonal' ? 'Diagonal' : preset.label;
            const displayShape = preset.shape.replace('x', '×');
            return (
              <motion.button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onChange(matrixToGrid(preset.values));
                  setPasteError(null);
                  setStatusMessage(`Ejemplo ${displayLabel} ${displayShape} cargado.`);
                }}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'border-secondary bg-secondary-container text-on-secondary-container'
                    : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-on-surface'
                }`}
              >
                <span>{displayLabel}</span>
                <span className="font-mono-tabular opacity-85">{displayShape}</span>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Panel desplegable para pegar JSON */}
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
            <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5">
              <label
                htmlFor={`${idPrefix}-paste-textarea`}
                className="block font-label text-label-md text-on-surface"
              >
                Pega una matriz en formato JSON
              </label>
              <textarea
                id={`${idPrefix}-paste-textarea`}
                rows={3}
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                placeholder="[[12, -51, 4], [6, 167, -68], [-4, 24, -41]]"
                className="font-mono-tabular mt-2 w-full rounded-input border border-outline-variant bg-surface-container-lowest p-2.5 text-mono-sm text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              {pasteError && (
                <p role="alert" className="mt-1.5 font-body text-body-sm text-error">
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
                  className="rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 font-label text-label-md text-on-surface-variant transition-colors hover:border-outline hover:text-on-surface cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleApplyPasteJson}
                  className="rounded-full bg-primary px-3.5 py-1.5 font-label text-label-md text-on-primary transition-colors hover:bg-primary-container cursor-pointer"
                >
                  Aplicar JSON
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grilla de celdas con corchetes matriciales */}
      <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3 sm:p-4">
        <motion.div
          layout={reducedMotion ? false : true}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          className="matrix-brackets min-w-full"
        >
          <div
            role="grid"
            aria-label={`Celdas de ${title}`}
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(${compact ? '3.75rem' : '4rem'}, 1fr))`,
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
                    initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={reducedMotion ? { duration: 0 } : { duration: 0.14 }}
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
                      className={`font-mono-tabular w-full rounded-input border px-2.5 py-2 text-right text-mono-md transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        isInvalid
                          ? 'border-error bg-error-container/50 text-on-error-container ring-1 ring-error/30'
                          : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:border-outline focus:border-primary focus:ring-2 focus:ring-primary/20'
                      }`}
                    />
                  </motion.div>
                );
              }),
            )}
          </div>
        </motion.div>
      </div>

      {/* Línea breve de ayuda y estado de portapapeles */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
        <span>Usa flechas, Enter o Tab entre celdas; puedes pegar JSON directo.</span>
        {statusMessage && (
          <span role="status" aria-live="polite" className="font-medium text-secondary">
            {statusMessage}
          </span>
        )}
      </div>
    </div>
  );
}
