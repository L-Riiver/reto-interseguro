import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { RotateResponse } from '../api/types';
import { formatFullPrecision, formatMatrixNumber } from '../utils/matrix';
import {
  ArrowRightIcon,
  CheckCircleIcon,
  DownloadIcon,
  PlayIcon,
  RotateCwIcon,
} from './Icons';
import { InfoHint } from './InfoHint';
import { MatrixTable } from './MatrixTable';
import { ScrollArea } from './ScrollArea';

interface RotateResultsPanelProps {
  result: RotateResponse;
  inputMatrix: number[][];
  resultId: string;
  onLoadIntoEditor: (values: number[][]) => void;
  onNextStep?: () => void;
}

type RotationPhase = 'idle' | 'original' | 'spinning' | 'settling' | 'done';

const SPIN_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface TrackedCell {
  id: string;
  value: number;
  origRow: number;
  origCol: number;
}

function buildOriginalCells(matrix: number[][]): TrackedCell[] {
  const cells: TrackedCell[] = [];
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    for (let c = 0; c < row.length; c++) {
      cells.push({
        id: `rot-cell-${r}-${c}`,
        value: row[c],
        origRow: r,
        origCol: c,
      });
    }
  }
  return cells;
}

function buildRotatedCells(
  inputMatrix: number[][],
  rotated: number[][],
  degrees: number,
): TrackedCell[] {
  const origRows = inputMatrix.length;
  const origCols = inputMatrix[0]?.length ?? 0;
  const cells: TrackedCell[] = [];

  for (let r = 0; r < rotated.length; r++) {
    const row = rotated[r];
    for (let c = 0; c < row.length; c++) {
      let origRow = r;
      let origCol = c;
      if (degrees === 90) {
        origRow = origRows - 1 - c;
        origCol = r;
      } else if (degrees === 180) {
        origRow = origRows - 1 - r;
        origCol = origCols - 1 - c;
      } else if (degrees === 270) {
        origRow = c;
        origCol = origCols - 1 - r;
      }
      cells.push({
        id: `rot-cell-${origRow}-${origCol}`,
        value: row[c],
        origRow,
        origCol,
      });
    }
  }
  return cells;
}

/**
 * Muestra el resultado de rotar la matriz en sentido horario (90, 180 o 270 grados)
 * con animación opcional del giro y acción para cargarla en el editor.
 */
