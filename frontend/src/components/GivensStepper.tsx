import { useEffect, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { GivensRotationStep } from '../api/types';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { GivensUnitCircle } from './GivensUnitCircle';
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from './Icons';

interface GivensStepperProps {
  rotations: GivensRotationStep[];
  initialMatrix: number[][];
  decimals: 4 | 6;
}

const SPEED_OPTIONS = [
  { label: 'Rápida (1.0 s)', ms: 1000 },
  { label: 'Normal (1.8 s)', ms: 1800 },
  { label: 'Lenta (2.8 s)', ms: 2800 },
] as const;

/**
 * Recorrido interactivo paso a paso de las rotaciones de Givens.
 * Permite avanzar, retroceder, controlar por teclado y reproducir automáticamente,
 * resaltando las filas pivotRow y targetRow y animando el elemento anulado hasta 0.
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
      <section
        aria-label="Paso a paso de rotaciones de Givens"
        className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Paso a paso de rotaciones de Givens
          </h3>
          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
            0 rotaciones
          </span>
        </div>
        <p className="mt-2 text-sm text-slate-300">
          La matriz de entrada ya era triangular superior: no había elementos distintos de cero bajo
          la diagonal, por lo que Givens no necesitó aplicar rotaciones.
        </p>
      </section>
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
    <section
      aria-label="Paso a paso de rotaciones de Givens"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-lg shadow-black/25 focus-visible:outline-2 focus-visible:outline-cyan-400"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              Paso a paso de rotaciones de Givens
            </h3>
            <span className="font-mono-tabular rounded-md border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 text-xs font-medium text-cyan-200">
              Paso {safeIndex + 1} de {totalSteps}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400" aria-live="polite">
            Gira fila pivote{' '}
            <strong className="font-mono-tabular text-sky-300">F{currentStep.pivotRow}</strong> y
            fila objetivo{' '}
            <strong className="font-mono-tabular text-amber-300">F{currentStep.targetRow}</strong>{' '}
            para anular{' '}
            <strong className="font-mono-tabular text-emerald-300">
              R[{currentStep.targetRow}, {currentStep.column}]
            </strong>{' '}
            ({formatMatrixNumber(previousValue, decimals)} a 0).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="givens-speed" className="text-xs text-slate-400">
            Velocidad
          </label>
          <select
            id="givens-speed"
            value={speedMs}
            onChange={(event) => setSpeedMs(Number(event.target.value))}
            className="rounded-lg border border-slate-700 bg-[#080d16] px-2.5 py-1 text-xs text-slate-200"
          >
            {SPEED_OPTIONS.map((option) => (
              <option key={option.ms} value={option.ms}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Controles de reproducción */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            onClick={goPrev}
            disabled={safeIndex === 0}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            aria-label="Paso anterior"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/90 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeftIcon className="h-3.5 w-3.5" />
            Anterior
          </motion.button>

          <motion.button
            type="button"
            onClick={togglePlay}
            disabled={totalSteps <= 1}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            className="inline-flex min-w-[7.2rem] items-center justify-center gap-1.5 rounded-lg bg-cyan-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? (
              <>
                <PauseIcon className="h-3.5 w-3.5" />
                Pausar
              </>
            ) : (
              <>
                <PlayIcon className="h-3.5 w-3.5" />
                {safeIndex >= totalSteps - 1 ? 'Repetir' : 'Reproducir'}
              </>
            )}
          </motion.button>

          <motion.button
            type="button"
            onClick={goNext}
            disabled={safeIndex >= totalSteps - 1}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            aria-label="Paso siguiente"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/90 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Siguiente
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </motion.button>
        </div>

        <div className="flex min-w-[160px] flex-1 items-center gap-2.5">
          <label htmlFor="givens-step-range" className="sr-only">
            Seleccionar paso de Givens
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
            className="h-1.5 w-full cursor-pointer accent-cyan-400"
          />
          <span className="font-mono-tabular shrink-0 text-xs text-slate-400">
            {safeIndex + 1}/{totalSteps}
          </span>
        </div>
      </div>

      {/* Matriz R del paso actual + Círculo unitario */}
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#080d16]/85 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>Matriz R tras la rotación {safeIndex + 1} (previa a normalizar signos)</span>
            <span className="text-[11px] text-slate-500">
              Atajos: flechas izquierda/derecha y Espacio
            </span>
          </div>

          <div className="overflow-x-auto pb-1">
            <table
              className="border-separate border-spacing-1"
              aria-label={`Matriz R en el paso ${safeIndex + 1}`}
            >
              <thead>
                <tr>
                  <th scope="col" className="px-1.5 py-1 text-[10px] font-normal text-slate-500">
                    i / j
                  </th>
                  {(currentStep.r[0] ?? []).map((_, colIdx) => (
                    <th
                      key={`col-h-${colIdx}`}
                      scope="col"
                      className={`font-mono-tabular px-2 py-1 text-right text-[11px] font-medium ${
                        colIdx === currentStep.column ? 'text-cyan-300' : 'text-slate-500'
                      }`}
                    >
                      c{colIdx}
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
                      <th
                        scope="row"
                        className="whitespace-nowrap pr-2 text-left text-[11px] font-medium"
                      >
                        <span
                          className={`font-mono-tabular inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                            isPivot
                              ? 'border border-sky-500/40 bg-sky-500/15 text-sky-200'
                              : isTarget
                                ? 'border border-amber-500/40 bg-amber-500/15 text-amber-200'
                                : 'text-slate-500'
                          }`}
                        >
                          F{rowIdx}
                          {isPivot && <span className="text-[10px]">P</span>}
                          {isTarget && <span className="text-[10px]">T</span>}
                        </span>
                      </th>

                      {row.map((cell, colIdx) => {
                        const isAnnihilated =
                          rowIdx === currentStep.targetRow && colIdx === currentStep.column;
                        const isPivotElement =
                          rowIdx === currentStep.pivotRow && colIdx === currentStep.column;
                        const isBelowDiagonalZero = rowIdx > colIdx && isExactZero(cell);

                        let cellClass = 'border-slate-800/80 bg-[#0d1626] text-slate-200';
                        if (isAnnihilated) {
                          cellClass =
                            'border-emerald-400/70 bg-emerald-950/70 text-emerald-200 ring-1 ring-emerald-400/40';
                        } else if (isPivotElement) {
                          cellClass =
                            'border-sky-400/60 bg-sky-950/60 font-semibold text-sky-100';
                        } else if (isPivot) {
                          cellClass = 'border-sky-500/30 bg-sky-950/30 text-sky-100';
                        } else if (isTarget) {
                          cellClass = 'border-amber-500/30 bg-amber-950/25 text-amber-100';
                        } else if (isBelowDiagonalZero) {
                          cellClass = 'border-emerald-500/20 bg-emerald-950/25 text-emerald-300/80';
                        }

                        return (
                          <td key={`step-c-${rowIdx}-${colIdx}`} className="p-0">
                            <div
                              title={`R[${rowIdx}, ${colIdx}] = ${formatFullPrecision(cell)}`}
                              className={`font-mono-tabular relative min-w-[4.5rem] overflow-hidden rounded-md border px-2.5 py-1.5 text-right text-xs sm:text-sm ${cellClass}`}
                            >
                              {isAnnihilated ? (
                                <div className="relative flex items-center justify-end">
                                  {!reducedMotion && (
                                    <motion.span
                                      key={`prev-${safeIndex}-${rowIdx}-${colIdx}`}
                                      aria-hidden="true"
                                      initial={{ opacity: 0.95, scale: 1, y: 0 }}
                                      animate={{ opacity: 0, scale: 0.65, y: -8 }}
                                      transition={{ duration: 0.45, ease: 'easeOut' }}
                                      className="pointer-events-none absolute right-0 text-amber-300 line-through"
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
                                        : { duration: 0.35, delay: 0.14, ease: 'easeOut' }
                                    }
                                    className="font-semibold text-emerald-300"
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

          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-800/70 pt-2.5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-sm border border-sky-400/60 bg-sky-500/25"
              />
              Fila pivote (P)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-sm border border-amber-400/60 bg-amber-500/25"
              />
              Fila objetivo (T)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-sm border border-emerald-400/70 bg-emerald-500/30"
              />
              Elemento anulado a 0
            </span>
          </div>
        </div>

        <GivensUnitCircle
          c={currentStep.c}
          s={currentStep.s}
          pivotRow={currentStep.pivotRow}
          targetRow={currentStep.targetRow}
          column={currentStep.column}
        />
      </div>
    </section>
  );
}
