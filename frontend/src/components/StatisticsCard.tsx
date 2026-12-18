import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react';
import type { NamedMatrix, StatisticsResponse } from '../api/types';
import {
  formatFullPrecision,
  formatMatrixNumber,
  formatStatValue,
  isExactZero,
} from '../utils/matrix';
import { ChartBarIcon, CheckCircleIcon, PlayIcon } from './Icons';

interface StatisticsCardProps {
  statistics: StatisticsResponse;
  title?: string;
  matrices?: NamedMatrix[];
}

type CalculationPhase = 'idle' | 'scanning' | 'diagonal' | 'done';

interface FlattenedCell {
  matrixIndex: number;
  matrixName: string;
  row: number;
  col: number;
  value: number;
}

interface RunningMetrics {
  max: number;
  min: number;
  sum: number;
  average: number;
  count: number;
  batchStartIndex: number;
  visitedEndIndex: number;
}

const CELL_STEP_MS = 60;
/** Mantiene el recorrido completo en torno a 4 s como máximo incluyendo la fase diagonal. */
const MAX_SCAN_FRAMES = 54;
const DIAGONAL_PHASE_MS = 750;

const SCAN_CELL_VARIANTS: Variants = {
  pending: (reduced: boolean) => ({
    backgroundColor: '#FFFFFF',
    borderColor: '#C3C6D5',
    color: '#424653',
    scale: 1,
    transition: { duration: reduced ? 0 : 0.1 },
  }),
  active: (reduced: boolean) => ({
    backgroundColor: '#C2E8FF',
    borderColor: '#003F97',
    color: '#003549',
    scale: reduced ? 1 : 1.05,
    transition: { duration: reduced ? 0 : 0.1 },
  }),
  visited: (reduced: boolean) => ({
    backgroundColor: '#EFF2FA',
    borderColor: '#C3C6D5',
    color: '#191B22',
    scale: 1,
    transition: { duration: reduced ? 0 : 0.12 },
  }),
};

function flattenMatrices(matrices: NamedMatrix[] | undefined): FlattenedCell[] {
  if (!matrices || matrices.length === 0) return [];
  const cells: FlattenedCell[] = [];
  for (let m = 0; m < matrices.length; m++) {
    const matrix = matrices[m];
    for (let r = 0; r < matrix.values.length; r++) {
      const row = matrix.values[r];
      for (let c = 0; c < row.length; c++) {
        cells.push({
          matrixIndex: m,
          matrixName: matrix.name,
          row: r,
          col: c,
          value: row[c],
        });
      }
    }
  }
  return cells;
}

/**
 * Muestra las métricas globales (máximo, mínimo, promedio, suma, elementos y detección
 * diagonal) con un recorrido animado opcional y el desglose tabular por matriz.
 */
