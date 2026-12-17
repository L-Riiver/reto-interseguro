import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ApiError, type ProblemDetails } from '../api/types';
import { AlertTriangleIcon, CloseIcon } from './Icons';

interface ErrorBannerProps {
  error: ApiError | ProblemDetails | string | null;
  onDismiss?: () => void;
}

interface NormalizedError {
  status?: number;
  title: string;
  detail?: string;
  errors?: ProblemDetails['errors'];
  requestId?: string;
  retryAfter?: string;
}

function normalizeError(input: ApiError | ProblemDetails | string): NormalizedError {
  if (typeof input === 'string') {
    return {
      title: 'Validación',
      detail: input,
    };
  }
  if (input instanceof ApiError) {
    return {
      status: input.status > 0 ? input.status : undefined,
      title: input.problem.title,
      detail: input.problem.detail,
      errors: input.problem.errors,
      requestId: input.requestId,
      retryAfter: input.retryAfter,
    };
  }
  return {
    status: input.status > 0 ? input.status : undefined,
    title: input.title,
    detail: input.detail,
    errors: input.errors,
  };
}

/**
 * Muestra respuestas RFC 9457 (problem+json) con título, detalle y lista de
 * errores por campo, o errores de validación y red con rol accesible de alerta.
 */
export function ErrorBanner({ error, onDismiss }: ErrorBannerProps) {
  const reducedMotion = useReducedMotion();
  const normalized = error ? normalizeError(error) : null;

  return (
    <AnimatePresence>
      {normalized && (
        <motion.div
          key={`${normalized.status ?? 'local'}-${normalized.title}-${normalized.detail ?? ''}`}
          role="alert"
          aria-live="assertive"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
          className="rounded-xl border border-rose-500/40 bg-rose-950/45 px-4 py-3.5 text-rose-100 shadow-lg shadow-rose-950/20"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/15 text-rose-300">
              <AlertTriangleIcon className="h-4 w-4" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {normalized.status !== undefined && (
                  <span className="font-mono-tabular rounded-md border border-rose-400/35 bg-rose-500/20 px-1.5 py-0.5 text-xs font-semibold text-rose-200">
                    HTTP {normalized.status}
                  </span>
                )}
                <h3 className="text-sm font-semibold text-rose-100">{normalized.title}</h3>
              </div>

              {normalized.detail && (
                <p className="mt-1 text-sm leading-relaxed text-rose-200/90">
                  {normalized.detail}
                </p>
              )}

              {normalized.errors && normalized.errors.length > 0 && (
                <ul className="mt-2.5 space-y-1 border-t border-rose-400/20 pt-2 text-xs text-rose-200">
                  {normalized.errors.map((fieldErr, idx) => (
                    <li
                      key={`${fieldErr.path}-${idx}`}
                      className="flex flex-wrap items-baseline gap-1.5"
                    >
                      {fieldErr.path.length > 0 && (
                        <code className="font-mono-tabular rounded bg-rose-900/60 px-1.5 py-0.5 text-rose-100">
                          {fieldErr.path}
                        </code>
                      )}
                      <span>{fieldErr.message}</span>
                    </li>
                  ))}
                </ul>
              )}

              {(normalized.retryAfter || normalized.requestId) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-rose-300/80">
                  {normalized.retryAfter && (
                    <span>Reintenta después de {normalized.retryAfter} s.</span>
                  )}
                  {normalized.requestId && (
                    <span className="font-mono-tabular">ID: {normalized.requestId}</span>
                  )}
                </div>
              )}
            </div>

            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Cerrar mensaje de error"
                className="rounded-lg p-1 text-rose-300 transition-colors hover:bg-rose-500/20 hover:text-rose-100"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
