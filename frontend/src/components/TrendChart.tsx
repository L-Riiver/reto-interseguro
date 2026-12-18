import { useId, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  evaluatePolynomial,
  formatSignificantSpanish,
  type DataPoint,
  type ProjectedPoint,
} from '../utils/leastSquares';

interface TrendChartProps {
  points: readonly DataPoint[];
  beta: readonly number[];
  projected: readonly ProjectedPoint[];
  residualStdError: number;
  animationKey: string;
  /** Cuando es true, el gráfico ocupa todo el alto disponible de su contenedor en escritorio. */
  fillHeight?: boolean;
}

type TooltipTarget =
  | {
      kind: 'data';
      index: number;
      x: number;
      y: number;
      yHat: number;
      cx: number;
      cy: number;
    }
  | {
      kind: 'projected';
      index: number;
      x: number;
      y: number;
      cx: number;
      cy: number;
    };

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 340;
const MARGIN_LEFT = 64;
const MARGIN_RIGHT = 24;
const MARGIN_TOP = 22;
const MARGIN_BOTTOM = 46;
const PLOT_WIDTH = VIEW_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;
const PLOT_HEIGHT = VIEW_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM;
const FIT_SAMPLES = 120;
const PROJ_SAMPLES = 48;

function computeNiceTicks(min: number, max: number, targetCount: number): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) {
    return [min];
  }

  const rawStep = span / Math.max(2, targetCount);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;

  let niceNormalized: number;
  if (normalized <= 1.2) {
    niceNormalized = 1;
  } else if (normalized <= 2.2) {
    niceNormalized = 2;
  } else if (normalized <= 3.5) {
    niceNormalized = 2.5;
  } else if (normalized <= 7) {
    niceNormalized = 5;
  } else {
    niceNormalized = 10;
  }

  const step = niceNormalized * magnitude;
  const start = Math.ceil((min - step * 1e-6) / step) * step;
  const end = Math.floor((max + step * 1e-6) / step) * step;

  const ticks: number[] = [];
  const maxSteps = 20;
  for (let i = 0; i <= maxSteps; i++) {
    const val = start + i * step;
    if (val > end + step * 1e-6) break;
    ticks.push(Math.abs(val) < step * 1e-9 ? 0 : Number(val.toPrecision(10)));
  }

  return ticks.length >= 2 ? ticks : [min, max];
}

function formatAxisTick(value: number): string {
  return formatSignificantSpanish(value, 3);
}