export function RotateResultsPanel({
  result,
  inputMatrix,
  resultId,
  onLoadIntoEditor,
  onNextStep,
}: RotateResultsPanelProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [phase, setPhase] = useState<RotationPhase>('idle');
  const timersRef = useRef<number[]>([]);

  const isDiagonal = result.statistics?.diagonalMatrices.includes('rotated') ?? false;
  const isAnimating = phase === 'original' || phase === 'spinning' || phase === 'settling';

  const origRows = inputMatrix.length;
  const origCols = inputMatrix[0]?.length ?? 0;
  const rotRows = result.rotated.length;
  const rotCols = result.rotated[0]?.length ?? 0;

  const originalCells = useMemo(() => buildOriginalCells(inputMatrix), [inputMatrix]);
  const rotatedCells = useMemo(
    () => buildRotatedCells(inputMatrix, result.rotated, result.degrees),
    [inputMatrix, result.rotated, result.degrees],
  );

  function clearTimers() {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }

  useEffect(() => {
    clearTimers();
    setPhase('idle');
    return clearTimers;
  }, [resultId]);

  useEffect(() => {
    if (!isAnimating) return;

    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) {
        return;
      }
      event.preventDefault();
      clearTimers();
      setPhase('done');
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [isAnimating]);

  function handleWatchRotation() {
    clearTimers();
    setPhase('original');

    if (reducedMotion) {
      timersRef.current = [
        window.setTimeout(() => setPhase('settling'), 650),
        window.setTimeout(() => setPhase('done'), 1350),
      ];
      return;
    }

    timersRef.current = [
      window.setTimeout(() => setPhase('spinning'), 380),
      window.setTimeout(() => setPhase('settling'), 1280),
      window.setTimeout(() => setPhase('done'), 2200),
    ];
  }

  function handleSkipToResult() {
    clearTimers();
    setPhase('done');
  }

  const showingRotatedLayout = phase === 'settling';
  const stageCells = showingRotatedLayout ? rotatedCells : originalCells;
  const stageCols = showingRotatedLayout ? rotCols : origCols;
  const blockAngle = !reducedMotion && phase === 'spinning' ? result.degrees : 0;

  let stageCaption = '';
  let stageStepLabel = '';
  if (phase === 'original') {
    stageStepLabel = reducedMotion ? 'Paso 1 de 2' : 'Paso 1 de 3';
    stageCaption = `Matriz original (${origRows}×${origCols})`;
  } else if (phase === 'spinning') {
    stageStepLabel = 'Paso 2 de 3';
    stageCaption = `Girando ${result.degrees}° en sentido horario`;
  } else if (phase === 'settling') {
    stageStepLabel = reducedMotion ? 'Paso 2 de 2' : 'Paso 3 de 3';
    stageCaption = `Acomodando celdas en su posición final (${rotRows}×${rotCols})`;
  }

  return (
    <motion.div
      key={resultId}
      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
      aria-live="polite"
      className="flex flex-col gap-3 lg:h-full lg:min-h-0"
    >
      <ScrollArea contentClassName="gap-3 pr-0.5">
        <article className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-3.5 shadow-card">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5">
              <h3 className="font-title text-title-md text-on-surface">
                Rotación de {result.degrees}°
              </h3>
              <InfoHint
                topic="Rotación 90°/180°/270°"
                text="Gira la tabla de números completa en sentido horario, como girar una hoja. No es lo mismo que las rotaciones de Givens de la QR."
                align="start"
              />
            </div>
            <span className="rounded-full bg-secondary-container px-2.5 py-0.5 font-label text-label-sm text-on-secondary-container">
              Sentido horario
            </span>
            <span className="font-mono-tabular rounded-full bg-surface-container px-2 py-0.5 text-mono-sm text-on-surface-variant">
              {result.dimensions.rows}×{result.dimensions.columns}
            </span>
            {phase === 'done' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2 py-0.5 font-label text-label-sm text-on-success-container">
                <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Listo</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAnimating ? (
              <button
                type="button"
                onClick={handleSkipToResult}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary bg-surface-container-lowest px-3.5 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:bg-surface-container-low cursor-pointer"
              >
                <span>Ver resultado</span>
              </button>
            ) : (
              <motion.button
                type="button"
                onClick={handleWatchRotation}
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary-container px-3.5 py-1 font-label text-label-sm text-on-secondary-container transition-colors duration-150 hover:bg-secondary hover:text-on-secondary cursor-pointer"
              >
                <PlayIcon className="h-3.5 w-3.5" />
                <span>{phase === 'done' ? 'Repetir giro' : 'Ver giro'}</span>
              </motion.button>
            )}

            <motion.button
              type="button"
              onClick={() => onLoadIntoEditor(result.rotated)}
              whileTap={reducedMotion ? undefined : { scale: 0.98 }}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low cursor-pointer"
            >
              <DownloadIcon className="h-3.5 w-3.5" />
              <span>Cargar en el editor</span>
            </motion.button>
          </div>
        </article>

        <AnimatePresence mode="wait">
          {isAnimating ? (
            <motion.article
              key="rotation-animation-stage"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0.1 } : { duration: 0.16, ease: 'easeOut' }}
              aria-label="Animación del giro de la matriz"
              className="flex flex-col gap-3 rounded-lg border border-secondary/35 bg-surface-container-lowest p-4 shadow-card"
            >
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary-container px-2.5 py-0.5 font-label text-label-sm text-on-secondary-container">
                    <RotateCwIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{stageStepLabel}</span>
                  </span>
                  <p className="font-body text-body-sm font-medium text-on-surface">{stageCaption}</p>
                </div>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Esc para ver resultado
                </span>
              </header>

              <div className="flex min-h-[13rem] items-center justify-center overflow-auto rounded-md border border-outline-variant bg-surface-container-low p-5">
                <motion.div
                  animate={{ rotate: blockAngle }}
                  transition={
                    reducedMotion || phase === 'settling'
                      ? { duration: 0 }
                      : { duration: 0.82, ease: SPIN_EASE }
                  }
                  className="matrix-brackets inline-block"
                >
                  <div
                    className="grid gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(1, stageCols)}, minmax(3.5rem, 1fr))`,
                    }}
                  >
                    {stageCells.map((cell) => {
                      const isFirstOriginalRow = cell.origRow === 0;
                      return (
                        <motion.div
                          key={cell.id}
                          layout={reducedMotion ? false : true}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : {
                                  layout: { type: 'spring', stiffness: 260, damping: 28 },
                                }
                          }
                          title={`Origen [${cell.origRow + 1}, ${cell.origCol + 1}] = ${formatFullPrecision(cell.value)}`}
                          className={`font-mono-tabular flex min-h-9 min-w-[3.5rem] items-center justify-end rounded-sm border px-2 py-1 text-mono-sm ${
                            isFirstOriginalRow
                              ? 'border-secondary bg-secondary-container/70 font-semibold text-on-secondary-container'
                              : 'border-outline-variant bg-surface-container-lowest text-on-surface'
                          }`}
                        >
                          <motion.span
                            animate={{ rotate: -blockAngle }}
                            transition={
                              reducedMotion || phase === 'settling'
                                ? { duration: 0 }
                                : { duration: 0.82, ease: SPIN_EASE }
                            }
                            className="inline-block"
                          >
                            {formatMatrixNumber(cell.value, 4)}
                          </motion.span>
                        </motion.div>
                      );
                    })}
                  </div>
                </motion.div>
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full border border-secondary bg-secondary-container"
                  />
                  Primera fila original resaltada para seguir el giro
                </span>
                <button
                  type="button"
                  onClick={handleSkipToResult}
                  className="font-label text-label-sm text-primary hover:underline cursor-pointer"
                >
                  Ver resultado
                </button>
              </footer>
            </motion.article>
          ) : (
            <motion.div
              key="rotation-final-table"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0.1 } : { duration: 0.16, ease: 'easeOut' }}
            >
              <MatrixTable
                title={`Matriz rotada (${result.degrees}°)`}
                values={result.rotated}
                decimals={4}
                animationKey={`${resultId}-rotated`}
                badge={isDiagonal ? 'Diagonal' : undefined}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </ScrollArea>

      {onNextStep && (
        <footer className="flex shrink-0 items-center justify-end border-t border-outline-variant/70 pt-2.5">
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/40 bg-surface-container-lowest px-4 py-1.5 font-label text-label-md text-primary shadow-card transition-colors duration-150 hover:border-primary hover:bg-secondary-container/35 cursor-pointer"
          >
            <span>Siguiente: ver estadísticas</span>
            <ArrowRightIcon className="h-4 w-4 shrink-0" />
          </button>
        </footer>
      )}
    </motion.div>
  );
}
