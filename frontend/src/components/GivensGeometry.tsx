import { motion, useReducedMotion } from 'motion/react';
import {
  formatAngleDeg,
  formatHandNumber,
  formatTrigNumber,
} from '../utils/givensNarration';
import { normalizeZero } from '../utils/matrix';
import { CheckCircleIcon } from './Icons';

export interface GivensGeometryProps {
  /** Valor de la fila pivote antes de la rotación (coordenada horizontal a). */
  a: number;
  /** Valor de la fila objetivo que se anulará (coordenada vertical b). */
  b: number;
  /** Coseno del ángulo de rotación. */
  c: number;
  /** Seno del ángulo de rotación. */
  s: number;
  /** Radio r = √(a² + b²), invariante bajo la rotación. */
  radius: number;
  /** Ángulo θ = atan2(b, a) en radianes. */
  thetaRad: number;
  /** Ángulo θ en grados. */
  thetaDeg: number;
  pivotRow: number;
  targetRow: number;
  column: number;
  /** Índice del paso actual para reiniciar el ángulo inicial al cambiar de rotación. */
  stepIndex: number;
  /** Cuando es true, la flecha gira hasta quedar acostada sobre el eje X en (r, 0). */
  rotated: boolean;
  /** Muestra la caída de b a 0 y el punto final verde en (r, 0). */
  showDropCheck: boolean;
  /** Indica si ya terminaron todas las rotaciones. */
  isFinished?: boolean;
}

const CX = 132;
const CY = 120;
const RADIUS_PX = 74;
const ARC_RADIUS = 28;
const ROTATION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function buildSectorPath(ux: number, uy: number, thetaRad: number): string | null {
  if (Math.abs(thetaRad) < 0.02) return null;
  const endX = CX + ARC_RADIUS * ux;
  const endY = CY - ARC_RADIUS * uy;
  // En SVG el eje Y apunta hacia abajo: ángulo positivo gira antihorario (sweep = 0).
  const sweepFlag = thetaRad >= 0 ? 0 : 1;
  return `M ${CX} ${CY} L ${CX + ARC_RADIUS} ${CY} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 ${sweepFlag} ${endX.toFixed(2)} ${endY.toFixed(2)} Z`;
}

function buildArcStrokePath(ux: number, uy: number, thetaRad: number): string | null {
  if (Math.abs(thetaRad) < 0.02) return null;
  const endX = CX + ARC_RADIUS * ux;
  const endY = CY - ARC_RADIUS * uy;
  const sweepFlag = thetaRad >= 0 ? 0 : 1;
  return `M ${CX + ARC_RADIUS} ${CY} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 ${sweepFlag} ${endX.toFixed(2)} ${endY.toFixed(2)}`;
}

/**
 * Plano cartesiano animado en SVG que muestra el vector (a, b) girando un ángulo θ
 * sobre la circunferencia de radio r hasta caer en (r, 0), llevando b a 0.
 */
