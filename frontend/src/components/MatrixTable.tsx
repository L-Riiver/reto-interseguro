import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { formatFullPrecision, formatMatrixNumber, isExactZero } from '../utils/matrix';
import { CheckCircleIcon, CopyIcon } from './Icons';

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
 * Tabla de matriz de solo lectura con corchetes matriciales, alineación tabular
 * y resaltado opcional de ceros exactos en el tema claro Interseguro.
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
    <article className="flex h-full flex-col gap-3.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-title text-title-md text-on-surface">{title}</h3>
          {subtitle && (
            <span className="font-body text-body-sm text-on-surface-variant">{subtitle}</span>
          )}
          <span className="font-mono-tabular rounded-full bg-surface-container px-2 py-0.5 text-mono-sm text-on-surface-variant">
            {rows}×{cols}
          </span>
          {badge && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2.5 py-0.5 font-label text-label-sm text-on-success-container">
              <CheckCircleIcon className="h-3.5 w-3.5" />
              {badge}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          title={copied ? 'Copiado' : `Copiar ${title} en JSON`}
          aria-label={copied ? `${title} copiada` : `Copiar ${title} en JSON`}
          className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
            copied
              ? 'border-success/40 bg-success-container text-on-success-container'
              : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary'
          }`}
        >
          {copied ? (
            <>
              <CheckCircleIcon className="h-3.5 w-3.5" />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <CopyIcon className="h-3.5 w-3.5" />
              <span>JSON</span>
            </>
          )}
        </button>
      </header>

      <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3">
        <div className="matrix-brackets min-w-full">
          <table className="w-full border-separate border-spacing-1.5" aria-label={title}>
            <tbody>
              {values.map((row, rowIdx) => (
                <tr key={`${animationKey}-r-${rowIdx}`}>
                  {row.map((cell, colIdx) => {
                    const exactZero = isExactZero(cell);
                    const belowDiagonal = rowIdx > colIdx;
                    const highlightZero = highlightExactZeros && exactZero;
                    const staggerDelay = Math.min((rowIdx + colIdx) * 0.015, 0.24);

                    let cellTone =
                      'border-outline-variant bg-surface-container-lowest text-on-surface';
                    if (highlightZero && belowDiagonal) {
                      cellTone =
                        'border-success bg-success-container font-semibold text-on-success-container';
                    } else if (highlightZero) {
                      cellTone =
                        'border-success/45 bg-success-container/50 font-medium text-on-success-container';
                    } else if (exactZero) {
                      cellTone =
                        'border-outline-variant/75 bg-surface-container-lowest/80 text-on-surface-variant';
                    }

                    return (
                      <td key={`${animationKey}-c-${rowIdx}-${colIdx}`} className="p-0">
                        <motion.div
                          initial={reducedMotion ? false : { opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { duration: 0.18, delay: staggerDelay, ease: 'easeOut' }
                          }
                          title={`[${rowIdx + 1}, ${colIdx + 1}] = ${formatFullPrecision(cell)}`}
                          className={`font-mono-tabular min-w-[4.25rem] rounded-sm border px-2.5 py-2 text-right text-mono-sm ${cellTone}`}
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
        <div className="flex flex-wrap items-center gap-2 font-body text-body-sm text-on-surface-variant">
          <span
            aria-hidden="true"
            className="inline-block h-3 w-3 rounded-full border border-success bg-success-container"
          />
          <span>Ceros exactos bajo la diagonal</span>
        </div>
      )}
    </article>
  );
}
