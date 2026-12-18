import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { factorizeMatrixQr, rotateMatrix } from '../api/client';
import {
  ApiError,
  type QrMode,
  type QrResponse,
  type RotateDegrees,
  type RotateResponse,
} from '../api/types';
import { matrixToGrid, parseGrid } from '../utils/matrix';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import { CalculatorIcon, MatrixGridIcon, RotateCwIcon, SpinnerIcon } from './Icons';
import { InfoHint } from './InfoHint';
import { MatrixEditor } from './MatrixEditor';
import { QrResultsPanel } from './QrResultsPanel';
import { RotateResultsPanel } from './RotateResultsPanel';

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
  onQrComputed: (qr: QrResponse) => void;
  onUserAction?: () => void;
  onUnauthorized: () => void;
}

const ROTATE_DEGREES_OPTIONS: readonly RotateDegrees[] = [90, 180, 270];

/**
 * Espacio de trabajo de factorización QR y rotación en dos columnas:
 * editor y acciones a la izquierda, resultados progresivos a la derecha.
 */
export function MatrixWorkspace({
  token,
  grid,
  onGridChange,
  result,
  onResultChange,
  onQrComputed,
  onUserAction,
  onUnauthorized,
}: MatrixWorkspaceProps) {
  const reducedMotion = useReducedMotion();
  const [qrMode, setQrMode] = useState<QrMode>('full');
  const [rotateDegrees, setRotateDegrees] = useState<RotateDegrees>(90);
  const [loadingAction, setLoadingAction] = useState<'qr' | 'rotate' | null>(null);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [invalidKeys, setInvalidKeys] = useState<ReadonlySet<string>>(() => new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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
      onQrComputed(response);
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
    onGridChange(matrixToGrid(values));
    setInvalidKeys(new Set());
    setError(null);
  }

  const busy = loadingAction !== null;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Columna izquierda: editor de matriz A y acciones */}
      <section className="flex flex-col gap-4 lg:col-span-5" aria-label="Matriz de entrada">
        <article className="flex flex-col gap-5 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6">
          <MatrixEditor
            grid={grid}
            onChange={handleEditorChange}
            idPrefix="main-matrix"
            title="Matriz de entrada A"
            showPresets
            invalidKeys={invalidKeys}
          />

          {/* Modo de factorización y rotación secundaria */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Modo de factorización"
              className="inline-flex flex-wrap items-center gap-1 rounded-full border border-outline-variant bg-surface-container p-1"
            >
              {(
                [
                  {
                    value: 'full',
                    label: 'Completa',
                    hint: 'Q es cuadrada (m×m) y R tiene la misma forma que A. Es la factorización completa.',
                  },
                  {
                    value: 'reduced',
                    label: 'Reducida',
                    hint: 'Solo se guardan las columnas necesarias: Q es m×n y R es n×n. Es más compacta cuando la matriz tiene más filas que columnas, y da el mismo resultado al multiplicar.',
                  },
                ] as const
              ).map((option) => (
                <div key={option.value} className="inline-flex items-center gap-1 pr-1">
                  <button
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
                  <InfoHint topic={option.label} text={option.hint} align="start" />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Ángulo de rotación"
                className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container p-1"
              >
                {ROTATE_DEGREES_OPTIONS.map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => setRotateDegrees(deg)}
                    aria-pressed={rotateDegrees === deg}
                    disabled={busy}
                    className={`font-mono-tabular rounded-full px-2.5 py-1 text-mono-sm transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                      rotateDegrees === deg
                        ? 'bg-secondary text-on-secondary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
              </div>

              <motion.button
                type="button"
                onClick={handleRotate}
                disabled={busy}
                whileTap={reducedMotion || busy ? undefined : { scale: 0.97 }}
                title={`Rotar matriz ${rotateDegrees} grados`}
                aria-label={`Rotar matriz ${rotateDegrees} grados`}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
              >
                {loadingAction === 'rotate' ? (
                  <SpinnerIcon className="h-4 w-4" />
                ) : (
                  <RotateCwIcon className="h-4 w-4" />
                )}
                <span>{loadingAction === 'rotate' ? 'Rotando...' : 'Rotar'}</span>
              </motion.button>

              <InfoHint
                topic="Rotación 90°/180°/270°"
                text="Gira la tabla de números completa en sentido horario, como girar una hoja. No es lo mismo que las rotaciones de Givens de la QR."
                align="end"
              />
            </div>
          </div>

          {/* Acción principal */}
          <footer className="flex flex-col gap-2 border-t border-outline-variant pt-4">
            <div className="flex items-center gap-2">
              <motion.button
                type="button"
                onClick={handleFactorizeQr}
                disabled={busy}
                whileTap={reducedMotion || busy ? undefined : { scale: 0.99 }}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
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
                text="Escribe A como Q × R: Q gira sin deformar y R es triangular (ceros bajo la diagonal). Lo hacemos con rotaciones de Givens: cada rotación crea un cero."
                align="end"
              />
            </div>

            <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
          </footer>
        </article>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />
      </section>

      {/* Columna derecha: resultados */}
      <section className="flex flex-col gap-4 lg:col-span-7" aria-label="Resultados">
        <AnimatePresence mode="wait">
          {busy && result === null && (
            <motion.div
              key="workspace-skeleton"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.16 }}
              aria-busy="true"
              aria-label="Calculando resultados"
              className="flex flex-col gap-4"
            >
              <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card">
                <div
                  className={`h-8 w-56 rounded-full bg-surface-container ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card">
                  <div
                    className={`mb-4 h-5 w-28 rounded bg-surface-container ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                  <div
                    className={`h-36 rounded-md bg-surface-container-low ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                </div>
                <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card">
                  <div
                    className={`mb-4 h-5 w-28 rounded bg-surface-container ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                  <div
                    className={`h-36 rounded-md bg-surface-container-low ${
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
              className={busy ? 'opacity-70 transition-opacity duration-150' : ''}
            >
              <QrResultsPanel
                result={result.data}
                inputMatrix={result.inputMatrix}
                resultId={result.id}
              />
            </div>
          )}

          {result?.kind === 'rotate' && (
            <div
              key={result.id}
              className={busy ? 'opacity-70 transition-opacity duration-150' : ''}
            >
              <RotateResultsPanel
                result={result.data}
                inputMatrix={result.inputMatrix}
                resultId={result.id}
                onLoadIntoEditor={handleLoadRotated}
              />
            </div>
          )}

          {!busy && result === null && (
            <motion.article
              key="empty-workspace"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.18 }}
              className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest/85 px-6 py-14 text-center"
            >
              <div
                className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container"
                aria-hidden="true"
              >
                <MatrixGridIcon className="h-6 w-6" />
              </div>
              <div className="flex max-w-sm flex-col gap-1">
                <h3 className="font-headline text-headline-md text-on-surface">
                  Listo para calcular
                </h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  Edita la matriz o elige un ejemplo rápido y presiona Factorizar QR para ver los
                  resultados.
                </p>
              </div>
            </motion.article>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
