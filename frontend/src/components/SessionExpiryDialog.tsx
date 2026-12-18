import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { formatCountdown } from '../utils/matrix';
import { AlertTriangleIcon, ClockIcon, LogoutIcon, RefreshIcon, SpinnerIcon } from './Icons';

/** Propiedades del diálogo de aviso antes del cierre de sesión por inactividad. */
export interface SessionExpiryDialogProps {
  open: boolean;
  remainingSeconds: number;
  onExtend: () => Promise<void>;
  onLogout: () => void;
}

/**
 * Modal de seguridad estilo banca en línea que advierte el cierre próximo de sesión,
 * permite extenderla de inmediato o cerrarla manualmente y respeta teclado y foco.
 */
export function SessionExpiryDialog({
  open,
  remainingSeconds,
  onExtend,
  onLogout,
}: SessionExpiryDialogProps) {
  const reducedMotion = useReducedMotion();
  const [extending, setExtending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const secondaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const extendingRef = useRef(false);
  extendingRef.current = extending;

  async function handleExtend() {
    if (extendingRef.current) return;
    setExtending(true);
    setErrorMessage(null);
    try {
      await onExtend();
    } catch {
      setErrorMessage('No pudimos extender tu sesión. Revisa tu conexión e intenta nuevamente.');
    } finally {
      setExtending(false);
    }
  }

  const handleExtendRef = useRef(handleExtend);
  handleExtendRef.current = handleExtend;

  useEffect(() => {
    if (!open) {
      setErrorMessage(null);
      setExtending(false);
      // Devuelve el foco al elemento previo al cerrarse el aviso.
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      primaryButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        void handleExtendRef.current();
        return;
      }

      if (event.key === 'Tab') {
        const primary = primaryButtonRef.current;
        const secondary = secondaryButtonRef.current;
        if (!primary || !secondary) return;

        if (document.activeElement !== primary && document.activeElement !== secondary) {
          event.preventDefault();
          primary.focus();
        } else if (event.shiftKey && document.activeElement === primary) {
          event.preventDefault();
          secondary.focus();
        } else if (!event.shiftKey && document.activeElement === secondary) {
          event.preventDefault();
          primary.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="session-expiry-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reducedMotion ? { duration: 0.1 } : { duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/45 p-4 backdrop-blur-[2px]"
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="session-expiry-title"
            aria-describedby="session-expiry-description"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 4 }}
            transition={reducedMotion ? { duration: 0.1 } : { duration: 0.2, ease: 'easeOut' }}
            className="flex w-full max-w-md flex-col gap-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-elevated"
          >
            <div className="flex items-start gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warning-container text-on-warning-container"
                aria-hidden="true"
              >
                <ClockIcon className="h-5 w-5" />
              </div>
              <div className="flex flex-col gap-1.5">
                <h2
                  id="session-expiry-title"
                  className="font-headline text-headline-md text-on-surface"
                >
                  Tu sesión está por expirar
                </h2>
                <p
                  id="session-expiry-description"
                  className="font-body text-body-md text-on-surface-variant"
                >
                  Por seguridad cerraremos tu sesión en{' '}
                  <span className="font-mono-tabular font-semibold text-warning">
                    {formatCountdown(remainingSeconds)}
                  </span>
                  .
                </p>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-input border border-error/30 bg-error-container px-3.5 py-2.5 font-body text-body-sm text-on-error-container"
              >
                <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-error" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                ref={secondaryButtonRef}
                type="button"
                onClick={onLogout}
                disabled={extending}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 font-label text-label-lg text-on-surface transition-colors duration-150 hover:border-primary hover:bg-surface-container-low disabled:opacity-55 cursor-pointer"
              >
                <LogoutIcon className="h-4 w-4" />
                <span>Cerrar sesión</span>
              </button>

              <motion.button
                ref={primaryButtonRef}
                type="button"
                onClick={() => void handleExtend()}
                disabled={extending}
                whileTap={reducedMotion || extending ? undefined : { scale: 0.98 }}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
              >
                {extending ? (
                  <>
                    <SpinnerIcon className="h-4 w-4" />
                    <span>Extendiendo...</span>
                  </>
                ) : (
                  <>
                    <RefreshIcon className="h-4 w-4" />
                    <span>Seguir conectado</span>
                  </>
                )}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
