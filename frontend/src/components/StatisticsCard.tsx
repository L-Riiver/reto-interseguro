import { motion, useReducedMotion } from 'motion/react';
import type { StatisticsResponse } from '../api/types';
import { formatFullPrecision, formatStatValue } from '../utils/matrix';
import { ChartBarIcon, CheckCircleIcon } from './Icons';

interface StatisticsCardProps {
  statistics: StatisticsResponse;
  title?: string;
  sourceLabel?: string;
}

/**
 * Muestra estadísticas globales (máximo, mínimo, promedio, suma, elementos),
 * el desglose por matriz y la insignia de detección de matrices diagonales.
 */
export function StatisticsCard({
  statistics,
  title = 'Estadísticas',
  sourceLabel = 'statistics-api (Node)',
}: StatisticsCardProps) {
  const reducedMotion = useReducedMotion();

  const globalItems = [
    { label: 'Máximo', value: statistics.global.max, formatted: formatStatValue(statistics.global.max) },
    { label: 'Mínimo', value: statistics.global.min, formatted: formatStatValue(statistics.global.min) },
    {
      label: 'Promedio',
      value: statistics.global.average,
      formatted: formatStatValue(statistics.global.average),
    },
    { label: 'Suma total', value: statistics.global.sum, formatted: formatStatValue(statistics.global.sum) },
    {
      label: 'Elementos',
      value: statistics.global.count,
      formatted: statistics.global.count.toLocaleString('es-PE'),
    },
  ];

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
      aria-label={title}
      className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-5 shadow-lg shadow-black/25"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <ChartBarIcon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
            <p className="text-xs text-slate-400">
              Cálculo en una pasada O(N) con suma compensada Kahan-Neumaier ({sourceLabel})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statistics.anyDiagonal ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-200">
              <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-300" />
              Diagonal detectada: {statistics.diagonalMatrices.join(', ')}
            </span>
          ) : (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-300">
              Ninguna matriz es diagonal
            </span>
          )}
        </div>
      </div>

      {/* Métricas globales */}
      <div className="mt-4">
        <h4 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-slate-400">
          Resumen global
        </h4>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {globalItems.map((item) => (
            <div
              key={item.label}
              title={formatFullPrecision(item.value)}
              className="rounded-xl border border-slate-800/90 bg-[#080d16]/90 px-3.5 py-2.5"
            >
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {item.label}
              </p>
              <p className="font-mono-tabular mt-1 truncate text-base font-semibold text-slate-100">
                {item.formatted}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Desglose por matriz */}
      <div className="mt-5">
        <h4 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-slate-400">
          Desglose por matriz
        </h4>
        <div className="overflow-x-auto rounded-xl border border-slate-800/80 bg-[#080d16]/70">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800/90 text-[11px] uppercase tracking-wider text-slate-400">
                <th scope="col" className="px-3.5 py-2.5 font-medium">
                  Matriz
                </th>
                <th scope="col" className="px-3.5 py-2.5 font-medium">
                  Forma
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                  Máximo
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                  Mínimo
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                  Promedio
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                  Suma
                </th>
                <th scope="col" className="px-3.5 py-2.5 text-right font-medium">
                  Diagonal
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {statistics.byMatrix.map((entry, idx) => (
                <tr key={`${entry.name}-${idx}`} className="hover:bg-slate-900/50">
                  <th scope="row" className="px-3.5 py-2.5 font-semibold text-slate-100">
                    {entry.name}
                  </th>
                  <td className="font-mono-tabular px-3.5 py-2.5 text-slate-400">
                    {entry.rows}x{entry.columns}
                  </td>
                  <td
                    className="font-mono-tabular px-3.5 py-2.5 text-right text-slate-200"
                    title={formatFullPrecision(entry.max)}
                  >
                    {formatStatValue(entry.max)}
                  </td>
                  <td
                    className="font-mono-tabular px-3.5 py-2.5 text-right text-slate-200"
                    title={formatFullPrecision(entry.min)}
                  >
                    {formatStatValue(entry.min)}
                  </td>
                  <td
                    className="font-mono-tabular px-3.5 py-2.5 text-right text-slate-200"
                    title={formatFullPrecision(entry.average)}
                  >
                    {formatStatValue(entry.average)}
                  </td>
                  <td
                    className="font-mono-tabular px-3.5 py-2.5 text-right text-slate-200"
                    title={formatFullPrecision(entry.sum)}
                  >
                    {formatStatValue(entry.sum)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {entry.isDiagonal ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                        <CheckCircleIcon className="h-3 w-3" />
                        Diagonal
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-400">
                        No diagonal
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