function buildPolylinePath(coords: readonly { cx: number; cy: number }[]): string {
  if (coords.length === 0) return '';
  return coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.cx.toFixed(2)} ${pt.cy.toFixed(2)}`)
    .join(' ');
}

/**
 * Gráfico SVG responsivo para visualizar observaciones, curva ajustada por mínimos
 * cuadrados y tramo proyectado con banda sombreada suave y tooltips interactivos.
 */
export function TrendChart({
  points,
  beta,
  projected,
  residualStdError,
  animationKey,
  fillHeight = false,
}: TrendChartProps) {
  const reducedMotion = useReducedMotion();
  const [activeTooltip, setActiveTooltip] = useState<TooltipTarget | null>(null);
  const clipPrefix = useId().replace(/:/g, '');
  const projClipId = `${clipPrefix}-proj-clip`;

  const chart = useMemo(() => {
    if (points.length === 0) {
      return null;
    }

    let dataMinX = Infinity;
    let dataMaxX = -Infinity;
    let dataMinY = Infinity;
    let dataMaxY = -Infinity;

    for (const pt of points) {
      if (pt.x < dataMinX) dataMinX = pt.x;
      if (pt.x > dataMaxX) dataMaxX = pt.x;
      if (pt.y < dataMinY) dataMinY = pt.y;
      if (pt.y > dataMaxY) dataMaxY = pt.y;
    }

    const projMaxX =
      projected.length > 0 ? Math.max(...projected.map((pt) => pt.x)) : dataMaxX;
    const rawMinX = dataMinX;
    const rawMaxX = Math.max(dataMaxX, projMaxX);

    const fitSamples: DataPoint[] = [];
    for (let i = 0; i <= FIT_SAMPLES; i++) {
      const t = i / FIT_SAMPLES;
      const x = dataMinX + (dataMaxX - dataMinX) * t;
      fitSamples.push({ x, y: evaluatePolynomial(beta, x) });
    }

    const dataYSpan = Math.max(dataMaxY - dataMinY, Math.abs(dataMaxY) * 0.1, 1);
    const baseBandHalf = Math.max(residualStdError * 1.6, dataYSpan * 0.055);

    const projSamples: { x: number; y: number; upper: number; lower: number }[] = [];
    if (projected.length > 0 && projMaxX > dataMaxX) {
      for (let i = 0; i <= PROJ_SAMPLES; i++) {
        const t = i / PROJ_SAMPLES;
        const x = dataMaxX + (projMaxX - dataMaxX) * t;
        const y = evaluatePolynomial(beta, x);
        // La banda se ensancha ligeramente conforme la proyección se aleja de los datos reales.
        const halfWidth = baseBandHalf * (0.45 + 0.75 * t);
        projSamples.push({ x, y, upper: y + halfWidth, lower: y - halfWidth });
      }
    }

    let rawMinY = dataMinY;
    let rawMaxY = dataMaxY;
    for (const s of fitSamples) {
      if (s.y < rawMinY) rawMinY = s.y;
      if (s.y > rawMaxY) rawMaxY = s.y;
    }
    for (const s of projSamples) {
      if (s.lower < rawMinY) rawMinY = s.lower;
      if (s.upper > rawMaxY) rawMaxY = s.upper;
    }

    const xSpan = rawMaxX - rawMinX;
    const xPad = xSpan > 0 ? xSpan * 0.04 : 1;
    const domainMinX = rawMinX - xPad;
    const domainMaxX = rawMaxX + xPad;

    const ySpan = rawMaxY - rawMinY;
    const yPad = ySpan > 0 ? ySpan * 0.08 : 1;
    const domainMinY = rawMinY - yPad;
    const domainMaxY = rawMaxY + yPad;

    const scaleX = (x: number) =>
      MARGIN_LEFT + ((x - domainMinX) / (domainMaxX - domainMinX)) * PLOT_WIDTH;
    const scaleY = (y: number) =>
      MARGIN_TOP + PLOT_HEIGHT - ((y - domainMinY) / (domainMaxY - domainMinY)) * PLOT_HEIGHT;

    const xTicks = computeNiceTicks(domainMinX, domainMaxX, 6);
    const yTicks = computeNiceTicks(domainMinY, domainMaxY, 5);

    const fitPath = buildPolylinePath(
      fitSamples.map((s) => ({ cx: scaleX(s.x), cy: scaleY(s.y) })),
    );
    const projPath = buildPolylinePath(
      projSamples.map((s) => ({ cx: scaleX(s.x), cy: scaleY(s.y) })),
    );

    let projBandPath = '';
    if (projSamples.length >= 2) {
      const upperPart = projSamples
        .map(
          (s, idx) =>
            `${idx === 0 ? 'M' : 'L'} ${scaleX(s.x).toFixed(2)} ${scaleY(s.upper).toFixed(2)}`,
        )
        .join(' ');
      const lowerPart = [...projSamples]
        .reverse()
        .map((s) => `L ${scaleX(s.x).toFixed(2)} ${scaleY(s.lower).toFixed(2)}`)
        .join(' ');
      projBandPath = `${upperPart} ${lowerPart} Z`;
    }

    const plottedData = points.map((pt, index) => ({
      index,
      x: pt.x,
      y: pt.y,
      yHat: evaluatePolynomial(beta, pt.x),
      cx: scaleX(pt.x),
      cy: scaleY(pt.y),
    }));

    const plottedProjected = projected.map((pt, index) => ({
      index,
      x: pt.x,
      y: pt.y,
      cx: scaleX(pt.x),
      cy: scaleY(pt.y),
    }));

    return {
      xTicks,
      yTicks,
      scaleX,
      scaleY,
      fitPath,
      projPath,
      projBandPath,
      splitX: scaleX(dataMaxX),
      plottedData,
      plottedProjected,
    };
  }, [points, beta, projected, residualStdError]);

  if (!chart) {
    return null;
  }

  const hasProjection = chart.plottedProjected.length > 0;
  const horizontalAnchorClass =
    activeTooltip === null
      ? ''
      : activeTooltip.cx / VIEW_WIDTH > 0.68
        ? '-translate-x-full'
        : activeTooltip.cx / VIEW_WIDTH < 0.32
          ? 'translate-x-0'
          : '-translate-x-1/2';
  const verticalAnchorClass =
    activeTooltip === null
      ? ''
      : activeTooltip.cy / VIEW_HEIGHT < 0.34
        ? 'translate-y-3'
        : '-translate-y-[calc(100%+12px)]';

  return (
    <div
      className={
        fillHeight ? 'flex h-full min-h-0 flex-col justify-between gap-2' : 'flex flex-col gap-3'
      }
    >
      <div
        className={
          fillHeight
            ? 'trend-chart-stage flex min-h-[210px] w-full flex-1 items-center justify-center'
            : 'w-full'
        }
      >
        <div
          className={
            fillHeight
              ? 'trend-chart-canvas relative mx-auto aspect-[640/340] w-full'
              : 'relative w-full'
          }
          onMouseLeave={() => setActiveTooltip(null)}
        >
          <svg
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            role="img"
            aria-label={`Gráfico de tendencia con ${points.length} observaciones${
              hasProjection ? ` y ${projected.length} periodos proyectados` : ''
            }`}
            className="block h-auto w-full select-none overflow-visible"
          >
          {hasProjection && (
            <defs>
              {/* El clip animado dibuja la curva punteada de izquierda a derecha sin alterar strokeDasharray. */}
              <clipPath id={projClipId}>
                <motion.rect
                  key={`${animationKey}-proj-clip`}
                  x={chart.splitX}
                  y={0}
                  height={VIEW_HEIGHT}
                  initial={reducedMotion ? false : { width: 0 }}
                  animate={{ width: Math.max(0, VIEW_WIDTH - chart.splitX) }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.45, delay: 0.55, ease: [0.2, 0, 0, 1] }
                  }
                />
              </clipPath>
            </defs>
          )}

          {/* Líneas de cuadrícula horizontales */}
          {chart.yTicks.map((tick) => {
            const y = chart.scaleY(tick);
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={MARGIN_LEFT}
                  x2={VIEW_WIDTH - MARGIN_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="#DFE5F2"
                  strokeWidth={1}
                />
                <text
                  x={MARGIN_LEFT - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#424653"
                  fontSize={11}
                  className="font-mono-tabular"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Líneas de cuadrícula verticales */}
          {chart.xTicks.map((tick) => {
            const x = chart.scaleX(tick);
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={MARGIN_TOP}
                  y2={MARGIN_TOP + PLOT_HEIGHT}
                  stroke="#EFF2FA"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={MARGIN_TOP + PLOT_HEIGHT + 18}
                  textAnchor="middle"
                  fill="#424653"
                  fontSize={11}
                  className="font-mono-tabular"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Ejes principales */}
          <line
            x1={MARGIN_LEFT}
            x2={VIEW_WIDTH - MARGIN_RIGHT}
            y1={MARGIN_TOP + PLOT_HEIGHT}
            y2={MARGIN_TOP + PLOT_HEIGHT}
            stroke="#C3C6D5"
            strokeWidth={1.4}
          />
          <line
            x1={MARGIN_LEFT}
            x2={MARGIN_LEFT}
            y1={MARGIN_TOP}
            y2={MARGIN_TOP + PLOT_HEIGHT}
            stroke="#C3C6D5"
            strokeWidth={1.4}
          />

          {/* Etiquetas de ejes */}
          <text
            x={MARGIN_LEFT + PLOT_WIDTH / 2}
            y={VIEW_HEIGHT - 8}
            textAnchor="middle"
            fill="#424653"
            fontSize={11.5}
            fontWeight={600}
          >
            X
          </text>
          <text
            x={16}
            y={MARGIN_TOP + PLOT_HEIGHT / 2}
            textAnchor="middle"
            fill="#424653"
            fontSize={11.5}
            fontWeight={600}
            transform={`rotate(-90 16 ${MARGIN_TOP + PLOT_HEIGHT / 2})`}
          >
            Y
          </text>

          {/* Separador y tramo proyectado con banda sombreada suave */}
          {hasProjection && (
            <g>
              <line
                x1={chart.splitX}
                x2={chart.splitX}
                y1={MARGIN_TOP}
                y2={MARGIN_TOP + PLOT_HEIGHT}
                stroke="#00A9E0"
                strokeOpacity={0.45}
                strokeWidth={1}
                strokeDasharray="3 4"
              />
              <g clipPath={`url(#${projClipId})`}>
                {chart.projBandPath && (
                  <path d={chart.projBandPath} fill="#00A9E0" fillOpacity={0.14} />
                )}
                {chart.projPath && (
                  <path
                    d={chart.projPath}
                    fill="none"
                    stroke="#00A9E0"
                    strokeWidth={2.5}
                    strokeDasharray="6 5"
                    strokeLinecap="round"
                  />
                )}
              </g>
            </g>
          )}

          {/* Curva ajustada sobre el rango observado */}
          <motion.path
            key={`${animationKey}-fit`}
            d={chart.fitPath}
            fill="none"
            stroke="#003F97"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reducedMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={
              reducedMotion ? { duration: 0 } : { duration: 0.72, ease: [0.2, 0, 0, 1] }
            }
          />

          {/* Puntos observados con aparición escalonada */}
          {chart.plottedData.map((pt) => {
            const isActive =
              activeTooltip?.kind === 'data' && activeTooltip.index === pt.index;
            const stagger = Math.min(pt.index * 0.025, 0.45);
            return (
              <g key={`${animationKey}-pt-${pt.index}`}>
                {isActive && (
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={8}
                    fill="#003F97"
                    fillOpacity={0.16}
                    stroke="#003F97"
                    strokeWidth={1.5}
                  />
                )}
                <motion.circle
                  cx={pt.cx}
                  cy={pt.cy}
                  fill="#003F97"
                  stroke="#FFFFFF"
                  strokeWidth={2}
                  initial={reducedMotion ? { opacity: 1, r: 4.5 } : { opacity: 0, r: 0 }}
                  animate={{ opacity: 1, r: 4.5 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.24, delay: stagger, ease: 'easeOut' }
                  }
                />
                {/* Área amplia interactiva para puntero, tacto y teclado */}
                <circle
                  cx={pt.cx}
                  cy={pt.cy}
                  r={12}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`Punto X = ${formatSignificantSpanish(pt.x, 4)}, Y real = ${formatSignificantSpanish(pt.y, 4)}, Y estimado = ${formatSignificantSpanish(pt.yHat, 4)}`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() =>
                    setActiveTooltip({
                      kind: 'data',
                      index: pt.index,
                      x: pt.x,
                      y: pt.y,
                      yHat: pt.yHat,
                      cx: pt.cx,
                      cy: pt.cy,
                    })
                  }
                  onFocus={() =>
                    setActiveTooltip({
                      kind: 'data',
                      index: pt.index,
                      x: pt.x,
                      y: pt.y,
                      yHat: pt.yHat,
                      cx: pt.cx,
                      cy: pt.cy,
                    })
                  }
                  onBlur={() => setActiveTooltip(null)}
                  onClick={() =>
                    setActiveTooltip((prev) =>
                      prev?.kind === 'data' && prev.index === pt.index
                        ? null
                        : {
                            kind: 'data',
                            index: pt.index,
                            x: pt.x,
                            y: pt.y,
                            yHat: pt.yHat,
                            cx: pt.cx,
                            cy: pt.cy,
                          },
                    )
                  }
                />
              </g>
            );
          })}

          {/* Puntos proyectados interactivos */}
          {chart.plottedProjected.map((pt) => {
            const isActive =
              activeTooltip?.kind === 'projected' && activeTooltip.index === pt.index;
            return (
              <g key={`${animationKey}-proj-pt-${pt.index}`}>
                {isActive && (
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={7.5}
                    fill="#00A9E0"
                    fillOpacity={0.18}
                    stroke="#00A9E0"
                    strokeWidth={1.5}
                  />
                )}
                <motion.circle
                  cx={pt.cx}
                  cy={pt.cy}
                  fill="#FFFFFF"
                  stroke="#00A9E0"
                  strokeWidth={2.2}
                  initial={reducedMotion ? { opacity: 1, r: 4 } : { opacity: 0, r: 0 }}
                  animate={{ opacity: 1, r: 4 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.22, delay: 0.72 + pt.index * 0.04, ease: 'easeOut' }
                  }
                />
                <circle
                  cx={pt.cx}
                  cy={pt.cy}
                  r={12}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`Proyección X = ${formatSignificantSpanish(pt.x, 4)}, Y estimado = ${formatSignificantSpanish(pt.y, 4)}`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() =>
                    setActiveTooltip({
                      kind: 'projected',
                      index: pt.index,
                      x: pt.x,
                      y: pt.y,
                      cx: pt.cx,
                      cy: pt.cy,
                    })
                  }
                  onFocus={() =>
                    setActiveTooltip({
                      kind: 'projected',
                      index: pt.index,
                      x: pt.x,
                      y: pt.y,
                      cx: pt.cx,
                      cy: pt.cy,
                    })
                  }
                  onBlur={() => setActiveTooltip(null)}
                  onClick={() =>
                    setActiveTooltip((prev) =>
                      prev?.kind === 'projected' && prev.index === pt.index
                        ? null
                        : {
                            kind: 'projected',
                            index: pt.index,
                            x: pt.x,
                            y: pt.y,
                            cx: pt.cx,
                            cy: pt.cy,
                          },
                    )
                  }
                />
              </g>
            );
          })}
        </svg>

        {/* Tooltip flotante con valores exactos al pasar o enfocar un punto */}
        {activeTooltip && (
          <div
            role="tooltip"
            style={{
              left: `${(activeTooltip.cx / VIEW_WIDTH) * 100}%`,
              top: `${(activeTooltip.cy / VIEW_HEIGHT) * 100}%`,
            }}
            className={`pointer-events-none absolute z-20 min-w-[9.5rem] rounded-md border border-outline-variant bg-surface-container-lowest/98 px-3 py-2 shadow-elevated ${horizontalAnchorClass} ${verticalAnchorClass}`}
          >
            {activeTooltip.kind === 'data' ? (
              <dl className="flex flex-col gap-0.5 font-mono-tabular text-mono-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-sans text-body-sm text-on-surface-variant">X</dt>
                  <dd className="font-semibold text-on-surface">
                    {formatSignificantSpanish(activeTooltip.x, 4)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-sans text-body-sm text-on-surface-variant">Y real</dt>
                  <dd className="font-semibold text-primary">
                    {formatSignificantSpanish(activeTooltip.y, 4)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-sans text-body-sm text-on-surface-variant">Y estimado</dt>
                  <dd className="text-on-surface">
                    {formatSignificantSpanish(activeTooltip.yHat, 4)}
                  </dd>
                </div>
              </dl>
            ) : (
              <dl className="flex flex-col gap-0.5 font-mono-tabular text-mono-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-sans text-body-sm text-on-surface-variant">X (proy.)</dt>
                  <dd className="font-semibold text-on-surface">
                    {formatSignificantSpanish(activeTooltip.x, 4)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="font-sans text-body-sm text-on-surface-variant">Y estimado</dt>
                  <dd className="font-semibold text-secondary">
                    {formatSignificantSpanish(activeTooltip.y, 4)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Leyenda compacta */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 font-body text-body-sm text-on-surface-variant">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 rounded-full bg-primary"
          />
          <span>Datos observados</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-0.5 w-5 rounded bg-primary" />
          <span>Curva ajustada</span>
        </span>
        {hasProjection && (
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-5 border-t-2 border-dashed border-accent-cyan"
            />
            <span>Proyección</span>
          </span>
        )}
      </div>
    </div>
  );
}
