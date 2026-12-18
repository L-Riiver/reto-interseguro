import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  applyMatrixPaste,
  clearRangeToZero,
  createZeroGrid,
  isCellInRange,
  MAX_MATRIX_DIM,
  matrixToGrid,
  MIN_MATRIX_DIM,
  normalizeRange,
  parseGrid,
  parseMatrixInput,
  PRESET_MATRICES,
  resizeGrid,
  serializeRangeToTsv,
  swapBlocks,
  swapCells,
  swapCols,
  swapRows,
  validateBlockSwap,
  type CellCoord,
  type CellRange,
  type PasteApplyResult,
} from '../utils/matrix';
import {
  ClipboardIcon,
  CopyIcon,
  GripDotsIcon,
  MinusIcon,
  PlusIcon,
  ResetIcon,
} from './Icons';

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

type DragState =
  | {
      kind: 'cells';
      sourceRange: CellRange;
      grabOffset: CellCoord;
      pointerX: number;
      pointerY: number;
      hoverTargetTopLeft: CellCoord | null;
      targetValidity: 'none' | 'same' | 'valid' | 'invalid';
      ghostLabel: string;
    }
  | {
      kind: 'row';
      sourceIndex: number;
      pointerX: number;
      pointerY: number;
      hoverIndex: number | null;
    }
  | {
      kind: 'col';
      sourceIndex: number;
      pointerX: number;
      pointerY: number;
      hoverIndex: number | null;
    };

interface PendingHeaderDrag {
  kind: 'row' | 'col';
  index: number;
  startX: number;
  startY: number;
  shiftKey: boolean;
}

interface RangeSelectTracker {
  start: CellCoord;
  current: CellCoord;
  moved: boolean;
}

const DIMENSION_OPTIONS = Array.from(
  { length: MAX_MATRIX_DIM - MIN_MATRIX_DIM + 1 },
  (_, index) => MIN_MATRIX_DIM + index,
);

const HEADER_DRAG_THRESHOLD_PX = 5;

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
 * Mantiene identificadores estables por celda para animar los intercambios con
 * `layout` de motion sin depender de refs mutables durante el render.
 */
function reconcileCellIds(prev: string[][], rows: number, cols: number): string[][] {
  let maxId = 0;
  for (let r = 0; r < prev.length; r++) {
    for (let c = 0; c < prev[r].length; c++) {
      const numeric = Number(prev[r][c].slice(2));
      if (Number.isFinite(numeric) && numeric > maxId) {
        maxId = numeric;
      }
    }
  }

  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const existing = prev[r]?.[c];
      if (existing) return existing;
      maxId += 1;
      return `c-${maxId}`;
    }),
  );
}

function buildPasteStatusMessage(result: PasteApplyResult): string {
  if (result.truncatedRows && result.truncatedCols) {
    return `Se pegaron ${result.pastedRows}×${result.pastedCols} de ${result.sourceRows}×${result.sourceCols}: el máximo es ${MAX_MATRIX_DIM} por lado.`;
  }
  if (result.truncatedRows) {
    return `Se pegaron ${result.pastedRows} de ${result.sourceRows} filas: el máximo es ${MAX_MATRIX_DIM}.`;
  }
  if (result.truncatedCols) {
    return `Se pegaron ${result.pastedCols} de ${result.sourceCols} columnas: el máximo es ${MAX_MATRIX_DIM}.`;
  }
  if (result.pastedRows === 1 && result.pastedCols === 1) {
    return 'Se pegó 1 valor.';
  }
  return `Se pegaron ${result.pastedRows}×${result.pastedCols} valores.`;
}

function clampCoord(coord: CellCoord, rows: number, cols: number): CellCoord {
  return {
    row: Math.max(0, Math.min(rows - 1, coord.row)),
    col: Math.max(0, Math.min(cols - 1, coord.col)),
  };
}

