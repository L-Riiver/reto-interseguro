import { motion, useReducedMotion } from 'motion/react';
import type { RotateResponse } from '../api/types';
import { MatrixTable } from './MatrixTable';
import { StatisticsCard } from './StatisticsCard';

interface RotateResultsPanelProps {
  result: RotateResponse;
  resultId: string;
  onLoadIntoEditor: (values: number[][]) => void;
}

/**
 * Muestra la matriz tras una rotación geométrica en sentido horario (90, 180 o 270 grados)
 * y sus estadísticas cuando la API las devuelve.
 */
export function RotateResultsPanel({
  result,
  resultId,
  onLoadIntoEditor,
}: RotateResultsPanelProps) {
  const reducedMotion = useReducedMotion();
  const isDiagonal = result.statistics?.diagonalMatrices.includes('rotated') ?? false;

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
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-lg shadow-black/25">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-slate-100">
            Rotación geométrica de {result.degrees}°
          </h2>
          <span className="rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-xs font-medium text-cyan-200">
            Sentido horario
          </span>
          <span className="font-mono-tabular rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-slate-300">
            {result.dimensions.rows}x{result.dimensions.columns}
          </span>
        </div>

        <motion.button
          type="button"
          onClick={() => onLoadIntoEditor(result.rotated)}
          whileTap={reducedMotion ? undefined : { scale: 0.97 }}
          className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20"
        >
          Cargar rotada en el editor
        </motion.button>
      </section>

      <MatrixTable
        title={`Matriz rotada (${result.degrees}°)`}
        values={result.rotated}
        decimals={4}
        animationKey={`${resultId}-rotated`}
        badge={isDiagonal ? 'Diagonal' : undefined}
      />

      {result.statistics && (
        <StatisticsCard
          statistics={result.statistics}
          title="Estadísticas de la matriz rotada"
          sourceLabel="Go -> Node"
        />
      )}
    </motion.div>
  );
}
