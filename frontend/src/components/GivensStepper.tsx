import { useEffect, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import type { GivensRotationStep } from '../api/types';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { GivensUnitCircle } from './GivensUnitCircle';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
} from './Icons';

interface GivensStepperProps {
  rotations: GivensRotationStep[];
  initialMatrix: number[][];
  decimals: 4 | 6;
  fastPlayTrigger?: number;
}

const FAST_SPEED_MS = 450;
const NORMAL_SPEED_MS = 1400;

const SPEED_OPTIONS = [
  { label: 'Normal', ms: NORMAL_SPEED_MS },
  { label: 'Rápida', ms: FAST_SPEED_MS },
] as const;

type CellVariantState = 'normal' | 'pivot' | 'target' | 'annihilated' | 'final';

interface CellVariantContext {
  reducedMotion: boolean;
  belowDiagonalZero: boolean;
  pivotElement: boolean;
}

const CELL_VARIANTS: Variants = {
  normal: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.belowDiagonalZero ? '#E6FFF9' : '#FFFFFF',
    borderColor: ctx.belowDiagonalZero ? '#66B5AC' : '#C3C6D5',
    color: ctx.belowDiagonalZero ? '#003732' : '#191B22',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  pivot: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.pivotElement ? '#A8DEFF' : '#DDF3FF',
    borderColor: ctx.pivotElement ? '#006688' : '#00A9E0',
    color: '#003549',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 169, 224, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  target: (ctx: CellVariantContext) => ({
    backgroundColor: '#FFE5D1',
    borderColor: '#C46A00',
    color: '#4D2600',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(144, 77, 0, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.16, ease: 'easeOut' as const },
  }),
  annihilated: (ctx: CellVariantContext) =>
    ctx.reducedMotion
      ? {
          backgroundColor: '#B3FFF3',
          borderColor: '#006A61',
          color: '#003732',
          scale: 1,
          boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
          transition: { duration: 0 },
        }
      : {
          backgroundColor: ['#B3FFF3', '#6CECD8', '#B3FFF3'],
          borderColor: '#006A61',
          color: '#003732',
          scale: [1, 1.07, 1],
          boxShadow: [
            '0 0 0 0px rgba(0, 106, 97, 0.4)',
            '0 0 0 7px rgba(0, 106, 97, 0)',
            '0 0 0 0px rgba(0, 106, 97, 0)',
          ],
          transition: { duration: 0.38, ease: 'easeOut' as const },
        },
  final: (ctx: CellVariantContext) => ({
    backgroundColor: ctx.belowDiagonalZero ? '#B3FFF3' : '#FFFFFF',
    borderColor: ctx.belowDiagonalZero ? '#006A61' : '#C3C6D5',
    color: ctx.belowDiagonalZero ? '#003732' : '#191B22',
    scale: 1,
    boxShadow: '0 0 0 0px rgba(0, 106, 97, 0)',
    transition: { duration: ctx.reducedMotion ? 0 : 0.22, ease: 'easeOut' as const },
  }),
};

/**
 * Recorrido interactivo y cámara rápida de las rotaciones de Givens en tema claro.
 * Permite navegar manualmente, reproducir en velocidad normal o rápida y saltar a la R final.
 */
