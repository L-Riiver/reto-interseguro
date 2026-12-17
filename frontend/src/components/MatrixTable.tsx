import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { ClipboardIcon } from './Icons';

interface MatrixTableProps {
  title: string;
  subtitle?: string;
  values: number[][];
  decimals?: 4 | 6;
  highlightExactZeros?: boolean;
  animationKey: string;
  badge?: string;
}

/**
 * Tabla de matriz de solo lectura con corchetes matemáticos, números tabulares,
 * entrada escalonada de celdas y resaltado opcional de ceros exactos (para R).
 */
export function MatrixTable({
  title,
  subtitle,
  values,
  decimals = 4,
  highlightExactZeros = false,
  animationKey,
  badge,
}: MatrixTableProps) {
  const reducedMotion = useReducedMotion();
  const [copied, setCopied] = useState(false);

  const rows = values.length;
  const cols = values[0]?.length ?? 0;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(values));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/90 p-4 shadow-lg shadow-black/25">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span className="font-mono-tabular rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 text-xs text-cyan-300">
            {rows}x{cols}
          </span>
          {badge && (
            <span className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
              {badge}
            </span>
          )}
          {subtitle && <span className="text-xs text-slate-400">{subtitle}</span>}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1 text-xs text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
        >
          <ClipboardIcon className="h-3.5 w-3.5" />
          {copied ? 'Copiado' : 'JSON'}
        </button>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="matrix-brackets bg-[#080d16]/80">
          <table className="border-separate border-spacing-1" aria-label={title}>
            <tbody>
              {values.map((row, rowIdx) => (
                <tr key={`${animationKey}-r-${rowIdx}`}>
                  {row.map((cell, colIdx) => {
                    const exactZero = isExactZero(cell);
                    const belowDiagonal = rowIdx > colIdx;
                    const highlightZero = highlightExactZeros && exactZero;
                    const staggerDelay = Math.min((rowIdx + colIdx) * 0.018, 0.32);

                    let cellTone = 'border-slate-800/80 bg-[#0d1626] text-slate-100';
                    if (highlightZero && belowDiagonal) {
                      cellTone =
                        'border-emerald-500/45 bg-emerald-950/55 font-semibold text-emerald-300';
                    } else if (highlightZero) {
                      cellTone =
                        'border-emerald-500/25 bg-emerald-950/30 font-medium text-emerald-200/90';
                    } else if (exactZero) {
                      cellTone = 'border-slate-800/60 bg-[#0b1220] text-slate-500';
                    }

                    return (
                      <td key={`${animationKey}-c-${rowIdx}-${colIdx}`} className="p-0">
                        <motion.div
                          initial={reducedMotion ? false : { opacity: 0, y: 4, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { duration: 0.2, delay: staggerDelay, ease: 'easeOut' }
                          }
                          title={`[${rowIdx}, ${colIdx}] = ${formatFullPrecision(cell)}`}
                          className={`font-mono-tabular min-w-[4.5rem] rounded-md border px-2.5 py-1.5 text-right text-xs sm:text-sm ${cellTone}`}
                        >
                          {formatMatrixNumber(cell, decimals)}
                        </motion.div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {highlightExactZeros && (
        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm border border-emerald-500/60 bg-emerald-950/80"
            />
            Ceros exactos (sin residuo numérico)
          </span>
        </div>
      )}
    </section>
  );
}
