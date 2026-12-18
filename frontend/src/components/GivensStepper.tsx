import { useEffect, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { GivensRotationStep } from '../api/types';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { GivensUnitCircle } from './GivensUnitCircle';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
} from './Icons';

interface GivensStepperProps {
  rotations: GivensRotationStep[];
  initialMatrix: number[][];
  decimals: 4 | 6;
}

const SPEED_OPTIONS = [
  { label: 'Rápida', ms: 1000 },
  { label: 'Normal', ms: 1800 },
  { label: 'Lenta', ms: 2800 },
] as const;

/**
 * Recorrido interactivo paso a paso de las rotaciones de Givens en tema claro.
 * Permite navegar manualmente o reproducir cada rotación junto al círculo unitario.
 */
export function GivensStepper({ rotations, initialMatrix, decimals }: GivensStepperProps) {
  const reducedMotion = useReducedMotion();
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState<number>(1800);

  const totalSteps = rotations.length;

  useEffect(() => {
    setStepIndex(0);
    setIsPlaying(false);
  }, [rotations]);

  useEffect(() => {
    if (!isPlaying || totalSteps <= 1) return;

    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= totalSteps - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, speedMs, totalSteps]);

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

  function goPrev() {
    setIsPlaying(false);
    setStepIndex((prev) => Math.max(0, prev - 1));
  }

  function goNext() {
    setIsPlaying(false);
    setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
  }

  function togglePlay() {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeIndex >= totalSteps - 1) {
      setStepIndex(0);
    }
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
      setIsPlaying(false);
      setStepIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setIsPlaying(false);
      setStepIndex(totalSteps - 1);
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
      {/* Barra de reproducción y progreso */}
      <article className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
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

          <div className="flex items-center gap-2">
            <label
              htmlFor="givens-speed"
              className="font-label text-label-sm text-on-surface-variant"
            >
              Velocidad
            </label>
            <select
              id="givens-speed"
              value={speedMs}
              onChange={(event) => setSpeedMs(Number(event.target.value))}
              className="rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-label text-label-sm text-on-surface focus:border-primary focus:outline-none cursor-pointer"
            >
              {SPEED_OPTIONS.map((option) => (
                <option key={option.ms} value={option.ms}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <motion.button
              type="button"
              onClick={goPrev}
              disabled={safeIndex === 0}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              aria-label="Rotación anterior"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              onClick={togglePlay}
              disabled={totalSteps <= 1}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex min-h-9 min-w-[7rem] items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-1.5 font-label text-label-md text-on-primary shadow-card transition-colors hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <PauseIcon className="h-3.5 w-3.5" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <PlayIcon className="h-3.5 w-3.5" />
                  <span>{safeIndex >= totalSteps - 1 ? 'Repetir' : 'Reproducir'}</span>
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
          </div>

          <div className="flex min-w-[150px] flex-1 items-center gap-2.5">
            <label htmlFor="givens-step-range" className="sr-only">
              Seleccionar rotación
            </label>
            <input
              id="givens-step-range"
              type="range"
              min={0}
              max={totalSteps - 1}
              value={safeIndex}
              onChange={(event) => {
                setIsPlaying(false);
                setStepIndex(Number(event.target.value));
              }}
              className="h-1.5 w-full cursor-pointer accent-primary"
            />
            <span className="font-mono-tabular shrink-0 rounded-full bg-surface-container px-2.5 py-0.5 text-mono-sm text-on-surface">
              {safeIndex + 1} / {totalSteps}
            </span>
          </div>
        </div>
      </article>

      {/* Matriz R del paso actual + Círculo unitario */}
      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-12">
        <article className="flex flex-col justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card md:col-span-7">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-title text-title-md text-on-surface">
              Rotación {safeIndex + 1} sobre columna {currentStep.column + 1}
            </h3>
            <span className="font-body text-body-sm text-on-surface-variant">
              Flechas o Espacio para controlar
            </span>
          </header>

          <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3">
            <table
              className="w-full border-separate border-spacing-1.5"
              aria-label={`Matriz R en la rotación ${safeIndex + 1}`}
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
                        colIdx === currentStep.column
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
                  const isPivot = rowIdx === currentStep.pivotRow;
                  const isTarget = rowIdx === currentStep.targetRow;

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
                          rowIdx === currentStep.targetRow && colIdx === currentStep.column;
                        const isPivotElement =
                          rowIdx === currentStep.pivotRow && colIdx === currentStep.column;
                        const isBelowDiagonalZero = rowIdx > colIdx && isExactZero(cell);

                        let cellClass =
                          'border-outline-variant bg-surface-container-lowest text-on-surface';
                        if (isAnnihilated) {
                          cellClass =
                            'border-success bg-success-container font-semibold text-on-success-container ring-1 ring-success/30';
                        } else if (isPivotElement) {
                          cellClass =
                            'border-secondary bg-secondary-container font-semibold text-on-secondary-container';
                        } else if (isPivot) {
                          cellClass =
                            'border-secondary/45 bg-secondary-container/60 text-on-secondary-container';
                        } else if (isTarget) {
                          cellClass =
                            'border-warning/45 bg-warning-container/70 text-on-warning-container';
                        } else if (isBelowDiagonalZero) {
                          cellClass =
                            'border-success/40 bg-success-container/45 text-on-success-container';
                        }

                        return (
                          <td key={`step-c-${rowIdx}-${colIdx}`} className="p-0">
                            <div
                              title={`R[${rowIdx + 1}, ${colIdx + 1}] = ${formatFullPrecision(cell)}`}
                              className={`font-mono-tabular relative min-w-[4.25rem] overflow-hidden rounded-sm border px-2.5 py-2 text-right text-mono-sm ${cellClass}`}
                            >
                              {isAnnihilated ? (
                                <div className="relative flex items-center justify-end">
                                  {!reducedMotion && (
                                    <motion.span
                                      key={`prev-${safeIndex}-${rowIdx}-${colIdx}`}
                                      aria-hidden="true"
                                      initial={{ opacity: 0.95, scale: 1, y: 0 }}
                                      animate={{ opacity: 0, scale: 0.65, y: -8 }}
                                      transition={{ duration: 0.42, ease: 'easeOut' }}
                                      className="pointer-events-none absolute right-0 text-warning line-through"
                                    >
                                      {formatMatrixNumber(previousValue, decimals)}
                                    </motion.span>
                                  )}
                                  <motion.span
                                    key={`zero-${safeIndex}-${rowIdx}-${colIdx}`}
                                    initial={
                                      reducedMotion
                                        ? false
                                        : { opacity: 0, scale: 0.65, y: 6 }
                                    }
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    transition={
                                      reducedMotion
                                        ? { duration: 0 }
                                        : { duration: 0.32, delay: 0.12, ease: 'easeOut' }
                                    }
                                    className="font-semibold text-on-success-container"
                                  >
                                    0
                                  </motion.span>
                                </div>
                              ) : (
                                formatMatrixNumber(cell, decimals)
                              )}
                            </div>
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
                className="h-3 w-3 rounded-full border border-secondary bg-secondary-container"
              />
              Pivote (P)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full border border-warning bg-warning-container"
              />
              Objetivo (T)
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
