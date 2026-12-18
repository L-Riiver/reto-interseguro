import { motion, useReducedMotion } from 'motion/react';
import type { RotateResponse } from '../api/types';
import { DownloadIcon } from './Icons';
import { MatrixTable } from './MatrixTable';
import { StatisticsCard } from './StatisticsCard';

interface RotateResultsPanelProps {
  result: RotateResponse;
  resultId: string;
  onLoadIntoEditor: (values: number[][]) => void;
}

/**
 * Muestra el resultado de rotar la matriz en sentido horario (90, 180 o 270 grados)
 * junto a sus estadísticas y la acción para cargarla de vuelta en el editor.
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
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
      aria-live="polite"
      className="flex flex-col gap-4"
    >
      <article className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-headline text-headline-md text-on-surface">
            Rotación de {result.degrees}°
          </h2>
          <span className="rounded-full bg-secondary-container px-2.5 py-0.5 font-label text-label-sm text-on-secondary-container">
            Sentido horario
          </span>
          <span className="font-mono-tabular rounded-full bg-surface-container px-2.5 py-0.5 text-mono-sm text-on-surface-variant">
            {result.dimensions.rows}×{result.dimensions.columns}
          </span>
        </div>

        <motion.button
          type="button"
          onClick={() => onLoadIntoEditor(result.rotated)}
          whileTap={reducedMotion ? undefined : { scale: 0.98 }}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 font-label text-label-md text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low cursor-pointer"
        >
          <DownloadIcon className="h-4 w-4" />
          <span>Cargar en el editor</span>
        </motion.button>
      </article>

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
        />
      )}
    </motion.div>
  );
}
