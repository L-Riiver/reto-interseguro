import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { computeMatrixStatistics } from '../api/client';
import {
  ApiError,
  type NamedMatrix,
  type StatisticsResponse,
} from '../api/types';
import { createZeroGrid, matrixToGrid, parseGrid } from '../utils/matrix';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartBarIcon,
  DownloadIcon,
  PlusIcon,
  SpinnerIcon,
  TrashIcon,
} from './Icons';
import { MatrixEditor } from './MatrixEditor';
import { MatrixTable } from './MatrixTable';
import type { WorkspaceResult } from './MatrixWorkspace';
import { ScrollArea } from './ScrollArea';
import { StatisticsCard } from './StatisticsCard';

const MAX_DIRECT_MATRICES = 10;

/** Matriz editable con identificador interno y nombre para calcular sus estadísticas. */
export interface DirectMatrixItem {
  id: string;
  name: string;
  grid: string[][];
}

interface DirectStatisticsPanelProps {
  token: string;
  items: DirectMatrixItem[];
  onItemsChange: (nextItems: DirectMatrixItem[]) => void;
  result: StatisticsResponse | null;
  onResultChange: (next: StatisticsResponse | null) => void;
  resultMatrices?: NamedMatrix[];
  onResultMatricesChange?: (next: NamedMatrix[]) => void;
  workspaceResult: WorkspaceResult | null;
  useCustomMode: boolean;
  onUseCustomModeChange: (next: boolean) => void;
  cachedStep1Stats: StatisticsResponse | null;
  onCacheStep1Stats: (resultId: string, stats: StatisticsResponse) => void;
  onGoToStep1: () => void;
  onNextStep: () => void;
  onUserAction?: () => void;
  onUnauthorized: () => void;
}

/**
 * Paso 2 (Estadísticas): conectado automáticamente a los resultados del Paso 1
 * (Q y R, o matriz rotada) sin repetir llamadas cuando ya incluye estadísticas,
 * con acceso directo al editor personalizado de matrices.
 */
