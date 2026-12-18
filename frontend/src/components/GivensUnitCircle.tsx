import { motion, useReducedMotion } from 'motion/react';
import { formatMatrixNumber, normalizeZero } from '../utils/matrix';

interface GivensUnitCircleProps {
  c: number;
  s: number;
  pivotRow: number;
  targetRow: number;
  column: number;
}

const CX = 92;
const CY = 92;
const RADIUS = 62;
const ARC_RADIUS = 24;

function buildAngleArcPath(c: number, s: number, thetaRad: number): string | null {
  if (Math.abs(thetaRad) < 0.015) return null;
  const endX = CX + ARC_RADIUS * c;
  const endY = CY - ARC_RADIUS * s;
  // En coordenadas SVG el eje Y crece hacia abajo: ángulo positivo gira antihorario (sweep = 0).
  const sweepFlag = thetaRad >= 0 ? 0 : 1;
  return `M ${CX} ${CY} L ${CX + ARC_RADIUS} ${CY} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 ${sweepFlag} ${endX.toFixed(2)} ${endY.toFixed(2)} Z`;
}

/**
 * Círculo unitario SVG animado que ilustra el ángulo θ = atan2(s, c) de cada paso
 * de Givens con la paleta corporativa Interseguro.
 */
export function GivensUnitCircle({
  c,
  s,
  pivotRow,
  targetRow,
  column,
}: GivensUnitCircleProps) {
  const reducedMotion = useReducedMotion();
  const cleanC = normalizeZero(c);
  const cleanS = normalizeZero(s);
  const thetaRad = Math.atan2(cleanS, cleanC);
  const thetaDeg = normalizeZero((thetaRad * 180) / Math.PI);

  const px = CX + RADIUS * cleanC;
  const py = CY - RADIUS * cleanS;
  const arcPath = buildAngleArcPath(cleanC, cleanS, thetaRad);

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card">
      <header className="flex items-center justify-between gap-2">
        <h4 className="font-label text-label-md text-on-surface-variant">Plano de rotación</h4>
        <span className="font-mono-tabular rounded-full bg-secondary-container px-2.5 py-0.5 text-mono-sm text-on-secondary-container">
          θ = {thetaDeg.toFixed(2)}°
        </span>
      </header>

      <div className="flex justify-center">
        <svg
          viewBox="0 0 184 184"
          className="h-44 w-44"
          role="img"
          aria-label={`Círculo unitario con ángulo de rotación de ${thetaDeg.toFixed(2)} grados, coseno ${cleanC.toFixed(4)} y seno ${cleanS.toFixed(4)}`}
        >
          {/* Ejes de referencia */}
          <line
            x1={14}
            y1={CY}
            x2={170}
            y2={CY}
            stroke="#C3C6D5"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          <line
            x1={CX}
            y1={14}
            x2={CX}
            y2={170}
            stroke="#C3C6D5"
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* Círculo unitario */}
          <circle
            cx={CX}
            cy={CY}
            r={RADIUS}
            fill="#EFF2FA"
            fillOpacity={0.55}
            stroke="#0855C4"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />

          {/* Sector angular */}
          {arcPath && (
            <path
              d={arcPath}
              fill="rgba(0, 169, 224, 0.18)"
              stroke="#006688"
              strokeWidth={1.4}
            />
          )}

          {/* Proyecciones de c y s */}
          <line
            x1={CX}
            y1={CY}
            x2={px}
            y2={CY}
            stroke="#006688"
            strokeWidth={1.7}
          />
          <line
            x1={px}
            y1={CY}
            x2={px}
            y2={py}
            stroke="#904D00"
            strokeWidth={1.7}
            strokeDasharray="3 2"
          />

          {/* Vector unitario animado */}
          <g transform={`translate(${CX}, ${CY})`}>
            <motion.g
              initial={false}
              animate={{ rotate: -thetaDeg }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 210, damping: 24 }
              }
            >
              <line
                x1={0}
                y1={0}
                x2={RADIUS}
                y2={0}
                stroke="#003F97"
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              <circle
                cx={RADIUS}
                cy={0}
                r={4.5}
                fill="#E3006E"
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            </motion.g>
          </g>

          {/* Centro y etiquetas */}
          <circle cx={CX} cy={CY} r={3.5} fill="#003F97" />
          <text
            x={168}
            y={CY - 5}
            textAnchor="end"
            fill="#424653"
            fontSize="11"
            className="font-mono-tabular"
          >
            cos
          </text>
          <text
            x={CX + 6}
            y={22}
            textAnchor="start"
            fill="#424653"
            fontSize="11"
            className="font-mono-tabular"
          >
            sin
          </text>
        </svg>
      </div>

      {/* Coeficientes y bloque 2x2 */}
      <div className="flex flex-col gap-2.5 border-t border-outline-variant pt-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-input bg-secondary-container px-2.5 py-1.5 text-center text-on-secondary-container">
            <span className="block font-label text-label-sm opacity-80">cos(θ)</span>
            <span className="font-mono-tabular text-mono-sm font-semibold">
              {formatMatrixNumber(cleanC, 4)}
            </span>
          </div>
          <div className="rounded-input bg-warning-container px-2.5 py-1.5 text-center text-on-warning-container">
            <span className="block font-label text-label-sm opacity-80">sin(θ)</span>
            <span className="font-mono-tabular text-mono-sm font-semibold">
              {formatMatrixNumber(cleanS, 4)}
            </span>
          </div>
        </div>

        <div className="rounded-input border border-outline-variant bg-surface-container-low px-3 py-2">
          <p className="mb-1.5 font-body text-body-sm text-on-surface-variant">
            Bloque G({pivotRow + 1}, {targetRow + 1}) en columna {column + 1}
          </p>
          <div className="font-mono-tabular grid grid-cols-2 gap-x-4 gap-y-1 text-right text-mono-sm text-on-surface">
            <span>{formatMatrixNumber(cleanC, 4)}</span>
            <span>{formatMatrixNumber(cleanS, 4)}</span>
            <span>{formatMatrixNumber(normalizeZero(-cleanS), 4)}</span>
            <span>{formatMatrixNumber(cleanC, 4)}</span>
          </div>
        </div>
      </div>
    </article>
  );
}
