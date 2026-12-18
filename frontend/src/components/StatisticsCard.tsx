import { motion, useReducedMotion } from 'motion/react';
import type { StatisticsResponse } from '../api/types';
import { formatFullPrecision, formatStatValue } from '../utils/matrix';
import { ChartBarIcon, CheckCircleIcon } from './Icons';

interface StatisticsCardProps {
  statistics: StatisticsResponse;
  title?: string;
}

/**
 * Muestra las métricas globales (máximo, mínimo, promedio, suma, elementos y detección
 * diagonal) en tarjetas claras y el desglose tabular por matriz.
 */
export function StatisticsCard({ statistics, title = 'Estadísticas' }: StatisticsCardProps) {
  const reducedMotion = useReducedMotion();

  const globalMetrics = [
    {
      label: 'Máximo',
      value: statistics.global.max,
      formatted: formatStatValue(statistics.global.max),
    },
    {
      label: 'Mínimo',
      value: statistics.global.min,
      formatted: formatStatValue(statistics.global.min),
    },
    {
      label: 'Promedio',
      value: statistics.global.average,
      formatted: formatStatValue(statistics.global.average),
    },
    {
      label: 'Suma total',
      value: statistics.global.sum,
      formatted: formatStatValue(statistics.global.sum),
    },
    {
      label: 'Elementos',
      value: statistics.global.count,
      formatted: statistics.global.count.toLocaleString('es-PE'),
    },
  ];

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
      aria-label={title}
      className="flex flex-col gap-5 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-4">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary-container text-on-secondary-container"
            aria-hidden="true"
          >
            <ChartBarIcon className="h-4 w-4" />
          </div>
          <h3 className="font-headline text-headline-md text-on-surface">{title}</h3>
        </div>

        {statistics.anyDiagonal ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container">
            <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
            <span>Diagonal: {statistics.diagonalMatrices.join(', ')}</span>
          </span>
        ) : (
          <span className="rounded-full bg-surface-container px-3 py-1 font-label text-label-sm text-on-surface-variant">
            Ninguna matriz es diagonal
          </span>
        )}
      </header>

      {/* Tarjetas de métricas globales */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {globalMetrics.map((item) => (
          <div
            key={item.label}
            title={formatFullPrecision(item.value)}
            className="rounded-md border border-outline-variant bg-surface-container-low p-3.5"
          >
            <p className="font-label text-label-sm text-on-surface-variant">{item.label}</p>
            <p className="font-mono-tabular mt-1 truncate text-title-md text-on-surface">
              {item.formatted}
            </p>
          </div>
        ))}

        <div
          className={`rounded-md border p-3.5 ${
            statistics.anyDiagonal
              ? 'border-success/40 bg-success-container/50 text-on-success-container'
              : 'border-outline-variant bg-surface-container-low text-on-surface'
          }`}
        >
          <p className="font-label text-label-sm opacity-80">Matriz diagonal</p>
          <div className="mt-1 flex items-center gap-1.5">
            {statistics.anyDiagonal && <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />}
            <p className="font-title text-title-md">
              {statistics.anyDiagonal ? 'Sí' : 'No'}
            </p>
          </div>
          {statistics.anyDiagonal && (
            <p className="mt-0.5 truncate font-mono-tabular text-mono-sm opacity-85">
              {statistics.diagonalMatrices.join(', ')}
            </p>
          )}
        </div>
      </div>

      {/* Desglose tabular por matriz */}
      <div className="flex flex-col gap-2">
        <h4 className="font-label text-label-md text-on-surface-variant">Desglose por matriz</h4>
        <div className="overflow-x-auto rounded-md border border-outline-variant">
          <table className="w-full min-w-[520px] border-collapse text-left">
            <thead className="border-b border-outline-variant bg-surface-container-low">
              <tr className="font-label text-label-sm uppercase text-on-surface-variant">
                <th scope="col" className="px-4 py-2.5">
                  Matriz
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Forma
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Máximo
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Mínimo
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Promedio
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Suma
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Diagonal
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant font-mono-tabular text-mono-sm text-on-surface">
              {statistics.byMatrix.map((entry, idx) => (
                <tr
                  key={`${entry.name}-${idx}`}
                  className="transition-colors hover:bg-surface-container-low/60"
                >
                  <th scope="row" className="px-4 py-2.5 font-semibold text-primary">
                    {entry.name}
                  </th>
                  <td className="px-4 py-2.5 text-on-surface-variant">
                    {entry.rows}×{entry.columns}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.max)}>
                    {formatStatValue(entry.max)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.min)}>
                    {formatStatValue(entry.min)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.average)}>
                    {formatStatValue(entry.average)}
                  </td>
                  <td className="px-4 py-2.5 text-right" title={formatFullPrecision(entry.sum)}>
                    {formatStatValue(entry.sum)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {entry.isDiagonal ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
                        <CheckCircleIcon className="h-3 w-3 shrink-0" />
                        <span>Sí</span>
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-surface-container px-2.5 py-0.5 font-label text-label-sm text-on-surface-variant">
                        No
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.section>
  );
}
