import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent,
  type Ref,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  applyMatrixPaste,
  clearRangeToZero,
  cloneGrid,
  createZeroGrid,
  deleteCols,
  deleteRows,
  gridsEqual,
  insertColAt,
  insertRowAt,
  isCellInRange,
  isFullColSelection,
  isFullRowSelection,
  isRecognizableMatrixData,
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
  CloseIcon,
  CopyIcon,
  GripDotsIcon,
  MinusIcon,
  PlusIcon,
  ResetIcon,
} from './Icons';
import { InfoHint } from './InfoHint';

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
  ref?: Ref<MatrixEditorHandle>;
}

/** Acciones que otros paneles pueden pedir al editor sin saltarse su historial. */
export interface MatrixEditorHandle {
  /** Reemplaza toda la matriz como un solo paso que se puede deshacer. */
  loadMatrix: (values: number[][], message: string) => void;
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

interface HistorySnapshot {
  grid: string[][];
  cellIds: string[][];
  rowIds: string[];
  colIds: string[];
  activeCell: CellCoord;
  selectionAnchor: CellCoord | null;
  selectionEnd: CellCoord | null;
}

interface HistoryState {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
}

interface PendingCellEdit {
  coord: CellCoord;
  beforeSnapshot: HistorySnapshot;
}

interface StatusNotice {
  text: string;
  canUndo?: boolean;
}

type ExternalDropAnchor =
  | { kind: 'cell'; coord: CellCoord }
  | { kind: 'corner' }
  | { kind: 'grid' };

interface ContextMenuState {
  x: number;
  y: number;
  targetRange: CellRange;
  returnFocus: CellCoord;
}

const DIMENSION_OPTIONS = Array.from(
  { length: MAX_MATRIX_DIM - MIN_MATRIX_DIM + 1 },
  (_, index) => MIN_MATRIX_DIM + index,
);

const HEADER_DRAG_THRESHOLD_PX = 5;
const MAX_HISTORY_STEPS = 50;
const CONTEXT_MENU_EST_WIDTH = 256;
const CONTEXT_MENU_EST_HEIGHT = 288;

function UndoIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

function RedoIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  );
}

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

function reconcileAxisIds(prev: string[], length: number, prefix: string): string[] {
  let maxId = 0;
  for (let i = 0; i < prev.length; i++) {
    const numeric = Number(prev[i].slice(prefix.length));
    if (Number.isFinite(numeric) && numeric > maxId) {
      maxId = numeric;
    }
  }

  return Array.from({ length }, (_, index) => {
    const existing = prev[index];
    if (existing) return existing;
    maxId += 1;
    return `${prefix}${maxId}`;
  });
}

function createCellIdGenerator(ids: string[][]): () => string {
  let maxId = 0;
  for (let r = 0; r < ids.length; r++) {
    for (let c = 0; c < ids[r].length; c++) {
      const numeric = Number(ids[r][c].slice(2));
      if (Number.isFinite(numeric) && numeric > maxId) {
        maxId = numeric;
      }
    }
  }
  return () => {
    maxId += 1;
    return `c-${maxId}`;
  };
}

function createNextAxisId(ids: string[], prefix: string): string {
  let maxId = 0;
  for (let i = 0; i < ids.length; i++) {
    const numeric = Number(ids[i].slice(prefix.length));
    if (Number.isFinite(numeric) && numeric > maxId) {
      maxId = numeric;
    }
  }
  return `${prefix}${maxId + 1}`;
}

function swapListItems<T>(items: T[], idxA: number, idxB: number): T[] {
  if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= items.length || idxB >= items.length) {
    return items;
  }
  const next = [...items];
  const temp = next[idxA];
  next[idxA] = next[idxB];
  next[idxB] = temp;
  return next;
}

function buildPasteStatusMessage(
  result: PasteApplyResult,
  mode: 'paste' | 'drop' = 'paste',
): string {
  const pluralVerb = mode === 'drop' ? 'colocaron' : 'pegaron';
  const singularVerb = mode === 'drop' ? 'colocó' : 'pegó';
  if (result.truncatedRows && result.truncatedCols) {
    return `Se ${pluralVerb} ${result.pastedRows}×${result.pastedCols} de ${result.sourceRows}×${result.sourceCols}: el máximo es ${MAX_MATRIX_DIM} por lado.`;
  }
  if (result.truncatedRows) {
    return `Se ${pluralVerb} ${result.pastedRows} de ${result.sourceRows} filas: el máximo es ${MAX_MATRIX_DIM}.`;
  }
  if (result.truncatedCols) {
    return `Se ${pluralVerb} ${result.pastedCols} de ${result.sourceCols} columnas: el máximo es ${MAX_MATRIX_DIM}.`;
  }
  if (result.pastedRows === 1 && result.pastedCols === 1) {
    return `Se ${singularVerb} 1 valor.`;
  }
  return `Se ${pluralVerb} ${result.pastedRows}×${result.pastedCols} valores.`;
}

function hasExternalDropPayload(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  const types = Array.from(dataTransfer.types);
  return types.includes('text/plain') || types.includes('text/html') || types.includes('Files');
}

function isSupportedDropFile(file: File): boolean {
  return (
    /\.(csv|txt)$/i.test(file.name) ||
    file.type === 'text/csv' ||
    file.type === 'text/plain'
  );
}

function sameDropAnchor(a: ExternalDropAnchor | null, b: ExternalDropAnchor | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'cell' && b.kind === 'cell') {
    return a.coord.row === b.coord.row && a.coord.col === b.coord.col;
  }
  return true;
}

function resolveDropAnchor(
  target: EventTarget | null,
  clientX: number,
  clientY: number,
  matrixId: string,
): ExternalDropAnchor | null {
  const directEl = target instanceof Element ? target : null;
  const hitEl = directEl ?? document.elementFromPoint(clientX, clientY);
  if (!hitEl) return null;

  const cellEl = hitEl.closest<HTMLElement>('[data-matrix-cell]');
  if (cellEl && cellEl.dataset.matrixId === matrixId) {
    const row = Number(cellEl.dataset.row);
    const col = Number(cellEl.dataset.col);
    if (!Number.isNaN(row) && !Number.isNaN(col)) {
      return { kind: 'cell', coord: { row, col } };
    }
  }

  const cornerEl = hitEl.closest<HTMLElement>('[data-matrix-select-all]');
  if (cornerEl && cornerEl.dataset.matrixId === matrixId) {
    return { kind: 'corner' };
  }

  return null;
}

function isDeleteShortcut(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    (event.key === '-' ||
      event.key === '_' ||
      event.code === 'Minus' ||
      event.code === 'NumpadSubtract')
  );
}

function isInsertShortcut(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    ((event.shiftKey && (event.key === '+' || event.key === '=' || event.code === 'Equal')) ||
      event.code === 'NumpadAdd')
  );
}

