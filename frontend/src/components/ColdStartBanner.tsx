import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ServerWakeIcon } from './Icons';

interface ColdStartBannerProps {
  visible: boolean;
}

/**
 * Aviso animado mostrado cuando una llamada supera los 3 s (arranque en frío de Render).
 * Respeta prefers-reduced-motion desactivando el movimiento y el pulso.
 */
export function ColdStartBanner({ visible }: ColdStartBannerProps) {
  const reducedMotion = useReducedMotion();
  const [elapsedSeconds, setElapsedSeconds] = useState(3);

  useEffect(() => {
    if (!visible) {
      setElapsedSeconds(3);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="cold-start-banner"
          role="status"
          aria-live="polite"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
          className="rounded-xl border border-amber-500/35 bg-amber-950/35 px-4 py-3 text-amber-100 shadow-lg shadow-amber-950/20"
        >
          <div className="flex items-start gap-3">
            <div className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-500/15 text-amber-300">
              {!reducedMotion && (
                <motion.span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg border border-amber-400/50"
                  animate={{ scale: [1, 1.25], opacity: [0.6, 0] }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
                />
              )}
              <ServerWakeIcon className="h-4 w-4" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-amber-100">
                  Despertando el servidor gratuito, puede tardar hasta 60 s
                </p>
                <span className="font-mono-tabular rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-200">
                  {elapsedSeconds} s
                </span>
              </div>
              <p className="mt-1 text-xs text-amber-200/80">
                La petición sigue en curso y se reintentará automáticamente una vez si hay un corte
                de red inicial.
              </p>

              {!reducedMotion && (
                <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-amber-950/80">
                  <motion.div
                    className="h-full w-1/3 rounded-full bg-gradient-to-r from-amber-400/30 via-amber-300 to-cyan-300/60"
                    animate={{ x: ['-100%', '300%'] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                  />
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
