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
import { MatrixGridIcon, RotateCwIcon } from './Icons';
import { MatrixEditor } from './MatrixEditor';
import { QrResultsPanel } from './QrResultsPanel';
import { RotateResultsPanel } from './RotateResultsPanel';

/** Resultado activo del espacio de trabajo principal (QR o rotación geométrica). */
export type WorkspaceResult =
  | { kind: 'qr'; id: string; inputMatrix: number[][]; data: QrResponse }
  | { kind: 'rotate'; id: string; data: RotateResponse };

interface MatrixWorkspaceProps {
  token: string;
  grid: string[][];
  onGridChange: (nextGrid: string[][]) => void;
  result: WorkspaceResult | null;
  onResultChange: (next: WorkspaceResult | null) => void;
  onQrComputed: (qr: QrResponse) => void;
  onUnauthorized: () => void;
}

const ROTATE_DEGREES_OPTIONS: readonly RotateDegrees[] = [90, 180, 270];

/**
 * Espacio principal que consume matrix-api (Go): editor de matriz,
 * factorización QR por Givens (completa o reducida, con pasos) y rotación 90/180/270.
 */
export function MatrixWorkspace({
  token,
  grid,
  onGridChange,
  result,
  onResultChange,
  onQrComputed,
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
        setError('Ocurrió un error inesperado al factorizar la matriz.');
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
        setError('Ocurrió un error inesperado al rotar la matriz.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingAction(null);
        setIsSlow(false);
      }
    }
  }

  function handleLoadRotated(values: number[][]) {
    onGridChange(matrixToGrid(values));
    setInvalidKeys(new Set());
    setError(null);
  }

  const busy = loadingAction !== null;

  return (
    <div className="space-y-6">
      {/* Tarjeta del editor y controles de acción */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-xl shadow-black/30">
        <MatrixEditor
          grid={grid}
          onChange={handleEditorChange}
          idPrefix="main-matrix"
          title="Matriz de entrada A"
          showPresets
          invalidKeys={invalidKeys}
        />

        <div className="mt-5 flex flex-col gap-3 border-t border-slate-800/80 pt-5 lg:flex-row lg:items-center lg:justify-between">
          {/* Acción QR */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Modo de factorización QR"
              className="inline-flex rounded-xl border border-slate-800 bg-[#080d16] p-1"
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
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    qrMode === option.value
                      ? 'bg-slate-800 text-cyan-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <motion.button
              type="button"
              onClick={handleFactorizeQr}
              disabled={busy}
              whileHover={reducedMotion || busy ? undefined : { y: -1 }}
              whileTap={reducedMotion || busy ? undefined : { scale: 0.98 }}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-md shadow-cyan-500/20 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MatrixGridIcon className="h-4 w-4" />
              {loadingAction === 'qr' ? 'Factorizando...' : 'Factorizar QR (Givens)'}
            </motion.button>
          </div>

          {/* Acción Rotar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Grados de rotación"
              className="inline-flex rounded-xl border border-slate-800 bg-[#080d16] p-1"
            >
              {ROTATE_DEGREES_OPTIONS.map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => setRotateDegrees(deg)}
                  aria-pressed={rotateDegrees === deg}
                  disabled={busy}
                  className={`font-mono-tabular rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    rotateDegrees === deg
                      ? 'bg-slate-800 text-cyan-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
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
              whileHover={reducedMotion || busy ? undefined : { y: -1 }}
              whileTap={reducedMotion || busy ? undefined : { scale: 0.98 }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-cyan-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCwIcon className="h-4 w-4 text-cyan-300" />
              {loadingAction === 'rotate' ? 'Rotando...' : `Rotar ${rotateDegrees}°`}
            </motion.button>
          </div>
        </div>
      </section>

      <ColdStartBanner visible={isSlow} />
      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Área de resultados */}
      <AnimatePresence mode="wait">
        {result?.kind === 'qr' && (
          <QrResultsPanel
            key={result.id}
            result={result.data}
            inputMatrix={result.inputMatrix}
            resultId={result.id}
          />
        )}

        {result?.kind === 'rotate' && (
          <RotateResultsPanel
            key={result.id}
            result={result.data}
            resultId={result.id}
            onLoadIntoEditor={handleLoadRotated}
          />
        )}

        {result === null && (
          <motion.section
            key="empty-workspace"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.18 }}
            className="rounded-2xl border border-dashed border-slate-800 bg-[#0a101b]/60 px-6 py-10 text-center"
          >
            <p className="text-sm font-medium text-slate-200">
              Edita la matriz o elige un ejemplo y ejecuta una operación.
            </p>
            <p className="mt-1.5 text-xs text-slate-400">
              Factorizar QR calcula Q y R en Go con rotaciones de Givens, incluye el paso a paso
              animado y consulta las estadísticas a Node.
            </p>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