/**
 * Editor interactivo de matrices (1 a 10 por lado) con selección de rangos,
 * pegado inteligente desde hojas de cálculo o texto, e intercambio de celdas,
 * filas y columnas por puntero o teclado.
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
  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowHeaderRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const colHeaderRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const suppressSelectOnFocusRef = useRef(false);
  const justPastedTextareaRef = useRef(false);
  const flashTimerRef = useRef<number | null>(null);
  const swapTimerRef = useRef<number | null>(null);

  const [cellIds, setCellIds] = useState<string[][]>(() => reconcileCellIds([], rows, cols));
  if (cellIds.length !== rows || (cellIds[0]?.length ?? 0) !== cols) {
    setCellIds(reconcileCellIds(cellIds, rows, cols));
  }

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [selectionAnchor, setSelectionAnchor] = useState<CellCoord | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<CellCoord | null>(null);
  const [isSelectingRange, setIsSelectingRange] = useState(false);
  const rangeSelectRef = useRef<RangeSelectTracker | null>(null);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const pendingHeaderDragRef = useRef<PendingHeaderDrag | null>(null);
  const [headerPointerActive, setHeaderPointerActive] = useState(false);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteHtml, setPasteHtml] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [localInvalidKeys, setLocalInvalidKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [localInvalidMessage, setLocalInvalidMessage] = useState<string | null>(null);
  const [pasteFlashRange, setPasteFlashRange] = useState<CellRange | null>(null);
  const [swapHighlightKeys, setSwapHighlightKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [swapTick, setSwapTick] = useState(0);

  const safeActiveCell = useMemo(
    () => clampCoord(activeCell, rows, cols),
    [activeCell, rows, cols],
  );

  const selectedRange = useMemo<CellRange | null>(() => {
    if (!selectionAnchor || !selectionEnd) return null;
    return normalizeRange(
      clampCoord(selectionAnchor, rows, cols),
      clampCoord(selectionEnd, rows, cols),
    );
  }, [selectionAnchor, selectionEnd, rows, cols]);

  const pastePreview = useMemo(() => {
    if (pasteText.trim().length === 0 && pasteHtml.trim().length === 0) return null;
    return parseMatrixInput(pasteText, pasteHtml || undefined);
  }, [pasteText, pasteHtml]);

  const latestRef = useRef({
    grid,
    cellIds,
    rows,
    cols,
    safeActiveCell,
    selectedRange,
    localInvalidKeys,
    onChange,
  });

  useEffect(() => {
    latestRef.current = {
      grid,
      cellIds,
      rows,
      cols,
      safeActiveCell,
      selectedRange,
      localInvalidKeys,
      onChange,
    };
  });

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
      }
      document.body.style.cursor = '';
    };
  }, []);

  function updateDragState(next: DragState | null) {
    dragStateRef.current = next;
    setDragState(next);
  }

  function focusCell(targetRow: number, targetCol: number, selectText = true) {
    const input = inputRefs.current.get(`${targetRow}-${targetCol}`);
    if (!input) return;
    const alreadyFocused = document.activeElement === input;
    if (!selectText && !alreadyFocused) {
      suppressSelectOnFocusRef.current = true;
    }
    input.focus();
    if (selectText) {
      input.select();
    }
  }

  function clearSelection() {
    setSelectionAnchor(null);
    setSelectionEnd(null);
  }

  function clearLocalValidation() {
    if (localInvalidKeys.size > 0) {
      setLocalInvalidKeys(new Set());
      setLocalInvalidMessage(null);
    }
  }

  function syncLocalValidation(nextGrid: string[][]) {
    if (latestRef.current.localInvalidKeys.size === 0) return;
    const checked = parseGrid(nextGrid);
    if (checked.ok) {
      setLocalInvalidKeys(new Set());
      setLocalInvalidMessage(null);
    } else {
      setLocalInvalidKeys(checked.invalidKeys);
      setLocalInvalidMessage(checked.message);
    }
  }

  function triggerPasteFlash(range: CellRange) {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    setPasteFlashRange(range);
    flashTimerRef.current = window.setTimeout(() => {
      setPasteFlashRange(null);
      flashTimerRef.current = null;
    }, 750);
  }

  function triggerSwapHighlight(keys: Iterable<string>) {
    if (swapTimerRef.current !== null) {
      window.clearTimeout(swapTimerRef.current);
    }
    setSwapHighlightKeys(new Set(keys));
    setSwapTick((tick) => tick + 1);
    swapTimerRef.current = window.setTimeout(() => {
      setSwapHighlightKeys(new Set());
      swapTimerRef.current = null;
    }, 360);
  }

  function commitPaste(block: string[][], anchor: CellCoord, replaceAll: boolean) {
    const { grid: currentGrid, selectedRange: currentSelection, onChange: notify } =
      latestRef.current;
    const result = applyMatrixPaste(
      currentGrid,
      block,
      anchor,
      replaceAll ? null : currentSelection,
      replaceAll,
      MAX_MATRIX_DIM,
    );

    const nextRows = result.grid.length;
    const nextCols = result.grid[0]?.length ?? 1;
    setCellIds((prev) => reconcileCellIds(prev, nextRows, nextCols));
    notify(result.grid);

    const isMultiCell =
      result.pastedRange.endRow > result.pastedRange.startRow ||
      result.pastedRange.endCol > result.pastedRange.startCol;

    setActiveCell({
      row: result.pastedRange.startRow,
      col: result.pastedRange.startCol,
    });
    if (isMultiCell) {
      setSelectionAnchor({
        row: result.pastedRange.startRow,
        col: result.pastedRange.startCol,
      });
      setSelectionEnd({
        row: result.pastedRange.endRow,
        col: result.pastedRange.endCol,
      });
    } else {
      clearSelection();
    }

    triggerPasteFlash(result.pastedRange);
    setStatusMessage(buildPasteStatusMessage(result));

    if (result.invalidKeys.size > 0) {
      const checked = parseGrid(result.grid);
      if (!checked.ok) {
        setLocalInvalidKeys(checked.invalidKeys);
        setLocalInvalidMessage(checked.message);
      }
    } else {
      syncLocalValidation(result.grid);
    }
  }

  function performBlockSwap(sourceRange: CellRange, targetTopLeft: CellCoord) {
    const { grid: currentGrid, cellIds: currentIds, onChange: notify } = latestRef.current;
    const nextGrid = swapBlocks(currentGrid, sourceRange, targetTopLeft);
    const nextIds = swapBlocks(currentIds, sourceRange, targetTopLeft);

    setCellIds(nextIds);
    notify(nextGrid);
    syncLocalValidation(nextGrid);

    const height = sourceRange.endRow - sourceRange.startRow + 1;
    const width = sourceRange.endCol - sourceRange.startCol + 1;
    const swappedKeys: string[] = [];
    for (let dr = 0; dr < height; dr++) {
      for (let dc = 0; dc < width; dc++) {
        swappedKeys.push(`${sourceRange.startRow + dr}-${sourceRange.startCol + dc}`);
        swappedKeys.push(`${targetTopLeft.row + dr}-${targetTopLeft.col + dc}`);
      }
    }
    triggerSwapHighlight(swappedKeys);

    const nextRange: CellRange = {
      startRow: targetTopLeft.row,
      endRow: targetTopLeft.row + height - 1,
      startCol: targetTopLeft.col,
      endCol: targetTopLeft.col + width - 1,
    };

    setActiveCell(targetTopLeft);
    if (height > 1 || width > 1) {
      setSelectionAnchor({ row: nextRange.startRow, col: nextRange.startCol });
      setSelectionEnd({ row: nextRange.endRow, col: nextRange.endCol });
      setStatusMessage(`Bloque ${height}×${width} intercambiado.`);
    } else {
      clearSelection();
      setStatusMessage(
        `Valor movido a fila ${targetTopLeft.row + 1}, columna ${targetTopLeft.col + 1}.`,
      );
      window.requestAnimationFrame(() => {
        focusCell(targetTopLeft.row, targetTopLeft.col, true);
      });
    }
  }

  function performRowSwap(rowA: number, rowB: number, focusHeader = false) {
    const { grid: currentGrid, cellIds: currentIds, cols: currentCols, onChange: notify } =
      latestRef.current;
    if (rowA === rowB || rowB < 0 || rowB >= currentGrid.length) return;

    const nextGrid = swapRows(currentGrid, rowA, rowB);
    const nextIds = swapRows(currentIds, rowA, rowB);
    setCellIds(nextIds);
    notify(nextGrid);
    syncLocalValidation(nextGrid);

    const swappedKeys: string[] = [];
    for (let c = 0; c < currentCols; c++) {
      swappedKeys.push(`${rowA}-${c}`, `${rowB}-${c}`);
    }
    triggerSwapHighlight(swappedKeys);

    setActiveCell({ row: rowB, col: 0 });
    setSelectionAnchor({ row: rowB, col: 0 });
    setSelectionEnd({ row: rowB, col: currentCols - 1 });
    setStatusMessage(`Filas F${rowA + 1} y F${rowB + 1} intercambiadas.`);

    if (focusHeader) {
      window.requestAnimationFrame(() => {
        rowHeaderRefs.current.get(rowB)?.focus();
      });
    }
  }

  function performColSwap(colA: number, colB: number, focusHeader = false) {
    const { grid: currentGrid, cellIds: currentIds, rows: currentRows, onChange: notify } =
      latestRef.current;
    const currentCols = currentGrid[0]?.length ?? 0;
    if (colA === colB || colB < 0 || colB >= currentCols) return;

    const nextGrid = swapCols(currentGrid, colA, colB);
    const nextIds = swapCols(currentIds, colA, colB);
    setCellIds(nextIds);
    notify(nextGrid);
    syncLocalValidation(nextGrid);

    const swappedKeys: string[] = [];
    for (let r = 0; r < currentRows; r++) {
      swappedKeys.push(`${r}-${colA}`, `${r}-${colB}`);
    }
    triggerSwapHighlight(swappedKeys);

    setActiveCell({ row: 0, col: colB });
    setSelectionAnchor({ row: 0, col: colB });
    setSelectionEnd({ row: currentRows - 1, col: colB });
    setStatusMessage(`Columnas C${colA + 1} y C${colB + 1} intercambiadas.`);

    if (focusHeader) {
      window.requestAnimationFrame(() => {
        colHeaderRefs.current.get(colB)?.focus();
      });
    }
  }

  function selectEntireRow(rowIdx: number, extendWithShift: boolean) {
    const { cols: currentCols, safeActiveCell: currentActive } = latestRef.current;
    const anchorRow = extendWithShift ? currentActive.row : rowIdx;
    setActiveCell({ row: rowIdx, col: 0 });
    setSelectionAnchor({ row: anchorRow, col: 0 });
    setSelectionEnd({ row: rowIdx, col: currentCols - 1 });
    focusCell(rowIdx, 0, false);
    setStatusMessage(
      extendWithShift && anchorRow !== rowIdx
        ? `Filas F${Math.min(anchorRow, rowIdx) + 1} a F${Math.max(anchorRow, rowIdx) + 1} seleccionadas.`
        : `Fila F${rowIdx + 1} seleccionada.`,
    );
  }

  function selectEntireCol(colIdx: number, extendWithShift: boolean) {
    const { rows: currentRows, safeActiveCell: currentActive } = latestRef.current;
    const anchorCol = extendWithShift ? currentActive.col : colIdx;
    setActiveCell({ row: 0, col: colIdx });
    setSelectionAnchor({ row: 0, col: anchorCol });
    setSelectionEnd({ row: currentRows - 1, col: colIdx });
    focusCell(0, colIdx, false);
    setStatusMessage(
      extendWithShift && anchorCol !== colIdx
        ? `Columnas C${Math.min(anchorCol, colIdx) + 1} a C${Math.max(anchorCol, colIdx) + 1} seleccionadas.`
        : `Columna C${colIdx + 1} seleccionada.`,
    );
  }

  function selectAllCells() {
    setActiveCell({ row: 0, col: 0 });
    setSelectionAnchor({ row: 0, col: 0 });
    setSelectionEnd({ row: rows - 1, col: cols - 1 });
    focusCell(0, 0, false);
    setStatusMessage(`Toda la matriz seleccionada (${rows}×${cols}).`);
  }

  // Efecto para arrastrar y seleccionar un rango rectangular sobre las celdas.
  useEffect(() => {
    if (!isSelectingRange) return;

    const handlePointerMove = (event: PointerEvent) => {
      const tracker = rangeSelectRef.current;
      if (!tracker) return;

      const el = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-matrix-cell]');
      if (!el || el.dataset.matrixId !== idPrefix) return;

      const hr = Number(el.dataset.row);
      const hc = Number(el.dataset.col);
      if (Number.isNaN(hr) || Number.isNaN(hc)) return;

      if (hr !== tracker.current.row || hc !== tracker.current.col) {
        if (!tracker.moved) {
          tracker.moved = true;
          window.getSelection()?.removeAllRanges();
        }
        tracker.current = { row: hr, col: hc };
        setSelectionAnchor(tracker.start);
        setSelectionEnd({ row: hr, col: hc });
      }
    };

    const handlePointerUp = () => {
      const tracker = rangeSelectRef.current;
      rangeSelectRef.current = null;
      setIsSelectingRange(false);
      if (tracker?.moved) {
        focusCell(tracker.start.row, tracker.start.col, false);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isSelectingRange, idPrefix]);

  // Efecto para distinguir clic de arrastre al presionar una cabecera Fk o Ck.
  useEffect(() => {
    if (!headerPointerActive) return;

    const handlePointerMove = (event: PointerEvent) => {
      const pending = pendingHeaderDragRef.current;
      if (!pending) return;

      const distance = Math.hypot(
        event.clientX - pending.startX,
        event.clientY - pending.startY,
      );
      if (distance >= HEADER_DRAG_THRESHOLD_PX) {
        pendingHeaderDragRef.current = null;
        setHeaderPointerActive(false);
        updateDragState(
          pending.kind === 'row'
            ? {
                kind: 'row',
                sourceIndex: pending.index,
                pointerX: event.clientX,
                pointerY: event.clientY,
                hoverIndex: pending.index,
              }
            : {
                kind: 'col',
                sourceIndex: pending.index,
                pointerX: event.clientX,
                pointerY: event.clientY,
                hoverIndex: pending.index,
              },
        );
      }
    };

    const handlePointerUp = () => {
      const pending = pendingHeaderDragRef.current;
      pendingHeaderDragRef.current = null;
      setHeaderPointerActive(false);
      if (!pending) return;

      if (pending.kind === 'row') {
        selectEntireRow(pending.index, pending.shiftKey);
      } else {
        selectEntireCol(pending.index, pending.shiftKey);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [headerPointerActive]);

  const isDragging = dragState !== null;

  // Efecto global mientras se arrastra una celda, un bloque, una fila o una columna.
  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (event: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current) return;

      const { rows: currentRows, cols: currentCols } = latestRef.current;
      const hit = document.elementFromPoint(event.clientX, event.clientY);

      if (current.kind === 'cells') {
        const cellEl = hit?.closest<HTMLElement>('[data-matrix-cell]');
        if (cellEl && cellEl.dataset.matrixId === idPrefix) {
          const hr = Number(cellEl.dataset.row);
          const hc = Number(cellEl.dataset.col);
          if (!Number.isNaN(hr) && !Number.isNaN(hc)) {
            const targetTopLeft: CellCoord = {
              row: hr - current.grabOffset.row,
              col: hc - current.grabOffset.col,
            };
            const check = validateBlockSwap(
              currentRows,
              currentCols,
              current.sourceRange,
              targetTopLeft,
            );
            const targetValidity: 'same' | 'valid' | 'invalid' =
              check === 'same' ? 'same' : check === 'valid' ? 'valid' : 'invalid';

            document.body.style.cursor =
              targetValidity === 'invalid' ? 'not-allowed' : 'grabbing';

            updateDragState({
              ...current,
              pointerX: event.clientX,
              pointerY: event.clientY,
              hoverTargetTopLeft: targetTopLeft,
              targetValidity,
            });
            return;
          }
        }

        document.body.style.cursor = 'grabbing';
        updateDragState({
          ...current,
          pointerX: event.clientX,
          pointerY: event.clientY,
          hoverTargetTopLeft: null,
          targetValidity: 'none',
        });
        return;
      }

      if (current.kind === 'row') {
        const headerEl = hit?.closest<HTMLElement>('[data-matrix-row-header]');
        const cellEl = hit?.closest<HTMLElement>('[data-matrix-cell]');
        let hoverIndex: number | null = null;
        if (headerEl && headerEl.dataset.matrixId === idPrefix) {
          hoverIndex = Number(headerEl.dataset.row);
        } else if (cellEl && cellEl.dataset.matrixId === idPrefix) {
          hoverIndex = Number(cellEl.dataset.row);
        }
        if (hoverIndex !== null && Number.isNaN(hoverIndex)) {
          hoverIndex = null;
        }
        document.body.style.cursor = 'grabbing';
        updateDragState({
          ...current,
          pointerX: event.clientX,
          pointerY: event.clientY,
          hoverIndex,
        });
        return;
      }

      const colHeaderEl = hit?.closest<HTMLElement>('[data-matrix-col-header]');
      const cellEl = hit?.closest<HTMLElement>('[data-matrix-cell]');
      let hoverIndex: number | null = null;
      if (colHeaderEl && colHeaderEl.dataset.matrixId === idPrefix) {
        hoverIndex = Number(colHeaderEl.dataset.col);
      } else if (cellEl && cellEl.dataset.matrixId === idPrefix) {
        hoverIndex = Number(cellEl.dataset.col);
      }
      if (hoverIndex !== null && Number.isNaN(hoverIndex)) {
        hoverIndex = null;
      }
      document.body.style.cursor = 'grabbing';
      updateDragState({
        ...current,
        pointerX: event.clientX,
        pointerY: event.clientY,
        hoverIndex,
      });
    };

    const handlePointerUp = () => {
      const current = dragStateRef.current;
      updateDragState(null);
      document.body.style.cursor = '';
      if (!current) return;

      if (current.kind === 'cells') {
        if (current.targetValidity === 'valid' && current.hoverTargetTopLeft) {
          performBlockSwap(current.sourceRange, current.hoverTargetTopLeft);
        } else if (current.targetValidity === 'invalid') {
          setStatusMessage(
            'No se puede intercambiar ahí: el destino se solapa o se sale de la matriz.',
          );
        }
        return;
      }

      if (current.kind === 'row') {
        if (current.hoverIndex !== null && current.hoverIndex !== current.sourceIndex) {
          performRowSwap(current.sourceIndex, current.hoverIndex);
        }
        return;
      }

      if (current.hoverIndex !== null && current.hoverIndex !== current.sourceIndex) {
        performColSwap(current.sourceIndex, current.hoverIndex);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        updateDragState(null);
        document.body.style.cursor = '';
        setStatusMessage('Arrastre cancelado.');
      }
    };

    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDragging, idPrefix]);

  function handleDimensionChange(nextRows: number, nextCols: number) {
    const resized = resizeGrid(grid, nextRows, nextCols);
    onChange(resized);
    clearSelection();
    syncLocalValidation(resized);
    setStatusMessage(null);
  }

  function handleCellChange(rowIdx: number, colIdx: number, value: string) {
    const next = grid.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : row,
    );
    clearSelection();
    onChange(next);
    syncLocalValidation(next);
  }

  function handleCellPointerDown(
    event: ReactPointerEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) {
    if (event.button !== 0) return;

    if (event.shiftKey) {
      event.preventDefault();
      const anchor = selectionAnchor ? clampCoord(selectionAnchor, rows, cols) : safeActiveCell;
      setSelectionAnchor(anchor);
      setSelectionEnd({ row: rowIdx, col: colIdx });
      setActiveCell({ row: rowIdx, col: colIdx });
      focusCell(rowIdx, colIdx, false);
      return;
    }

    setActiveCell({ row: rowIdx, col: colIdx });
    clearSelection();
    rangeSelectRef.current = {
      start: { row: rowIdx, col: colIdx },
      current: { row: rowIdx, col: colIdx },
      moved: false,
    };
    setIsSelectingRange(true);
  }

  function handleDragHandlePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    rowIdx: number,
    colIdx: number,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const draggingSelectedBlock =
      selectedRange !== null && isCellInRange(rowIdx, colIdx, selectedRange);

    const sourceRange: CellRange = draggingSelectedBlock
      ? selectedRange
      : { startRow: rowIdx, endRow: rowIdx, startCol: colIdx, endCol: colIdx };

    const grabOffset: CellCoord = {
      row: rowIdx - sourceRange.startRow,
      col: colIdx - sourceRange.startCol,
    };

    const height = sourceRange.endRow - sourceRange.startRow + 1;
    const width = sourceRange.endCol - sourceRange.startCol + 1;
    const ghostLabel =
      height === 1 && width === 1
        ? grid[rowIdx][colIdx].trim() || '0'
        : `${height}×${width} celdas`;

    updateDragState({
      kind: 'cells',
      sourceRange,
      grabOffset,
      pointerX: event.clientX,
      pointerY: event.clientY,
      hoverTargetTopLeft: { row: sourceRange.startRow, col: sourceRange.startCol },
      targetValidity: 'same',
      ghostLabel,
    });
  }

  function handleHeaderPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    kind: 'row' | 'col',
    index: number,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    pendingHeaderDragRef.current = {
      kind,
      index,
      startX: event.clientX,
      startY: event.clientY,
      shiftKey: event.shiftKey,
    };
    setHeaderPointerActive(true);
  }

  function handleRowHeaderKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    rowIdx: number,
  ) {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const targetRow = event.key === 'ArrowUp' ? rowIdx - 1 : rowIdx + 1;
      if (targetRow >= 0 && targetRow < rows) {
        performRowSwap(rowIdx, targetRow, true);
      } else {
        setStatusMessage('No hay más filas en esa dirección.');
      }
      return;
    }

    if (event.key === 'ArrowUp' && rowIdx > 0) {
      event.preventDefault();
      rowHeaderRefs.current.get(rowIdx - 1)?.focus();
      return;
    }

    if (event.key === 'ArrowDown' && rowIdx < rows - 1) {
      event.preventDefault();
      rowHeaderRefs.current.get(rowIdx + 1)?.focus();
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusCell(rowIdx, 0, true);
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectEntireRow(rowIdx, event.shiftKey);
    }
  }

  function handleColHeaderKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    colIdx: number,
  ) {
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const targetCol = event.key === 'ArrowLeft' ? colIdx - 1 : colIdx + 1;
      if (targetCol >= 0 && targetCol < cols) {
        performColSwap(colIdx, targetCol, true);
      } else {
        setStatusMessage('No hay más columnas en esa dirección.');
      }
      return;
    }

    if (event.key === 'ArrowLeft' && colIdx > 0) {
      event.preventDefault();
      colHeaderRefs.current.get(colIdx - 1)?.focus();
      return;
    }

    if (event.key === 'ArrowRight' && colIdx < cols - 1) {
      event.preventDefault();
      colHeaderRefs.current.get(colIdx + 1)?.focus();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusCell(0, colIdx, true);
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectEntireCol(colIdx, event.shiftKey);
    }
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

    // Ctrl+A / Cmd+A dentro de la grilla selecciona toda la matriz.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      selectAllCells();
      return;
    }

    // Alt+flechas intercambia la celda enfocada con la vecina y mueve el foco con el valor.
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      let targetRow = rowIdx;
      let targetCol = colIdx;
      if (event.key === 'ArrowUp') targetRow -= 1;
      else if (event.key === 'ArrowDown') targetRow += 1;
      else if (event.key === 'ArrowLeft') targetCol -= 1;
      else if (event.key === 'ArrowRight') targetCol += 1;
      else return;

      event.preventDefault();
      if (targetRow < 0 || targetRow >= rows || targetCol < 0 || targetCol >= cols) {
        setStatusMessage('No hay más celdas en esa dirección.');
        return;
      }

      const nextGrid = swapCells(grid, { row: rowIdx, col: colIdx }, { row: targetRow, col: targetCol });
      const nextIds = swapCells(cellIds, { row: rowIdx, col: colIdx }, { row: targetRow, col: targetCol });
      setCellIds(nextIds);
      onChange(nextGrid);
      syncLocalValidation(nextGrid);
      clearSelection();
      setActiveCell({ row: targetRow, col: targetCol });
      triggerSwapHighlight([`${rowIdx}-${colIdx}`, `${targetRow}-${targetCol}`]);
      setStatusMessage(`Valor movido a fila ${targetRow + 1}, columna ${targetCol + 1}.`);
      window.requestAnimationFrame(() => {
        focusCell(targetRow, targetCol, true);
      });
      return;
    }

    // Shift+flechas extiende la selección rectangular.
    if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
      const isLeft = event.key === 'ArrowLeft';
      const isRight = event.key === 'ArrowRight';
      if (isVertical || isLeft || isRight) {
        const allowHorizontalRange =
          selectedRange !== null ||
          allSelected ||
          (isLeft && selStart === 0 && selEnd === 0) ||
          (isRight && selStart === valueLen && selEnd === valueLen);

        if (isVertical || allowHorizontalRange) {
          event.preventDefault();
          const anchor = selectionAnchor
            ? clampCoord(selectionAnchor, rows, cols)
            : { row: rowIdx, col: colIdx };
          const currentEnd = selectionEnd
            ? clampCoord(selectionEnd, rows, cols)
            : { row: rowIdx, col: colIdx };

          const nextEnd: CellCoord = {
            row: Math.max(
              0,
              Math.min(
                rows - 1,
                currentEnd.row + (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0),
              ),
            ),
            col: Math.max(
              0,
              Math.min(
                cols - 1,
                currentEnd.col + (isLeft ? -1 : isRight ? 1 : 0),
              ),
            ),
          };

          setSelectionAnchor(anchor);
          setSelectionEnd(nextEnd);
          setActiveCell(nextEnd);
          focusCell(nextEnd.row, nextEnd.col, false);
          return;
        }
      }
    }

    // Supr o Retroceso con un rango seleccionado reinicia ese rango a cero.
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedRange !== null) {
      event.preventDefault();
      const cleared = clearRangeToZero(grid, selectedRange);
      onChange(cleared);
      syncLocalValidation(cleared);
      setStatusMessage('Rango reiniciado a cero.');
      return;
    }

    if (event.key === 'Escape' && selectedRange !== null) {
      event.preventDefault();
      clearSelection();
      return;
    }

    if (event.key === 'ArrowUp' && rowIdx > 0) {
      event.preventDefault();
      clearSelection();
      setActiveCell({ row: rowIdx - 1, col: colIdx });
      focusCell(rowIdx - 1, colIdx);
      return;
    }

    if (event.key === 'ArrowDown' && rowIdx < rows - 1) {
      event.preventDefault();
      clearSelection();
      setActiveCell({ row: rowIdx + 1, col: colIdx });
      focusCell(rowIdx + 1, colIdx);
      return;
    }

    if (event.key === 'ArrowLeft' && (allSelected || (selStart === 0 && selEnd === 0))) {
      if (colIdx > 0) {
        event.preventDefault();
        clearSelection();
        setActiveCell({ row: rowIdx, col: colIdx - 1 });
        focusCell(rowIdx, colIdx - 1);
      } else if (rowIdx > 0) {
        event.preventDefault();
        clearSelection();
        setActiveCell({ row: rowIdx - 1, col: cols - 1 });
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
        clearSelection();
        setActiveCell({ row: rowIdx, col: colIdx + 1 });
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < rows - 1) {
        event.preventDefault();
        clearSelection();
        setActiveCell({ row: rowIdx + 1, col: 0 });
        focusCell(rowIdx + 1, 0);
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      clearSelection();
      if (colIdx < cols - 1) {
        setActiveCell({ row: rowIdx, col: colIdx + 1 });
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < rows - 1) {
        setActiveCell({ row: rowIdx + 1, col: 0 });
        focusCell(rowIdx + 1, 0);
      }
    }
  }

  function handleCellCopy(event: ClipboardEvent<HTMLInputElement>) {
    if (!selectedRange) return;
    event.preventDefault();
    const tsv = serializeRangeToTsv(grid, selectedRange);
    event.clipboardData.setData('text/plain', tsv);
    const rCount = selectedRange.endRow - selectedRange.startRow + 1;
    const cCount = selectedRange.endCol - selectedRange.startCol + 1;
    setStatusMessage(`Rango ${rCount}×${cCount} copiado.`);
  }

  function handleCellPaste(
    event: ClipboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) {
    const plain = event.clipboardData.getData('text/plain');
    const html = event.clipboardData.getData('text/html');
    const parsed = parseMatrixInput(plain, html || undefined);
    if (!parsed) return;

    const input = event.currentTarget;
    const wholeInputSelected =
      input.selectionStart === 0 && input.selectionEnd === input.value.length;

    // Si el usuario inserta un fragmento simple dentro del texto ya escrito, dejar el pegado nativo.
    if (
      parsed.rows === 1 &&
      parsed.cols === 1 &&
      selectedRange === null &&
      !wholeInputSelected &&
      plain.trim() === parsed.cells[0][0]
    ) {
      return;
    }

    event.preventDefault();
    commitPaste(parsed.cells, { row: rowIdx, col: colIdx }, false);
    setPasteError(null);
  }

  function handleApplyPasteData() {
    const parsed = parseMatrixInput(pasteText, pasteHtml || undefined);
    if (!parsed) {
      setPasteError('Pega datos en formato de hoja de cálculo, CSV, texto o JSON.');
      return;
    }
    commitPaste(parsed.cells, { row: 0, col: 0 }, true);
    setPasteError(null);
    setPasteOpen(false);
    setPasteText('');
    setPasteHtml('');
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
    clearSelection();
    clearLocalValidation();
    setStatusMessage('Celdas reiniciadas a cero.');
  }

  // Calcular rango visual de destino mientras se arrastra un bloque de celdas.
  const dragTargetRange = useMemo<CellRange | null>(() => {
    if (!dragState || dragState.kind !== 'cells' || !dragState.hoverTargetTopLeft) {
      return null;
    }
    if (dragState.targetValidity !== 'valid' && dragState.targetValidity !== 'invalid') {
      return null;
    }
    const height = dragState.sourceRange.endRow - dragState.sourceRange.startRow + 1;
    const width = dragState.sourceRange.endCol - dragState.sourceRange.startCol + 1;
    return {
      startRow: dragState.hoverTargetTopLeft.row,
      endRow: dragState.hoverTargetTopLeft.row + height - 1,
      startCol: dragState.hoverTargetTopLeft.col,
      endCol: dragState.hoverTargetTopLeft.col + width - 1,
    };
  }, [dragState]);

  const effectiveValidationMessage = localInvalidMessage;

  return (
    <div className="flex flex-col gap-4">
      {/* Cabecera: título o nombre, dimensiones y utilidades compactas */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {headerLeading ??
            (!compact && (
              <h2 className="font-headline text-headline-md text-on-surface">{title}</h2>
            ))}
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
            title="Pegar datos"
            aria-label={`Pegar datos en ${title}`}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-2.5 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
              pasteOpen
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary'
            }`}
          >
            <ClipboardIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Pegar datos</span>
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
                  clearSelection();
                  clearLocalValidation();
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

      {/* Panel desplegable para pegar datos en cualquier formato */}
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
                Pega datos desde Excel, texto, CSV o JSON
              </label>
              <textarea
                id={`${idPrefix}-paste-textarea`}
                rows={3}
                value={pasteText}
                onChange={(event) => {
                  setPasteText(event.target.value);
                  if (justPastedTextareaRef.current) {
                    justPastedTextareaRef.current = false;
                  } else {
                    setPasteHtml('');
                  }
                  setPasteError(null);
                }}
                onPaste={(event) => {
                  justPastedTextareaRef.current = true;
                  const html = event.clipboardData.getData('text/html');
                  setPasteHtml(html);
                  setPasteError(null);
                }}
                placeholder="Ej: 1 2 3 (Excel, CSV, [1 2; 3 4] o [[1, 2], [3, 4]])"
                className="font-mono-tabular mt-2 w-full rounded-input border border-outline-variant bg-surface-container-lowest p-2.5 text-mono-sm text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              {pastePreview && (
                <p className="mt-1.5 font-body text-body-sm text-secondary">
                  Se detectó una matriz de {pastePreview.rows}×{pastePreview.cols}.
                  {(pastePreview.rows > MAX_MATRIX_DIM || pastePreview.cols > MAX_MATRIX_DIM) && (
                    <span className="ml-1 text-warning">
                      Se aplicarán hasta {MAX_MATRIX_DIM}×{MAX_MATRIX_DIM}.
                    </span>
                  )}
                </p>
              )}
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
                  onClick={handleApplyPasteData}
                  className="rounded-full bg-primary px-3.5 py-1.5 font-label text-label-md text-on-primary transition-colors hover:bg-primary-container cursor-pointer"
                >
                  Aplicar datos
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grilla de celdas con cabeceras discretas y corchetes matriciales */}
      <div
        className={`overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3 sm:p-4 ${
          isSelectingRange || isDragging ? 'select-none' : ''
        }`}
      >
        <motion.div
          layout={reducedMotion ? false : true}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          className="matrix-brackets min-w-full"
        >
          <div
            role="grid"
            aria-label={`Celdas de ${title}`}
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `2.15rem repeat(${cols}, minmax(${compact ? '4.25rem' : '4.75rem'}, 1fr))`,
            }}
          >
            {/* Cabecera superior: esquina para seleccionar todo y columnas C1..Cn */}
            <div role="row" className="contents">
              <div role="columnheader" className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={selectAllCells}
                  title="Seleccionar toda la matriz (Ctrl+A)"
                  aria-label={`Seleccionar toda la matriz ${title}`}
                  className="inline-flex h-6 w-full items-center justify-center rounded-sm border border-outline-variant/60 bg-surface-container text-[10px] font-mono-tabular font-semibold text-on-surface-variant transition-colors hover:border-secondary hover:bg-secondary-container hover:text-on-secondary-container cursor-pointer"
                >
                  ⊞
                </button>
              </div>
              {Array.from({ length: cols }, (_, colIdx) => {
                const isColSelected =
                  selectedRange !== null &&
                  selectedRange.startRow === 0 &&
                  selectedRange.endRow === rows - 1 &&
                  colIdx >= selectedRange.startCol &&
                  colIdx <= selectedRange.endCol;
                const isColDragSource =
                  dragState?.kind === 'col' && dragState.sourceIndex === colIdx;
                const isColDropTarget =
                  dragState?.kind === 'col' &&
                  dragState.hoverIndex === colIdx &&
                  dragState.sourceIndex !== colIdx;

                return (
                  <div key={`col-h-${colIdx}`} role="columnheader" className="flex">
                    <button
                      ref={(el) => {
                        if (el) {
                          colHeaderRefs.current.set(colIdx, el);
                        } else {
                          colHeaderRefs.current.delete(colIdx);
                        }
                      }}
                      type="button"
                      tabIndex={colIdx === 0 ? 0 : -1}
                      data-matrix-col-header="true"
                      data-matrix-id={idPrefix}
                      data-col={colIdx}
                      onPointerDown={(event) => handleHeaderPointerDown(event, 'col', colIdx)}
                      onKeyDown={(event) => handleColHeaderKeyDown(event, colIdx)}
                      title={`Columna C${colIdx + 1}: clic para seleccionar, arrastra o usa Alt+flechas para intercambiar`}
                      aria-label={`Columna ${colIdx + 1} de ${title}. Presiona Enter para seleccionar o Alt más flechas para intercambiar.`}
                      className={`font-mono-tabular flex h-6 w-full touch-none items-center justify-center rounded-sm border text-[11px] font-semibold transition-colors duration-150 cursor-grab active:cursor-grabbing ${
                        isColDropTarget
                          ? 'border-primary bg-primary-container text-on-primary-container'
                          : isColDragSource
                            ? 'border-dashed border-primary bg-surface-container text-primary opacity-65'
                            : isColSelected
                              ? 'border-secondary bg-secondary-container text-on-secondary-container'
                              : 'border-transparent bg-surface-container/70 text-on-surface-variant hover:border-outline-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`}
                    >
                      C{colIdx + 1}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Filas de datos con cabecera F1..Fn y celdas editables */}
            {grid.map((row, rowIdx) => {
              const isRowSelected =
                selectedRange !== null &&
                selectedRange.startCol === 0 &&
                selectedRange.endCol === cols - 1 &&
                rowIdx >= selectedRange.startRow &&
                rowIdx <= selectedRange.endRow;
              const isRowDragSource =
                dragState?.kind === 'row' && dragState.sourceIndex === rowIdx;
              const isRowDropTarget =
                dragState?.kind === 'row' &&
                dragState.hoverIndex === rowIdx &&
                dragState.sourceIndex !== rowIdx;

              return (
                <div key={`row-${rowIdx}`} role="row" className="contents">
                  <div role="rowheader" className="flex items-stretch">
                    <button
                      ref={(el) => {
                        if (el) {
                          rowHeaderRefs.current.set(rowIdx, el);
                        } else {
                          rowHeaderRefs.current.delete(rowIdx);
                        }
                      }}
                      type="button"
                      tabIndex={rowIdx === 0 ? 0 : -1}
                      data-matrix-row-header="true"
                      data-matrix-id={idPrefix}
                      data-row={rowIdx}
                      onPointerDown={(event) => handleHeaderPointerDown(event, 'row', rowIdx)}
                      onKeyDown={(event) => handleRowHeaderKeyDown(event, rowIdx)}
                      title={`Fila F${rowIdx + 1}: clic para seleccionar, arrastra o usa Alt+flechas para intercambiar`}
                      aria-label={`Fila ${rowIdx + 1} de ${title}. Presiona Enter para seleccionar o Alt más flechas para intercambiar.`}
                      className={`font-mono-tabular flex w-full touch-none items-center justify-center rounded-sm border text-[11px] font-semibold transition-colors duration-150 cursor-grab active:cursor-grabbing ${
                        isRowDropTarget
                          ? 'border-primary bg-primary-container text-on-primary-container'
                          : isRowDragSource
                            ? 'border-dashed border-primary bg-surface-container text-primary opacity-65'
                            : isRowSelected
                              ? 'border-secondary bg-secondary-container text-on-secondary-container'
                              : 'border-transparent bg-surface-container/70 text-on-surface-variant hover:border-outline-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`}
                    >
                      F{rowIdx + 1}
                    </button>
                  </div>

                  {row.map((cellValue, colIdx) => {
                    const cellKey = `${rowIdx}-${colIdx}`;
                    const cellId = cellIds[rowIdx]?.[colIdx] ?? `fallback-${cellKey}`;
                    const isInvalid =
                      (invalidKeys?.has(cellKey) ?? false) || localInvalidKeys.has(cellKey);
                    const isSelected = isCellInRange(rowIdx, colIdx, selectedRange);
                    const isFlashing = isCellInRange(rowIdx, colIdx, pasteFlashRange);
                    const isSwapped = swapHighlightKeys.has(cellKey);

                    const isDragSource =
                      (dragState?.kind === 'cells' &&
                        isCellInRange(rowIdx, colIdx, dragState.sourceRange)) ||
                      isRowDragSource ||
                      (dragState?.kind === 'col' && dragState.sourceIndex === colIdx);

                    const isValidDropTarget =
                      (dragState?.kind === 'cells' &&
                        dragState.targetValidity === 'valid' &&
                        isCellInRange(rowIdx, colIdx, dragTargetRange)) ||
                      isRowDropTarget ||
                      (dragState?.kind === 'col' &&
                        dragState.hoverIndex === colIdx &&
                        dragState.sourceIndex !== colIdx);

                    const isInvalidDropTarget =
                      dragState?.kind === 'cells' &&
                      dragState.targetValidity === 'invalid' &&
                      isCellInRange(rowIdx, colIdx, dragTargetRange);

                    let cellToneClass =
                      'border-outline-variant bg-surface-container-lowest text-on-surface hover:border-outline focus:border-primary focus:ring-2 focus:ring-primary/20';

                    if (isInvalidDropTarget) {
                      cellToneClass =
                        'border-error bg-error-container/75 text-on-error-container ring-2 ring-error/40';
                    } else if (isValidDropTarget) {
                      cellToneClass =
                        'border-primary bg-primary-container text-on-primary-container ring-2 ring-primary/35';
                    } else if (isInvalid) {
                      cellToneClass =
                        'border-error bg-error-container/50 text-on-error-container ring-1 ring-error/30';
                    } else if (isFlashing) {
                      cellToneClass =
                        'border-secondary bg-secondary-container text-on-secondary-container ring-2 ring-accent-cyan/70';
                    } else if (isSelected) {
                      cellToneClass =
                        'border-secondary bg-secondary-container text-on-secondary-container';
                    }

                    return (
                      <motion.div
                        key={cellId}
                        role="gridcell"
                        aria-selected={isSelected}
                        data-matrix-cell="true"
                        data-matrix-id={idPrefix}
                        data-row={rowIdx}
                        data-col={colIdx}
                        layout={reducedMotion ? false : 'position'}
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                        animate={{
                          opacity: isDragSource ? 0.5 : 1,
                          scale: 1,
                        }}
                        transition={
                          reducedMotion
                            ? { duration: 0.16 }
                            : { duration: 0.2, ease: [0.2, 0, 0, 1] }
                        }
                        className="group relative"
                      >
                        <div className="relative">
                          {isSwapped && reducedMotion && (
                            <motion.span
                              key={`swap-fade-${swapTick}`}
                              aria-hidden="true"
                              initial={{ opacity: 0.7 }}
                              animate={{ opacity: 0 }}
                              transition={{ duration: 0.28, ease: 'easeOut' }}
                              className="pointer-events-none absolute inset-0 z-20 rounded-input bg-secondary-container"
                            />
                          )}

                          <button
                            type="button"
                            tabIndex={-1}
                            onPointerDown={(event) =>
                              handleDragHandlePointerDown(event, rowIdx, colIdx)
                            }
                            title={
                              isSelected
                                ? 'Arrastra para intercambiar el rango seleccionado'
                                : 'Arrastra para intercambiar esta celda'
                            }
                            aria-hidden="true"
                            className={`absolute left-0.5 top-1/2 z-10 inline-flex h-6 w-4 -translate-y-1/2 touch-none items-center justify-center rounded-sm transition-opacity duration-150 cursor-grab active:cursor-grabbing ${
                              isValidDropTarget
                                ? 'text-on-primary-container/90 opacity-100'
                                : isDragSource
                                  ? 'text-primary opacity-100'
                                  : 'text-on-surface-variant/75 hover:text-primary opacity-35 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                            }`}
                          >
                            <GripDotsIcon className="h-3.5 w-3.5" />
                          </button>

                          <input
                            ref={(el) => {
                              if (el) {
                                inputRefs.current.set(cellKey, el);
                              }
                              return () => {
                                if (el && inputRefs.current.get(cellKey) === el) {
                                  inputRefs.current.delete(cellKey);
                                }
                              };
                            }}
                            type="text"
                            inputMode="decimal"
                            value={cellValue}
                            aria-label={`${title}, fila ${rowIdx + 1}, columna ${colIdx + 1}`}
                            aria-invalid={isInvalid}
                            onPointerDown={(event) => handleCellPointerDown(event, rowIdx, colIdx)}
                            onChange={(event) =>
                              handleCellChange(rowIdx, colIdx, event.target.value)
                            }
                            onKeyDown={(event) => handleCellKeyDown(event, rowIdx, colIdx)}
                            onCopy={handleCellCopy}
                            onPaste={(event) => handleCellPaste(event, rowIdx, colIdx)}
                            onFocus={(event) => {
                              setActiveCell({ row: rowIdx, col: colIdx });
                              if (suppressSelectOnFocusRef.current) {
                                suppressSelectOnFocusRef.current = false;
                                return;
                              }
                              event.currentTarget.select();
                            }}
                            className={`font-mono-tabular w-full rounded-input border py-2 pl-5 pr-2 text-right text-mono-md transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${cellToneClass} ${
                              isDragSource ? 'border-dashed' : ''
                            }`}
                          />
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* Aviso de validación inmediato tras pegar celdas no numéricas */}
      {effectiveValidationMessage && (
        <p role="alert" className="font-body text-body-sm text-error">
          {effectiveValidationMessage}
        </p>
      )}

      {/* Línea breve de ayuda y región accesible de anuncios */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
        <span>
          Pega desde Excel o texto con Ctrl+V. Arrastra desde el asa o usa Alt+flechas para
          intercambiar.
        </span>
        <span
          role="status"
          aria-live="polite"
          className="min-h-4 font-medium text-secondary"
        >
          {statusMessage ?? ''}
        </span>
      </div>

      {/* Ficha fantasma que sigue al puntero durante el arrastre */}
      {dragState && (
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${dragState.pointerX + 12}px, ${dragState.pointerY + 12}px, 0)`,
          }}
          className={`pointer-events-none fixed left-0 top-0 z-50 rounded-input border px-2.5 py-1 font-mono-tabular text-mono-sm shadow-elevated ${
            dragState.kind === 'cells' && dragState.targetValidity === 'invalid'
              ? 'border-error bg-error-container text-on-error-container'
              : 'border-primary bg-surface-container-lowest/95 text-primary'
          }`}
        >
          {dragState.kind === 'cells'
            ? dragState.ghostLabel
            : dragState.kind === 'row'
              ? `Fila F${dragState.sourceIndex + 1}`
              : `Columna C${dragState.sourceIndex + 1}`}
        </div>
      )}
    </div>
  );
}
