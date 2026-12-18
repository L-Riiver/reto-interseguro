import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CloseIcon, HelpQuestionIcon } from './Icons';

interface InfoHintProps {
  /** Nombre corto del concepto que explica, usado en etiquetas accesibles. */
  topic: string;
  /** Texto breve en lenguaje claro que aparece dentro de la burbuja. */
  text: string;
  /** Alineación preferida de la burbuja respecto al botón. */
  align?: 'start' | 'center' | 'end';
  /** Clases opcionales para el contenedor inline. */
  className?: string;
}

const VIEWPORT_MARGIN_PX = 12;

/**
 * Botón discreto "?" con burbuja de ayuda accesible: abre al hacer clic,
 * se cierra con Escape o al tocar fuera y se ajusta para no salirse en pantallas de 375 px.
 */
export function InfoHint({ topic, text, align = 'center', className = '' }: InfoHintProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [open, setOpen] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  // Corrige el desplazamiento horizontal si la burbuja se acerca al borde en móviles (375 px).
  useLayoutEffect(() => {
    if (!open || !bubbleRef.current) {
      setShiftX(0);
      return;
    }

    const rect = bubbleRef.current.getBoundingClientRect();
    let delta = 0;
    if (rect.left < VIEWPORT_MARGIN_PX) {
      delta = VIEWPORT_MARGIN_PX - rect.left;
    } else if (rect.right > window.innerWidth - VIEWPORT_MARGIN_PX) {
      delta = window.innerWidth - VIEWPORT_MARGIN_PX - rect.right;
    }
    setShiftX(delta);
  }, [open, align]);

  const alignClass =
    align === 'start'
      ? 'left-0'
      : align === 'end'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span ref={containerRef} className={`relative inline-flex items-center ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`Explicación sobre ${topic}`}
        title={`¿Qué es ${topic}?`}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 cursor-pointer ${
          open
            ? 'border-primary bg-primary text-on-primary'
            : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:bg-secondary-container/40 hover:text-primary'
        }`}
      >
        <HelpQuestionIcon className="h-3.5 w-3.5" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={bubbleRef}
            id={popoverId}
            role="dialog"
            aria-label={`Ayuda sobre ${topic}`}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.98 }}
            transition={reducedMotion ? { duration: 0.08 } : { duration: 0.16, ease: 'easeOut' }}
            style={shiftX !== 0 ? { marginLeft: `${shiftX}px` } : undefined}
            className={`absolute top-full z-40 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-left shadow-elevated ${alignClass}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-label text-label-sm text-primary">{topic}</p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  buttonRef.current?.focus();
                }}
                aria-label={`Cerrar explicación sobre ${topic}`}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface cursor-pointer"
              >
                <CloseIcon className="h-3 w-3" />
              </button>
            </div>
            <p className="mt-1 font-body text-body-sm leading-relaxed text-on-surface">{text}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}
