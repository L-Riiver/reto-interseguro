import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { computeMatrixStatistics } from '../api/client';
import {
  ApiError,
  type NamedMatrix,
  type QrResponse,
  type StatisticsResponse,
} from '../api/types';
import { createZeroGrid, matrixToGrid, parseGrid } from '../utils/matrix';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import { ChartBarIcon, DownloadIcon, PlusIcon, SpinnerIcon, TrashIcon } from './Icons';
import { MatrixEditor } from './MatrixEditor';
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
  latestQr: QrResponse | null;
  onUserAction?: () => void;
  onUnauthorized: () => void;
}

/**
 * Panel "Estadísticas de matriz": permite editar una o varias matrices con nombre,
 * importar Q y R actuales y calcular sus métricas globales y por matriz.
 */
export function DirectStatisticsPanel({
  token,
  items,
  onItemsChange,
  result,
  onResultChange,
  resultMatrices,
  onResultMatricesChange,
  latestQr,
  onUserAction,
  onUnauthorized,
}: DirectStatisticsPanelProps) {
  const reducedMotion = useReducedMotion();
  const [submitting, setSubmitting] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [invalidByMatrix, setInvalidByMatrix] = useState<Record<string, ReadonlySet<string>>>({});
  const abortRef = useRef<AbortController | null>(null);
  const nextCounterRef = useRef<number>(items.length + 1);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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

  function handleImportQr() {
    if (!latestQr) return;
    const stamp = Date.now();
    onItemsChange([
      { id: `qr-q-${stamp}`, name: 'Q', grid: matrixToGrid(latestQr.q) },
      { id: `qr-r-${stamp}`, name: 'R', grid: matrixToGrid(latestQr.r) },
    ]);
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

  return (
    <div className="flex flex-col gap-6">
      {/* Barra de acciones superior */}
      <section aria-labelledby="direct-stats-heading">
        <article className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6">
          <div className="flex flex-col gap-1">
            <h2
              id="direct-stats-heading"
              className="font-headline text-headline-md text-on-surface"
            >
              Análisis estadístico de matrices
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Evalúa hasta {MAX_DIRECT_MATRICES} matrices en simultáneo para obtener extremos,
              promedios y sumas globales.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {latestQr && (
              <button
                type="button"
                onClick={handleImportQr}
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 font-label text-label-lg text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low disabled:opacity-50 cursor-pointer"
              >
                <DownloadIcon className="h-4 w-4" />
                <span>Importar Q y R</span>
              </button>
            )}

            <motion.button
              type="button"
              onClick={handleAddMatrix}
              disabled={submitting || items.length >= MAX_DIRECT_MATRICES}
              whileTap={reducedMotion ? undefined : { scale: 0.98 }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 font-label text-label-lg text-on-surface transition-colors duration-150 hover:border-primary hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <PlusIcon className="h-4 w-4" />
              <span>
                Agregar matriz ({items.length}/{MAX_DIRECT_MATRICES})
              </span>
            </motion.button>

            <motion.button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              whileTap={reducedMotion || submitting ? undefined : { scale: 0.99 }}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 py-2 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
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
          </div>
        </article>
      </section>

      <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Cuadrícula de tarjetas de matrices en 2 columnas */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        <AnimatePresence initial={false}>
          {items.map((item, idx) => {
            const displayName = item.name.trim() || `M${idx + 1}`;
            return (
              <motion.section
                key={item.id}
                aria-label={`Matriz ${idx + 1} ${displayName}`}
                layout={reducedMotion ? false : true}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
              >
                <article className="flex h-full flex-col rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6">
                  <MatrixEditor
                    grid={item.grid}
                    onChange={(nextGrid) => handleGridUpdate(item.id, nextGrid)}
                    idPrefix={`direct-${item.id}`}
                    title={`Matriz ${displayName}`}
                    compact
                    invalidKeys={invalidByMatrix[item.id]}
                    headerLeading={
                      <div className="flex items-center gap-2">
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
                          className="font-mono-tabular w-24 rounded-input border border-outline-variant bg-surface-container-low px-2.5 py-1 text-mono-md font-semibold text-on-surface transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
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
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-error transition-colors duration-150 hover:border-error/40 hover:bg-error-container disabled:opacity-45 cursor-pointer"
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      ) : undefined
                    }
                  />
                </article>
              </motion.section>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Resultados o esqueleto discreto */}
      {submitting && !result && (
        <div
          aria-busy="true"
          aria-label="Calculando estadísticas"
          className="rounded-lg border border-outline-variant bg-surface-container-lowest p-6 shadow-card"
        >
          <div
            className={`mb-4 h-6 w-48 rounded bg-surface-container ${
              reducedMotion ? '' : 'animate-pulse'
            }`}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className={`h-16 rounded-md bg-surface-container-low ${
                  reducedMotion ? '' : 'animate-pulse'
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {result && (
        <div className={submitting ? 'opacity-70 transition-opacity duration-150' : ''}>
          <StatisticsCard
            statistics={result}
            title="Resultados estadísticos"
            matrices={resultMatrices}
          />
        </div>
      )}
    </div>
  );
}
