import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { QrResponse } from '../api/types';
import { CHECK_TOLERANCE, formatScientific } from '../utils/matrix';
import { GivensStepper } from './GivensStepper';
import { AlertTriangleIcon, CheckCircleIcon } from './Icons';
import { MatrixTable } from './MatrixTable';
import { StatisticsCard } from './StatisticsCard';

interface QrResultsPanelProps {
  result: QrResponse;
  inputMatrix: number[][];
  resultId: string;
}

/**
 * Panel completo de resultados QR: insignias de verificación numérica, tablas Q y R,
 * paso a paso de rotaciones de Givens y tarjeta de estadísticas.
 */
export function QrResultsPanel({ result, inputMatrix, resultId }: QrResultsPanelProps) {
  const reducedMotion = useReducedMotion();
  const [decimals, setDecimals] = useState<4 | 6>(4);

  const reconOk = result.checks.reconstructionError < CHECK_TOLERANCE;
  const orthoOk = result.checks.orthogonalityError < CHECK_TOLERANCE;
  const diagonalSet = new Set(result.statistics?.diagonalMatrices ?? []);

  return (
    <motion.div
      key={resultId}
      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
      aria-live="polite"
      className="space-y-5"
    >
      {/* Cabecera de resultados y checks numéricos */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-lg shadow-black/25">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-100">
              Factorización QR ({result.method})
            </h2>
            <span className="font-mono-tabular rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-300">
              A: {result.dimensions.rows}x{result.dimensions.columns}
            </span>
            <span className="rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-xs font-medium text-cyan-200">
              Modo: {result.mode === 'reduced' ? 'reducida' : 'completa'}
            </span>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#080d16] p-1">
            <span className="px-2 text-xs text-slate-400">Decimales</span>
            {([4, 6] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDecimals(option)}
                aria-pressed={decimals === option}
                className={`font-mono-tabular rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                  decimals === option
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {/* Insignias de verificación (checks < 1e-10) */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#080d16]/90 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-300">Error de reconstrucción</p>
              <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-slate-100">
                {formatScientific(result.checks.reconstructionError)}
              </p>
              <p className="text-[11px] text-slate-500">||Q * R - A||_F / max(1, ||A||_F)</p>
            </div>
            <CheckBadge verified={reconOk} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#080d16]/90 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-300">Error de ortogonalidad</p>
              <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-slate-100">
                {formatScientific(result.checks.orthogonalityError)}
              </p>
              <p className="text-[11px] text-slate-500">||Q^T * Q - I||_F</p>
            </div>
            <CheckBadge verified={orthoOk} />
          </div>
        </div>
      </section>

      {/* Tablas de matrices Q y R */}
      <div className="grid gap-5 xl:grid-cols-2">
        <MatrixTable
          title="Matriz Q (ortogonal)"
          values={result.q}
          decimals={decimals}
          animationKey={`${resultId}-q`}
          badge={diagonalSet.has('Q') ? 'Diagonal' : undefined}
        />
        <MatrixTable
          title="Matriz R (triangular superior)"
          values={result.r}
          decimals={decimals}
          highlightExactZeros
          animationKey={`${resultId}-r`}
          badge={diagonalSet.has('R') ? 'Diagonal' : undefined}
        />
      </div>

      {/* Paso a paso de Givens */}
      {result.rotations !== undefined && (
        <GivensStepper
          rotations={result.rotations}
          initialMatrix={inputMatrix}
          decimals={decimals}
        />
      )}

      {/* Estadísticas devueltas por matrix-api vía statistics-api */}
      {result.statistics && (
        <StatisticsCard
          statistics={result.statistics}
          title="Estadísticas de Q y R"
          sourceLabel="Go -> Node"
        />
      )}
    </motion.div>
  );
}

function CheckBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200">
        <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-300" />
        Verificado
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-200">
      <AlertTriangleIcon className="h-3.5 w-3.5 text-amber-300" />
      Revisar (&gt;= 1e-10)
    </span>
  );
}
