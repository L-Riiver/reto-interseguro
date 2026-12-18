import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { factorizeMatrixQr, rotateMatrix } from '../api/client';
import {
  ApiError,
  type QrMode,
  type QrResponse,
  type RotateDegrees,
  type RotateResponse,
} from '../api/types';
import { parseGrid } from '../utils/matrix';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import { CalculatorIcon, RotateCwIcon, SpinnerIcon } from './Icons';
import { InfoHint } from './InfoHint';
import { MatrixEditor, type MatrixEditorHandle } from './MatrixEditor';
import { QrResultsPanel } from './QrResultsPanel';
import { RotateResultsPanel } from './RotateResultsPanel';
import { ScrollArea } from './ScrollArea';

/** Resultado activo del espacio de trabajo principal (QR o rotación geométrica). */
export type WorkspaceResult =
  | { kind: 'qr'; id: string; inputMatrix: number[][]; data: QrResponse }
  | { kind: 'rotate'; id: string; inputMatrix: number[][]; data: RotateResponse };

interface MatrixWorkspaceProps {
  token: string;
  grid: string[][];
  onGridChange: (nextGrid: string[][]) => void;
  result: WorkspaceResult | null;
  onResultChange: (next: WorkspaceResult | null) => void;
  onQrComputed?: (qr: QrResponse) => void;
  onNextStep?: () => void;
  onUserAction?: () => void;
  onUnauthorized: () => void;
}

const ROTATE_DEGREES_OPTIONS: readonly RotateDegrees[] = [90, 180, 270];

function gridMatchesMatrix(grid: string[][], matrix: number[][]): boolean {
  if (grid.length !== matrix.length) return false;
  for (let r = 0; r < matrix.length; r++) {
    if (grid[r]?.length !== matrix[r].length) return false;
    for (let c = 0; c < matrix[r].length; c++) {
      const parsed = Number(grid[r][c].trim());
      if (!Number.isFinite(parsed) || parsed !== matrix[r][c]) {
        return false;
      }
    }
  }
  return true;
}

