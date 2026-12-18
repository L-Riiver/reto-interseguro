import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ApiError, type ProblemDetails } from '../api/types';
import { AlertTriangleIcon, CloseIcon } from './Icons';

interface ErrorBannerProps {
  error: ApiError | ProblemDetails | string | null;
  onDismiss?: () => void;
}

interface HumanError {
  key: string;
  title: string;
  detail: string;
}

/**
 * Traduce errores de API o validación a mensajes claros para el cliente,
 * ocultando códigos HTTP, identificadores internos y nombres de servicios.
 */
function toHumanError(input: ApiError | ProblemDetails | string): HumanError {
  if (typeof input === 'string') {
    return {
      key: `msg-${input}`,
      title: 'Revisa los datos',
      detail: input,
    };
  }

  if (input instanceof ApiError) {
    if (input.isNetworkError || input.status === 0) {
      return {
        key: 'net-error',
        title: 'No pudimos completar la operación',
        detail: 'Hubo un problema de conexión. Intenta nuevamente en unos segundos.',
      };
    }

    if (input.status === 401) {
      return {
        key: 'auth-error',
        title: 'No pudimos iniciar sesión',
        detail: 'Revisa tu usuario y contraseña e intenta nuevamente.',
      };
    }

    if (input.status === 429) {
      return {
        key: `rate-${input.retryAfter ?? 'limit'}`,
        title: 'Demasiados intentos',
        detail: input.retryAfter
          ? `Espera ${input.retryAfter} segundos antes de volver a intentarlo.`
          : 'Espera unos momentos antes de volver a intentarlo.',
      };
    }

    if (input.status === 413) {
      return {
        key: 'too-large',
        title: 'La matriz es demasiado grande',
        detail: 'Reduce el tamaño de la matriz e intenta nuevamente.',
      };
    }

    if (input.status === 400 || input.status === 422) {
      // Se prefiere el motivo concreto del servidor (por campo o general) sobre un texto genérico.
      const fieldMessages = (input.problem.errors ?? [])
        .map((fieldError) => fieldError.message.trim())
        .filter((message) => message.length > 0)
        .slice(0, 3);
      const serverDetail = input.problem.detail?.trim() ?? '';
      const specific = fieldMessages.length > 0 ? fieldMessages.join(' ') : serverDetail;

      return {
        key: `validation-${input.status}-${specific}`,
        title: 'Revisa los datos ingresados',
        detail:
          specific.length > 0
            ? specific
            : 'Verifica que todas las celdas contengan números válidos e intenta nuevamente.',
      };
    }

    return {
      key: `server-${input.status}`,
      title: 'No pudimos procesar la solicitud',
      detail: 'Ocurrió un inconveniente temporal. Intenta nuevamente en unos segundos.',
    };
  }

  return {
    key: `problem-${input.status}`,
    title: 'No pudimos completar la operación',
    detail: 'Revisa los datos ingresados e intenta nuevamente.',
  };
}

/**
 * Alerta accesible de error con tono corporativo claro y mensajes accionables.
 */
export function ErrorBanner({ error, onDismiss }: ErrorBannerProps) {
  const reducedMotion = useReducedMotion();
  const normalized = error ? toHumanError(error) : null;

  return (
    <AnimatePresence>
      {normalized && (
        <motion.div
          key={normalized.key}
          role="alert"
          aria-live="assertive"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
          className="rounded-md border border-error/30 bg-error-container px-4 py-3 text-on-error-container shadow-card"
        >
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-error/12 text-error"
              aria-hidden="true"
            >
              <AlertTriangleIcon className="h-4 w-4" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="font-label text-label-lg text-on-error-container">
                {normalized.title}
              </p>
              <p className="mt-0.5 font-body text-body-sm text-on-error-container/90">
                {normalized.detail}
              </p>
            </div>

            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Cerrar aviso"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-on-error-container/80 transition-colors hover:bg-error/10 hover:text-on-error-container cursor-pointer"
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
