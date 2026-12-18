import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
const BUTTON_GAP_PX = 8;

/**
 * Botón discreto "?" con burbuja de ayuda accesible: abre al hacer clic,
 * se cierra con Escape o al tocar fuera. Se dibuja en `body` con posición fija para que
 * ningún panel con scroll la recorte, y se abre hacia arriba si abajo no cabe.
 */
export function InfoHint({ topic, text, align = 'center', className = '' }: InfoHintProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        (containerRef.current?.contains(target) || bubbleRef.current?.contains(target))
      ) {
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

  // Ubica la burbuja junto al botón, dentro de la pantalla, y la sigue si algo se desplaza.
  useLayoutEffect(() => {
    if (!open) return;

    const place = () => {
      const button = buttonRef.current?.getBoundingClientRect();
      const bubble = bubbleRef.current;
      if (!button || !bubble) return;

      const { offsetWidth: width, offsetHeight: height } = bubble;
      const preferredLeft =
        align === 'start'
          ? button.left
          : align === 'end'
            ? button.right - width
            : button.left + button.width / 2 - width / 2;
      const maxLeft = window.innerWidth - VIEWPORT_MARGIN_PX - width;
      const below = button.bottom + BUTTON_GAP_PX;
      const fitsBelow = below + height <= window.innerHeight - VIEWPORT_MARGIN_PX;

      setPosition({
        left: Math.max(VIEWPORT_MARGIN_PX, Math.min(preferredLeft, maxLeft)),
        top: fitsBelow
          ? below
          : Math.max(VIEWPORT_MARGIN_PX, button.top - BUTTON_GAP_PX - height),
      });
    };

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, align]);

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

      {createPortal(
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
              style={position}
              className="fixed z-40 w-64 max-w-[calc(100vw-1.5rem)] rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-left shadow-elevated"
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
        </AnimatePresence>,
        document.body,
      )}
    </span>
  );
}
