import { useEffect, useId, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { QrResponse } from '../api/types';
import { diagnoseFromR } from '../utils/diagnostics';
import { CHECK_TOLERANCE, formatScientific } from '../utils/matrix';
import { AnimatedNumber } from './AnimatedNumber';
import { GivensStepper } from './GivensStepper';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  PlayIcon,
} from './Icons';
import { InfoHint } from './InfoHint';
import { DIAGNOSIS_LEVEL_META, MatrixDiagnostics } from './MatrixDiagnostics';
import { MatrixTable } from './MatrixTable';
import { ScrollArea } from './ScrollArea';

interface QrResultsPanelProps {
  result: QrResponse;
  inputMatrix: number[][];
  resultId: string;
  explanationOpen: boolean;
  onExplanationOpenChange: (open: boolean) => void;
  onNextStep?: () => void;
}

type MatrixTab = 'q' | 'r';

/**
 * Panel de resultados del Paso 1 tras factorizar A = Q·R:
 * destaca el acceso a la explicación paso a paso, muestra Q y R compactas
 * con chips desplegables de precisión y diagnóstico, y cambia a modo pizarra.
 */
export function QrResultsPanel({
  result,
  inputMatrix,
  resultId,
  explanationOpen,
  onExplanationOpenChange,
  onNextStep,
}: QrResultsPanelProps) {
  const reducedMotion = useReducedMotion();
  const [decimals, setDecimals] = useState<4 | 6>(4);
  const [checksOpen, setChecksOpen] = useState(false);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [matrixTab, setMatrixTab] = useState<MatrixTab>('q');
  const [guidedPlayTrigger, setGuidedPlayTrigger] = useState(0);

  const checksPanelId = useId();
  const diagnosisPanelId = useId();

  useEffect(() => {
    setChecksOpen(false);
    setDiagnosisOpen(false);
    setMatrixTab('q');
  }, [resultId]);

  const reconOk = result.checks.reconstructionError < CHECK_TOLERANCE;
  const orthoOk = result.checks.orthogonalityError < CHECK_TOLERANCE;
  const allVerified = reconOk && orthoOk;
  const diagonalSet = new Set(result.statistics?.diagonalMatrices ?? []);
  const rotationCount = result.rotations?.length ?? 0;
  const hasPlayableSteps = rotationCount > 0;

  const maxMatrixCols = Math.max(result.q[0]?.length ?? 0, result.r[0]?.length ?? 0);
  const useMatrixTabs = maxMatrixCols > 4;

  const diagnosis = useMemo(
    () => diagnoseFromR(result.r, result.dimensions.rows, result.dimensions.columns),
    [result.r, result.dimensions.rows, result.dimensions.columns],
  );
  const diagnosisMeta = DIAGNOSIS_LEVEL_META[diagnosis.level];
  const DiagnosisIcon = diagnosisMeta.Icon;

  function handleOpenExplanation() {
    onExplanationOpenChange(true);
    setGuidedPlayTrigger((prev) => prev + 1);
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
      {explanationOpen && hasPlayableSteps && result.rotations ? (
        <div className="flex flex-col gap-2.5 lg:h-full lg:min-h-0">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 shadow-card">
            <button
              type="button"
              onClick={() => onExplanationOpenChange(false)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container cursor-pointer"
            >
              <ArrowLeftIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Volver al resultado</span>
            </button>

            <div className="flex items-center gap-2">
              <span className="font-title text-label-lg font-semibold text-on-surface">
                Explicación paso a paso
              </span>
              <span className="font-mono-tabular rounded-full bg-secondary-container px-2.5 py-0.5 text-mono-sm text-on-secondary-container">
                {rotationCount} {rotationCount === 1 ? 'rotación' : 'rotaciones'}
              </span>
            </div>
          </div>

          <ScrollArea contentClassName="gap-3 pr-0.5">
            <GivensStepper
              rotations={result.rotations}
              initialMatrix={inputMatrix}
              qMatrix={result.q}
              rMatrix={result.r}
              checks={result.checks}
              decimals={decimals}
              guidedPlayTrigger={guidedPlayTrigger}
              isActive={explanationOpen}
            />
          </ScrollArea>
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:h-full lg:min-h-0">
          <ScrollArea contentClassName="gap-3 pr-0.5">
            {/* 1. Tarjeta destacada de invitación a la pizarra (jerarquía principal) */}
            {hasPlayableSteps && (
              <article className="relative overflow-hidden rounded-lg border border-primary/30 bg-gradient-to-r from-primary/[0.08] via-secondary-container/45 to-surface-container-lowest p-4 shadow-elevated ring-1 ring-primary/15">
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1.5 bg-primary"
                />
                <div className="flex flex-col gap-3 pl-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h3 className="font-headline text-headline-md leading-snug text-primary">
                      ¿Cómo se obtuvo este resultado?
                    </h3>
                    <p className="font-body text-body-md text-on-surface">
                      Te lo mostramos paso a paso, como en una pizarra:{' '}
                      <strong className="font-semibold text-primary">
                        {rotationCount} {rotationCount === 1 ? 'rotación' : 'rotaciones'}
                      </strong>
                    </p>
                  </div>

                  <motion.button
                    type="button"
                    onClick={handleOpenExplanation}
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 font-label text-label-lg text-on-primary shadow-elevated transition-colors duration-150 hover:bg-primary-container cursor-pointer"
                  >
                    <PlayIcon className="h-4 w-4 shrink-0" />
                    <span>Ver explicación paso a paso</span>
                  </motion.button>
                </div>
              </article>
            )}

            {/* 2. Barra compacta de estado: forma, chip de precisión, chip de diagnóstico y decimales */}
            <div className="flex flex-col gap-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-3.5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono-tabular inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 text-mono-sm text-on-surface-variant">
                    A: {result.dimensions.rows}×{result.dimensions.columns} ·{' '}
                    {result.mode === 'reduced' ? 'reducida' : 'completa'}
                  </span>

                  {/* Chip de precisión desplegable */}
                  <button
                    type="button"
                    onClick={() => setChecksOpen((prev) => !prev)}
                    aria-expanded={checksOpen}
                    aria-controls={checksPanelId}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                      allVerified
                        ? 'border-success/35 bg-success-container/80 text-on-success-container hover:bg-success-container'
                        : 'border-warning/40 bg-warning-container/85 text-on-warning-container hover:bg-warning-container'
                    }`}
                  >
                    {allVerified ? (
                      <CheckIcon className="h-3 w-3 shrink-0" />
                    ) : (
                      <AlertTriangleIcon className="h-3 w-3 shrink-0" />
                    )}
                    <span>{allVerified ? 'Precisión verificada' : 'Revisar precisión'}</span>
                    <ChevronDownIcon
                      className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                        checksOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {/* Chip de diagnóstico desplegable */}
                  <button
                    type="button"
                    onClick={() => setDiagnosisOpen((prev) => !prev)}
                    aria-expanded={diagnosisOpen}
                    aria-controls={diagnosisPanelId}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-label text-label-sm transition-colors duration-150 cursor-pointer ${diagnosisMeta.chipButton}`}
                  >
                    <DiagnosisIcon className="h-3 w-3 shrink-0" />
                    <span>{diagnosisMeta.label}</span>
                    <ChevronDownIcon
                      className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                        diagnosisOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {!hasPlayableSteps && result.rotations !== undefined && (
                    <span className="inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 font-label text-label-sm text-on-surface-variant">
                      0 rotaciones
                    </span>
                  )}
                </div>

                {/* Selector único de decimales */}
                <div
                  role="group"
                  aria-label="Cantidad de decimales"
                  className="inline-flex items-center gap-0.5 rounded-full border border-outline-variant bg-surface-container p-0.5"
                >
                  {([4, 6] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setDecimals(option)}
                      aria-pressed={decimals === option}
                      title={`${option} decimales`}
                      aria-label={`${option} decimales`}
                      className={`font-mono-tabular inline-flex h-6 items-center justify-center rounded-full px-2 text-mono-sm transition-colors duration-150 cursor-pointer ${
                        decimals === option
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {option}d
                    </button>
                  ))}
                </div>
              </div>

              {/* Desplegable de errores numéricos */}
              <AnimatePresence initial={false}>
                {checksOpen && (
                  <motion.div
                    id={checksPanelId}
                    key="qr-checks-detail"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    transition={reducedMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
                    className="overflow-hidden"
                  >
                    <div className="grid grid-cols-1 gap-2 border-t border-outline-variant/70 pt-2.5 sm:grid-cols-2">
                      <div className="flex items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-2">
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="font-label text-label-sm text-on-surface-variant">
                              Error de reconstrucción
                            </span>
                            <InfoHint
                              topic="Reconstrucción"
                              text="Comprueba que Q × R reproduce la matriz original A con error cercano a 10⁻¹⁵."
                              align="start"
                            />
                          </div>
                          <p className="font-mono-tabular text-mono-md font-semibold text-on-surface">
                            <AnimatedNumber
                              value={result.checks.reconstructionError}
                              format={formatScientific}
                              durationMs={180}
                            />
                          </p>
                        </div>
                        {reconOk ? (
                          <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <AlertTriangleIcon className="h-4 w-4 shrink-0 text-warning" />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-2">
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="font-label text-label-sm text-on-surface-variant">
                              Error de ortogonalidad
                            </span>
                            <InfoHint
                              topic="Ortogonalidad"
                              text="Comprueba que QᵀQ = I, es decir, que Q gira sin deformar longitudes ni ángulos."
                              align="end"
                            />
                          </div>
                          <p className="font-mono-tabular text-mono-md font-semibold text-on-surface">
                            <AnimatedNumber
                              value={result.checks.orthogonalityError}
                              format={formatScientific}
                              durationMs={180}
                            />
                          </p>
                        </div>
                        {orthoOk ? (
                          <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <AlertTriangleIcon className="h-4 w-4 shrink-0 text-warning" />
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Desplegable de diagnóstico */}
              <AnimatePresence initial={false}>
                {diagnosisOpen && (
                  <motion.div
                    id={diagnosisPanelId}
                    key="qr-diagnosis-detail"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    transition={reducedMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
                    className="overflow-hidden border-t border-outline-variant/70 pt-2.5"
                  >
                    <MatrixDiagnostics diagnosis={diagnosis} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Avisos numéricos de la API (por ejemplo, pivotes de ruido fijados en 0) */}
            {result.notes && result.notes.length > 0 && (
              <aside
                aria-label="Notas del cálculo"
                className="flex items-start gap-2.5 rounded-lg border border-warning/35 bg-warning-container/45 px-3.5 py-2.5 text-on-warning-container shadow-card"
              >
                <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-label text-label-sm">
                    {result.notes.length === 1
                      ? 'Ajuste numérico aplicado'
                      : 'Ajustes numéricos aplicados'}
                  </p>
                  <ul className="flex flex-col gap-0.5 font-body text-body-sm">
                    {result.notes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              </aside>
            )}

            {/* 3. Matrices Q y R: lado a lado si caben, o en dos pestañas pequeñas si son anchas */}
            {useMatrixTabs ? (
              <div className="flex flex-col gap-2">
                <div
                  role="tablist"
                  aria-label="Seleccionar matriz Q o R"
                  className="inline-flex w-fit items-center gap-1 rounded-full border border-outline-variant bg-surface-container p-0.5"
                >
                  {(
                    [
                      { id: 'q', label: 'Matriz Q' },
                      { id: 'r', label: 'Matriz R' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={matrixTab === tab.id}
                      onClick={() => setMatrixTab(tab.id)}
                      className={`rounded-full px-3 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                        matrixTab === tab.id
                          ? 'bg-primary text-on-primary shadow-card'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {matrixTab === 'q' ? (
                  <MatrixTable
                    title="Matriz Q"
                    subtitle="Ortogonal"
                    hint={{
                      topic: 'Matriz Q',
                      text: 'Matriz ortogonal que acumula las rotaciones: gira vectores sin cambiar sus tamaños ni ángulos.',
                    }}
                    values={result.q}
                    decimals={decimals}
                    animationKey={`${resultId}-q`}
                    badge={diagonalSet.has('Q') ? 'Diagonal' : undefined}
                  />
                ) : (
                  <MatrixTable
                    title="Matriz R"
                    subtitle="Triangular superior"
                    hint={{
                      topic: 'Matriz R',
                      text: 'Matriz triangular superior: todos los valores bajo la diagonal son exactamente 0.',
                    }}
                    values={result.r}
                    decimals={decimals}
                    highlightExactZeros
                    animationKey={`${resultId}-r`}
                    badge={diagonalSet.has('R') ? 'Diagonal' : undefined}
                  />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2">
                <MatrixTable
                  title="Matriz Q"
                  subtitle="Ortogonal"
                  hint={{
                    topic: 'Matriz Q',
                    text: 'Matriz ortogonal que acumula las rotaciones: gira vectores sin cambiar sus tamaños ni ángulos.',
                  }}
                  values={result.q}
                  decimals={decimals}
                  animationKey={`${resultId}-q`}
                  badge={diagonalSet.has('Q') ? 'Diagonal' : undefined}
                />

                <MatrixTable
                  title="Matriz R"
                  subtitle="Triangular superior"
                  hint={{
                    topic: 'Matriz R',
                    text: 'Matriz triangular superior: todos los valores bajo la diagonal son exactamente 0.',
                  }}
                  values={result.r}
                  decimals={decimals}
                  highlightExactZeros
                  animationKey={`${resultId}-r`}
                  badge={diagonalSet.has('R') ? 'Diagonal' : undefined}
                />
              </div>
            )}
          </ScrollArea>

          {/* Pie de avance al Paso 2 */}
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
        </div>
      )}
    </motion.div>
  );
}