function isContextMenuShortcut(event: KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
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
  ref,
}: MatrixEditorProps) {
  const reducedMotion = useReducedMotion();
  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;

  const editorRootRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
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

  const [rowIds, setRowIds] = useState<string[]>(() => reconcileAxisIds([], rows, 'r-'));
  if (rowIds.length !== rows) {
    setRowIds(reconcileAxisIds(rowIds, rows, 'r-'));
  }

  const [colIds, setColIds] = useState<string[]>(() => reconcileAxisIds([], cols, 'k-'));
  if (colIds.length !== cols) {
    setColIds(reconcileAxisIds(colIds, cols, 'k-'));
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

  const [externalDrop, setExternalDrop] = useState<ExternalDropAnchor | null>(null);
  const externalDropRef = useRef<ExternalDropAnchor | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const [history, setHistory] = useState<HistoryState>({ past: [], future: [] });
  const historyRef = useRef<HistoryState>(history);
  const editSessionRef = useRef<PendingCellEdit | null>(null);
  const [hasPendingEdit, setHasPendingEdit] = useState(false);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteHtml, setPasteHtml] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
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
    rowIds,
    colIds,
    rows,
    cols,
    safeActiveCell,
    selectionAnchor,
    selectionEnd,
    selectedRange,
    localInvalidKeys,
    onChange,
  });

  useEffect(() => {
    latestRef.current = {
      grid,
      cellIds,
      rowIds,
      colIds,
      rows,
      cols,
      safeActiveCell,
      selectionAnchor,
      selectionEnd,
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

  function setStatusMessage(text: string | null, canUndoAction = false) {
    setStatusNotice(text === null ? null : { text, canUndo: canUndoAction });
  }

  function updateDragState(next: DragState | null) {
    dragStateRef.current = next;
    setDragState(next);
  }

  function updateExternalDrop(next: ExternalDropAnchor | null) {
    if (sameDropAnchor(externalDropRef.current, next)) return;
    externalDropRef.current = next;
    setExternalDrop(next);
  }

  function updateHistory(next: HistoryState) {
    historyRef.current = next;
    setHistory(next);
  }

  function captureSnapshot(): HistorySnapshot {
    const current = latestRef.current;
    return {
      grid: cloneGrid(current.grid),
      cellIds: cloneGrid(current.cellIds),
      rowIds: [...current.rowIds],
      colIds: [...current.colIds],
      activeCell: { ...current.safeActiveCell },
      selectionAnchor: current.selectionAnchor ? { ...current.selectionAnchor } : null,
      selectionEnd: current.selectionEnd ? { ...current.selectionEnd } : null,
    };
  }

  function pushUndoSnapshot(before: HistorySnapshot, nextGrid: string[][]) {
    if (gridsEqual(before.grid, nextGrid)) return;
    const prev = historyRef.current;
    const nextPast =
      prev.past.length >= MAX_HISTORY_STEPS
        ? [...prev.past.slice(prev.past.length - MAX_HISTORY_STEPS + 1), before]
        : [...prev.past, before];
    updateHistory({ past: nextPast, future: [] });
  }

  function commitPendingCellEdit() {
    const pending = editSessionRef.current;
    if (!pending) return;
    editSessionRef.current = null;
    setHasPendingEdit(false);
    pushUndoSnapshot(pending.beforeSnapshot, latestRef.current.grid);
  }

  function applySnapshot(snapshot: HistorySnapshot, message: string) {
    const restoredGrid = cloneGrid(snapshot.grid);
    const nextRows = restoredGrid.length;
    const nextCols = restoredGrid[0]?.length ?? 1;
    const restoredCellIds =
      snapshot.cellIds.length === nextRows && (snapshot.cellIds[0]?.length ?? 0) === nextCols
        ? cloneGrid(snapshot.cellIds)
        : reconcileCellIds(latestRef.current.cellIds, nextRows, nextCols);
    const restoredRowIds =
      snapshot.rowIds.length === nextRows
        ? [...snapshot.rowIds]
        : reconcileAxisIds(latestRef.current.rowIds, nextRows, 'r-');
    const restoredColIds =
      snapshot.colIds.length === nextCols
        ? [...snapshot.colIds]
        : reconcileAxisIds(latestRef.current.colIds, nextCols, 'k-');

    setContextMenu(null);
    setCellIds(restoredCellIds);
    setRowIds(restoredRowIds);
    setColIds(restoredColIds);
    latestRef.current.grid = restoredGrid;
    latestRef.current.cellIds = restoredCellIds;
    latestRef.current.rowIds = restoredRowIds;
    latestRef.current.colIds = restoredColIds;
    latestRef.current.onChange(restoredGrid);
    syncLocalValidation(restoredGrid);

    const clampedActive = clampCoord(snapshot.activeCell, nextRows, nextCols);
    setActiveCell(clampedActive);
    setSelectionAnchor(
      snapshot.selectionAnchor ? clampCoord(snapshot.selectionAnchor, nextRows, nextCols) : null,
    );
    setSelectionEnd(
      snapshot.selectionEnd ? clampCoord(snapshot.selectionEnd, nextRows, nextCols) : null,
    );
    setStatusMessage(message);

    // Si el botón que disparó Deshacer se desmontó o deshabilitó, devolver foco a la grilla.
    window.requestAnimationFrame(() => {
      const activeEl = document.activeElement;
      const lostFocus =
        !activeEl ||
        activeEl === document.body ||
        (activeEl instanceof HTMLButtonElement && activeEl.disabled) ||
        (editorRootRef.current !== null && !editorRootRef.current.contains(activeEl));
      if (lostFocus) {
        focusCell(clampedActive.row, clampedActive.col, false);
      }
    });
  }

  function handleUndo() {
    commitPendingCellEdit();
    const currentHistory = historyRef.current;
    if (currentHistory.past.length === 0) return;

    const target = currentHistory.past[currentHistory.past.length - 1];
    const currentSnap = captureSnapshot();
    const nextPast = currentHistory.past.slice(0, -1);
    const nextFuture =
      currentHistory.future.length >= MAX_HISTORY_STEPS
        ? [
            ...currentHistory.future.slice(currentHistory.future.length - MAX_HISTORY_STEPS + 1),
            currentSnap,
          ]
        : [...currentHistory.future, currentSnap];

    updateHistory({ past: nextPast, future: nextFuture });
    applySnapshot(target, 'Cambio deshecho.');
  }

  function handleRedo() {
    commitPendingCellEdit();
    const currentHistory = historyRef.current;
    if (currentHistory.future.length === 0) return;

    const target = currentHistory.future[currentHistory.future.length - 1];
    const currentSnap = captureSnapshot();
    const nextFuture = currentHistory.future.slice(0, -1);
    const nextPast =
      currentHistory.past.length >= MAX_HISTORY_STEPS
        ? [
            ...currentHistory.past.slice(currentHistory.past.length - MAX_HISTORY_STEPS + 1),
            currentSnap,
          ]
        : [...currentHistory.past, currentSnap];

    updateHistory({ past: nextPast, future: nextFuture });
    applySnapshot(target, 'Cambio rehecho.');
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

  function commitPaste(
    block: string[][],
    anchor: CellCoord,
    replaceAll: boolean,
    mode: 'paste' | 'drop' = 'paste',
  ) {
    commitPendingCellEdit();
    const { grid: currentGrid, selectedRange: currentSelection, onChange: notify } =
      latestRef.current;
    const before = captureSnapshot();
    const effectiveSelection = replaceAll || mode === 'drop' ? null : currentSelection;
    const result = applyMatrixPaste(
      currentGrid,
      block,
      anchor,
      effectiveSelection,
      replaceAll,
      MAX_MATRIX_DIM,
    );

    const nextRows = result.grid.length;
    const nextCols = result.grid[0]?.length ?? 1;
    const nextCellIds = reconcileCellIds(latestRef.current.cellIds, nextRows, nextCols);
    const nextRowIds = reconcileAxisIds(latestRef.current.rowIds, nextRows, 'r-');
    const nextColIds = reconcileAxisIds(latestRef.current.colIds, nextCols, 'k-');

    pushUndoSnapshot(before, result.grid);
    setCellIds(nextCellIds);
    setRowIds(nextRowIds);
    setColIds(nextColIds);
    latestRef.current.grid = result.grid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.rowIds = nextRowIds;
    latestRef.current.colIds = nextColIds;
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
    setStatusMessage(buildPasteStatusMessage(result, mode));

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
    commitPendingCellEdit();
    const { grid: currentGrid, cellIds: currentIds, onChange: notify } = latestRef.current;
    const before = captureSnapshot();
    const nextGrid = swapBlocks(currentGrid, sourceRange, targetTopLeft);
    const nextIds = swapBlocks(currentIds, sourceRange, targetTopLeft);

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextIds;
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
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentIds,
      rowIds: currentRowIds,
      cols: currentCols,
      onChange: notify,
    } = latestRef.current;
    if (rowA === rowB || rowB < 0 || rowB >= currentGrid.length) return;

    const before = captureSnapshot();
    const nextGrid = swapRows(currentGrid, rowA, rowB);
    const nextIds = swapRows(currentIds, rowA, rowB);
    const nextRowIds = swapListItems(currentRowIds, rowA, rowB);

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextIds);
    setRowIds(nextRowIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextIds;
    latestRef.current.rowIds = nextRowIds;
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
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentIds,
      colIds: currentColIds,
      rows: currentRows,
      onChange: notify,
    } = latestRef.current;
    const currentCols = currentGrid[0]?.length ?? 0;
    if (colA === colB || colB < 0 || colB >= currentCols) return;

    const before = captureSnapshot();
    const nextGrid = swapCols(currentGrid, colA, colB);
    const nextIds = swapCols(currentIds, colA, colB);
    const nextColIds = swapListItems(currentColIds, colA, colB);

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextIds);
    setColIds(nextColIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextIds;
    latestRef.current.colIds = nextColIds;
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

  function performDeleteRows(startRow: number, endRow: number) {
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentCellIds,
      rowIds: currentRowIds,
      safeActiveCell: currentActive,
      onChange: notify,
    } = latestRef.current;
    const currentRows = currentGrid.length;
    const from = Math.max(0, Math.min(startRow, endRow));
    const to = Math.min(currentRows - 1, Math.max(startRow, endRow));
    const count = to - from + 1;

    if (currentRows - count < MIN_MATRIX_DIM) {
      setStatusMessage('La matriz debe conservar al menos 1 fila.');
      return;
    }

    const before = captureSnapshot();
    const indices = Array.from({ length: count }, (_, idx) => from + idx);
    const removedSet = new Set(indices);
    const nextGrid = deleteRows(currentGrid, indices);
    const nextCellIds = deleteRows(currentCellIds, indices);
    const nextRowIds = currentRowIds.filter((_, idx) => !removedSet.has(idx));

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextCellIds);
    setRowIds(nextRowIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.rowIds = nextRowIds;
    notify(nextGrid);
    syncLocalValidation(nextGrid);
    clearSelection();

    const focusTarget: CellCoord = {
      row: Math.min(from, nextGrid.length - 1),
      col: Math.min(currentActive.col, (nextGrid[0]?.length ?? 1) - 1),
    };
    setActiveCell(focusTarget);
    setStatusMessage(
      count === 1 ? `Se eliminó la fila ${from + 1}.` : `Se eliminaron ${count} filas.`,
      true,
    );
    window.requestAnimationFrame(() => {
      focusCell(focusTarget.row, focusTarget.col, false);
    });
  }

  function performDeleteCols(startCol: number, endCol: number) {
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentCellIds,
      colIds: currentColIds,
      safeActiveCell: currentActive,
      onChange: notify,
    } = latestRef.current;
    const currentCols = currentGrid[0]?.length ?? 1;
    const from = Math.max(0, Math.min(startCol, endCol));
    const to = Math.min(currentCols - 1, Math.max(startCol, endCol));
    const count = to - from + 1;

    if (currentCols - count < MIN_MATRIX_DIM) {
      setStatusMessage('La matriz debe conservar al menos 1 columna.');
      return;
    }

    const before = captureSnapshot();
    const indices = Array.from({ length: count }, (_, idx) => from + idx);
    const removedSet = new Set(indices);
    const nextGrid = deleteCols(currentGrid, indices);
    const nextCellIds = deleteCols(currentCellIds, indices);
    const nextColIds = currentColIds.filter((_, idx) => !removedSet.has(idx));

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextCellIds);
    setColIds(nextColIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.colIds = nextColIds;
    notify(nextGrid);
    syncLocalValidation(nextGrid);
    clearSelection();

    const focusTarget: CellCoord = {
      row: Math.min(currentActive.row, nextGrid.length - 1),
      col: Math.min(from, (nextGrid[0]?.length ?? 1) - 1),
    };
    setActiveCell(focusTarget);
    setStatusMessage(
      count === 1 ? `Se eliminó la columna ${from + 1}.` : `Se eliminaron ${count} columnas.`,
      true,
    );
    window.requestAnimationFrame(() => {
      focusCell(focusTarget.row, focusTarget.col, false);
    });
  }

  function performInsertRow(insertIndex: number) {
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentCellIds,
      rowIds: currentRowIds,
      safeActiveCell: currentActive,
      onChange: notify,
    } = latestRef.current;
    if (currentGrid.length >= MAX_MATRIX_DIM) {
      setStatusMessage(`El máximo es ${MAX_MATRIX_DIM} filas.`);
      return;
    }

    const safeIndex = Math.max(0, Math.min(currentGrid.length, insertIndex));
    const before = captureSnapshot();
    const nextId = createCellIdGenerator(currentCellIds);
    const nextGrid = insertRowAt(currentGrid, safeIndex, () => '0');
    const nextCellIds = insertRowAt(currentCellIds, safeIndex, () => nextId());
    const nextRowIds = [...currentRowIds];
    nextRowIds.splice(safeIndex, 0, createNextAxisId(currentRowIds, 'r-'));

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextCellIds);
    setRowIds(nextRowIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.rowIds = nextRowIds;
    notify(nextGrid);
    syncLocalValidation(nextGrid);
    clearSelection();

    const nextCols = nextGrid[0]?.length ?? 1;
    const focusTarget: CellCoord = {
      row: safeIndex,
      col: Math.min(currentActive.col, nextCols - 1),
    };
    setActiveCell(focusTarget);
    triggerPasteFlash({
      startRow: safeIndex,
      endRow: safeIndex,
      startCol: 0,
      endCol: nextCols - 1,
    });
    setStatusMessage(`Fila ${safeIndex + 1} insertada.`);
    window.requestAnimationFrame(() => {
      focusCell(focusTarget.row, focusTarget.col, true);
    });
  }

  function performInsertCol(insertIndex: number) {
    commitPendingCellEdit();
    const {
      grid: currentGrid,
      cellIds: currentCellIds,
      colIds: currentColIds,
      safeActiveCell: currentActive,
      onChange: notify,
    } = latestRef.current;
    const currentCols = currentGrid[0]?.length ?? 1;
    if (currentCols >= MAX_MATRIX_DIM) {
      setStatusMessage(`El máximo es ${MAX_MATRIX_DIM} columnas.`);
      return;
    }

    const safeIndex = Math.max(0, Math.min(currentCols, insertIndex));
    const before = captureSnapshot();
    const nextId = createCellIdGenerator(currentCellIds);
    const nextGrid = insertColAt(currentGrid, safeIndex, () => '0');
    const nextCellIds = insertColAt(currentCellIds, safeIndex, () => nextId());
    const nextColIds = [...currentColIds];
    nextColIds.splice(safeIndex, 0, createNextAxisId(currentColIds, 'k-'));

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextCellIds);
    setColIds(nextColIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.colIds = nextColIds;
    notify(nextGrid);
    syncLocalValidation(nextGrid);
    clearSelection();

    const focusTarget: CellCoord = {
      row: Math.min(currentActive.row, nextGrid.length - 1),
      col: safeIndex,
    };
    setActiveCell(focusTarget);
    triggerPasteFlash({
      startRow: 0,
      endRow: nextGrid.length - 1,
      startCol: safeIndex,
      endCol: safeIndex,
    });
    setStatusMessage(`Columna ${safeIndex + 1} insertada.`);
    window.requestAnimationFrame(() => {
      focusCell(focusTarget.row, focusTarget.col, true);
    });
  }

  function performClearRange(range: CellRange, focusAfter?: CellCoord) {
    commitPendingCellEdit();
    const before = captureSnapshot();
    const cleared = clearRangeToZero(latestRef.current.grid, range);
    pushUndoSnapshot(before, cleared);
    latestRef.current.grid = cleared;
    latestRef.current.onChange(cleared);
    syncLocalValidation(cleared);
    const isSingle = range.startRow === range.endRow && range.startCol === range.endCol;
    setStatusMessage(isSingle ? 'Valor borrado.' : 'Rango reiniciado a cero.');
    if (focusAfter) {
      window.requestAnimationFrame(() => {
        focusCell(focusAfter.row, focusAfter.col, true);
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

  // Efecto para enfocar el menú contextual al abrirse y cerrarlo al hacer clic fuera.
  useEffect(() => {
    if (!contextMenu) return;

    const frame = window.requestAnimationFrame(() => {
      const firstEnabled = contextMenuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])',
      );
      firstEnabled?.focus();
    });

    const handlePointerDown = (event: PointerEvent) => {
      if (
        contextMenuRef.current &&
        event.target instanceof Node &&
        contextMenuRef.current.contains(event.target)
      ) {
        return;
      }
      setContextMenu(null);
    };

    const handleClose = () => setContextMenu(null);

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleClose);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleClose);
    };
  }, [contextMenu]);

  function openContextMenuAt(x: number, y: number, targetRange: CellRange, returnFocus: CellCoord) {
    setContextMenu({ x, y, targetRange, returnFocus });
  }

  function closeContextMenuAndReturnFocus() {
    if (!contextMenu) return;
    const target = clampCoord(contextMenu.returnFocus, rows, cols);
    setContextMenu(null);
    window.requestAnimationFrame(() => {
      focusCell(target.row, target.col, false);
    });
  }

  function handleCellContextMenu(
    event: ReactMouseEvent<HTMLElement>,
    rowIdx: number,
    colIdx: number,
  ) {
    event.preventDefault();
    const targetRange: CellRange =
      selectedRange !== null && isCellInRange(rowIdx, colIdx, selectedRange)
        ? selectedRange
        : { startRow: rowIdx, endRow: rowIdx, startCol: colIdx, endCol: colIdx };

    if (selectedRange === null || !isCellInRange(rowIdx, colIdx, selectedRange)) {
      setActiveCell({ row: rowIdx, col: colIdx });
      clearSelection();
    }
    openContextMenuAt(event.clientX, event.clientY, targetRange, { row: rowIdx, col: colIdx });
  }

  function handleRowHeaderContextMenu(
    event: ReactMouseEvent<HTMLButtonElement>,
    rowIdx: number,
  ) {
    event.preventDefault();
    const targetRange: CellRange =
      selectedRange !== null &&
      isFullRowSelection(selectedRange, cols) &&
      rowIdx >= selectedRange.startRow &&
      rowIdx <= selectedRange.endRow
        ? selectedRange
        : { startRow: rowIdx, endRow: rowIdx, startCol: 0, endCol: cols - 1 };

    if (
      selectedRange === null ||
      !isFullRowSelection(selectedRange, cols) ||
      rowIdx < selectedRange.startRow ||
      rowIdx > selectedRange.endRow
    ) {
      setActiveCell({ row: rowIdx, col: 0 });
      setSelectionAnchor({ row: rowIdx, col: 0 });
      setSelectionEnd({ row: rowIdx, col: cols - 1 });
    }
    openContextMenuAt(event.clientX, event.clientY, targetRange, { row: rowIdx, col: 0 });
  }

  function handleColHeaderContextMenu(
    event: ReactMouseEvent<HTMLButtonElement>,
    colIdx: number,
  ) {
    event.preventDefault();
    const targetRange: CellRange =
      selectedRange !== null &&
      isFullColSelection(selectedRange, rows) &&
      colIdx >= selectedRange.startCol &&
      colIdx <= selectedRange.endCol
        ? selectedRange
        : { startRow: 0, endRow: rows - 1, startCol: colIdx, endCol: colIdx };

    if (
      selectedRange === null ||
      !isFullColSelection(selectedRange, rows) ||
      colIdx < selectedRange.startCol ||
      colIdx > selectedRange.endCol
    ) {
      setActiveCell({ row: 0, col: colIdx });
      setSelectionAnchor({ row: 0, col: colIdx });
      setSelectionEnd({ row: rows - 1, col: colIdx });
    }
    openContextMenuAt(event.clientX, event.clientY, targetRange, { row: 0, col: colIdx });
  }

  function handleContextMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const menuEl = contextMenuRef.current;
    if (!menuEl) return;

    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeContextMenuAndReturnFocus();
      return;
    }

    const enabledItems = Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
    );
    if (enabledItems.length === 0) return;

    const currentIndex = enabledItems.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % enabledItems.length;
      enabledItems[nextIndex].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIndex =
        currentIndex <= 0 ? enabledItems.length - 1 : currentIndex - 1;
      enabledItems[prevIndex].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      enabledItems[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      enabledItems[enabledItems.length - 1].focus();
    }
  }

  function applyDroppedText(
    plainText: string,
    htmlText: string | undefined,
    anchor: ExternalDropAnchor,
  ) {
    const parsed = parseMatrixInput(plainText, htmlText);
    if (!parsed || !isRecognizableMatrixData(parsed)) {
      setStatusMessage('No reconocimos una matriz en lo que soltaste.');
      return;
    }

    const replaceAll = anchor.kind === 'corner';
    const anchorCoord: CellCoord =
      anchor.kind === 'cell' ? anchor.coord : { row: 0, col: 0 };
    commitPaste(parsed.cells, anchorCoord, replaceAll, 'drop');
    setPasteError(null);
  }

  function handleGridDragEnterCapture(event: ReactDragEvent<HTMLDivElement>) {
    if (dragStateRef.current !== null || !hasExternalDropPayload(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    const resolved = resolveDropAnchor(event.target, event.clientX, event.clientY, idPrefix);
    updateExternalDrop(resolved ?? externalDropRef.current ?? { kind: 'grid' });
  }

  function handleGridDragOverCapture(event: ReactDragEvent<HTMLDivElement>) {
    if (dragStateRef.current !== null || !hasExternalDropPayload(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const resolved = resolveDropAnchor(event.target, event.clientX, event.clientY, idPrefix);
    if (resolved) {
      updateExternalDrop(resolved);
    } else if (externalDropRef.current === null) {
      updateExternalDrop({ kind: 'grid' });
    }
  }

  function handleGridDragLeave(event: ReactDragEvent<HTMLDivElement>) {
    if (externalDropRef.current === null) return;
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    updateExternalDrop(null);
  }

  function handleGridDropCapture(event: ReactDragEvent<HTMLDivElement>) {
    if (dragStateRef.current !== null || !hasExternalDropPayload(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    const anchor =
      resolveDropAnchor(event.target, event.clientX, event.clientY, idPrefix) ??
      externalDropRef.current ?? { kind: 'cell', coord: latestRef.current.safeActiveCell };
    updateExternalDrop(null);

    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      const supportedFile = files.find(isSupportedDropFile);
      if (!supportedFile) {
        setStatusMessage('No reconocimos una matriz en lo que soltaste.');
        return;
      }
      void supportedFile
        .text()
        .then((content) => applyDroppedText(content, undefined, anchor))
        .catch(() => {
          setStatusMessage('No reconocimos una matriz en lo que soltaste.');
        });
      return;
    }

    const plain = event.dataTransfer.getData('text/plain');
    const html = event.dataTransfer.getData('text/html');
    applyDroppedText(plain, html || undefined, anchor);
  }

  function handleEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    // No interceptar Ctrl+Z/Y cuando se edita el área de pegado o un campo externo del encabezado.
    if (event.target instanceof HTMLTextAreaElement) return;
    if (
      event.target instanceof HTMLInputElement &&
      event.target.dataset.matrixInput !== 'true'
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      handleUndo();
      return;
    }
    if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) {
      event.preventDefault();
      handleRedo();
    }
  }

  function handleDimensionChange(nextRows: number, nextCols: number) {
    commitPendingCellEdit();
    const before = captureSnapshot();
    const resized = resizeGrid(grid, nextRows, nextCols);
    const nextCellIds = reconcileCellIds(cellIds, resized.length, resized[0]?.length ?? 1);
    const nextRowIds = reconcileAxisIds(rowIds, resized.length, 'r-');
    const nextColIds = reconcileAxisIds(colIds, resized[0]?.length ?? 1, 'k-');

    pushUndoSnapshot(before, resized);
    setCellIds(nextCellIds);
    setRowIds(nextRowIds);
    setColIds(nextColIds);
    latestRef.current.grid = resized;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.rowIds = nextRowIds;
    latestRef.current.colIds = nextColIds;
    onChange(resized);
    clearSelection();
    syncLocalValidation(resized);
    setStatusMessage(null);
  }

  function handleCellChange(rowIdx: number, colIdx: number, value: string) {
    const existingSession = editSessionRef.current;
    if (
      !existingSession ||
      existingSession.coord.row !== rowIdx ||
      existingSession.coord.col !== colIdx
    ) {
      if (existingSession) {
        pushUndoSnapshot(existingSession.beforeSnapshot, grid);
      }
      editSessionRef.current = {
        coord: { row: rowIdx, col: colIdx },
        beforeSnapshot: {
          grid: cloneGrid(grid),
          cellIds: cloneGrid(cellIds),
          rowIds: [...rowIds],
          colIds: [...colIds],
          activeCell: { row: rowIdx, col: colIdx },
          selectionAnchor: selectionAnchor ? { ...selectionAnchor } : null,
          selectionEnd: selectionEnd ? { ...selectionEnd } : null,
        },
      };
    }

    const next = grid.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : row,
    );
    const activeSession = editSessionRef.current;
    setHasPendingEdit(
      activeSession !== null && !gridsEqual(activeSession.beforeSnapshot.grid, next),
    );
    clearSelection();
    latestRef.current.grid = next;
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
    if (isContextMenuShortcut(event)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const targetRange: CellRange =
        selectedRange !== null &&
        isFullRowSelection(selectedRange, cols) &&
        rowIdx >= selectedRange.startRow &&
        rowIdx <= selectedRange.endRow
          ? selectedRange
          : { startRow: rowIdx, endRow: rowIdx, startCol: 0, endCol: cols - 1 };
      openContextMenuAt(rect.right + 4, rect.top, targetRange, { row: rowIdx, col: 0 });
      return;
    }

    if (isDeleteShortcut(event)) {
      event.preventDefault();
      if (
        selectedRange !== null &&
        isFullRowSelection(selectedRange, cols) &&
        rowIdx >= selectedRange.startRow &&
        rowIdx <= selectedRange.endRow
      ) {
        performDeleteRows(selectedRange.startRow, selectedRange.endRow);
      } else {
        performDeleteRows(rowIdx, rowIdx);
      }
      return;
    }

    if (isInsertShortcut(event)) {
      event.preventDefault();
      performInsertRow(rowIdx);
      return;
    }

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
    if (isContextMenuShortcut(event)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const targetRange: CellRange =
        selectedRange !== null &&
        isFullColSelection(selectedRange, rows) &&
        colIdx >= selectedRange.startCol &&
        colIdx <= selectedRange.endCol
          ? selectedRange
          : { startRow: 0, endRow: rows - 1, startCol: colIdx, endCol: colIdx };
      openContextMenuAt(rect.left, rect.bottom + 4, targetRange, { row: 0, col: colIdx });
      return;
    }

    if (isDeleteShortcut(event)) {
      event.preventDefault();
      if (
        selectedRange !== null &&
        isFullColSelection(selectedRange, rows) &&
        colIdx >= selectedRange.startCol &&
        colIdx <= selectedRange.endCol
      ) {
        performDeleteCols(selectedRange.startCol, selectedRange.endCol);
      } else {
        performDeleteCols(colIdx, colIdx);
      }
      return;
    }

    if (isInsertShortcut(event)) {
      event.preventDefault();
      performInsertCol(colIdx);
      return;
    }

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

    // Tecla Menú o Shift+F10 abre el menú contextual junto a la celda activa.
    if (isContextMenuShortcut(event)) {
      event.preventDefault();
      const rect = input.getBoundingClientRect();
      const targetRange: CellRange =
        selectedRange !== null && isCellInRange(rowIdx, colIdx, selectedRange)
          ? selectedRange
          : { startRow: rowIdx, endRow: rowIdx, startCol: colIdx, endCol: colIdx };
      openContextMenuAt(rect.left + 8, rect.bottom + 4, targetRange, { row: rowIdx, col: colIdx });
      return;
    }

    // Ctrl+- elimina filas o columnas completas seleccionadas.
    if (isDeleteShortcut(event) && selectedRange !== null) {
      const fullRows = isFullRowSelection(selectedRange, cols);
      const fullCols = isFullColSelection(selectedRange, rows);
      if (fullRows && !fullCols) {
        event.preventDefault();
        performDeleteRows(selectedRange.startRow, selectedRange.endRow);
        return;
      }
      if (fullCols && !fullRows) {
        event.preventDefault();
        performDeleteCols(selectedRange.startCol, selectedRange.endCol);
        return;
      }
      if (fullRows && fullCols) {
        event.preventDefault();
        setStatusMessage('La matriz debe conservar al menos 1 fila y 1 columna.');
        return;
      }
    }

    // Ctrl+Shift+= inserta fila o columna según la selección actual.
    if (isInsertShortcut(event)) {
      event.preventDefault();
      const fullRows = isFullRowSelection(selectedRange, cols);
      const fullCols = isFullColSelection(selectedRange, rows);
      if (selectedRange !== null && fullRows && !fullCols) {
        performInsertRow(selectedRange.startRow);
      } else if (selectedRange !== null && fullCols && !fullRows) {
        performInsertCol(selectedRange.startCol);
      } else if (rows < MAX_MATRIX_DIM) {
        performInsertRow(selectedRange ? selectedRange.startRow : rowIdx);
      } else if (cols < MAX_MATRIX_DIM) {
        performInsertCol(selectedRange ? selectedRange.startCol : colIdx);
      } else {
        setStatusMessage(`El máximo es ${MAX_MATRIX_DIM}×${MAX_MATRIX_DIM}.`);
      }
      return;
    }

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

      commitPendingCellEdit();
      const before = captureSnapshot();
      const nextGrid = swapCells(
        latestRef.current.grid,
        { row: rowIdx, col: colIdx },
        { row: targetRow, col: targetCol },
      );
      const nextIds = swapCells(
        latestRef.current.cellIds,
        { row: rowIdx, col: colIdx },
        { row: targetRow, col: targetCol },
      );
      pushUndoSnapshot(before, nextGrid);
      setCellIds(nextIds);
      latestRef.current.grid = nextGrid;
      latestRef.current.cellIds = nextIds;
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
      performClearRange(selectedRange);
      return;
    }

    if (event.key === 'Escape' && selectedRange !== null) {
      event.preventDefault();
      clearSelection();
      return;
    }

    if (event.key === 'ArrowUp' && rowIdx > 0) {
      event.preventDefault();
      commitPendingCellEdit();
      clearSelection();
      setActiveCell({ row: rowIdx - 1, col: colIdx });
      focusCell(rowIdx - 1, colIdx);
      return;
    }

    if (event.key === 'ArrowDown' && rowIdx < rows - 1) {
      event.preventDefault();
      commitPendingCellEdit();
      clearSelection();
      setActiveCell({ row: rowIdx + 1, col: colIdx });
      focusCell(rowIdx + 1, colIdx);
      return;
    }

    if (event.key === 'ArrowLeft' && (allSelected || (selStart === 0 && selEnd === 0))) {
      if (colIdx > 0) {
        event.preventDefault();
        commitPendingCellEdit();
        clearSelection();
        setActiveCell({ row: rowIdx, col: colIdx - 1 });
        focusCell(rowIdx, colIdx - 1);
      } else if (rowIdx > 0) {
        event.preventDefault();
        commitPendingCellEdit();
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
        commitPendingCellEdit();
        clearSelection();
        setActiveCell({ row: rowIdx, col: colIdx + 1 });
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < rows - 1) {
        event.preventDefault();
        commitPendingCellEdit();
        clearSelection();
        setActiveCell({ row: rowIdx + 1, col: 0 });
        focusCell(rowIdx + 1, 0);
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      commitPendingCellEdit();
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
    commitPendingCellEdit();
    const before = captureSnapshot();
    const zeros = createZeroGrid(rows, cols);
    pushUndoSnapshot(before, zeros);
    latestRef.current.grid = zeros;
    onChange(zeros);
    clearSelection();
    clearLocalValidation();
    setStatusMessage('Celdas reiniciadas a cero.');
  }

  function loadMatrix(values: number[][], message: string) {
    commitPendingCellEdit();
    const before = captureSnapshot();
    const nextGrid = matrixToGrid(values);
    const nextRows = nextGrid.length;
    const nextCols = nextGrid[0]?.length ?? 1;
    const nextCellIds = reconcileCellIds(cellIds, nextRows, nextCols);
    const nextRowIds = reconcileAxisIds(rowIds, nextRows, 'r-');
    const nextColIds = reconcileAxisIds(colIds, nextCols, 'k-');

    pushUndoSnapshot(before, nextGrid);
    setCellIds(nextCellIds);
    setRowIds(nextRowIds);
    setColIds(nextColIds);
    latestRef.current.grid = nextGrid;
    latestRef.current.cellIds = nextCellIds;
    latestRef.current.rowIds = nextRowIds;
    latestRef.current.colIds = nextColIds;
    onChange(nextGrid);
    clearSelection();
    clearLocalValidation();
    setPasteError(null);
    setStatusMessage(message);
  }

  useImperativeHandle(ref, () => ({ loadMatrix }));

  function handleApplyPreset(values: number[][], displayLabel: string, displayShape: string) {
    loadMatrix(values, `Ejemplo ${displayLabel} ${displayShape} cargado.`);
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
  const canUndo = history.past.length > 0 || hasPendingEdit;
  const canRedo = history.future.length > 0;

  const contextMenuPosition = useMemo(() => {
    if (!contextMenu) return null;
    const maxX = Math.max(8, window.innerWidth - CONTEXT_MENU_EST_WIDTH - 8);
    const maxY = Math.max(8, window.innerHeight - CONTEXT_MENU_EST_HEIGHT - 8);
    return {
      left: Math.max(8, Math.min(contextMenu.x, maxX)),
      top: Math.max(8, Math.min(contextMenu.y, maxY)),
    };
  }, [contextMenu]);

  return (
    <div
      ref={editorRootRef}
      onKeyDown={handleEditorKeyDown}
      className="flex flex-col gap-2.5"
    >
      {/* Cabecera: título o nombre, dimensiones y utilidades compactas */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {headerLeading ??
            (!compact && (
              <h2 className="font-title text-title-md text-on-surface">{title}</h2>
            ))}
          <span className="font-mono-tabular rounded-full bg-secondary-container px-2 py-0.5 text-mono-sm text-on-secondary-container">
            {rows}×{cols}
          </span>
          <InfoHint
            topic="Atajos del editor"
            text="Pega o arrastra datos desde Excel, CSV o texto. Arrastra celdas, filas o columnas para intercambiarlas. Clic derecho para insertar o eliminar. Ctrl+Z deshace."
            align="start"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Deshacer (Ctrl+Z)"
            aria-label="Deshacer"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <UndoIcon className="h-3.5 w-3.5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Rehacer (Ctrl+Y)"
            aria-label="Rehacer"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <RedoIcon className="h-3.5 w-3.5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPasteOpen((open) => !open);
              setPasteError(null);
            }}
            aria-expanded={pasteOpen}
            title="Pegar datos"
            aria-label={`Pegar datos en ${title}`}
            className={`inline-flex h-7 items-center justify-center gap-1 rounded-full border px-2 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
              pasteOpen
                ? 'border-primary bg-primary text-on-primary'
                : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary'
            }`}
          >
            <ClipboardIcon className="h-3.5 w-3.5 shrink-0" />
            <span className={compact ? 'sr-only' : 'hidden sm:inline'}>Pegar</span>
          </button>

          <button
            type="button"
            onClick={handleCopyJson}
            title="Copiar JSON"
            aria-label={`Copiar JSON de ${title}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-primary hover:text-primary cursor-pointer"
          >
            <CopyIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClearZeros}
            title="Reiniciar a ceros"
            aria-label={`Reiniciar ${title} a ceros`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors duration-150 hover:border-error hover:text-error cursor-pointer"
          >
            <ResetIcon className="h-3.5 w-3.5" />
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
                onClick={() => handleApplyPreset(preset.values, displayLabel, displayShape)}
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

      {/* Grilla de celdas con cabeceras discretas, corchetes matriciales y zona de soltado externo */}
      <div
        onDragEnterCapture={handleGridDragEnterCapture}
        onDragOverCapture={handleGridDragOverCapture}
        onDragLeave={handleGridDragLeave}
        onDropCapture={handleGridDropCapture}
        className="relative"
      >
        <AnimatePresence>
          {externalDrop && (
            <motion.div
              key={`${idPrefix}-external-drop-pill`}
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.14, ease: 'easeOut' }}
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border border-primary bg-surface-container-lowest/95 px-3 py-1 font-label text-label-sm text-primary shadow-elevated backdrop-blur-sm"
            >
              Suelta para colocar los datos aquí
            </motion.div>
          )}
        </AnimatePresence>

        <div
          className={`overflow-x-auto rounded-md border bg-surface-container-low p-2.5 transition-colors duration-150 ${
            externalDrop ? 'border-primary ring-2 ring-primary/20' : 'border-outline-variant'
          } ${isSelectingRange || isDragging ? 'select-none' : ''}`}
        >
          <motion.div
            layout={reducedMotion ? false : true}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
            className="matrix-brackets min-w-full"
          >
            <div
              role="grid"
              aria-label={`Celdas de ${title}`}
              className="grid gap-1"
              style={{
                gridTemplateColumns: `2.25rem repeat(${cols}, minmax(${compact ? '3.75rem' : '4.25rem'}, 1fr))`,
              }}
            >
              {/* Cabecera superior: esquina para seleccionar todo y columnas C1..Cn */}
              <div role="row" className="contents">
                <div role="columnheader" className="flex items-center justify-center">
                  <button
                    type="button"
                    data-matrix-select-all="true"
                    data-matrix-id={idPrefix}
                    onClick={selectAllCells}
                    title="Seleccionar toda la matriz (Ctrl+A)"
                    aria-label={`Seleccionar toda la matriz ${title}`}
                    className={`inline-flex h-6 w-full items-center justify-center rounded-sm border text-[10px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                      externalDrop?.kind === 'corner'
                        ? 'border-primary bg-primary-container/20 text-primary ring-2 ring-primary/35'
                        : 'border-outline-variant/60 bg-surface-container text-on-surface-variant hover:border-secondary hover:bg-secondary-container hover:text-on-secondary-container'
                    }`}
                  >
                    ⊞
                  </button>
                </div>
                {Array.from({ length: cols }, (_, colIdx) => {
                  const colId = colIds[colIdx] ?? `col-fallback-${colIdx}`;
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
                    <motion.div
                      key={colId}
                      role="columnheader"
                      layout={reducedMotion ? false : 'position'}
                      initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.18, ease: [0.2, 0, 0, 1] }
                      }
                      className="group/colhdr relative flex"
                    >
                      <button
                        ref={(el) => {
                          if (el) {
                            colHeaderRefs.current.set(colIdx, el);
                          }
                          return () => {
                            if (el && colHeaderRefs.current.get(colIdx) === el) {
                              colHeaderRefs.current.delete(colIdx);
                            }
                          };
                        }}
                        type="button"
                        tabIndex={colIdx === 0 ? 0 : -1}
                        data-matrix-col-header="true"
                        data-matrix-id={idPrefix}
                        data-col={colIdx}
                        onPointerDown={(event) => handleHeaderPointerDown(event, 'col', colIdx)}
                        onKeyDown={(event) => handleColHeaderKeyDown(event, colIdx)}
                        onContextMenu={(event) => handleColHeaderContextMenu(event, colIdx)}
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
                      {cols > MIN_MATRIX_DIM && (
                        <button
                          type="button"
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={() => performDeleteCols(colIdx, colIdx)}
                          title={`Eliminar columna ${colIdx + 1}`}
                          aria-label={`Eliminar columna ${colIdx + 1}`}
                          className="pointer-events-none absolute right-0.5 top-1/2 z-10 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant opacity-0 shadow-card transition-all duration-150 hover:border-error hover:bg-error-container hover:text-on-error-container focus:pointer-events-auto focus:opacity-100 group-hover/colhdr:pointer-events-auto group-hover/colhdr:opacity-100 group-focus-within/colhdr:pointer-events-auto group-focus-within/colhdr:opacity-100 cursor-pointer"
                        >
                          <CloseIcon className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </motion.div>
                  );
                })}
              </div>

              {/* Filas de datos con cabecera F1..Fn y celdas editables */}
              {grid.map((row, rowIdx) => {
                const rowId = rowIds[rowIdx] ?? `row-fallback-${rowIdx}`;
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
                  <div key={rowId} role="row" className="contents">
                    <motion.div
                      role="rowheader"
                      layout={reducedMotion ? false : 'position'}
                      initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.18, ease: [0.2, 0, 0, 1] }
                      }
                      className="group/rowhdr relative flex items-stretch"
                    >
                      <button
                        ref={(el) => {
                          if (el) {
                            rowHeaderRefs.current.set(rowIdx, el);
                          }
                          return () => {
                            if (el && rowHeaderRefs.current.get(rowIdx) === el) {
                              rowHeaderRefs.current.delete(rowIdx);
                            }
                          };
                        }}
                        type="button"
                        tabIndex={rowIdx === 0 ? 0 : -1}
                        data-matrix-row-header="true"
                        data-matrix-id={idPrefix}
                        data-row={rowIdx}
                        onPointerDown={(event) => handleHeaderPointerDown(event, 'row', rowIdx)}
                        onKeyDown={(event) => handleRowHeaderKeyDown(event, rowIdx)}
                        onContextMenu={(event) => handleRowHeaderContextMenu(event, rowIdx)}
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
                      {rows > MIN_MATRIX_DIM && (
                        <button
                          type="button"
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={() => performDeleteRows(rowIdx, rowIdx)}
                          title={`Eliminar fila ${rowIdx + 1}`}
                          aria-label={`Eliminar fila ${rowIdx + 1}`}
                          className="pointer-events-none absolute -right-1 -top-1 z-10 inline-flex h-4 w-4 items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant opacity-0 shadow-card transition-all duration-150 hover:border-error hover:bg-error-container hover:text-on-error-container focus:pointer-events-auto focus:opacity-100 group-hover/rowhdr:pointer-events-auto group-hover/rowhdr:opacity-100 group-focus-within/rowhdr:pointer-events-auto group-focus-within/rowhdr:opacity-100 cursor-pointer"
                        >
                          <CloseIcon className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </motion.div>

                    {row.map((cellValue, colIdx) => {
                      const cellKey = `${rowIdx}-${colIdx}`;
                      const cellId = cellIds[rowIdx]?.[colIdx] ?? `fallback-${cellKey}`;
                      const isInvalid =
                        (invalidKeys?.has(cellKey) ?? false) || localInvalidKeys.has(cellKey);
                      const isSelected = isCellInRange(rowIdx, colIdx, selectedRange);
                      const isFlashing = isCellInRange(rowIdx, colIdx, pasteFlashRange);
                      const isSwapped = swapHighlightKeys.has(cellKey);
                      const isExternalDropAnchor =
                        externalDrop?.kind === 'cell' &&
                        externalDrop.coord.row === rowIdx &&
                        externalDrop.coord.col === colIdx;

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
                      } else if (isExternalDropAnchor) {
                        cellToneClass =
                          'border-primary bg-primary-container/15 text-on-surface ring-2 ring-primary/35';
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
                          onContextMenu={(event) => handleCellContextMenu(event, rowIdx, colIdx)}
                          layout={reducedMotion ? false : 'position'}
                          initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                          animate={{
                            opacity: isDragSource ? 0.5 : 1,
                            scale: 1,
                          }}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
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
                              data-matrix-input="true"
                              value={cellValue}
                              aria-label={`${title}, fila ${rowIdx + 1}, columna ${colIdx + 1}`}
                              aria-invalid={isInvalid}
                              onPointerDown={(event) => handleCellPointerDown(event, rowIdx, colIdx)}
                              onChange={(event) =>
                                handleCellChange(rowIdx, colIdx, event.target.value)
                              }
                              onBlur={commitPendingCellEdit}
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
                              className={`font-mono-tabular w-full rounded-input border py-1.5 pl-4 pr-1.5 text-right text-mono-sm transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${cellToneClass} ${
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
      </div>

      {/* Aviso de validación inmediato tras pegar celdas no numéricas */}
      {effectiveValidationMessage && (
        <p role="alert" className="font-body text-body-sm text-error">
          {effectiveValidationMessage}
        </p>
      )}

      {/* Región accesible de anuncios y acción de deshacer cuando aplica */}
      {statusNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
          <span role="status" aria-live="polite" className="font-medium text-secondary">
            {statusNotice.text}
          </span>
          {statusNotice.canUndo && canUndo && (
            <button
              type="button"
              onClick={handleUndo}
              className="rounded-full border border-primary/35 bg-surface-container-lowest px-2.5 py-0.5 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-primary hover:text-on-primary cursor-pointer"
            >
              Deshacer
            </button>
          )}
        </div>
      )}

      {/* Menú contextual accesible para acciones de fila, columna y rango */}
      {contextMenu && contextMenuPosition && (() => {
        const range = contextMenu.targetRange;
        const selectedRowCount = range.endRow - range.startRow + 1;
        const selectedColCount = range.endCol - range.startCol + 1;
        const canDeleteRows = rows - selectedRowCount >= MIN_MATRIX_DIM;
        const canDeleteCols = cols - selectedColCount >= MIN_MATRIX_DIM;
        const canInsertRow = rows < MAX_MATRIX_DIM;
        const canInsertCol = cols < MAX_MATRIX_DIM;

        const items: Array<{
          id: string;
          label: string;
          disabled: boolean;
          danger?: boolean;
          dividerBefore?: boolean;
          onSelect: () => void;
        }> = [
          {
            id: 'clear',
            label: 'Borrar valores',
            disabled: false,
            onSelect: () => performClearRange(range, contextMenu.returnFocus),
          },
          {
            id: 'insert-row-above',
            label: 'Insertar fila arriba',
            disabled: !canInsertRow,
            dividerBefore: true,
            onSelect: () => performInsertRow(range.startRow),
          },
          {
            id: 'insert-row-below',
            label: 'Insertar fila abajo',
            disabled: !canInsertRow,
            onSelect: () => performInsertRow(range.endRow + 1),
          },
          {
            id: 'insert-col-left',
            label: 'Insertar columna a la izquierda',
            disabled: !canInsertCol,
            onSelect: () => performInsertCol(range.startCol),
          },
          {
            id: 'insert-col-right',
            label: 'Insertar columna a la derecha',
            disabled: !canInsertCol,
            onSelect: () => performInsertCol(range.endCol + 1),
          },
          {
            id: 'delete-rows',
            label: 'Eliminar filas seleccionadas',
            disabled: !canDeleteRows,
            danger: true,
            dividerBefore: true,
            onSelect: () => performDeleteRows(range.startRow, range.endRow),
          },
          {
            id: 'delete-cols',
            label: 'Eliminar columnas seleccionadas',
            disabled: !canDeleteCols,
            danger: true,
            onSelect: () => performDeleteCols(range.startCol, range.endCol),
          },
        ];

        return (
          <div
            ref={contextMenuRef}
            role="menu"
            aria-label={`Acciones de ${title}`}
            tabIndex={-1}
            onKeyDown={handleContextMenuKeyDown}
            style={{ left: contextMenuPosition.left, top: contextMenuPosition.top }}
            className="fixed z-50 max-h-[calc(100vh-16px)] w-64 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-lowest p-1.5 shadow-elevated"
          >
            {items.map((item) => (
              <div key={item.id}>
                {item.dividerBefore && (
                  <div
                    role="separator"
                    className="my-1 border-t border-outline-variant/60"
                  />
                )}
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item.disabled}
                  onClick={() => {
                    setContextMenu(null);
                    item.onSelect();
                  }}
                  className={`flex w-full items-center rounded-sm px-2.5 py-1.5 text-left font-body text-body-sm transition-colors duration-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
                    item.danger
                      ? 'text-error hover:bg-error-container/60 focus:bg-error-container/60'
                      : 'text-on-surface hover:bg-surface-container focus:bg-surface-container'
                  }`}
                >
                  {item.label}
                </button>
              </div>
            ))}
          </div>
        );
      })()}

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
