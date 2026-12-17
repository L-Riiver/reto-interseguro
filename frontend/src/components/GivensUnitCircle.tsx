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
const RADIUS = 64;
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
 * Círculo unitario SVG animado que rota al ángulo θ = atan2(s, c) de cada paso
 * de Givens, acompañado por c, s, θ en grados y el bloque 2x2 de rotación.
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
    <div className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#080d16]/90 p-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Rotación en el plano
          </h4>
          <span className="font-mono-tabular rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-xs font-medium text-cyan-200">
            θ = {thetaDeg.toFixed(2)}°
          </span>
        </div>

        <div className="my-3 flex justify-center">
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
              stroke="rgba(148, 163, 184, 0.25)"
              strokeWidth={1}
            />
            <line
              x1={CX}
              y1={14}
              x2={CX}
              y2={170}
              stroke="rgba(148, 163, 184, 0.25)"
              strokeWidth={1}
            />

            {/* Círculo unitario */}
            <circle
              cx={CX}
              cy={CY}
              r={RADIUS}
              fill="rgba(15, 23, 42, 0.55)"
              stroke="rgba(148, 163, 184, 0.35)"
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />

            {/* Sector angular */}
            {arcPath && (
              <path
                d={arcPath}
                fill="rgba(34, 211, 238, 0.16)"
                stroke="rgba(34, 211, 238, 0.55)"
                strokeWidth={1.2}
              />
            )}

            {/* Proyecciones de c y s */}
            <line
              x1={CX}
              y1={CY}
              x2={px}
              y2={CY}
              stroke="rgba(56, 189, 248, 0.75)"
              strokeWidth={1.6}
            />
            <line
              x1={px}
              y1={CY}
              x2={px}
              y2={py}
              stroke="rgba(251, 191, 36, 0.8)"
              strokeWidth={1.6}
              strokeDasharray="3 2"
            />

            {/* Vector unitario animado alrededor del centro (0, 0) local */}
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
                  stroke="#22d3ee"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
                <circle cx={RADIUS} cy={0} r={4.5} fill="#22d3ee" stroke="#080d16" strokeWidth={1.5} />
              </motion.g>
            </g>

            {/* Centro y etiquetas */}
            <circle cx={CX} cy={CY} r={2.8} fill="#e2e8f0" />
            <text
              x={168}
              y={CY - 5}
              textAnchor="end"
              fill="rgba(148, 163, 184, 0.8)"
              fontSize="10"
              className="font-mono-tabular"
            >
              c
            </text>
            <text
              x={CX + 6}
              y={22}
              textAnchor="start"
              fill="rgba(148, 163, 184, 0.8)"
              fontSize="10"
              className="font-mono-tabular"
            >
              s
            </text>
          </svg>
        </div>
      </div>

      {/* Parámetros numéricos y bloque 2x2 */}
      <div className="space-y-2.5 border-t border-slate-800/80 pt-3 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-sky-500/25 bg-sky-950/25 px-2.5 py-1.5">
            <span className="text-[11px] text-sky-300">c = cos(θ)</span>
            <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-slate-100">
              {formatMatrixNumber(cleanC, 6)}
            </p>
          </div>
          <div className="rounded-lg border border-amber-500/25 bg-amber-950/25 px-2.5 py-1.5">
            <span className="text-[11px] text-amber-300">s = sin(θ)</span>
            <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-slate-100">
              {formatMatrixNumber(cleanS, 6)}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
          <p className="mb-1.5 text-[11px] text-slate-400">
            Bloque G({pivotRow}, {targetRow}) sobre columna {column}
          </p>
          <div className="font-mono-tabular grid grid-cols-2 gap-x-4 gap-y-1 text-right text-xs text-slate-200">
            <span>{formatMatrixNumber(cleanC, 4)}</span>
            <span>{formatMatrixNumber(cleanS, 4)}</span>
            <span>{formatMatrixNumber(normalizeZero(-cleanS), 4)}</span>
            <span>{formatMatrixNumber(cleanC, 4)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