export function DirectStatisticsPanel({
  token,
  items,
  onItemsChange,
  result,
  onResultChange,
  resultMatrices,
  onResultMatricesChange,
  workspaceResult,
  useCustomMode,
  onUseCustomModeChange,
  cachedStep1Stats,
  onCacheStep1Stats,
  onGoToStep1,
  onNextStep,
  onUserAction,
  onUnauthorized,
}: DirectStatisticsPanelProps) {
  const reducedMotion = useReducedMotion();
  const [submitting, setSubmitting] = useState(false);
  const [loadingConnected, setLoadingConnected] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [invalidByMatrix, setInvalidByMatrix] = useState<Record<string, ReadonlySet<string>>>({});
  const abortRef = useRef<AbortController | null>(null);
  const nextCounterRef = useRef<number>(items.length + 1);

  const hasStep1Result = workspaceResult !== null;
  const inConnectedMode = hasStep1Result && !useCustomMode;

  const step1Matrices = useMemo<NamedMatrix[]>(() => {
    if (!workspaceResult) return [];
    if (workspaceResult.kind === 'qr') {
      return [
        { name: 'Q', values: workspaceResult.data.q },
        { name: 'R', values: workspaceResult.data.r },
      ];
    }
    return [{ name: 'rotada', values: workspaceResult.data.rotated }];
  }, [workspaceResult]);

  const step1SourceLabel = useMemo(() => {
    if (!workspaceResult) return '';
    if (workspaceResult.kind === 'qr') return 'Q y R';
    return `matriz rotada (${workspaceResult.data.degrees}°)`;
  }, [workspaceResult]);

  const connectedStatistics = useMemo<StatisticsResponse | null>(() => {
    if (!workspaceResult) return null;
    return workspaceResult.data.statistics ?? cachedStep1Stats;
  }, [workspaceResult, cachedStep1Stats]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Si el Paso 1 produjo matrices sin estadísticas embebidas, las solicita una vez.
  useEffect(() => {
    if (!inConnectedMode || !workspaceResult || connectedStatistics !== null) {
      setLoadingConnected(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setLoadingConnected(true);

    void computeMatrixStatistics(step1Matrices, token, {
      signal: controller.signal,
      onSlowRequestChange: setIsSlow,
    })
      .then((stats) => {
        if (controller.signal.aborted) return;
        onCacheStep1Stats(workspaceResult.id, stats);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        if (caught instanceof ApiError) {
          if (caught.isUnauthorized) {
            onUnauthorized();
            return;
          }
          setError(caught);
        } else {
          setError('No pudimos calcular las estadísticas del paso 1. Intenta nuevamente.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingConnected(false);
          setIsSlow(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    inConnectedMode,
    workspaceResult,
    connectedStatistics,
    step1Matrices,
    token,
    onCacheStep1Stats,
    onUnauthorized,
  ]);

  function handleAddMatrix() {
    if (items.length >= MAX_DIRECT_MATRICES) return;
    const index = nextCounterRef.current;
    nextCounterRef.current += 1;
    const created: DirectMatrixItem = {
      id: `direct-${Date.now()}-${index}`,
      name: `M${index}`,
      grid: createZeroGrid(2, 2),
    };
    onItemsChange([...items, created]);
  }

  function handleRemoveMatrix(id: string) {
    if (items.length <= 1) return;
    onItemsChange(items.filter((item) => item.id !== id));
    setInvalidByMatrix((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }

  function handleRenameMatrix(id: string, name: string) {
    onItemsChange(items.map((item) => (item.id === id ? { ...item, name } : item)));
  }

  function handleGridUpdate(id: string, nextGrid: string[][]) {
    onItemsChange(items.map((item) => (item.id === id ? { ...item, grid: nextGrid } : item)));
    if (invalidByMatrix[id]?.size) {
      setInvalidByMatrix((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
  }

  function handleImportFromStep1() {
    if (step1Matrices.length === 0) return;
    const stamp = Date.now();
    onItemsChange(
      step1Matrices.map((matrix, idx) => ({
        id: `step1-${stamp}-${idx}`,
        name: matrix.name,
        grid: matrixToGrid(matrix.values),
      })),
    );
    setInvalidByMatrix({});
    setError(null);
  }

  async function handleSubmit() {
    const payload: NamedMatrix[] = [];
    const invalidMap: Record<string, ReadonlySet<string>> = {};

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const cleanName = item.name.trim();
      if (cleanName.length === 0) {
        setError(`La matriz #${i + 1} necesita un nombre.`);
        return;
      }

      const parsed = parseGrid(item.grid);
      if (!parsed.ok) {
        invalidMap[item.id] = parsed.invalidKeys;
      } else {
        payload.push({ name: cleanName, values: parsed.values });
      }
    }

    if (Object.keys(invalidMap).length > 0) {
      setInvalidByMatrix(invalidMap);
      setError('Hay celdas sin números válidos en una o más matrices. Revisa las marcadas.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    onUserAction?.();

    setInvalidByMatrix({});
    setError(null);
    setSubmitting(true);

    try {
      const stats = await computeMatrixStatistics(payload, token, {
        signal: controller.signal,
        onSlowRequestChange: setIsSlow,
      });
      onResultChange(stats);
      onResultMatricesChange?.(payload);
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          onUnauthorized();
          return;
        }
        setError(caught);
      } else {
        setError('No pudimos calcular las estadísticas. Intenta nuevamente en unos segundos.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setSubmitting(false);
        setIsSlow(false);
      }
    }
  }

  const activeStats = inConnectedMode ? connectedStatistics : result;
  const activeMatrices = inConnectedMode ? step1Matrices : resultMatrices;
  const activeTitle = inConnectedMode
    ? workspaceResult?.kind === 'qr'
      ? 'Estadísticas de Q y R'
      : 'Estadísticas de la matriz rotada'
    : 'Resultados estadísticos';
  const busy = inConnectedMode ? loadingConnected : submitting;

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(330px,38%)_1fr]">
      {/* Columna izquierda (~38 %): origen conectado o editor directo */}
      <section
        aria-label="Matrices para estadísticas"
        className="flex flex-col lg:h-full lg:min-h-0"
      >
        {inConnectedMode ? (
          <article className="flex flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-card lg:min-h-0 lg:flex-1">
            <header className="flex shrink-0 flex-col gap-1.5 border-b border-outline-variant px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-on-surface">Matrices del paso 1</h2>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    onUseCustomModeChange(true);
                  }}
                  className="font-label text-label-sm text-primary hover:underline cursor-pointer"
                >
                  Usar otras matrices
                </button>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                Usando los resultados del paso 1:{' '}
                <strong className="font-semibold text-on-surface">{step1SourceLabel}.</strong>
              </p>
            </header>

            <ScrollArea contentClassName="gap-3 p-4">
              {step1Matrices.map((matrix) => (
                <MatrixTable
                  key={`${workspaceResult?.id}-${matrix.name}`}
                  title={`Matriz ${matrix.name}`}
                  values={matrix.values}
                  decimals={4}
                  highlightExactZeros={matrix.name === 'R'}
                  animationKey={`stats-src-${workspaceResult?.id}-${matrix.name}`}
                />
              ))}
            </ScrollArea>
          </article>
        ) : (
          <article className="flex flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-card lg:min-h-0 lg:flex-1">
            <header className="flex shrink-0 flex-col gap-2 border-b border-outline-variant px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-on-surface">Matrices</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasStep1Result && (
                    <button
                      type="button"
                      onClick={handleImportFromStep1}
                      disabled={submitting}
                      title={`Copiar ${step1SourceLabel} al editor`}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary disabled:opacity-50 cursor-pointer"
                    >
                      <DownloadIcon className="h-3.5 w-3.5" />
                      <span>Copiar paso 1</span>
                    </button>
                  )}

                  <motion.button
                    type="button"
                    onClick={handleAddMatrix}
                    disabled={submitting || items.length >= MAX_DIRECT_MATRICES}
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 font-label text-label-sm text-on-surface transition-colors duration-150 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    <span>
                      Agregar ({items.length}/{MAX_DIRECT_MATRICES})
                    </span>
                  </motion.button>
                </div>
              </div>

              {hasStep1Result ? (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      onUseCustomModeChange(false);
                    }}
                    className="inline-flex items-center gap-1 font-label text-label-sm text-primary hover:underline cursor-pointer"
                  >
                    <ArrowLeftIcon className="h-3.5 w-3.5" />
                    <span>Volver a los resultados del paso 1 ({step1SourceLabel})</span>
                  </button>
                </div>
              ) : (
                <p className="font-body text-body-sm text-on-surface-variant">
                  O empieza por el{' '}
                  <button
                    type="button"
                    onClick={onGoToStep1}
                    className="font-label text-label-sm text-primary hover:underline cursor-pointer"
                  >
                    paso 1
                  </button>{' '}
                  para analizar Q y R.
                </p>
              )}
            </header>

            <ScrollArea contentClassName="gap-3 p-4">
              <AnimatePresence initial={false}>
                {items.map((item, idx) => {
                  const displayName = item.name.trim() || `M${idx + 1}`;
                  return (
                    <motion.section
                      key={item.id}
                      aria-label={`Matriz ${idx + 1} ${displayName}`}
                      layout={reducedMotion ? false : true}
                      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={reducedMotion ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }}
                      className="rounded-md border border-outline-variant bg-surface-container-lowest p-3"
                    >
                      <MatrixEditor
                        grid={item.grid}
                        onChange={(nextGrid) => handleGridUpdate(item.id, nextGrid)}
                        idPrefix={`direct-${item.id}`}
                        title={`Matriz ${displayName}`}
                        compact
                        invalidKeys={invalidByMatrix[item.id]}
                        headerLeading={
                          <div className="flex items-center gap-1.5">
                            <label htmlFor={`direct-name-${item.id}`} className="sr-only">
                              Nombre de matriz {idx + 1}
                            </label>
                            <input
                              id={`direct-name-${item.id}`}
                              type="text"
                              value={item.name}
                              onChange={(event) => handleRenameMatrix(item.id, event.target.value)}
                              maxLength={32}
                              placeholder={`M${idx + 1}`}
                              className="font-mono-tabular w-20 rounded-input border border-outline-variant bg-surface-container-low px-2 py-0.5 text-mono-sm font-semibold text-on-surface transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                            />
                          </div>
                        }
                        extraActions={
                          items.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveMatrix(item.id)}
                              disabled={submitting}
                              title="Quitar matriz"
                              aria-label={`Quitar matriz ${displayName}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-error transition-colors duration-150 hover:border-error/40 hover:bg-error-container disabled:opacity-45 cursor-pointer"
                            >
                              <TrashIcon className="h-3.5 w-3.5" />
                            </button>
                          ) : undefined
                        }
                      />
                    </motion.section>
                  );
                })}
              </AnimatePresence>

              <ErrorBanner error={error} onDismiss={() => setError(null)} />
            </ScrollArea>

            <footer className="flex shrink-0 flex-col gap-2 border-t border-outline-variant bg-surface-container-lowest px-4 py-3">
              <motion.button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                whileTap={reducedMotion || submitting ? undefined : { scale: 0.99 }}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-2 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <SpinnerIcon className="h-4 w-4" />
                    <span>Calculando...</span>
                  </>
                ) : (
                  <>
                    <ChartBarIcon className="h-4 w-4" />
                    <span>Calcular estadísticas</span>
                  </>
                )}
              </motion.button>
              <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
            </footer>
          </article>
        )}
      </section>

      {/* Columna derecha (~62 %): métricas compactas, desglose y avance al Paso 3 */}
      <section
        aria-label="Resultados estadísticos"
        className="flex flex-col gap-3 lg:h-full lg:min-h-0"
      >
        <ScrollArea contentClassName="gap-3 pr-0.5">
          {inConnectedMode && (
            <>
              <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
              <ErrorBanner error={error} onDismiss={() => setError(null)} />
            </>
          )}

          {busy && !activeStats && (
            <div
              aria-busy="true"
              aria-label="Calculando estadísticas"
              className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card"
            >
              <div
                className={`mb-3 h-5 w-44 rounded bg-surface-container ${
                  reducedMotion ? '' : 'animate-pulse'
                }`}
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {Array.from({ length: 5 }, (_, index) => (
                  <div
                    key={index}
                    className={`h-14 rounded-md bg-surface-container-low ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {activeStats && (
            <div className={busy ? 'opacity-70 transition-opacity duration-150' : ''}>
              <StatisticsCard
                statistics={activeStats}
                title={activeTitle}
                matrices={activeMatrices}
              />
            </div>
          )}

          {!busy && !activeStats && (
            <article className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest/85 px-6 py-12 text-center">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container"
                aria-hidden="true"
              >
                <ChartBarIcon className="h-5 w-5" />
              </div>
              <p className="font-body text-body-md text-on-surface-variant">
                Edita las matrices y presiona{' '}
                <strong className="font-semibold text-on-surface">Calcular estadísticas</strong>
              </p>
            </article>
          )}
        </ScrollArea>

        <footer className="flex shrink-0 items-center justify-end border-t border-outline-variant/70 pt-2.5">
          <button
            type="button"
            onClick={onNextStep}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 font-label text-label-md shadow-card transition-colors duration-150 cursor-pointer ${
              inConnectedMode
                ? 'bg-primary text-on-primary hover:bg-primary-container'
                : 'border border-primary/40 bg-surface-container-lowest text-primary hover:border-primary hover:bg-secondary-container/35'
            }`}
          >
            <span>Siguiente: proyectar tendencia</span>
            <ArrowRightIcon className="h-4 w-4 shrink-0" />
          </button>
        </footer>
      </section>
    </div>
  );
}
