import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface ScrollAreaProps {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

/**
 * Contenedor con desplazamiento interno en escritorio (`lg:`) y sombras sutiles
 * superior e inferior cuando hay contenido oculto fuera de la vista.
 * Los hijos no se encogen (`shrink-0`): si falta altura aparece el scroll. Sin esto,
 * flexbox aplasta las tarjetas con `overflow-hidden` y recorta su contenido.
 */
export function ScrollArea({
  children,
  className = '',
  contentClassName = '',
}: ScrollAreaProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [hasTopShadow, setHasTopShadow] = useState(false);
  const [hasBottomShadow, setHasBottomShadow] = useState(false);

  const updateShadows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const canScroll = el.scrollHeight - el.clientHeight > 4;
    if (!canScroll) {
      setHasTopShadow(false);
      setHasBottomShadow(false);
      return;
    }
    setHasTopShadow(el.scrollTop > 2);
    setHasBottomShadow(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateShadows();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateShadows);
    observer.observe(el);
    if (el.firstElementChild) {
      observer.observe(el.firstElementChild);
    }
    return () => observer.disconnect();
  }, [updateShadows]);

  return (
    <div className={`relative flex flex-col lg:min-h-0 lg:flex-1 ${className}`}>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 hidden h-5 bg-gradient-to-b from-surface-dim/45 to-transparent transition-opacity duration-150 lg:block ${
          hasTopShadow ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <div
        ref={scrollerRef}
        onScroll={updateShadows}
        className={`flex flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto *:shrink-0 ${contentClassName}`}
      >
        {children}
      </div>

      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden h-5 bg-gradient-to-t from-surface-dim/45 to-transparent transition-opacity duration-150 lg:block ${
          hasBottomShadow ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
