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
import { ChartBarIcon, PlusIcon, TrashIcon } from './Icons';
import { MatrixEditor } from './MatrixEditor';
import { StatisticsCard } from './StatisticsCard';

const MAX_DIRECT_MATRICES = 10;

/** Matriz editable con identificador interno y nombre para enviar a statistics-api. */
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
  latestQr: QrResponse | null;
  onUnauthorized: () => void;
}

/**
 * Panel "Estadísticas de cualquier matriz": llama directamente a statistics-api (Node)
 * con una o varias matrices con nombre usando el mismo JWT de usuario.
 */
export function DirectStatisticsPanel({
  token,
  items,
  onItemsChange,
  result,
  onResultChange,
  latestQr,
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
        setError(`La matriz #${i + 1} necesita un nombre no vacío.`);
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
      setError('Hay celdas sin números finitos válidos en una o más matrices. Revisa las marcadas.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setInvalidByMatrix({});
    setError(null);
    setSubmitting(true);

    try {
      const stats = await computeMatrixStatistics(payload, token, {
        signal: controller.signal,
        onSlowRequestChange: setIsSlow,
      });
      onResultChange(stats);
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          onUnauthorized();
          return;
        }
        setError(caught);
      } else {
        setError('Ocurrió un error inesperado al consultar statistics-api.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setSubmitting(false);
        setIsSlow(false);
      }
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-xl shadow-black/30">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Estadísticas de cualquier matriz
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Llama directamente a <code className="font-mono-tabular text-cyan-300">POST /api/v1/statistics</code>{' '}
              en Node con el mismo token de usuario. Puedes enviar entre 1 y {MAX_DIRECT_MATRICES}{' '}
              matrices con nombre.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {latestQr && (
              <button
                type="button"
                onClick={handleImportQr}
                disabled={submitting}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-100 disabled:opacity-50"
              >
                Importar Q y R actuales
              </button>
            )}

            <motion.button
              type="button"
              onClick={handleAddMatrix}
              disabled={submitting || items.length >= MAX_DIRECT_MATRICES}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-cyan-500/50 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Agregar matriz ({items.length}/{MAX_DIRECT_MATRICES})
            </motion.button>

            <motion.button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              whileHover={reducedMotion || submitting ? undefined : { y: -1 }}
              whileTap={reducedMotion || submitting ? undefined : { scale: 0.98 }}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 shadow-md shadow-cyan-500/20 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
            >
              <ChartBarIcon className="h-4 w-4" />
              {submitting ? 'Calculando...' : 'Calcular estadísticas'}
            </motion.button>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          <AnimatePresence initial={false}>
            {items.map((item, idx) => (
              <motion.article
                key={item.id}
                layout={reducedMotion ? false : true}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
                className="rounded-xl border border-slate-800/90 bg-[#080d16]/85 p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`direct-name-${item.id}`}
                      className="text-xs font-medium uppercase tracking-wider text-slate-400"
                    >
                      Nombre #{idx + 1}
                    </label>
                    <input
                      id={`direct-name-${item.id}`}
                      type="text"
                      value={item.name}
                      onChange={(event) => handleRenameMatrix(item.id, event.target.value)}
                      maxLength={32}
                      placeholder={`M${idx + 1}`}
                      className="font-mono-tabular w-36 rounded-lg border border-slate-700/90 bg-[#0d1525] px-2.5 py-1 text-sm font-semibold text-slate-100 focus:border-cyan-400"
                    />
                  </div>

                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMatrix(item.id)}
                      disabled={submitting}
                      aria-label={`Eliminar matriz ${item.name || idx + 1}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-800 px-2.5 py-1 text-xs text-slate-400 transition-colors hover:border-rose-500/40 hover:bg-rose-950/35 hover:text-rose-200 disabled:opacity-45"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      Quitar
                    </button>
                  )}
                </div>

                <MatrixEditor
                  grid={item.grid}
                  onChange={(nextGrid) => handleGridUpdate(item.id, nextGrid)}
                  idPrefix={`direct-${item.id}`}
                  title={`Matriz ${item.name || idx + 1}`}
                  compact
                  invalidKeys={invalidByMatrix[item.id]}
                />
              </motion.article>
            ))}
          </AnimatePresence>
        </div>
      </section>

      <ColdStartBanner visible={isSlow} />
      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {result && (
        <StatisticsCard
          statistics={result}
          title="Resultado de statistics-api"
          sourceLabel="llamada directa a Node"
        />
      )}
    </div>
  );
}
