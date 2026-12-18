import { motion, useReducedMotion } from 'motion/react';
import type { GivensRotationStep } from '../api/types';
import {
  buildZeroMap,
  STROKES_PER_ROTATION,
  type WhiteboardStrokeIndex,
} from '../utils/givensNarration';

interface GivensZeroMapProps {
  initialMatrix: number[][];
  rotations: readonly GivensRotationStep[];
  activeStepIndex: number;
  isFinished: boolean;
  onSelectStep: (stepIndex: number) => void;
  /** Trazo actual dentro de la rotación (0..5) en modo pizarra. */
  activeStroke?: WhiteboardStrokeIndex;
  /** Muestra la insignia "Trazo X de 6" cuando la pizarra detallada está activa. */
  showStrokeProgress?: boolean;
}

/**
 * Mapa compacto de ceros bajo la diagonal: muestra el orden exacto en que se anulan
 * las posiciones (pendiente, en curso, hecho ✓) junto a la barra de progreso global.
 */
export function GivensZeroMap({
  initialMatrix,
  rotations,
  activeStepIndex,
  isFinished,
  onSelectStep,
  activeStroke = 0,
  showStrokeProgress = false,
}: GivensZeroMapProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const totalSteps = rotations.length;
  const zeroMap = buildZeroMap(initialMatrix, rotations, activeStepIndex, isFinished);
  const cols = zeroMap[0]?.length ?? 0;

  const completedCount = isFinished ? totalSteps : activeStepIndex;
  const progressPercent =
    totalSteps === 0
      ? 100
      : isFinished
        ? 100
        : showStrokeProgress
          ? ((activeStepIndex + (activeStroke + 1) / STROKES_PER_ROTATION) / totalSteps) * 100
          : ((activeStepIndex + 1) / totalSteps) * 100;

  return (
    <section
      aria-label="Mapa de ceros bajo la diagonal"
      className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-title text-title-md text-on-surface">
              {isFinished
                ? `Completado: ${totalSteps} de ${totalSteps}`
                : `Rotación ${activeStepIndex + 1} de ${totalSteps}`}
            </h3>
            {!isFinished && showStrokeProgress && (
              <span className="font-mono-tabular rounded-full bg-secondary-container px-2.5 py-0.5 text-mono-sm text-on-secondary-container">
                Trazo {activeStroke + 1} de {STROKES_PER_ROTATION}
              </span>
            )}
          </div>
          <p className="font-body text-body-sm text-on-surface-variant">
            Mapa de ceros bajo la diagonal ({completedCount} de {totalSteps} anulados). Toca un
            número para ir a esa rotación.
          </p>
        </div>

        {/* Mini matriz de orden de anulación */}
        {cols > 0 && (
          <div className="overflow-x-auto">
            <div
              role="group"
              aria-label="Orden de posiciones anuladas"
              className="inline-grid gap-1 rounded-md border border-outline-variant bg-surface-container-low p-1.5"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(1.5rem, 1.5rem))`,
              }}
            >
              {zeroMap.map((row) =>
                row.map((cell) => {
                  const key = `zm-${cell.row}-${cell.col}`;
                  if (cell.status === 'above-or-diag') {
                    const isDiag = cell.row === cell.col;
                    return (
                      <span
                        key={key}
                        aria-hidden="true"
                        title={
                          isDiag
                            ? `Diagonal [${cell.row + 1}, ${cell.col + 1}]`
                            : `Sobre la diagonal [${cell.row + 1}, ${cell.col + 1}]`
                        }
                        className={`flex h-6 w-6 items-center justify-center rounded-sm text-[10px] ${
                          isDiag
                            ? 'bg-primary/12 font-semibold text-primary'
                            : 'bg-surface-container text-on-surface-variant/50'
                        }`}
                      >
                        ·
                      </span>
                    );
                  }

                  if (cell.status === 'already-zero') {
                    return (
                      <span
                        key={key}
                        title={`[${cell.row + 1}, ${cell.col + 1}] ya era 0`}
                        className="font-mono-tabular flex h-6 w-6 items-center justify-center rounded-sm border border-success/35 bg-success-container/45 text-[11px] text-on-success-container"
                      >
                        0
                      </span>
                    );
                  }

                  const stepIdx = cell.stepIndex ?? 0;
                  const isDone = cell.status === 'done';
                  const isActive = cell.status === 'active';

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onSelectStep(stepIdx)}
                      aria-label={`Rotación ${cell.stepNumber}: posición fila ${cell.row + 1}, columna ${cell.col + 1} (${isDone ? 'hecho' : isActive ? 'en curso' : 'pendiente'})`}
                      aria-current={isActive ? 'step' : undefined}
                      title={`Rotación ${cell.stepNumber} [${cell.row + 1}, ${cell.col + 1}]`}
                      className={`font-mono-tabular flex h-6 w-6 items-center justify-center rounded-sm border text-[11px] font-semibold transition-colors cursor-pointer ${
                        isDone
                          ? 'border-success bg-success-container text-on-success-container hover:brightness-95'
                          : isActive
                            ? 'border-warning bg-warning-container text-on-warning-container ring-2 ring-warning/35'
                            : 'border-dashed border-outline bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary'
                      }`}
                    >
                      {isDone ? '✓' : cell.stepNumber}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        )}
      </div>

      {/* Barra de progreso y leyenda */}
      <div className="flex flex-col gap-1.5">
        <div
          aria-hidden="true"
          className="h-2 w-full overflow-hidden rounded-full bg-surface-container"
        >
          <motion.div
            initial={false}
            animate={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
            className={`h-full rounded-full ${isFinished ? 'bg-success' : 'bg-primary'}`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 font-body text-body-sm text-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-xs border border-dashed border-outline bg-surface-container-lowest"
            />
            Pendiente
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-xs border border-warning bg-warning-container"
            />
            En curso
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-xs border border-success bg-success-container"
            />
            Hecho ✓
          </span>
        </div>
      </div>
    </section>
  );
}