export function GivensStepper({
  rotations,
  initialMatrix,
  decimals,
  fastPlayTrigger = 0,
}: GivensStepperProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [speedMs, setSpeedMs] = useState<number>(NORMAL_SPEED_MS);

  const totalSteps = rotations.length;

  useEffect(() => {
    setStepIndex(0);
    setIsPlaying(false);
    setIsFinished(false);
  }, [rotations]);

  useEffect(() => {
    if (fastPlayTrigger === 0 || totalSteps === 0) return;
    setSpeedMs(FAST_SPEED_MS);
    setStepIndex(0);
    setIsFinished(false);
    setIsPlaying(true);
  }, [fastPlayTrigger, totalSteps]);

  useEffect(() => {
    if (!isPlaying || totalSteps === 0) return;

    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= totalSteps - 1) {
          setIsPlaying(false);
          setIsFinished(true);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, speedMs, totalSteps]);

  useEffect(() => {
    if (!isPlaying || totalSteps === 0) return;

    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      // Respeta diálogos modales activos (por ejemplo el aviso de sesión).
      if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) {
        return;
      }
      event.preventDefault();
      setIsPlaying(false);
      setStepIndex(totalSteps - 1);
      setIsFinished(true);
    };

    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [isPlaying, totalSteps]);

  if (totalSteps === 0) {
    return (
      <article
        aria-label="Paso a paso de rotaciones"
        className="flex flex-col gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-title text-title-md text-on-surface">Paso a paso</h3>
          <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container">
            <CheckCircleIcon className="h-3.5 w-3.5" />
            <span>0 rotaciones</span>
          </span>
        </div>
        <p className="font-body text-body-md text-on-surface-variant">
          La matriz ya es triangular superior y no requirió rotaciones para completarse.
        </p>
      </article>
    );
  }

  const safeIndex = Math.min(stepIndex, totalSteps - 1);
  const currentStep = rotations[safeIndex];
  const previousMatrix = safeIndex === 0 ? initialMatrix : rotations[safeIndex - 1].r;
  const previousValue = previousMatrix[currentStep.targetRow]?.[currentStep.column] ?? 0;
  const progressPercent = ((safeIndex + 1) / totalSteps) * 100;

  function goPrev() {
    setIsPlaying(false);
    setIsFinished(false);
    setStepIndex((prev) => Math.max(0, prev - 1));
  }

  function goNext() {
    setIsPlaying(false);
    setIsFinished(false);
    setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
  }

  function handleRestart() {
    setIsPlaying(false);
    setIsFinished(false);
    setStepIndex(0);
  }

  function handleSkipToResult() {
    setIsPlaying(false);
    setStepIndex(totalSteps - 1);
    setIsFinished(true);
  }

  function togglePlay() {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeIndex >= totalSteps - 1 || isFinished) {
      setStepIndex(0);
    }
    setIsFinished(false);
    setIsPlaying(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    const targetTag = (event.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goPrev();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      goNext();
    } else if (event.key === 'Home') {
      event.preventDefault();
      handleRestart();
    } else if (event.key === 'End') {
      event.preventDefault();
      handleSkipToResult();
    } else if (event.key === ' ' && targetTag !== 'BUTTON') {
      event.preventDefault();
      togglePlay();
    }
  }

  return (
    <div
      role="group"
      aria-label="Paso a paso de rotaciones de Givens"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-4 rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
    >
      {/* Barra de reproducción, velocidad y progreso */}
      <article className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {isFinished ? (
              <p className="font-body text-body-sm text-on-surface-variant" aria-live="polite">
                Matriz R final lista con ceros exactos bajo la diagonal.
              </p>
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant" aria-live="polite">
                Gira fila pivote{' '}
                <strong className="font-mono-tabular text-secondary">
                  F{currentStep.pivotRow + 1}
                </strong>{' '}
                y fila objetivo{' '}
                <strong className="font-mono-tabular text-warning">
                  F{currentStep.targetRow + 1}
                </strong>{' '}
                para llevar{' '}
                <strong className="font-mono-tabular text-success">
                  {formatMatrixNumber(previousValue, decimals)}
                </strong>{' '}
                a 0.
              </p>
            )}

            {isFinished && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Listo</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Velocidad de reproducción"
              className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container p-0.5"
            >
              {SPEED_OPTIONS.map((option) => (
                <button
                  key={option.ms}
                  type="button"
                  onClick={() => setSpeedMs(option.ms)}
                  aria-pressed={speedMs === option.ms}
                  className={`rounded-full px-3 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                    speedMs === option.ms
                      ? 'bg-primary text-on-primary shadow-card'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <motion.button
              type="button"
              onClick={goPrev}
              disabled={safeIndex === 0 && !isFinished}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Rotación anterior"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={togglePlay}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex min-h-9 min-w-[7rem] items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-1.5 font-label text-label-md text-on-primary shadow-card transition-colors hover:bg-primary-container cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <PauseIcon className="h-3.5 w-3.5" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <PlayIcon className="h-3.5 w-3.5" />
                  <span>{isFinished || safeIndex >= totalSteps - 1 ? 'Repetir' : 'Reproducir'}</span>
                </>
              )}
            </motion.button>

            <motion.button
              type="button"
              onClick={goNext}
              disabled={safeIndex >= totalSteps - 1}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Siguiente rotación"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronRightIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={handleRestart}
              disabled={safeIndex === 0 && !isPlaying && !isFinished}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Reiniciar recorrido"
              title="Reiniciar al paso 1"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-3 font-label text-label-sm text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ResetIcon className="h-3.5 w-3.5" />
              <span>Reiniciar</span>
            </motion.button>

            {(isPlaying || !isFinished) && (
              <button
                type="button"
                onClick={handleSkipToResult}
                className="inline-flex h-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest px-3 font-label text-label-sm text-primary transition-colors hover:border-primary hover:bg-surface-container-low cursor-pointer"
              >
                Ver resultado
              </button>
            )}
          </div>

          <div className="flex min-w-[180px] flex-1 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div
                aria-hidden="true"
                className="h-2 flex-1 overflow-hidden rounded-full bg-surface-container"
              >
                <motion.div
                  initial={false}
                  animate={{ width: `${progressPercent}%` }}
                  transition={
                    reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }
                  }
                  className={`h-full rounded-full ${isFinished ? 'bg-success' : 'bg-primary'}`}
                />
              </div>
              <span className="font-mono-tabular shrink-0 rounded-full bg-surface-container px-2.5 py-0.5 text-mono-sm text-on-surface">
                Paso {safeIndex + 1} de {totalSteps}
              </span>
            </div>

            {totalSteps > 1 && (
              <div className="flex items-center">
                <label htmlFor="givens-step-range" className="sr-only">
                  Seleccionar paso de rotación
                </label>
                <input
                  id="givens-step-range"
                  type="range"
                  min={0}
                  max={totalSteps - 1}
                  value={safeIndex}
                  onChange={(event) => {
                    setIsPlaying(false);
                    setIsFinished(false);
                    setStepIndex(Number(event.target.value));
                  }}
                  className="h-1.5 w-full cursor-pointer accent-primary"
                />
              </div>
            )}
          </div>
        </div>
      </article>

      {/* Matriz R del paso actual + Círculo unitario */}
      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-12">
        <article className="flex flex-col justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card md:col-span-7">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-title text-title-md text-on-surface">
                {isFinished
                  ? 'Matriz R final'
                  : `Paso ${safeIndex + 1} de ${totalSteps} · Columna ${currentStep.column + 1}`}
              </h3>
              {isFinished && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                  <CheckCircleIcon className="h-3.5 w-3.5" />
                  <span>Listo</span>
                </span>
              )}
            </div>
            <span className="font-body text-body-sm text-on-surface-variant">
              {isPlaying ? 'Esc para ver resultado' : 'Flechas o Espacio para controlar'}
            </span>
          </header>

          <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3">
            <table
              className="w-full border-separate border-spacing-1.5"
              aria-label={
                isFinished
                  ? 'Matriz R final'
                  : `Matriz R en el paso ${safeIndex + 1} de ${totalSteps}`
              }
            >
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="px-1.5 py-1 text-left font-label text-label-sm text-on-surface-variant"
                  >
                    Fila
                  </th>
                  {(currentStep.r[0] ?? []).map((_, colIdx) => (
                    <th
                      key={`col-h-${colIdx}`}
                      scope="col"
                      className={`font-mono-tabular px-2 py-1 text-right text-mono-sm ${
                        !isFinished && colIdx === currentStep.column
                          ? 'font-semibold text-primary'
                          : 'text-on-surface-variant'
                      }`}
                    >
                      C{colIdx + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {currentStep.r.map((row, rowIdx) => {
                  const isPivot = !isFinished && rowIdx === currentStep.pivotRow;
                  const isTarget = !isFinished && rowIdx === currentStep.targetRow;

                  return (
                    <tr key={`step-r-${rowIdx}`}>
                      <th scope="row" className="whitespace-nowrap pr-1 text-left">
                        <span
                          className={`font-mono-tabular inline-flex items-center gap-1 rounded-sm px-2 py-1 text-mono-sm ${
                            isPivot
                              ? 'bg-secondary-container font-semibold text-on-secondary-container'
                              : isTarget
                                ? 'bg-warning-container font-semibold text-on-warning-container'
                                : 'text-on-surface-variant'
                          }`}
                        >
                          F{rowIdx + 1}
                          {isPivot && <span>P</span>}
                          {isTarget && <span>T</span>}
                        </span>
                      </th>

                      {row.map((cell, colIdx) => {
                        const isAnnihilated =
                          !isFinished &&
                          rowIdx === currentStep.targetRow &&
                          colIdx === currentStep.column;
                        const isPivotElement =
                          !isFinished &&
                          rowIdx === currentStep.pivotRow &&
                          colIdx === currentStep.column;
                        const isBelowDiagonalZero = rowIdx > colIdx && isExactZero(cell);

                        let cellState: CellVariantState = 'normal';
                        if (isFinished) {
                          cellState = 'final';
                        } else if (isAnnihilated) {
                          cellState = 'annihilated';
                        } else if (isPivot) {
                          cellState = 'pivot';
                        } else if (isTarget) {
                          cellState = 'target';
                        }

                        const variantCtx: CellVariantContext = {
                          reducedMotion,
                          belowDiagonalZero: isBelowDiagonalZero,
                          pivotElement: isPivotElement,
                        };

                        return (
                          <td key={`step-c-${rowIdx}-${colIdx}`} className="p-0">
                            <motion.div
                              key={`cell-${rowIdx}-${colIdx}`}
                              variants={CELL_VARIANTS}
                              initial="normal"
                              animate={cellState}
                              custom={variantCtx}
                              title={`R[${rowIdx + 1}, ${colIdx + 1}] = ${formatFullPrecision(cell)}`}
                              className={`font-mono-tabular relative min-w-[4.25rem] overflow-hidden rounded-sm border px-2.5 py-2 text-right text-mono-sm ${
                                isAnnihilated || isPivotElement || (isFinished && isBelowDiagonalZero)
                                  ? 'font-semibold'
                                  : ''
                              }`}
                            >
                              {isAnnihilated ? (
                                <div className="relative flex items-center justify-end">
                                  {!reducedMotion && (
                                    <motion.span
                                      key={`prev-${safeIndex}-${rowIdx}-${colIdx}`}
                                      aria-hidden="true"
                                      initial={{ opacity: 0.95, scale: 1, y: 0 }}
                                      animate={{ opacity: 0, scale: 0.65, y: -7 }}
                                      transition={{ duration: 0.34, ease: 'easeOut' }}
                                      className="pointer-events-none absolute right-0 text-warning line-through"
                                    >
                                      {formatMatrixNumber(previousValue, decimals)}
                                    </motion.span>
                                  )}
                                  <motion.span
                                    key={`zero-${safeIndex}-${rowIdx}-${colIdx}`}
                                    initial={
                                      reducedMotion
                                        ? { opacity: 0 }
                                        : { opacity: 0, scale: 0.65, y: 5 }
                                    }
                                    animate={
                                      reducedMotion
                                        ? { opacity: 1 }
                                        : { opacity: 1, scale: 1, y: 0 }
                                    }
                                    transition={
                                      reducedMotion
                                        ? { duration: 0.1 }
                                        : { duration: 0.28, delay: 0.1, ease: 'easeOut' }
                                    }
                                    className="font-semibold text-on-success-container"
                                  >
                                    0
                                  </motion.span>
                                </div>
                              ) : (
                                formatMatrixNumber(cell, decimals)
                              )}
                            </motion.div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="flex flex-wrap items-center gap-4 font-body text-body-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full border border-accent-cyan bg-secondary-container"
              />
              Fila pivote (cian)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full border border-warning bg-warning-container"
              />
              Fila objetivo (ámbar)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full border border-success bg-success-container"
              />
              Anulado a 0
            </span>
          </footer>
        </article>

        <div className="md:col-span-5">
          <GivensUnitCircle
            c={currentStep.c}
            s={currentStep.s}
            pivotRow={currentStep.pivotRow}
            targetRow={currentStep.targetRow}
            column={currentStep.column}
          />
        </div>
      </div>
    </div>
  );
}