export function StatisticsCard({
  statistics,
  title = 'Estadísticas',
  matrices,
}: StatisticsCardProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [phase, setPhase] = useState<CalculationPhase>('idle');
  const [running, setRunning] = useState<RunningMetrics | null>(null);
  const timerRef = useRef<number | null>(null);

  const flattenedCells = useMemo(() => flattenMatrices(matrices), [matrices]);
  const totalCells = flattenedCells.length;
  const canAnimate = totalCells > 0;
  const isAnimating = phase === 'scanning' || phase === 'diagonal';

  // Índice inicial de cada matriz dentro de flattenedCells para resaltar la celda actual en O(1).
  const matrixOffsets = useMemo(() => {
    const offsets: number[] = [];
    let cursor = 0;
    for (const matrix of matrices ?? []) {
      offsets.push(cursor);
      for (const row of matrix.values) {
        cursor += row.length;
      }
    }
    return offsets;
  }, [matrices]);

  function clearActiveTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  useEffect(() => {
    clearActiveTimer();
    setPhase('idle');
    setRunning(null);
    return clearActiveTimer;
  }, [statistics]);

  useEffect(() => {
    if (!isAnimating) return;

    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) {
        return;
      }
      event.preventDefault();
      clearActiveTimer();
      setRunning(null);
      setPhase('done');
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [isAnimating]);

  function handleStartCalculation() {
    if (!canAnimate) return;
    clearActiveTimer();

    const batchSize = Math.max(1, Math.ceil(totalCells / MAX_SCAN_FRAMES));
    let cursor = 0;
    let currentMax = -Infinity;
    let currentMin = Infinity;
    let currentSum = 0;

    setPhase('scanning');

    const advanceFrame = () => {
      const batchStart = cursor;
      const batchEnd = Math.min(totalCells - 1, cursor + batchSize - 1);

      for (let i = batchStart; i <= batchEnd; i++) {
        const val = flattenedCells[i].value;
        if (val > currentMax) currentMax = val;
        if (val < currentMin) currentMin = val;
        currentSum += val;
      }

      const visitedCount = batchEnd + 1;
      setRunning({
        max: currentMax,
        min: currentMin,
        sum: currentSum,
        average: currentSum / visitedCount,
        count: visitedCount,
        batchStartIndex: batchStart,
        visitedEndIndex: batchEnd,
      });

      cursor = visitedCount;
      if (cursor < totalCells) {
        timerRef.current = window.setTimeout(advanceFrame, CELL_STEP_MS);
      } else {
        timerRef.current = window.setTimeout(() => {
          setRunning(null);
          setPhase('diagonal');
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            setPhase('done');
          }, DIAGONAL_PHASE_MS);
        }, CELL_STEP_MS);
      }
    };

    advanceFrame();
  }

  function handleSkipToResult() {
    clearActiveTimer();
    setRunning(null);
    setPhase('done');
  }

  // Solo durante el recorrido se muestran acumulados parciales; al terminar
  // o en reposo siempre se muestran los valores exactos devueltos por el servidor.
  const showingLiveScan = phase === 'scanning' && running !== null;
  const displayedMax = showingLiveScan ? running.max : statistics.global.max;
  const displayedMin = showingLiveScan ? running.min : statistics.global.min;
  const displayedAvg = showingLiveScan ? running.average : statistics.global.average;
  const displayedSum = showingLiveScan ? running.sum : statistics.global.sum;
  const displayedCount = showingLiveScan ? running.count : statistics.global.count;

  const globalMetrics = [
    {
      label: 'Máximo',
      value: displayedMax,
      formatted: formatStatValue(displayedMax),
    },
    {
      label: 'Mínimo',
      value: displayedMin,
      formatted: formatStatValue(displayedMin),
    },
    {
      label: 'Promedio',
      value: displayedAvg,
      formatted: formatStatValue(displayedAvg),
    },
    {
      label: 'Suma total',
      value: displayedSum,
      formatted: formatStatValue(displayedSum),
    },
    {
      label: 'Elementos',
      value: displayedCount,
      formatted: showingLiveScan
        ? `${displayedCount.toLocaleString('es-PE')} / ${totalCells.toLocaleString('es-PE')}`
        : displayedCount.toLocaleString('es-PE'),
    },
  ];

  const activeCell =
    showingLiveScan && running !== null ? flattenedCells[running.visitedEndIndex] : null;
  const activeMatrix =
    activeCell && matrices ? matrices[activeCell.matrixIndex] ?? null : null;
  const activeMatrixOffset = activeCell ? (matrixOffsets[activeCell.matrixIndex] ?? 0) : 0;
  const scanProgressPercent =
    showingLiveScan && running !== null && totalCells > 0
      ? (running.count / totalCells) * 100
      : 100;

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
      aria-label={title}
      className="flex flex-col gap-5 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary-container text-on-secondary-container"
            aria-hidden="true"
          >
            <ChartBarIcon className="h-4 w-4" />
          </div>
          <h3 className="font-headline text-headline-md text-on-surface">{title}</h3>
          {phase === 'done' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
              <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Listo</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAnimate &&
            (isAnimating ? (
              <button
                type="button"
                onClick={handleSkipToResult}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:bg-surface-container-low cursor-pointer"
              >
                <span>Ver resultado</span>
              </button>
            ) : (
              <motion.button
                type="button"
                onClick={handleStartCalculation}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary-container px-3 py-1 font-label text-label-sm text-on-secondary-container transition-colors duration-150 hover:bg-secondary hover:text-on-secondary cursor-pointer"
              >
                <PlayIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{phase === 'done' ? 'Repetir cálculo' : 'Ver cálculo'}</span>
              </motion.button>
            ))}

          {phase === 'scanning' ? (
            <span className="rounded-full bg-surface-container px-3 py-1 font-label text-label-sm text-on-surface-variant">
              Recorriendo valores...
            </span>
          ) : phase === 'diagonal' ? (
            <span className="rounded-full bg-warning-container px-3 py-1 font-label text-label-sm text-on-warning-container">
              Verificando diagonal...
            </span>
          ) : statistics.anyDiagonal ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container">
              <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Diagonal: {statistics.diagonalMatrices.join(', ')}</span>
            </span>
          ) : (
            <span className="rounded-full bg-surface-container px-3 py-1 font-label text-label-sm text-on-surface-variant">
              Ninguna matriz es diagonal
            </span>
          )}
        </div>
      </header>

      {/* Panel temporal del recorrido en vivo y verificación de diagonal */}
      <AnimatePresence>
        {isAnimating && (
          <motion.div
            key="stats-walkthrough"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={reducedMotion ? { duration: 0.1 } : { duration: 0.18, ease: 'easeOut' }}
            aria-live="polite"
            className="flex flex-col gap-3 rounded-md border border-secondary/35 bg-surface-container-low p-4"
          >
            {showingLiveScan && activeCell && activeMatrix && running ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-secondary-container px-2.5 py-0.5 font-label text-label-sm text-on-secondary-container">
                      Matriz {activeCell.matrixName}
                    </span>
                    <span className="font-body text-body-sm text-on-surface">
                      Celda [{activeCell.row + 1}, {activeCell.col + 1}] ={' '}
                      <strong className="font-mono-tabular">
                        {formatMatrixNumber(activeCell.value, 4)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-mono-sm text-on-surface-variant">
                      {running.count} de {totalCells}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant">
                      Esc para ver resultado
                    </span>
                  </div>
                </div>

                <div
                  aria-hidden="true"
                  className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container"
                >
                  <motion.div
                    initial={false}
                    animate={{ width: `${scanProgressPercent}%` }}
                    transition={reducedMotion ? { duration: 0 } : { duration: 0.08 }}
                    className="h-full rounded-full bg-primary"
                  />
                </div>

                <div className="overflow-x-auto">
                  <div
                    className="inline-grid gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(1, activeMatrix.values[0]?.length ?? 1)}, minmax(3.5rem, 1fr))`,
                    }}
                  >
                    {activeMatrix.values.map((row, rowIdx) => {
                      const rowCols = row.length;
                      return row.map((cellValue, colIdx) => {
                        const globalIdx = activeMatrixOffset + rowIdx * rowCols + colIdx;
                        const state =
                          globalIdx >= running.batchStartIndex &&
                          globalIdx <= running.visitedEndIndex
                            ? 'active'
                            : globalIdx < running.batchStartIndex
                              ? 'visited'
                              : 'pending';

                        return (
                          <motion.div
                            key={`${activeCell.matrixIndex}-${rowIdx}-${colIdx}`}
                            variants={SCAN_CELL_VARIANTS}
                            initial={false}
                            animate={state}
                            custom={reducedMotion}
                            className={`font-mono-tabular rounded-sm border px-2 py-1 text-right text-mono-sm ${
                              state === 'active' ? 'font-semibold' : ''
                            }`}
                          >
                            {formatMatrixNumber(cellValue, 4)}
                          </motion.div>
                        );
                      });
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-warning-container px-2.5 py-0.5 font-label text-label-sm text-on-warning-container">
                      Verificación de diagonal
                    </span>
                    <span className="font-body text-body-sm text-on-surface">
                      Revisando si todas las celdas fuera de la diagonal principal son 0.
                    </span>
                  </div>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Esc para ver resultado
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(matrices ?? []).map((matrix, mIdx) => {
                    const rows = matrix.values.length;
                    const cols = matrix.values[0]?.length ?? 0;
                    const isSquare = rows === cols;
                    const serverEntry = statistics.byMatrix[mIdx];
                    const isDiag = serverEntry?.isDiagonal ?? false;

                    return (
                      <div
                        key={`diag-${matrix.name}-${mIdx}`}
                        className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface-container-lowest p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-mono-sm font-semibold text-primary">
                            {matrix.name} ({rows}×{cols})
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-label text-label-sm ${
                              isDiag
                                ? 'bg-success-container text-on-success-container'
                                : 'bg-surface-container text-on-surface-variant'
                            }`}
                          >
                            {isDiag ? 'Diagonal' : isSquare ? 'No diagonal' : 'No cuadrada'}
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <div
                            className="inline-grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${Math.max(1, cols)}, minmax(3rem, 1fr))`,
                            }}
                          >
                            {matrix.values.map((row, rIdx) =>
                              row.map((val, cIdx) => {
                                const offDiagonal = rIdx !== cIdx;
                                let tone =
                                  'border-outline-variant bg-surface-container-lowest text-on-surface';
                                if (offDiagonal && isSquare) {
                                  tone = isExactZero(val)
                                    ? 'border-success bg-success-container text-on-success-container font-medium'
                                    : 'border-warning bg-warning-container text-on-warning-container font-semibold';
                                } else if (offDiagonal) {
                                  tone =
                                    'border-warning/40 bg-warning-container/45 text-on-warning-container';
                                }

                                return (
                                  <div
                                    key={`dcell-${mIdx}-${rIdx}-${cIdx}`}
                                    className={`font-mono-tabular rounded-sm border px-1.5 py-0.5 text-right text-mono-sm ${tone}`}
                                  >
                                    {formatMatrixNumber(val, 4)}
                                  </div>
                                );
                              }),
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tarjetas de métricas globales */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {globalMetrics.map((item) => (
          <div
            key={item.label}
            title={formatFullPrecision(item.value)}
            className={`rounded-md border p-3.5 transition-colors duration-150 ${
              showingLiveScan
                ? 'border-secondary/50 bg-secondary-container/25'
                : 'border-outline-variant bg-surface-container-low'
            }`}
          >
            <p className="font-label text-label-sm text-on-surface-variant">{item.label}</p>
            <p className="font-mono-tabular mt-1 truncate text-title-md text-on-surface">
              {item.formatted}
            </p>
          </div>
        ))}

        <div
          className={`rounded-md border p-3.5 transition-colors duration-150 ${
            phase === 'diagonal'
              ? 'border-warning/50 bg-warning-container/50 text-on-warning-container'
              : !showingLiveScan && statistics.anyDiagonal
                ? 'border-success/40 bg-success-container/50 text-on-success-container'
                : 'border-outline-variant bg-surface-container-low text-on-surface'
          }`}
        >
          <p className="font-label text-label-sm opacity-80">Matriz diagonal</p>
          <div className="mt-1 flex items-center gap-1.5">
            {!isAnimating && statistics.anyDiagonal && (
              <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />
            )}
            <p className="font-title text-title-md">
              {phase === 'scanning'
                ? 'Por verificar'
                : phase === 'diagonal'
                  ? 'Verificando...'
                  : statistics.anyDiagonal
                    ? 'Sí'
                    : 'No'}
            </p>
          </div>
          {!isAnimating && statistics.anyDiagonal && (
            <p className="mt-0.5 truncate font-mono-tabular text-mono-sm opacity-85">
              {statistics.diagonalMatrices.join(', ')}
            </p>
          )}
        </div>
      </div>

      {/* Desglose tabular por matriz */}
      <div className="flex flex-col gap-2">
        <h4 className="font-label text-label-md text-on-surface-variant">Desglose por matriz</h4>
        <div className="overflow-x-auto rounded-md border border-outline-variant">
          <table className="w-full min-w-[520px] border-collapse text-left">
            <thead className="border-b border-outline-variant bg-surface-container-low">
              <tr className="font-label text-label-sm uppercase text-on-surface-variant">
                <th scope="col" className="px-4 py-2.5">
                  Matriz
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Forma
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Máximo
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Mínimo
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Promedio
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Suma
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Diagonal
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant font-mono-tabular text-mono-sm text-on-surface">
              {statistics.byMatrix.map((entry, idx) => (
                <tr
                  key={`${entry.name}-${idx}`}
                  className="transition-colors hover:bg-surface-container-low/60"
                >
                  <th scope="row" className="px-4 py-2.5 font-semibold text-primary">
                    {entry.name}
                  </th>
                  <td className="px-4 py-2.5 text-on-surface-variant">
                    {entry.rows}×{entry.columns}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.max)}>
                    {formatStatValue(entry.max)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.min)}>
                    {formatStatValue(entry.min)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.average)}>
                    {formatStatValue(entry.average)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.sum)}>
                    {formatStatValue(entry.sum)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {entry.isDiagonal ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                        <CheckCircleIcon className="h-3 w-3 shrink-0" />
                        <span>Sí</span>
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-surface-container px-2.5 py-0.5 font-label text-label-sm text-on-surface-variant">
                        No
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.section>
  );
}