export function GivensGeometry({
  a,
  b,
  c,
  s,
  radius,
  thetaRad,
  thetaDeg,
  pivotRow,
  targetRow,
  column,
  stepIndex,
  rotated,
  showDropCheck,
  isFinished = false,
}: GivensGeometryProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const cleanC = normalizeZero(c);
  const cleanS = normalizeZero(s);
  const cleanThetaDeg = normalizeZero(thetaDeg);

  // Dirección unitaria de (a, b); la circunferencia se dibuja siempre con radio visual constante.
  const ux = radius > 0 ? a / radius : cleanC;
  const uy = radius > 0 ? b / radius : cleanS;
  const startX = CX + RADIUS_PX * ux;
  const startY = CY - RADIUS_PX * uy;

  const sectorPath = buildSectorPath(ux, uy, thetaRad);
  const arcStrokePath = buildArcStrokePath(ux, uy, thetaRad);

  const midAngle = thetaRad / 2;
  const angleLabelX = Math.max(36, Math.min(228, CX + (ARC_RADIUS + 20) * Math.cos(midAngle)));
  const angleLabelY = Math.max(24, Math.min(220, CY - (ARC_RADIUS + 18) * Math.sin(midAngle)));

  const startLabelX = Math.max(40, Math.min(222, CX + (RADIUS_PX + 20) * ux));
  // Con ángulos chicos la punta queda pegada al eje X y las tres etiquetas se enciman:
  // se separa la de (a, b) del eje hacia su lado y la de (r, 0) va al lado contrario.
  const tipSide = uy < 0 ? 1 : -1;
  const rawStartLabelY = CY - (RADIUS_PX + 15) * uy;
  const startLabelY = Math.max(
    20,
    Math.min(226, Math.abs(rawStartLabelY - CY) < 22 ? CY + tipSide * 24 : rawStartLabelY),
  );
  const endLabelY = tipSide > 0 ? CY - 10 : CY + 18;
  // El ángulo ya se muestra en la píldora de la cabecera; dentro del plano solo si hay espacio.
  const showAngleInPlot = Math.abs(thetaRad) >= 0.7;
  // La etiqueta del eje X va en el extremo contrario a la punta del vector para no pisar sus coordenadas.
  const axisLabelOnLeft = ux >= 0;

  const aText = formatHandNumber(a, 2);
  const bText = formatHandNumber(b, 2);
  const radiusText = formatHandNumber(radius, 2);
  const angleText = formatAngleDeg(cleanThetaDeg);
  const cText = formatTrigNumber(cleanC);
  const sText = formatTrigNumber(cleanS);
  const negSText = formatTrigNumber(normalizeZero(-cleanS));

  // Ángulo SVG negativo porque el eje Y crece hacia abajo.
  const startSvgAngle = -cleanThetaDeg;
  const targetSvgAngle = rotated ? 0 : startSvgAngle;

  return (
    <article
      aria-label="Geometría de la rotación de Givens"
      className="flex h-full flex-col justify-between gap-3.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-card sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-title text-title-md text-on-surface">Geometría del giro</h4>
          <p className="font-body text-body-sm text-on-surface-variant">
            {isFinished
              ? 'Todas las rotaciones completadas'
              : `Filas F${pivotRow + 1} y F${targetRow + 1} · Columna C${column + 1}`}
          </p>
        </div>
        <span className="font-mono-tabular rounded-full bg-secondary-container px-2.5 py-1 text-mono-sm font-semibold text-on-secondary-container">
          θ = {angleText}
        </span>
      </header>

      {/* Plano cartesiano SVG */}
      <div className="flex flex-col items-center gap-2">
        <svg
          viewBox="0 0 264 240"
          className="h-56 w-full max-w-[270px]"
          role="img"
          aria-label={`Plano cartesiano con vector (${aText}, ${bText}) de longitud ${radiusText} girando ${angleText} hasta (${radiusText}, 0)`}
        >
          {/* Cuadrícula muy suave */}
          <line x1={22} y1={CY - 50} x2={242} y2={CY - 50} stroke="#E7ECF7" strokeWidth={1} />
          <line x1={22} y1={CY + 50} x2={242} y2={CY + 50} stroke="#E7ECF7" strokeWidth={1} />
          <line x1={CX - 50} y1={16} x2={CX - 50} y2={224} stroke="#E7ECF7" strokeWidth={1} />
          <line x1={CX + 50} y1={16} x2={CX + 50} y2={224} stroke="#E7ECF7" strokeWidth={1} />

          {/* Ejes X e Y */}
          <line x1={18} y1={CY} x2={246} y2={CY} stroke="#9EA4B5" strokeWidth={1.3} />
          <polygon points="248,120 241,116.5 241,123.5" fill="#9EA4B5" />
          <line x1={CX} y1={226} x2={CX} y2={14} stroke="#9EA4B5" strokeWidth={1.3} />
          <polygon points="132,12 128.5,19 135.5,19" fill="#9EA4B5" />

          {/* Circunferencia punteada de radio r: demuestra que la longitud no cambia */}
          <circle
            cx={CX}
            cy={CY}
            r={RADIUS_PX}
            fill="#EFF2FA"
            fillOpacity={0.55}
            stroke="#0855C4"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {/* Sector y arco de ángulo θ */}
          {sectorPath && (
            <path d={sectorPath} fill="rgba(0, 169, 224, 0.16)" stroke="none" />
          )}
          {arcStrokePath && (
            <motion.path
              key={`arc-${stepIndex}`}
              d={arcStrokePath}
              fill="none"
              stroke="#006688"
              strokeWidth={2}
              strokeLinecap="round"
              initial={reducedMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.45, ease: 'easeOut' }}
            />
          )}

          {/* Proyecciones de a (cian) y b (ámbar) en la posición original */}
          <line
            x1={CX}
            y1={CY}
            x2={startX}
            y2={CY}
            stroke="#006688"
            strokeWidth={rotated ? 1.4 : 2.2}
            strokeOpacity={rotated ? 0.45 : 0.95}
          />
          <line
            x1={startX}
            y1={CY}
            x2={startX}
            y2={startY}
            stroke="#904D00"
            strokeWidth={rotated ? 1.4 : 2.2}
            strokeDasharray="4 3"
            strokeOpacity={rotated ? 0.45 : 0.95}
          />

          {/* Vector fantasma de partida (a, b) visible cuando la flecha ya giró */}
          {rotated && (
            <g opacity={0.45}>
              <line
                x1={CX}
                y1={CY}
                x2={startX}
                y2={startY}
                stroke="#737785"
                strokeWidth={1.6}
                strokeDasharray="4 3"
              />
              <circle cx={startX} cy={startY} r={3.5} fill="#904D00" />
            </g>
          )}

          {/* Indicador del destino sobre el eje X: (r, 0) */}
          <circle
            cx={CX + RADIUS_PX}
            cy={CY}
            r={showDropCheck ? 6 : 4}
            fill={showDropCheck ? '#B3FFF3' : '#FFFFFF'}
            stroke={showDropCheck ? '#006A61' : '#0855C4'}
            strokeWidth={1.8}
          />

          {/* Vector principal que GIRA suavemente de (a, b) a (r, 0) */}
          <g transform={`translate(${CX}, ${CY})`}>
            <motion.g
              key={`givens-vec-${stepIndex}`}
              initial={reducedMotion ? false : { rotate: startSvgAngle }}
              animate={{ rotate: targetSvgAngle }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: 0.85, ease: ROTATION_EASE }
              }
            >
              <line
                x1={0}
                y1={0}
                x2={RADIUS_PX - 7}
                y2={0}
                stroke={showDropCheck ? '#006A61' : '#003F97'}
                strokeWidth={3}
                strokeLinecap="round"
              />
              <polygon
                points={`${RADIUS_PX},0 ${RADIUS_PX - 11},-5.5 ${RADIUS_PX - 11},5.5`}
                fill={showDropCheck ? '#006A61' : '#003F97'}
              />
              <circle
                cx={RADIUS_PX}
                cy={0}
                r={3.5}
                fill={showDropCheck ? '#006A61' : '#E3006E'}
                stroke="#FFFFFF"
                strokeWidth={1.4}
              />
            </motion.g>
          </g>

          {/* Origen */}
          <circle cx={CX} cy={CY} r={3.5} fill="#003F97" />

          {/* Etiqueta de ángulo θ */}
          {showAngleInPlot && (
            <text
              x={angleLabelX}
              y={angleLabelY}
              textAnchor="middle"
              fill="#006688"
              fontSize="11"
              fontWeight="600"
              className="font-mono-tabular"
            >
              {angleText}
            </text>
          )}

          {/* Coordenada de inicio (a, b) */}
          <text
            x={startLabelX}
            y={startLabelY}
            textAnchor="middle"
            fill={rotated ? '#737785' : '#4D2600'}
            fontSize="10.5"
            fontWeight="600"
            className="font-mono-tabular"
          >
            ({aText}, {bText})
          </text>

          {/* Coordenada final (r, 0) */}
          {showDropCheck && (
            <motion.text
              key={`dest-${stepIndex}`}
              x={CX + RADIUS_PX}
              y={endLabelY}
              textAnchor="middle"
              fill="#006A61"
              fontSize="11"
              fontWeight="700"
              className="font-mono-tabular"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.3, delay: 0.2 }}
            >
              ({radiusText}, 0)
            </motion.text>
          )}

          {/* Etiquetas de ejes */}
          <text
            x={axisLabelOnLeft ? CX - RADIUS_PX - 6 : CX + RADIUS_PX + 40}
            y={CY - 6}
            textAnchor="end"
            fill="#424653"
            fontSize="10"
            className="font-label"
          >
            eje X (a)
          </text>
          <text
            x={CX + 7}
            y={20}
            textAnchor="start"
            fill="#424653"
            fontSize="10"
            className="font-label"
          >
            eje Y (b)
          </text>
        </svg>

        {/* Indicador visual de que b cae a 0 */}
        <div
          className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-body-sm transition-colors duration-200 ${
            showDropCheck
              ? 'border-success/45 bg-success-container/60 text-on-success-container'
              : 'border-outline-variant bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <span className="font-body">
            {showDropCheck ? (
              <>
                La punta llega a{' '}
                <strong className="font-mono-tabular">({radiusText}, 0)</strong>: el valor de abajo
                cae a <strong className="font-mono-tabular">0</strong>.
              </>
            ) : (
              <>
                Radio fijo{' '}
                <strong className="font-mono-tabular text-primary">r = {radiusText}</strong>. Al
                girar <strong className="font-mono-tabular text-secondary">{angleText}</strong>, la
                longitud no cambia.
              </>
            )}
          </span>
          {showDropCheck && <CheckCircleIcon className="h-4 w-4 shrink-0 text-success" />}
        </div>
      </div>

      {/* Datos trigonométricos y bloque 2x2 (conserva la lectura técnica del círculo unitario) */}
      <div className="flex flex-col gap-2.5 border-t border-outline-variant pt-3">
        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-input bg-surface-container px-2 py-1.5 text-center text-on-surface">
            <span className="block font-label text-label-sm text-on-surface-variant">radio r</span>
            <span className="font-mono-tabular text-mono-sm font-semibold">{radiusText}</span>
          </div>
          <div className="rounded-input bg-secondary-container px-2 py-1.5 text-center text-on-secondary-container">
            <span className="block font-label text-label-sm opacity-80">cos(θ)</span>
            <span className="font-mono-tabular text-mono-sm font-semibold">{cText}</span>
          </div>
          <div className="rounded-input bg-warning-container px-2 py-1.5 text-center text-on-warning-container">
            <span className="block font-label text-label-sm opacity-80">sin(θ)</span>
            <span className="font-mono-tabular text-mono-sm font-semibold">{sText}</span>
          </div>
        </div>

        <div className="rounded-input border border-outline-variant bg-surface-container-low px-3 py-2">
          <p className="mb-1 font-body text-body-sm text-on-surface-variant">
            Giro 2×2 en F{pivotRow + 1} y F{targetRow + 1}
          </p>
          <div className="font-mono-tabular grid grid-cols-2 gap-x-4 gap-y-0.5 text-right text-mono-sm text-on-surface">
            <span>{cText}</span>
            <span>{sText}</span>
            <span>{negSText}</span>
            <span>{cText}</span>
          </div>
        </div>
      </div>
    </article>
  );
}
