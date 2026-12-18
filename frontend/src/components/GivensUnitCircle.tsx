import { GivensGeometry } from './GivensGeometry';
import { normalizeZero } from '../utils/matrix';

interface GivensUnitCircleProps {
  c: number;
  s: number;
  pivotRow: number;
  targetRow: number;
  column: number;
  /** Coordenada horizontal opcional antes del giro; si falta, usa el vector unitario (c, s). */
  a?: number;
  /** Coordenada vertical opcional antes del giro; si falta, usa el vector unitario (c, s). */
  b?: number;
  /** Índice de rotación para animar el giro desde (a, b) al eje X. */
  stepIndex?: number;
  /** Indica si se muestra el vector ya rotado sobre el eje X. */
  rotated?: boolean;
}

/**
 * Adaptador compatible con el componente original `GivensUnitCircle` que delega
 * en la vista geométrica completa `GivensGeometry`.
 */
export function GivensUnitCircle({
  c,
  s,
  pivotRow,
  targetRow,
  column,
  a,
  b,
  stepIndex = 0,
  rotated = true,
}: GivensUnitCircleProps) {
  const vecA = normalizeZero(a ?? c);
  const vecB = normalizeZero(b ?? s);
  const radius = normalizeZero(Math.hypot(vecA, vecB));
  const thetaRad = radius > 0 ? Math.atan2(vecB, vecA) : Math.atan2(s, c);
  const thetaDeg = normalizeZero((thetaRad * 180) / Math.PI);

  return (
    <GivensGeometry
      a={vecA}
      b={vecB}
      c={c}
      s={s}
      radius={radius}
      thetaRad={thetaRad}
      thetaDeg={thetaDeg}
      pivotRow={pivotRow}
      targetRow={targetRow}
      column={column}
      stepIndex={stepIndex}
      rotated={rotated}
      showDropCheck={rotated}
    />
  );
}
