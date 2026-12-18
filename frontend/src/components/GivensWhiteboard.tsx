import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { QrChecks } from '../api/types';
import {
  FINAL_WHITEBOARD_NARRATION,
  formatHandNumber,
  multiplyMatrices,
  type GivensStepMath,
  type WhiteboardStrokeIndex,
} from '../utils/givensNarration';
import {
  CHECK_TOLERANCE,
  formatFullPrecision,
  formatMatrixNumber,
  formatScientific,
  isExactZero,
} from '../utils/matrix';
import { AlertTriangleIcon, PencilIcon, VerifiedIcon } from './Icons';

interface GivensWhiteboardProps {
  stepMath: GivensStepMath;
  activeStroke: WhiteboardStrokeIndex;
  isFinished: boolean;
  /** En pausa, la línea en curso se muestra completa y deja de escribirse. */
  isPaused: boolean;
  initialMatrix: number[][];
  qMatrix: number[][];
  rMatrix: number[][];
  checks: QrChecks;
  decimals: 4 | 6;
  onSelectStroke: (stroke: WhiteboardStrokeIndex) => void;
}

/**
 * Escribe una frase letra por letra cuando está activa y no hay movimiento reducido.
 * Siempre ofrece la frase completa a lectores de pantalla mediante texto accesible.
 */
function HandwrittenTypewriter({
  text,
  animateNow,
  reducedMotion,
  className = '',
}: {
  text: string;
  animateNow: boolean;
  reducedMotion: boolean;
  className?: string;
}) {
  const [visibleChars, setVisibleChars] = useState<number>(
    animateNow && !reducedMotion ? 0 : text.length,
  );

  useEffect(() => {
    if (!animateNow || reducedMotion) {
      setVisibleChars(text.length);
      return;
    }

    setVisibleChars(0);
    // Ajusta la cadencia para que líneas largas no tarden más de ~1,1 s en escribirse.
    const stepMs = Math.max(12, Math.min(28, Math.floor(950 / Math.max(1, text.length))));
    const timer = window.setInterval(() => {
      setVisibleChars((prev) => {
        if (prev >= text.length) {
          window.clearInterval(timer);
          return text.length;
        }
        return prev + 1;
      });
    }, stepMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [text, animateNow, reducedMotion]);

  const isTyping = animateNow && !reducedMotion && visibleChars < text.length;

  return (
    <span className={className} aria-label={text}>
      <span aria-hidden="true">
        {text.slice(0, visibleChars)}
        {isTyping && (
          <span className="ml-0.5 inline-block h-[1em] w-0.5 animate-pulse bg-primary align-middle" />
        )}
      </span>
    </span>
  );
}

/** Óvalo trazado a mano con `pathLength` para encerrar los números a y b en la matriz. */
function HandCircleSvg({
  color,
  animateNow,
  reducedMotion,
}: {
  color: string;
  animateNow: boolean;
  reducedMotion: boolean;
}) {
  return (
    <svg
      viewBox="0 0 100 44"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute -inset-1 h-[calc(100%+8px)] w-[calc(100%+8px)] overflow-visible"
    >
      <motion.path
        d="M 16 7 C 38 1, 78 2, 92 14 C 99 21, 95 34, 79 39 C 56 44, 18 42, 8 30 C 1 21, 6 10, 22 6"
        fill="none"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
        initial={animateNow && !reducedMotion ? { pathLength: 0, opacity: 0.4 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.55, ease: 'easeOut' }}
      />
    </svg>
  );
}

/** Subrayado a mano alzada en SVG con `pathLength`. */
function HandUnderlineSvg({
  color,
  animateNow,
  reducedMotion,
}: {
  color: string;
  animateNow: boolean;
  reducedMotion: boolean;
}) {
  return (
    <svg
      viewBox="0 0 240 12"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="mt-0.5 h-2.5 w-full max-w-[260px]"
    >
      <motion.path
        d="M 3 8 Q 62 3, 124 7 T 237 5"
        fill="none"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        initial={animateNow && !reducedMotion ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.5, ease: 'easeOut' }}
      />
    </svg>
  );
}

/** Marca de verificación ✓ dibujada trazo a trazo en SVG. */
function HandCheckmarkSvg({
  animateNow,
  reducedMotion,
  className = 'h-4 w-4',
}: {
  animateNow: boolean;
  reducedMotion: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <motion.path
        d="M 4.5 12.8 L 9.8 18 L 19.8 6.5"
        stroke="#006A61"
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={animateNow && !reducedMotion ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.42, ease: 'easeOut' }}
      />
    </svg>
  );
}

