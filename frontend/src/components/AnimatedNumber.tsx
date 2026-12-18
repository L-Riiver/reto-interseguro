import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface AnimatedNumberProps {
  /** Valor numérico objetivo. */
  value: number;
  /** Función pura de formato para renderizar cada fotograma y el valor final. */
  format: (value: number) => string;
  /** Duración aproximada de la transición en milisegundos. */
  durationMs?: number;
  /** Clases CSS opcionales para el contenedor inline. */
  className?: string;
  /** Atributo title opcional con precisión completa. */
  title?: string;
}

/**
 * Muestra un número con un conteo suave al aparecer o cambiar, respetando
 * `prefers-reduced-motion` y aterrizando siempre en el valor exacto.
 */
export function AnimatedNumber({
  value,
  format,
  durationMs = 420,
  className,
  title,
}: AnimatedNumberProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [displayed, setDisplayed] = useState<number>(value);
  const previousRef = useRef<number>(0);

  useEffect(() => {
    if (reducedMotion || !Number.isFinite(value) || durationMs <= 0) {
      previousRef.current = value;
      setDisplayed(value);
      return;
    }

    const from = previousRef.current;
    const delta = value - from;
    if (Math.abs(delta) === 0) {
      setDisplayed(value);
      return;
    }

    let frameId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Curva cúbica suave de desaceleración para evitar sobresaltos.
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(from + delta * eased);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        previousRef.current = value;
        setDisplayed(value);
      }
    };

    frameId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [value, durationMs, reducedMotion]);

  return (
    <span className={className} title={title}>
      {format(reducedMotion ? value : displayed)}
    </span>
  );
}
