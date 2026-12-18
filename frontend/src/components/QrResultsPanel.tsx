import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { QrResponse } from '../api/types';
import { diagnoseFromR } from '../utils/diagnostics';
import { CHECK_TOLERANCE, formatScientific } from '../utils/matrix';
import { AnimatedNumber } from './AnimatedNumber';
import { GivensStepper } from './GivensStepper';
import { AlertTriangleIcon, BoardIcon, CheckCircleIcon, PlayIcon, VerifiedIcon } from './Icons';
import { InfoHint } from './InfoHint';
import { MatrixDiagnostics } from './MatrixDiagnostics';
import { MatrixTable } from './MatrixTable';
import { StatisticsCard } from './StatisticsCard';

interface QrResultsPanelProps {
  result: QrResponse;
  inputMatrix: number[][];
  resultId: string;
}

type ResultSubTab = 'qr' | 'steps' | 'stats';

/**
 * Panel de resultados QR organizado en pestañas progresivas:
 * Matrices Q y R, Paso a paso y Estadísticas.
 */
export function QrResultsPanel({ result, inputMatrix, resultId }: QrResultsPanelProps) {
  const reducedMotion = useReducedMotion();
  const [activeSubTab, setActiveSubTab] = useState<ResultSubTab>('qr');
  const [decimals, setDecimals] = useState<4 | 6>(4);
  const [fastPlayTrigger, setFastPlayTrigger] = useState(0);
  const [guidedPlayTrigger, setGuidedPlayTrigger] = useState(0);
  const tabRefs = useRef<Partial<Record<ResultSubTab, HTMLButtonElement | null>>>({});

  const reconOk = result.checks.reconstructionError < CHECK_TOLERANCE;
  const orthoOk = result.checks.orthogonalityError < CHECK_TOLERANCE;
  const allVerified = reconOk && orthoOk;
  const diagonalSet = new Set(result.statistics?.diagonalMatrices ?? []);
  const hasPlayableSteps = (result.rotations?.length ?? 0) > 0;

  const availableTabs: { id: ResultSubTab; label: string }[] = [
    { id: 'qr', label: 'Matrices Q y R' },
    ...(result.rotations !== undefined ? [{ id: 'steps' as const, label: 'Paso a paso' }] : []),
    ...(result.statistics !== undefined ? [{ id: 'stats' as const, label: 'Estadísticas' }] : []),
  ];

  const maxMatrixCols = Math.max(result.q[0]?.length ?? 0, result.r[0]?.length ?? 0);
  const stackMatrices = maxMatrixCols > 4;
  const qrStatMatrices = useMemo(
    () => [
      { name: 'Q', values: result.q },
      { name: 'R', values: result.r },
    ],
    [result.q, result.r],
  );
  const diagnosis = useMemo(
    () => diagnoseFromR(result.r, result.dimensions.rows, result.dimensions.columns),
    [result.r, result.dimensions.rows, result.dimensions.columns],
  );

  function handleWatchFastMotion() {
    setActiveSubTab('steps');
    setFastPlayTrigger((prev) => prev + 1);
  }

  function handleWatchGuided() {
    setActiveSubTab('steps');
    setGuidedPlayTrigger((prev) => prev + 1);
  }

  function handleSubTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % availableTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + availableTabs.length) % availableTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = availableTabs.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextId = availableTabs[nextIndex].id;
      setActiveSubTab(nextId);
      tabRefs.current[nextId]?.focus();
    }
  }

  return (
    <motion.div
      key={resultId}
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
      aria-live="polite"
      className="flex flex-col gap-4"
    >
      {/* Barra superior: subpestañas, modo, insignia de verificación y selector de decimales */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-3.5 shadow-card sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Vistas de resultado"
            className="inline-flex flex-wrap items-center gap-1 rounded-full border border-outline-variant bg-surface-container p-1"
          >
            {availableTabs.map((tab, index) => {
              const selected = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`res-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`res-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveSubTab(tab.id)}
                  onKeyDown={(event) => handleSubTabKeyDown(event, index)}
                  className={`relative rounded-full px-3.5 py-1.5 font-label text-label-md transition-colors duration-150 cursor-pointer ${
                    selected
                      ? 'text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId={reducedMotion ? undefined : 'qr-result-subtab-pill'}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 380, damping: 32 }
                      }
                      className="absolute inset-0 rounded-full bg-primary shadow-card"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {result.rotations !== undefined && (
            <InfoHint
              topic="Paso a paso"
              text="Muestra cada rotación de Givens paso a paso: cómo dos filas giran para crear un cero bajo la diagonal."
              align="start"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono-tabular inline-flex items-center rounded-full bg-surface-container px-2.5 py-1 text-mono-sm text-on-surface-variant">
            A: {result.dimensions.rows}×{result.dimensions.columns}
          </span>
          <span className="inline-flex items-center rounded-full bg-secondary-container px-2.5 py-1 font-label text-label-sm text-on-secondary-container">
            Modo: {result.mode === 'reduced' ? 'reducida' : 'completa'}
          </span>

          <div className="inline-flex items-center gap-1">
            {allVerified ? (
              <span
                title={`Reconstrucción: ${formatScientific(result.checks.reconstructionError)} | Ortogonalidad: ${formatScientific(result.checks.orthogonalityError)}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container"
              >
                <VerifiedIcon className="h-4 w-4 shrink-0" />
                <span>Precisión verificada</span>
              </span>
            ) : (
              <span
                title={`Reconstrucción: ${formatScientific(result.checks.reconstructionError)} | Ortogonalidad: ${formatScientific(result.checks.orthogonalityError)}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-warning-container px-3 py-1 font-label text-label-sm text-on-warning-container"
              >
                <AlertTriangleIcon className="h-4 w-4 shrink-0" />
                <span>Revisar precisión</span>
              </span>
            )}
            <InfoHint
              topic="Precisión verificada"
              text="Comprobamos que Q × R reconstruye A y que Q no deforma (QᵀQ = I), con errores del orden de 10⁻¹⁵."
              align="end"
            />
          </div>

          {hasPlayableSteps && (
            <>
              <motion.button
                type="button"
                onClick={handleWatchGuided}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-primary px-3 py-1 font-label text-label-sm text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container cursor-pointer"
              >
                <BoardIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Explicación paso a paso</span>
              </motion.button>

              <motion.button
                type="button"
                onClick={handleWatchFastMotion}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary-container px-3 py-1 font-label text-label-sm text-on-secondary-container transition-colors duration-150 hover:bg-secondary hover:text-on-secondary cursor-pointer"
              >
                <PlayIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Ver en cámara rápida</span>
              </motion.button>
            </>
          )}

          <div
            role="group"
            aria-label="Cantidad de decimales"
            className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container p-1"
          >
            {([4, 6] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDecimals(option)}
                aria-pressed={decimals === option}
                title={`${option} decimales`}
                aria-label={`${option} decimales`}
                className={`font-mono-tabular inline-flex h-7 w-7 items-center justify-center rounded-full text-mono-sm transition-colors duration-150 cursor-pointer ${
                  decimals === option
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/*
        Los paneles siguen montados y se ocultan con hidden: así el paso a paso
        conserva su paso, su reproducción y su velocidad al cambiar de pestaña.
        La clase hidden evita que display:flex anule el atributo.
      */}
      <div
        id="res-panel-qr"
        role="tabpanel"
        aria-labelledby="res-tab-qr"
        tabIndex={0}
        hidden={activeSubTab !== 'qr'}
        className={activeSubTab === 'qr' ? 'block' : 'hidden'}
      >
        <motion.div
          animate={
            activeSubTab === 'qr'
              ? { opacity: 1, y: 0 }
              : { opacity: 0, y: reducedMotion ? 0 : 4 }
          }
          transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          className="flex flex-col gap-4"
        >
          {/* Resumen numérico compacto de precisión */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
              className="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card"
            >
              <div>
                <p className="font-label text-label-sm text-on-surface-variant">
                  Error de reconstrucción
                </p>
                <p className="font-mono-tabular mt-0.5 text-title-md text-on-surface">
                  <AnimatedNumber
                    value={result.checks.reconstructionError}
                    format={formatScientific}
                  />
                </p>
              </div>
              {reconOk ? (
                <CheckCircleIcon className="h-5 w-5 shrink-0 text-success" />
              ) : (
                <AlertTriangleIcon className="h-5 w-5 shrink-0 text-warning" />
              )}
            </motion.div>

            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reducedMotion ? { duration: 0 } : { duration: 0.22, delay: 0.06, ease: 'easeOut' }
              }
              className="flex items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card"
            >
              <div>
                <p className="font-label text-label-sm text-on-surface-variant">
                  Error de ortogonalidad
                </p>
                <p className="font-mono-tabular mt-0.5 text-title-md text-on-surface">
                  <AnimatedNumber
                    value={result.checks.orthogonalityError}
                    format={formatScientific}
                  />
                </p>
              </div>
              {orthoOk ? (
                <CheckCircleIcon className="h-5 w-5 shrink-0 text-success" />
              ) : (
                <AlertTriangleIcon className="h-5 w-5 shrink-0 text-warning" />
              )}
            </motion.div>
          </div>

          {/* Diagnóstico de estabilidad a partir de la diagonal de R */}
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion ? { duration: 0 } : { duration: 0.24, delay: 0.1, ease: 'easeOut' }
            }
          >
            <MatrixDiagnostics diagnosis={diagnosis} />
          </motion.div>

          {/* Tablas de Q y R con entrada escalonada y ayuda contextual */}
          <div
            className={`grid grid-cols-1 items-stretch gap-4 ${
              stackMatrices ? '' : 'md:grid-cols-2'
            }`}
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reducedMotion ? { duration: 0 } : { duration: 0.26, delay: 0.14, ease: 'easeOut' }
              }
              className="flex flex-col gap-1.5"
            >
              <div className="flex items-center gap-1.5 px-1">
                <span className="font-label text-label-sm text-on-surface-variant">
                  ¿Qué es la Matriz Q?
                </span>
                <InfoHint
                  topic="Matriz Q"
                  text="Matriz ortogonal que acumula todas las rotaciones: gira vectores sin cambiar sus tamaños ni ángulos."
                  align="start"
                />
              </div>
              <MatrixTable
                title="Matriz Q"
                subtitle="Ortogonal"
                values={result.q}
                decimals={decimals}
                animationKey={`${resultId}-q`}
                badge={diagonalSet.has('Q') ? 'Diagonal' : undefined}
              />
            </motion.div>

            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reducedMotion ? { duration: 0 } : { duration: 0.26, delay: 0.22, ease: 'easeOut' }
              }
              className="flex flex-col gap-1.5"
            >
              <div className="flex items-center gap-1.5 px-1">
                <span className="font-label text-label-sm text-on-surface-variant">
                  ¿Qué es la Matriz R?
                </span>
                <InfoHint
                  topic="Matriz R"
                  text="Matriz triangular superior: todos los valores bajo la diagonal son exactamente 0."
                  align="start"
                />
              </div>
              <MatrixTable
                title="Matriz R"
                subtitle="Triangular superior"
                values={result.r}
                decimals={decimals}
                highlightExactZeros
                animationKey={`${resultId}-r`}
                badge={diagonalSet.has('R') ? 'Diagonal' : undefined}
              />
            </motion.div>
          </div>
        </motion.div>
      </div>

      {result.rotations !== undefined && (
        <div
          id="res-panel-steps"
          role="tabpanel"
          aria-labelledby="res-tab-steps"
          tabIndex={0}
          hidden={activeSubTab !== 'steps'}
          className={activeSubTab === 'steps' ? 'block' : 'hidden'}
        >
          <motion.div
            animate={
              activeSubTab === 'steps'
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: reducedMotion ? 0 : 4 }
            }
            transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          >
            <GivensStepper
              rotations={result.rotations}
              initialMatrix={inputMatrix}
              qMatrix={result.q}
              rMatrix={result.r}
              checks={result.checks}
              decimals={decimals}
              fastPlayTrigger={fastPlayTrigger}
              guidedPlayTrigger={guidedPlayTrigger}
              isActive={activeSubTab === 'steps'}
            />
          </motion.div>
        </div>
      )}

      {result.statistics !== undefined && (
        <div
          id="res-panel-stats"
          role="tabpanel"
          aria-labelledby="res-tab-stats"
          tabIndex={0}
          hidden={activeSubTab !== 'stats'}
          className={activeSubTab === 'stats' ? 'block' : 'hidden'}
        >
          <motion.div
            animate={
              activeSubTab === 'stats'
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: reducedMotion ? 0 : 4 }
            }
            transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          >
            <StatisticsCard
              statistics={result.statistics}
              title="Estadísticas de Q y R"
              matrices={qrStatMatrices}
            />
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}