/** Lápiz móvil que se desplaza al bloque que se está escribiendo en la pizarra. */
function MovingPencilBadge({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <motion.span
      layoutId={reducedMotion ? undefined : 'whiteboard-active-pencil'}
      transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 24 }}
      aria-hidden="true"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary shadow-card"
    >
      <PencilIcon className="h-3.5 w-3.5" />
    </motion.span>
  );
}

/** Mini tabla matricial para la comprobación final Q × R = A. */
function MiniCheckMatrix({
  label,
  values,
  highlightZeros = false,
  accentClass,
}: {
  label: string;
  values: number[][];
  highlightZeros?: boolean;
  accentClass: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className={`font-whiteboard text-lg font-semibold ${accentClass}`}>{label}</span>
      <div className="matrix-brackets bg-surface-container-lowest/90 px-2 py-1.5">
        <table className="border-separate border-spacing-1" aria-label={`Matriz ${label}`}>
          <tbody>
            {values.map((row, rIdx) => (
              <tr key={`${label}-r-${rIdx}`}>
                {row.map((val, cIdx) => {
                  const isZeroBelow = highlightZeros && rIdx > cIdx && isExactZero(val);
                  return (
                    <td
                      key={`${label}-c-${rIdx}-${cIdx}`}
                      title={`${label}[${rIdx + 1}, ${cIdx + 1}] = ${formatFullPrecision(val)}`}
                      className={`font-mono-tabular rounded-xs px-1.5 py-0.5 text-right text-xs ${
                        isZeroBelow
                          ? 'bg-success-container font-semibold text-on-success-container'
                          : 'text-on-surface'
                      }`}
                    >
                      {formatHandNumber(val, 2)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Pizarra interactiva que resuelve cada rotación de Givens en 6 trazos manuscritos:
 * encierra a y b, calcula r, c y s, arma la matriz 2×2, combina filas y confirma el 0.
 * Al finalizar todas las rotaciones muestra la comprobación animada Q × R = A.
 */
export function GivensWhiteboard({
  stepMath,
  activeStroke,
  isFinished,
  isPaused,
  initialMatrix,
  qMatrix,
  rMatrix,
  checks,
  decimals,
  onSelectStroke,
}: GivensWhiteboardProps) {
  const reducedMotion = Boolean(useReducedMotion());

  const reconstructedA = useMemo(
    () => multiplyMatrices(qMatrix, rMatrix),
    [qMatrix, rMatrix],
  );
  const matrixToShowInCheck = reconstructedA.length > 0 ? reconstructedA : initialMatrix;
  const allVerified =
    checks.reconstructionError < CHECK_TOLERANCE &&
    checks.orthogonalityError < CHECK_TOLERANCE;

  if (isFinished) {
    return (
      <article
        aria-label="Resumen final en la pizarra"
        className="whiteboard-paper flex h-full flex-col justify-between gap-4 rounded-lg border-2 border-success/45 p-4 shadow-card sm:p-5"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/70 pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-success-container text-on-success-container">
              <HandCheckmarkSvg animateNow reducedMotion={reducedMotion} className="h-4 w-4" />
            </span>
            <h3 className="font-title text-title-md text-on-surface">Factorización completa</h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-label-sm ${
              allVerified
                ? 'bg-success-container text-on-success-container'
                : 'bg-warning-container text-on-warning-container'
            }`}
          >
            {allVerified ? (
              <>
                <VerifiedIcon className="h-4 w-4 shrink-0" />
                <span>Precisión verificada</span>
              </>
            ) : (
              <>
                <AlertTriangleIcon className="h-4 w-4 shrink-0" />
                <span>Revisar precisión</span>
              </>
            )}
          </span>
        </header>

        <div className="flex flex-col gap-4">
          <div className="rounded-md border border-success/35 bg-surface-container-lowest/90 px-4 py-3">
            <p className="font-whiteboard text-xl leading-snug text-on-surface">
              <HandwrittenTypewriter
                text={FINAL_WHITEBOARD_NARRATION}
                animateNow
                reducedMotion={reducedMotion}
              />
            </p>
            <HandUnderlineSvg color="#006A61" animateNow reducedMotion={reducedMotion} />
          </div>

          {/* Comprobación animada Q × R = A */}
          <div className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface-container-lowest/85 p-4">
            <p className="font-label text-label-md text-on-surface-variant">
              Comprobación visual: Q × R = A
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 overflow-x-auto py-1">
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.35, ease: 'easeOut' }}
              >
                <MiniCheckMatrix label="Q" values={qMatrix} accentClass="text-secondary" />
              </motion.div>

              <motion.span
                initial={reducedMotion ? false : { opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.25, delay: 0.2 }}
                className="font-whiteboard text-2xl font-bold text-on-surface-variant"
                aria-hidden="true"
              >
                ×
              </motion.span>

              <motion.div
                initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={
                  reducedMotion ? { duration: 0 } : { duration: 0.35, delay: 0.3, ease: 'easeOut' }
                }
              >
                <MiniCheckMatrix
                  label="R"
                  values={rMatrix}
                  highlightZeros
                  accentClass="text-primary"
                />
              </motion.div>

              <motion.span
                initial={reducedMotion ? false : { opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.25, delay: 0.55 }}
                className="font-whiteboard text-2xl font-bold text-primary"
                aria-hidden="true"
              >
                =
              </motion.span>

              <motion.div
                initial={reducedMotion ? false : { opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={
                  reducedMotion ? { duration: 0 } : { duration: 0.4, delay: 0.68, ease: 'easeOut' }
                }
              >
                <MiniCheckMatrix
                  label="A"
                  values={matrixToShowInCheck}
                  accentClass="text-success"
                />
              </motion.div>
            </div>

            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.3, delay: 0.95 }}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 font-body text-body-sm ${
                allVerified
                  ? 'border-success/45 bg-success-container/60 text-on-success-container'
                  : 'border-warning/45 bg-warning-container/60 text-on-warning-container'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <HandCheckmarkSvg animateNow reducedMotion={reducedMotion} className="h-4 w-4" />
                {allVerified
                  ? 'Precisión verificada: al multiplicar Q × R volvemos a obtener A.'
                  : 'Multiplicación completada; revisa los errores numéricos.'}
              </span>
              <span className="font-mono-tabular text-mono-sm">
                Error: {formatScientific(checks.reconstructionError)}
              </span>
            </motion.div>
          </div>
        </div>
      </article>
    );
  }

  const showingAfterValues = activeStroke >= 4;
  const matrixToRender = showingAfterValues ? stepMath.afterMatrix : stepMath.beforeMatrix;
  const visibleRowUpdates = stepMath.rowUpdates.slice(0, 4);
  const hiddenColumnsCount = Math.max(0, stepMath.rowUpdates.length - visibleRowUpdates.length);
  const strokeKeyPrefix = `s${stepMath.stepIndex}`;

  return (
    <article
      aria-label={`Pizarra de la rotación ${stepMath.stepIndex + 1} de ${stepMath.totalSteps}`}
      className="whiteboard-paper flex h-full flex-col gap-4 rounded-lg border-2 border-outline-variant/85 p-4 shadow-card sm:p-5"
    >
      {/* Cabecera de pizarra y selector directo de trazos 1..6 */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/70 pb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 font-label text-label-sm text-primary">
            <PencilIcon className="h-3.5 w-3.5" />
            <span>Pizarra · Columna {stepMath.column + 1}</span>
          </span>
        </div>

        <div
          role="group"
          aria-label="Trazos de esta rotación"
          className="flex flex-wrap items-center gap-1"
        >
          {stepMath.strokes.map((stroke) => {
            const isCurrent = stroke.index === activeStroke;
            const isPast = stroke.index < activeStroke;
            return (
              <button
                key={stroke.index}
                type="button"
                onClick={() => onSelectStroke(stroke.index)}
                aria-pressed={isCurrent}
                title={stroke.shortTitle}
                className={`font-mono-tabular inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  isCurrent
                    ? 'border-primary bg-primary text-on-primary'
                    : isPast
                      ? 'border-success/50 bg-success-container/70 text-on-success-container hover:border-success'
                      : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary'
                }`}
              >
                {isPast ? '✓' : stroke.index + 1}
              </button>
            );
          })}
        </div>
      </header>

      {/* Trazo 1 (y vista de matriz actualizada en trazos 5 y 6) */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label text-label-sm text-on-surface-variant">
            {showingAfterValues ? 'Matriz después del giro' : 'Matriz antes del giro'}
          </span>
          {activeStroke === 0 && (
            <MovingPencilBadge reducedMotion={reducedMotion} />
          )}
        </div>

        <div className="overflow-x-auto rounded-md border border-outline-variant/80 bg-surface-container-lowest/90 p-2.5">
          <table
            className="w-full border-separate border-spacing-1.5"
            aria-label={
              showingAfterValues
                ? `Matriz después de la rotación ${stepMath.stepIndex + 1}`
                : `Matriz antes de la rotación ${stepMath.stepIndex + 1}`
            }
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  className="px-1 py-0.5 text-left font-label text-label-sm text-on-surface-variant"
                >
                  Fila
                </th>
                {(matrixToRender[0] ?? []).map((_, colIdx) => (
                  <th
                    key={`wb-h-${colIdx}`}
                    scope="col"
                    className={`font-mono-tabular px-1.5 py-0.5 text-right text-mono-sm ${
                      colIdx === stepMath.column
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
              {matrixToRender.map((row, rowIdx) => {
                const isPivotRow = rowIdx === stepMath.pivotRow;
                const isTargetRow = rowIdx === stepMath.targetRow;

                return (
                  <tr key={`wb-r-${rowIdx}`}>
                    <th scope="row" className="whitespace-nowrap pr-1 text-left">
                      <span
                        className={`font-mono-tabular inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs ${
                          isPivotRow
                            ? 'bg-secondary-container font-semibold text-on-secondary-container'
                            : isTargetRow
                              ? 'bg-warning-container font-semibold text-on-warning-container'
                              : 'text-on-surface-variant'
                        }`}
                      >
                        F{rowIdx + 1}
                        {isPivotRow && <span>(a)</span>}
                        {isTargetRow && <span>(b)</span>}
                      </span>
                    </th>

                    {row.map((cell, colIdx) => {
                      const isPivotFocus = isPivotRow && colIdx === stepMath.column;
                      const isTargetFocus = isTargetRow && colIdx === stepMath.column;
                      const isUpdatedCell =
                        showingAfterValues &&
                        (isPivotRow || isTargetRow) &&
                        colIdx >= stepMath.column;
                      const isConfirmedZero = activeStroke === 5 && isTargetFocus;
                      const isBelowDiagZero = rowIdx > colIdx && isExactZero(cell);

                      let tone =
                        'border-outline-variant/80 bg-surface-container-lowest text-on-surface';
                      if (isConfirmedZero) {
                        tone =
                          'border-success bg-success-container font-bold text-on-success-container';
                      } else if (isTargetFocus && !showingAfterValues) {
                        tone =
                          'border-warning bg-warning-container/80 font-bold text-on-warning-container';
                      } else if (isPivotFocus) {
                        tone =
                          'border-secondary bg-secondary-container/80 font-bold text-on-secondary-container';
                      } else if (isPivotRow) {
                        tone = 'border-accent-cyan/60 bg-secondary-container/35 text-on-surface';
                      } else if (isTargetRow) {
                        tone = 'border-warning/45 bg-warning-container/35 text-on-surface';
                      } else if (isBelowDiagZero) {
                        tone =
                          'border-success/55 bg-success-container/40 text-on-success-container';
                      }

                      return (
                        <td key={`wb-c-${rowIdx}-${colIdx}`} className="p-0">
                          <motion.div
                            animate={
                              isConfirmedZero && !reducedMotion
                                ? {
                                    scale: [1, 1.09, 1],
                                    boxShadow: [
                                      '0 0 0 0px rgba(0, 106, 97, 0.35)',
                                      '0 0 0 7px rgba(0, 106, 97, 0)',
                                      '0 0 0 0px rgba(0, 106, 97, 0)',
                                    ],
                                  }
                                : { scale: 1 }
                            }
                            transition={
                              reducedMotion ? { duration: 0 } : { duration: 0.45, ease: 'easeOut' }
                            }
                            title={`[${rowIdx + 1}, ${colIdx + 1}] = ${formatFullPrecision(cell)}`}
                            className={`font-mono-tabular relative min-w-[3.75rem] rounded-sm border px-2 py-1.5 text-right text-mono-sm ${tone}`}
                          >
                            {/* Círculos dibujados a mano en el trazo 1 sobre a y b */}
                            {!showingAfterValues && isPivotFocus && (
                              <HandCircleSvg
                                key={`${strokeKeyPrefix}-circle-a`}
                                color="#006688"
                                animateNow={activeStroke === 0}
                                reducedMotion={reducedMotion}
                              />
                            )}
                            {!showingAfterValues && isTargetFocus && (
                              <HandCircleSvg
                                key={`${strokeKeyPrefix}-circle-b`}
                                color="#904D00"
                                animateNow={activeStroke === 0}
                                reducedMotion={reducedMotion}
                              />
                            )}

                            {isConfirmedZero ? (
                              <span className="inline-flex items-center justify-end gap-1">
                                <span>0</span>
                                <HandCheckmarkSvg
                                  key={`${strokeKeyPrefix}-zero-chk`}
                                  animateNow
                                  reducedMotion={reducedMotion}
                                  className="h-3.5 w-3.5 shrink-0"
                                />
                              </span>
                            ) : isUpdatedCell ? (
                              <motion.span
                                key={`${strokeKeyPrefix}-upd-${rowIdx}-${colIdx}`}
                                initial={
                                  reducedMotion
                                    ? false
                                    : { opacity: 0, y: -9, scale: 0.84 }
                                }
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                transition={
                                  reducedMotion
                                    ? { duration: 0 }
                                    : {
                                        duration: 0.34,
                                        delay: Math.min((colIdx - stepMath.column) * 0.08, 0.32),
                                        ease: 'easeOut',
                                      }
                                }
                                className="inline-block font-semibold"
                              >
                                {formatMatrixNumber(cell, decimals)}
                              </motion.span>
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
      </section>

      {/* Zona de notas manuscritas progresivas (trazos 2 a 6) */}
      <div className="flex flex-col gap-3">
        {/* Trazo 2: Radio r */}
        {activeStroke >= 1 && (
          <motion.div
            key={`${strokeKeyPrefix}-radius`}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
            className={`rounded-md border px-3.5 py-2.5 ${
              activeStroke === 1
                ? 'border-primary/45 bg-surface-container-lowest shadow-card'
                : 'border-outline-variant/65 bg-surface-container-lowest/75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="block font-label text-label-sm text-primary">
                  2. Distancia (radio)
                </span>
                <p className="font-whiteboard mt-0.5 break-words text-xl leading-snug text-on-surface">
                  <HandwrittenTypewriter
                    text={stepMath.radiusEquation}
                    animateNow={activeStroke === 1 && !isPaused}
                    reducedMotion={reducedMotion}
                  />
                </p>
                <HandUnderlineSvg
                  color="#0855C4"
                  animateNow={activeStroke === 1}
                  reducedMotion={reducedMotion}
                />
              </div>
              {activeStroke === 1 && <MovingPencilBadge reducedMotion={reducedMotion} />}
            </div>
          </motion.div>
        )}

        {/* Trazo 3: c y s */}
        {activeStroke >= 2 && (
          <motion.div
            key={`${strokeKeyPrefix}-trig`}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
            className={`rounded-md border px-3.5 py-2.5 ${
              activeStroke === 2
                ? 'border-primary/45 bg-surface-container-lowest shadow-card'
                : 'border-outline-variant/65 bg-surface-container-lowest/75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="block font-label text-label-sm text-secondary">
                  3. Factores del giro (c y s)
                </span>
                <p className="font-whiteboard mt-0.5 whitespace-pre-wrap break-words text-xl leading-snug text-on-surface">
                  <HandwrittenTypewriter
                    text={stepMath.trigEquation}
                    animateNow={activeStroke === 2 && !isPaused}
                    reducedMotion={reducedMotion}
                  />
                </p>
              </div>
              {activeStroke === 2 && <MovingPencilBadge reducedMotion={reducedMotion} />}
            </div>
          </motion.div>
        )}

        {/* Trazo 4: Matriz de rotación 2×2 */}
        {activeStroke >= 3 && (
          <motion.div
            key={`${strokeKeyPrefix}-rotblock`}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
            className={`rounded-md border px-3.5 py-2.5 ${
              activeStroke === 3
                ? 'border-primary/45 bg-surface-container-lowest shadow-card'
                : 'border-outline-variant/65 bg-surface-container-lowest/75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-whiteboard text-xl text-primary">G =</span>
                  <div className="matrix-brackets bg-surface-container-low/75 px-3 py-1">
                    <div className="font-whiteboard grid grid-cols-2 gap-x-4 text-right text-xl leading-tight text-on-surface">
                      <span className="text-secondary">{stepMath.cText}</span>
                      <span className="text-warning">{stepMath.sText}</span>
                      <span className="text-warning">{stepMath.negSText}</span>
                      <span className="text-secondary">{stepMath.cText}</span>
                    </div>
                  </div>
                </div>

                <div className="min-w-[160px] flex-1">
                  <p className="font-whiteboard text-xl leading-snug text-on-surface">
                    <HandwrittenTypewriter
                      text="Girar no cambia el tamaño, solo la dirección."
                      animateNow={activeStroke === 3 && !isPaused}
                      reducedMotion={reducedMotion}
                    />
                  </p>
                  <HandUnderlineSvg
                    color="#006688"
                    animateNow={activeStroke === 3}
                    reducedMotion={reducedMotion}
                  />
                </div>
              </div>
              {activeStroke === 3 && <MovingPencilBadge reducedMotion={reducedMotion} />}
            </div>
          </motion.div>
        )}

        {/* Trazo 5: Combinación de filas */}
        {activeStroke >= 4 && (
          <motion.div
            key={`${strokeKeyPrefix}-combine`}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
            className={`rounded-md border px-3.5 py-2.5 ${
              activeStroke === 4
                ? 'border-primary/45 bg-surface-container-lowest shadow-card'
                : 'border-outline-variant/65 bg-surface-container-lowest/75'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="block font-label text-label-sm text-primary">
                  5. Combinar fila {stepMath.pivotRow + 1} y fila {stepMath.targetRow + 1}
                </span>
                <div className="mt-1.5 flex flex-col gap-1.5">
                  {visibleRowUpdates.map((upd, idx) => (
                    <motion.div
                      key={`${strokeKeyPrefix}-col-${upd.column}`}
                      initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.24, delay: idx * 0.08, ease: 'easeOut' }
                      }
                      className="rounded-sm border border-outline-variant/60 bg-surface-container-low/70 px-2.5 py-1.5"
                    >
                      <span className="font-label text-label-sm text-on-surface-variant">
                        Columna {upd.column + 1}
                      </span>
                      <p className="font-whiteboard break-words text-lg leading-snug text-secondary">
                        F{stepMath.pivotRow + 1}&apos;:{' '}
                        <HandwrittenTypewriter
                          text={upd.pivotFormula}
                          animateNow={activeStroke === 4 && idx === 0 && !isPaused}
                          reducedMotion={reducedMotion}
                        />
                      </p>
                      <p
                        className={`font-whiteboard break-words text-lg leading-snug ${
                          upd.column === stepMath.column ? 'text-success' : 'text-warning'
                        }`}
                      >
                        F{stepMath.targetRow + 1}&apos;:{' '}
                        <HandwrittenTypewriter
                          text={upd.targetFormula}
                          animateNow={activeStroke === 4 && idx === 0 && !isPaused}
                          reducedMotion={reducedMotion}
                        />
                      </p>
                    </motion.div>
                  ))}

                  {hiddenColumnsCount > 0 && (
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Y {hiddenColumnsCount}{' '}
                      {hiddenColumnsCount === 1 ? 'columna más' : 'columnas más'} con la misma
                      combinación (ya reflejadas en la tabla de arriba).
                    </p>
                  )}
                </div>
              </div>
              {activeStroke === 4 && <MovingPencilBadge reducedMotion={reducedMotion} />}
            </div>
          </motion.div>
        )}

        {/* Trazo 6: Confirmación verde del cero */}
        {activeStroke >= 5 && (
          <motion.div
            key={`${strokeKeyPrefix}-done`}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.24 }}
            className="flex items-center justify-between gap-2 rounded-md border border-success/50 bg-success-container/70 px-3.5 py-2.5 text-on-success-container"
          >
            <div className="flex items-center gap-2">
              <HandCheckmarkSvg
                key={`${strokeKeyPrefix}-banner-chk`}
                animateNow
                reducedMotion={reducedMotion}
                className="h-5 w-5 shrink-0"
              />
              <p className="font-whiteboard text-xl leading-snug">
                <HandwrittenTypewriter
                  text={`Listo: la posición [F${stepMath.targetRow + 1}, C${stepMath.column + 1}] ahora es 0.`}
                  animateNow={!isPaused}
                  reducedMotion={reducedMotion}
                />
              </p>
            </div>
            {activeStroke === 5 && <MovingPencilBadge reducedMotion={reducedMotion} />}
          </motion.div>
        )}
      </div>
    </article>
  );
}
