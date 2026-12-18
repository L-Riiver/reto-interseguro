import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SpinnerIcon } from './Icons';

interface ColdStartBannerProps {
  visible: boolean;
  message?: string;
}

/**
 * Retraso adicional sobre el umbral del cliente (3 s) para mostrar la nota solo
 * cuando la espera total supera aproximadamente 8 segundos.
 */
const EXTRA_WAIT_BEFORE_NOTICE_MS = 5000;

/** Espera adicional tras el primer aviso para llegar a ~20 s totales y avisar que puede tardar hasta un minuto. */
const LONG_WAIT_NOTICE_MS = 12000;

const LONG_WAIT_MESSAGE = 'Seguimos conectando, puede tardar hasta un minuto...';

/**
 * Línea breve y discreta para esperas prolongadas (~8 s) sin detalles técnicos
 * de red ni nombres de servicios.
 */
export function ColdStartBanner({
  visible,
  message = 'Preparando el cálculo, un momento...',
}: ColdStartBannerProps) {
  const reducedMotion = useReducedMotion();
  const [showNotice, setShowNotice] = useState(false);
  const [isLongWait, setIsLongWait] = useState(false);

  useEffect(() => {
    if (!visible) {
      setShowNotice(false);
      setIsLongWait(false);
      return;
    }

    const noticeTimer = window.setTimeout(() => {
      setShowNotice(true);
    }, EXTRA_WAIT_BEFORE_NOTICE_MS);
    const longWaitTimer = window.setTimeout(() => {
      setIsLongWait(true);
    }, EXTRA_WAIT_BEFORE_NOTICE_MS + LONG_WAIT_NOTICE_MS);

    return () => {
      window.clearTimeout(noticeTimer);
      window.clearTimeout(longWaitTimer);
    };
  }, [visible]);

  return (
    <AnimatePresence>
      {showNotice && (
        <motion.p
          key="extended-wait-notice"
          role="status"
          aria-live="polite"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
          className="flex items-center justify-center gap-2 py-1 text-body-sm text-on-surface-variant"
        >
          <SpinnerIcon className="h-3.5 w-3.5 text-secondary" />
          <span>{isLongWait ? LONG_WAIT_MESSAGE : message}</span>
        </motion.p>
      )}
    </AnimatePresence>
  );
}