/** Ilustración mínima de descomposición A -> Q·R para el estado vacío del Paso 1. */
function EmptyQrIllustration() {
  return (
    <svg
      viewBox="0 0 120 56"
      fill="none"
      aria-hidden="true"
      className="h-14 w-30 text-primary"
    >
      <rect
        x="4"
        y="8"
        width="32"
        height="40"
        rx="6"
        className="fill-secondary-container/70 stroke-primary/40"
        strokeWidth="1.5"
      />
      <circle cx="15" cy="21" r="2.2" className="fill-primary" />
      <circle cx="25" cy="21" r="2.2" className="fill-primary/55" />
      <circle cx="15" cy="35" r="2.2" className="fill-primary/55" />
      <circle cx="25" cy="35" r="2.2" className="fill-primary" />

      <path
        d="M44 28h14m0 0-4-4m4 4-4 4"
        className="stroke-accent-cyan"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <rect
        x="66"
        y="8"
        width="22"
        height="40"
        rx="5"
        className="fill-surface-container stroke-outline-variant"
        strokeWidth="1.5"
      />
      <rect
        x="94"
        y="8"
        width="22"
        height="40"
        rx="5"
        className="fill-success-container/70 stroke-success/50"
        strokeWidth="1.5"
      />
      <path d="M99 17h12M103 28h8M107 39h4" className="stroke-success" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Paso 1 (Factorizar): editor de matriz A y acciones a la izquierda (~38 %),
 * resultados QR o rotación y explicación paso a paso a la derecha (~62 %).
 */
export function MatrixWorkspace({
  token,
  grid,
  onGridChange,
  result,
  onResultChange,
  onQrComputed,
  onNextStep,
  onUserAction,
  onUnauthorized,
}: MatrixWorkspaceProps) {
  const reducedMotion = useReducedMotion();
  const [qrMode, setQrMode] = useState<QrMode>(() =>
    result?.kind === 'qr' ? result.data.mode : 'full',
  );
  const [rotateDegrees, setRotateDegrees] = useState<RotateDegrees>(90);
  const [loadingAction, setLoadingAction] = useState<'qr' | 'rotate' | null>(null);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [invalidKeys, setInvalidKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [explanationOpen, setExplanationOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const editorRef = useRef<MatrixEditorHandle | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Cuando hay un resultado QR vigente con pizarra, su tarjeta destacada o el botón
  // de reproducción toma la jerarquía primaria para dejar un único botón primario visible.
  const qrHeroHoldsPrimary = useMemo(() => {
    if (result?.kind !== 'qr') return false;
    const hasSteps = (result.data.rotations?.length ?? 0) > 0;
    if (!hasSteps) return false;
    if (explanationOpen) return true;
    return result.data.mode === qrMode && gridMatchesMatrix(grid, result.inputMatrix);
  }, [result, qrMode, grid, explanationOpen]);

  function handleEditorChange(nextGrid: string[][]) {
    onGridChange(nextGrid);
    if (invalidKeys.size > 0) {
      setInvalidKeys(new Set());
    }
  }

  function startController(): AbortController {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  }

  async function handleFactorizeQr() {
    const parsed = parseGrid(grid);
    if (!parsed.ok) {
      setInvalidKeys(parsed.invalidKeys);
      setError(parsed.message);
      return;
    }

    const controller = startController();
    onUserAction?.();
    setInvalidKeys(new Set());
    setError(null);
    setLoadingAction('qr');

    try {
      const response = await factorizeMatrixQr(parsed.values, qrMode, true, token, {
        signal: controller.signal,
        onSlowRequestChange: setIsSlow,
      });
      setExplanationOpen(false);
      onQrComputed?.(response);
      onResultChange({
        kind: 'qr',
        id: `qr-${Date.now()}`,
        inputMatrix: parsed.values,
        data: response,
      });
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          onUnauthorized();
          return;
        }
        setError(caught);
      } else {
        // Un fallo que no viene de la API es un error de la app: que no quede oculto al desarrollar.
        if (import.meta.env.DEV) console.error(caught);
        setError('No pudimos factorizar la matriz. Intenta nuevamente en unos segundos.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingAction(null);
        setIsSlow(false);
      }
    }
  }

  async function handleRotate() {
    const parsed = parseGrid(grid);
    if (!parsed.ok) {
      setInvalidKeys(parsed.invalidKeys);
      setError(parsed.message);
      return;
    }

    const controller = startController();
    onUserAction?.();
    setInvalidKeys(new Set());
    setError(null);
    setLoadingAction('rotate');

    try {
      const response = await rotateMatrix(parsed.values, rotateDegrees, token, {
        signal: controller.signal,
        onSlowRequestChange: setIsSlow,
      });
      setExplanationOpen(false);
      onResultChange({
        kind: 'rotate',
        id: `rot-${Date.now()}`,
        inputMatrix: parsed.values,
        data: response,
      });
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          onUnauthorized();
          return;
        }
        setError(caught);
      } else {
        setError('No pudimos rotar la matriz. Intenta nuevamente en unos segundos.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingAction(null);
        setIsSlow(false);
      }
    }
  }

  function handleLoadRotated(values: number[][]) {
    onUserAction?.();
    editorRef.current?.loadMatrix(values, 'Matriz rotada cargada.');
    setInvalidKeys(new Set());
    setError(null);
  }

  const busy = loadingAction !== null;

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(330px,38%)_1fr]">
      {/* Columna izquierda (~38 %): editor de matriz A y acciones */}
      <section
        className="flex flex-col gap-3 lg:h-full lg:min-h-0"
        aria-label="Matriz de entrada"
      >
        <article className="flex flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-card lg:min-h-0 lg:flex-1">
          <ScrollArea contentClassName="gap-3 p-4">
            <MatrixEditor
              ref={editorRef}
              grid={grid}
              onChange={handleEditorChange}
              idPrefix="main-matrix"
              title="Matriz A"
              showPresets
              invalidKeys={invalidKeys}
            />

            {/* Selector Completa / Reducida */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-3">
              <div className="flex items-center gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">Modo QR</span>
                <InfoHint
                  topic="Modo Completa y Reducida"
                  text="Completa: Q es cuadrada (m×m) y R tiene la forma de A. Reducida: guarda solo las columnas necesarias (Q m×n y R n×n), más compacta cuando hay más filas que columnas."
                  align="start"
                />
              </div>

              <div
                role="group"
                aria-label="Modo de factorización"
                className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container p-0.5"
              >
                {(
                  [
                    { value: 'full', label: 'Completa' },
                    { value: 'reduced', label: 'Reducida' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setQrMode(option.value)}
                    aria-pressed={qrMode === option.value}
                    disabled={busy}
                    className={`rounded-full px-3 py-1 font-label text-label-sm transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                      qrMode === option.value
                        ? 'bg-primary text-on-primary shadow-card'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <ErrorBanner error={error} onDismiss={() => setError(null)} />
          </ScrollArea>

          {/* Pie fijo con acción principal QR y rotación discreta */}
          <footer className="flex shrink-0 flex-col gap-2.5 border-t border-outline-variant bg-surface-container-lowest px-4 py-3">
            <div className="flex items-center gap-1.5">
              <motion.button
                type="button"
                onClick={handleFactorizeQr}
                disabled={busy}
                whileTap={reducedMotion || busy ? undefined : { scale: 0.99 }}
                className={`inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full px-5 py-2 font-label text-label-lg transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer ${
                  qrHeroHoldsPrimary
                    ? 'border border-primary/45 bg-surface-container-lowest text-primary hover:border-primary hover:bg-surface-container-low'
                    : 'bg-primary text-on-primary shadow-card hover:bg-primary-container'
                }`}
              >
                {loadingAction === 'qr' ? (
                  <>
                    <SpinnerIcon className="h-4 w-4" />
                    <span>Factorizando...</span>
                  </>
                ) : (
                  <>
                    <CalculatorIcon className="h-4 w-4" />
                    <span>Factorizar QR</span>
                  </>
                )}
              </motion.button>
              <InfoHint
                topic="Factorizar QR"
                text="Descompone A como Q × R con rotaciones de Givens: Q gira sin deformar y R es triangular superior."
                align="end"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <motion.button
                  type="button"
                  onClick={handleRotate}
                  disabled={busy}
                  whileTap={reducedMotion || busy ? undefined : { scale: 0.97 }}
                  title={`Rotar matriz ${rotateDegrees} grados`}
                  aria-label={`Rotar matriz ${rotateDegrees} grados`}
                  className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-label text-label-sm text-on-surface transition-colors duration-150 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                >
                  {loadingAction === 'rotate' ? (
                    <SpinnerIcon className="h-3.5 w-3.5" />
                  ) : (
                    <RotateCwIcon className="h-3.5 w-3.5" />
                  )}
                  <span>{loadingAction === 'rotate' ? 'Rotando...' : 'Rotar'}</span>
                </motion.button>

                <div
                  role="group"
                  aria-label="Ángulo de rotación"
                  className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container p-0.5"
                >
                  {ROTATE_DEGREES_OPTIONS.map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setRotateDegrees(deg)}
                      aria-pressed={rotateDegrees === deg}
                      disabled={busy}
                      className={`font-mono-tabular rounded-full px-2 py-0.5 text-mono-sm transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                        rotateDegrees === deg
                          ? 'bg-secondary text-on-secondary'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>

              <InfoHint
                topic="Rotación 90°/180°/270°"
                text="Gira la tabla completa en sentido horario, como girar una hoja. Es distinta a las rotaciones de Givens."
                align="end"
              />
            </div>

            <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
          </footer>
        </article>
      </section>

      {/* Columna derecha (~62 %): resultados o explicación paso a paso */}
      <section className="flex flex-col lg:h-full lg:min-h-0" aria-label="Resultados">
        <AnimatePresence mode="wait">
          {busy && result === null && (
            <motion.div
              key="workspace-skeleton"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.14 }}
              aria-busy="true"
              aria-label="Calculando resultados"
              className="flex flex-col gap-3"
            >
              <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
                <div
                  className={`h-10 w-64 rounded-md bg-surface-container ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
                  <div
                    className={`mb-3 h-4 w-24 rounded bg-surface-container ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                  <div
                    className={`h-32 rounded-md bg-surface-container-low ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                </div>
                <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
                  <div
                    className={`mb-3 h-4 w-24 rounded bg-surface-container ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                  <div
                    className={`h-32 rounded-md bg-surface-container-low ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {result?.kind === 'qr' && (
            <div
              key={result.id}
              className={`flex flex-col lg:h-full lg:min-h-0 ${
                busy ? 'opacity-70 transition-opacity duration-150' : ''
              }`}
            >
              <QrResultsPanel
                result={result.data}
                inputMatrix={result.inputMatrix}
                resultId={result.id}
                explanationOpen={explanationOpen}
                onExplanationOpenChange={setExplanationOpen}
                onNextStep={onNextStep}
              />
            </div>
          )}

          {result?.kind === 'rotate' && (
            <div
              key={result.id}
              className={`flex flex-col lg:h-full lg:min-h-0 ${
                busy ? 'opacity-70 transition-opacity duration-150' : ''
              }`}
            >
              <RotateResultsPanel
                result={result.data}
                inputMatrix={result.inputMatrix}
                resultId={result.id}
                onLoadIntoEditor={handleLoadRotated}
                onNextStep={onNextStep}
              />
            </div>
          )}

          {!busy && result === null && (
            <motion.article
              key="empty-workspace"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.16 }}
              className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest/85 px-6 py-12 text-center"
            >
              <EmptyQrIllustration />
              <p className="font-body text-body-md text-on-surface-variant">
                Ingresa una matriz y presiona <strong className="font-semibold text-on-surface">Factorizar QR</strong>
              </p>
            </motion.article>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
