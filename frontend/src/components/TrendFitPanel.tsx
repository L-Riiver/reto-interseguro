import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { factorizeMatrixQr } from '../api/client';
import { ApiError, type QrResponse } from '../api/types';
import { diagnoseFromR, type MatrixDiagnosis } from '../utils/diagnostics';
import {
  buildDesignMatrix,
  buildProjectionPoints,
  computeResiduals,
  createSampleTrendRows,
  DEFAULT_PROJECTION_PERIODS,
  evaluatePolynomial,
  formatPolynomialEquation,
  formatRSquaredPercent,
  formatSignificantSpanish,
  MAX_PROJECTION_PERIODS,
  MAX_TREND_POINTS,
  MIN_TREND_POINTS,
  parseSeriesInput,
  parseTrendRows,
  residualStandardError,
  rSquared,
  SAMPLE_SERIES_LABEL,
  solveLeastSquares,
  type DataPoint,
  type PolynomialDegree,
  type ProjectedPoint,
  type TrendRow,
} from '../utils/leastSquares';
import { formatFullPrecision, formatScientific } from '../utils/matrix';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import {
  ChevronDownIcon,
  ClipboardIcon,
  MinusIcon,
  PlusIcon,
  SpinnerIcon,
  TrashIcon,
  TrendLineIcon,
} from './Icons';
import { MatrixDiagnostics } from './MatrixDiagnostics';
import { MatrixTable } from './MatrixTable';
import { TrendChart } from './TrendChart';

/** Resultado completo de un ajuste de tendencia calculado con QR. */
export interface TrendFitResult {
  id: string;
  degree: PolynomialDegree;
  points: DataPoint[];
  designMatrix: number[][];
  qr: QrResponse;
  beta: number[];
  yHat: number[];
  residuals: number[];
  r2: number;
  residualStdError: number;
  projected: ProjectedPoint[];
  diagnosis: MatrixDiagnosis;
}

interface TrendFitPanelProps {
  token: string;
  rows: TrendRow[];
  onRowsChange: (nextRows: TrendRow[]) => void;
  isSampleData: boolean;
  onIsSampleDataChange: (next: boolean) => void;
  result: TrendFitResult | null;
  onResultChange: (next: TrendFitResult | null) => void;
  onUserAction?: () => void;
  onUnauthorized: () => void;
}

const DEGREE_OPTIONS: readonly { value: PolynomialDegree; label: string }[] = [
  { value: 1, label: 'Recta' },
  { value: 2, label: 'Parábola' },
  { value: 3, label: 'Cúbica' },
];

const BETA_LABELS: readonly string[] = [
  'β₀ (constante)',
  'β₁ (x)',
  'β₂ (x²)',
  'β₃ (x³)',
];

const DIAGNOSTIC_ADVICE =
  'Consejo: usa un modelo más simple o valores de X más pequeños (por ejemplo 1, 2, 3 en lugar de años).';

function degreeLabel(degree: PolynomialDegree): string {
  if (degree === 1) return 'Recta (grado 1)';
  if (degree === 2) return 'Parábola (grado 2)';
  return 'Cúbica (grado 3)';
}

/**
 * Módulo de ajuste de tendencias por mínimos cuadrados mediante factorización QR
 * en el servidor: tabla editable, pegado desde Excel, gráfico SVG y diagnóstico.
 */
export function TrendFitPanel({
  token,
  rows,
  onRowsChange,
  isSampleData,
  onIsSampleDataChange,
  result,
  onResultChange,
  onUserAction,
  onUnauthorized,
}: TrendFitPanelProps) {
  const reducedMotion = useReducedMotion();
  const [yOnlyMode, setYOnlyMode] = useState(false);
  const [degree, setDegree] = useState<PolynomialDegree>(1);
  const [projectionPeriods, setProjectionPeriods] = useState<number>(
    DEFAULT_PROJECTION_PERIODS,
  );
  const [loading, setLoading] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [invalidKeys, setInvalidKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteHtml, setPasteHtml] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const rowSeqRef = useRef(rows.length + 1);
  const howItWorksId = useId();
  const pasteBoxId = useId();

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const pastePreview = useMemo(() => {
    if (pasteText.trim().length === 0 && pasteHtml.trim().length === 0) return null;
    return parseSeriesInput(pasteText, pasteHtml || undefined);
  }, [pasteText, pasteHtml]);

  function clearCellError(key: string) {
    if (!invalidKeys.has(key)) return;
    setInvalidKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }

  function handleCellChange(rowId: string, field: 'x' | 'y', value: string) {
    onRowsChange(
      rows.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
    );
    onIsSampleDataChange(false);
    clearCellError(`${rowId}-${field}`);
  }

  function handleAddRow() {
    if (rows.length >= MAX_TREND_POINTS) return;
    const seq = rowSeqRef.current;
    rowSeqRef.current += 1;

    // Sugiere el siguiente valor de X siguiendo el paso de los dos últimos puntos si son numéricos.
    let nextX = String(rows.length + 1);
    if (!yOnlyMode && rows.length >= 2) {
      const last = Number(rows[rows.length - 1].x.trim().replace(',', '.'));
      const prev = Number(rows[rows.length - 2].x.trim().replace(',', '.'));
      if (Number.isFinite(last) && Number.isFinite(prev)) {
        const step = last - prev;
        nextX = String(Number((last + (step !== 0 ? step : 1)).toPrecision(10)));
      }
    }

    onRowsChange([
      ...rows,
      { id: `row-${Date.now()}-${seq}`, x: nextX, y: '' },
    ]);
    onIsSampleDataChange(false);
  }

  function handleRemoveRow(rowId: string) {
    if (rows.length <= MIN_TREND_POINTS) return;
    onRowsChange(rows.filter((row) => row.id !== rowId));
    onIsSampleDataChange(false);
    setInvalidKeys((prev) => {
      if (!prev.has(`${rowId}-x`) && !prev.has(`${rowId}-y`)) return prev;
      const next = new Set(prev);
      next.delete(`${rowId}-x`);
      next.delete(`${rowId}-y`);
      return next;
    });
  }

  function handleLoadSample() {
    onRowsChange(createSampleTrendRows());
    onIsSampleDataChange(true);
    setYOnlyMode(false);
    setInvalidKeys(new Set());
    setError(null);
    setPasteOpen(false);
    setStatusNote('Se cargó la serie de ejemplo de 12 meses.');
  }

  function applyPastedSeries(text: string, html?: string): boolean {
    const parsed = parseSeriesInput(text, html);
    if (!parsed.ok) {
      setPasteError(parsed.error);
      return false;
    }

    onRowsChange(parsed.rows);
    onIsSampleDataChange(false);
    setYOnlyMode(parsed.yOnly);
    setInvalidKeys(new Set());
    setError(null);
    setPasteError(null);
    setPasteOpen(false);
    setPasteText('');
    setPasteHtml('');

    if (parsed.truncated) {
      setStatusNote(
        `Se cargaron los primeros ${MAX_TREND_POINTS} de ${parsed.sourceCount} puntos.`,
      );
    } else if (parsed.yOnly) {
      setStatusNote(
        `Se cargaron ${parsed.rows.length} valores de Y (con X = 1, 2, 3...).`,
      );
    } else {
      setStatusNote(`Se cargaron ${parsed.rows.length} pares (X, Y).`);
    }
    return true;
  }

  function handleTablePaste(event: ClipboardEvent<HTMLDivElement>) {
    const text = event.clipboardData.getData('text/plain');
    const html = event.clipboardData.getData('text/html');
    const looksTabular =
      text.includes('\n') ||
      text.includes('\t') ||
      text.includes(';') ||
      (text.match(/,/g)?.length ?? 0) >= 2 ||
      html.includes('<table');
    if (!looksTabular) {
      // Un número suelto se pega normalmente dentro de la celda activa.
      return;
    }

    event.preventDefault();
    const ok = applyPastedSeries(text, html || undefined);
    if (!ok) {
      setPasteText(text);
      setPasteHtml(html);
      setPasteOpen(true);
    }
  }

  function handlePasteTextareaPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const html = event.clipboardData.getData('text/html');
    if (html) {
      setPasteHtml(html);
    }
  }

  async function handleComputeTrend() {
    const validated = parseTrendRows(rows, yOnlyMode);
    if (!validated.ok) {
      setInvalidKeys(validated.invalidKeys);
      setError(validated.message);
      return;
    }

    const parameterCount = degree + 1;
    if (validated.points.length < parameterCount) {
      setError('Los datos no permiten este modelo: prueba uno más simple o agrega más puntos.');
      return;
    }

    const xValues = validated.points.map((pt) => pt.x);
    const yValues = validated.points.map((pt) => pt.y);
    const designMatrix = buildDesignMatrix(xValues, degree);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    onUserAction?.();
    setInvalidKeys(new Set());
    setError(null);
    setStatusNote(null);
    setLoading(true);

    try {
      const qr = await factorizeMatrixQr(designMatrix, 'reduced', false, token, {
        signal: controller.signal,
        onSlowRequestChange: setIsSlow,
      });

      const beta = solveLeastSquares(qr.q, qr.r, yValues, parameterCount);
      const yHat = xValues.map((x) => evaluatePolynomial(beta, x));
      const residuals = computeResiduals(yValues, yHat);
      const r2 = rSquared(yValues, yHat);
      const stdError = residualStandardError(residuals, parameterCount);
      const projected = buildProjectionPoints(xValues, beta, projectionPeriods);
      const diagnosis = diagnoseFromR(qr.r, designMatrix.length, parameterCount);

      onResultChange({
        id: `trend-${Date.now()}`,
        degree,
        points: validated.points,
        designMatrix,
        qr,
        beta,
        yHat,
        residuals,
        r2,
        residualStdError: stdError,
        projected,
        diagnosis,
      });
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          onUnauthorized();
          return;
        }
        setError(caught);
      } else if (caught instanceof Error) {
        setError(caught.message);
      } else {
        setError('No pudimos calcular la tendencia. Intenta nuevamente en unos segundos.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setIsSlow(false);
      }
    }
  }

  const equationText = useMemo(
    () => (result ? formatPolynomialEquation(result.beta, 4) : ''),
    [result],
  );

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Columna izquierda: carga de datos y parámetros del ajuste */}
      <section className="flex flex-col gap-4 lg:col-span-5" aria-label="Datos para el ajuste">
        <article className="flex flex-col gap-5 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-headline-md text-on-surface">
                  Datos de la serie
                </h2>
                <span className="font-mono-tabular rounded-full bg-surface-container px-2.5 py-0.5 text-mono-sm text-on-surface-variant">
                  {rows.length} puntos
                </span>
              </div>

              <div
                role="group"
                aria-label="Formato de columnas"
                className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setYOnlyMode(false)}
                  aria-pressed={!yOnlyMode}
                  disabled={loading}
                  className={`rounded-full px-2.5 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                    !yOnlyMode
                      ? 'bg-primary text-on-primary shadow-card'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  X e Y
                </button>
                <button
                  type="button"
                  onClick={() => setYOnlyMode(true)}
                  aria-pressed={yOnlyMode}
                  disabled={loading}
                  className={`rounded-full px-2.5 py-1 font-label text-label-sm transition-colors duration-150 cursor-pointer ${
                    yOnlyMode
                      ? 'bg-primary text-on-primary shadow-card'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Solo Y
                </button>
              </div>
            </div>

            {isSampleData && (
              <p className="rounded-md border border-secondary/30 bg-secondary-container/45 px-3 py-1.5 font-body text-body-sm text-on-secondary-container">
                {SAMPLE_SERIES_LABEL}
              </p>
            )}

            {/* Acciones rápidas: ejemplo y pegado */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleLoadSample}
                disabled={loading}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container disabled:opacity-55 cursor-pointer"
              >
                <TrendLineIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Datos de ejemplo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPasteOpen((prev) => !prev);
                  setPasteError(null);
                }}
                aria-expanded={pasteOpen}
                aria-controls={pasteBoxId}
                disabled={loading}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 font-label text-label-sm transition-colors duration-150 disabled:opacity-55 cursor-pointer ${
                  pasteOpen
                    ? 'border-primary bg-primary text-on-primary'
                    : 'border-outline-variant bg-surface-container-low text-on-surface hover:border-primary hover:text-primary'
                }`}
              >
                <ClipboardIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Pegar datos</span>
              </button>
            </div>
          </header>

          {/* Cuadro desplegable para pegar datos desde Excel o texto */}
          <AnimatePresence initial={false}>
            {pasteOpen && (
              <motion.div
                id={pasteBoxId}
                key="trend-paste-drawer"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <div className="flex flex-col gap-2.5 rounded-md border border-outline-variant bg-surface-container-low p-3.5">
                  <label
                    htmlFor="trend-paste-input"
                    className="font-label text-label-sm text-on-surface"
                  >
                    Pega 2 columnas (X e Y) o 1 columna (Y) desde Excel o texto
                  </label>
                  <textarea
                    id="trend-paste-input"
                    rows={4}
                    value={pasteText}
                    onChange={(event) => {
                      setPasteText(event.target.value);
                      setPasteHtml('');
                      setPasteError(null);
                    }}
                    onPaste={handlePasteTextareaPaste}
                    placeholder={'1\t42\n2\t47\n3\t45\n4\t53'}
                    className="font-mono-tabular w-full rounded-input border border-outline-variant bg-surface-container-lowest p-2.5 text-mono-sm text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                  />

                  {pastePreview?.ok && (
                    <p className="font-body text-body-sm text-success">
                      Detectados {pastePreview.rows.length} puntos (
                      {pastePreview.yOnly ? 'solo Y, X = 1, 2, 3...' : 'columnas X e Y'}).
                    </p>
                  )}

                  {pasteError && (
                    <p role="alert" className="font-body text-body-sm text-error">
                      {pasteError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPasteOpen(false);
                        setPasteError(null);
                      }}
                      className="rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPastedSeries(pasteText, pasteHtml || undefined)}
                      className="rounded-full bg-primary px-3.5 py-1 font-label text-label-sm text-on-primary shadow-card hover:bg-primary-container cursor-pointer"
                    >
                      Cargar datos
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {statusNote && (
            <p
              role="status"
              aria-live="polite"
              className="rounded-md bg-surface-container-low px-3 py-1.5 font-body text-body-sm text-on-surface-variant"
            >
              {statusNote}
            </p>
          )}

          {/* Tabla editable de puntos X e Y (también acepta Ctrl+V directo) */}
          <div onPaste={handleTablePaste} className="flex flex-col gap-2">
            <div className="max-h-72 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-low">
              <table className="w-full border-collapse text-left" aria-label="Tabla de puntos X e Y">
                <thead className="sticky top-0 z-10 border-b border-outline-variant bg-surface-container">
                  <tr className="font-label text-label-sm text-on-surface-variant">
                    <th scope="col" className="w-10 px-2.5 py-2 text-center">
                      #
                    </th>
                    <th scope="col" className="px-2 py-2">
                      {yOnlyMode ? 'X (auto)' : 'X'}
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Y
                    </th>
                    <th scope="col" className="w-10 px-2 py-2">
                      <span className="sr-only">Eliminar</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/60 bg-surface-container-lowest">
                  {rows.map((row, index) => {
                    const xInvalid = !yOnlyMode && invalidKeys.has(`${row.id}-x`);
                    const yInvalid = invalidKeys.has(`${row.id}-y`);
                    return (
                      <tr key={row.id} className="hover:bg-surface-container-low/50">
                        <td className="font-mono-tabular px-2 py-1.5 text-center text-mono-sm text-on-surface-variant">
                          {index + 1}
                        </td>
                        <td className="px-1.5 py-1.5">
                          {yOnlyMode ? (
                            <span className="font-mono-tabular block rounded-sm bg-surface-container-low px-2.5 py-1.5 text-right text-mono-sm text-on-surface-variant">
                              {index + 1}
                            </span>
                          ) : (
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.x}
                              onChange={(event) =>
                                handleCellChange(row.id, 'x', event.target.value)
                              }
                              aria-label={`Valor X de la fila ${index + 1}`}
                              aria-invalid={xInvalid}
                              disabled={loading}
                              className={`font-mono-tabular w-full rounded-sm border px-2.5 py-1.5 text-right text-mono-sm transition-colors focus:outline-none ${
                                xInvalid
                                  ? 'border-error bg-error-container/35 text-on-error-container focus:ring-2 focus:ring-error/30'
                                  : 'border-outline-variant bg-surface-container-lowest text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20'
                              }`}
                            />
                          )}
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.y}
                            onChange={(event) =>
                              handleCellChange(row.id, 'y', event.target.value)
                            }
                            aria-label={`Valor Y de la fila ${index + 1}`}
                            aria-invalid={yInvalid}
                            disabled={loading}
                            className={`font-mono-tabular w-full rounded-sm border px-2.5 py-1.5 text-right text-mono-sm transition-colors focus:outline-none ${
                              yInvalid
                                ? 'border-error bg-error-container/35 text-on-error-container focus:ring-2 focus:ring-error/30'
                                : 'border-outline-variant bg-surface-container-lowest text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20'
                            }`}
                          />
                        </td>
                        <td className="px-1.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            disabled={loading || rows.length <= MIN_TREND_POINTS}
                            title="Quitar fila"
                            aria-label={`Quitar fila ${index + 1}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-error-container hover:text-error disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                          >
                            <TrashIcon className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleAddRow}
                disabled={loading || rows.length >= MAX_TREND_POINTS}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-primary transition-colors hover:border-primary hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>Agregar punto</span>
              </button>
              <span className="font-body text-body-sm text-on-surface-variant">
                Entre {MIN_TREND_POINTS} y {MAX_TREND_POINTS} puntos · Ctrl+V desde Excel
              </span>
            </div>
          </div>

          {/* Selector de modelo y periodos de proyección */}
          <div className="flex flex-col gap-3.5 border-t border-outline-variant pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-label text-label-md text-on-surface">Modelo</span>
              <div
                role="group"
                aria-label="Tipo de modelo"
                className="inline-flex flex-wrap items-center rounded-full border border-outline-variant bg-surface-container p-1"
              >
                {DEGREE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setDegree(option.value)}
                    aria-pressed={degree === option.value}
                    disabled={loading}
                    className={`rounded-full px-3.5 py-1 font-label text-label-sm transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                      degree === option.value
                        ? 'bg-primary text-on-primary shadow-card'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="trend-projection-periods"
                className="font-label text-label-md text-on-surface"
              >
                Proyectar periodos
              </label>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setProjectionPeriods((n) => Math.max(0, n - 1))}
                  disabled={loading || projectionPeriods <= 0}
                  aria-label="Reducir periodos proyectados"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <MinusIcon className="h-3.5 w-3.5" />
                </button>
                <input
                  id="trend-projection-periods"
                  type="number"
                  min={0}
                  max={MAX_PROJECTION_PERIODS}
                  value={projectionPeriods}
                  onChange={(event) => {
                    const parsed = Number(event.target.value);
                    if (!Number.isFinite(parsed)) {
                      setProjectionPeriods(0);
                    } else {
                      setProjectionPeriods(
                        Math.max(0, Math.min(MAX_PROJECTION_PERIODS, Math.round(parsed))),
                      );
                    }
                  }}
                  disabled={loading}
                  aria-label="Cantidad de periodos a proyectar"
                  className="font-mono-tabular w-14 rounded-input border border-outline-variant bg-surface-container-lowest py-1 text-center text-mono-md text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setProjectionPeriods((n) => Math.min(MAX_PROJECTION_PERIODS, n + 1))
                  }
                  disabled={loading || projectionPeriods >= MAX_PROJECTION_PERIODS}
                  aria-label="Aumentar periodos proyectados"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Botón principal */}
          <footer className="flex flex-col gap-2 border-t border-outline-variant pt-4">
            <motion.button
              type="button"
              onClick={handleComputeTrend}
              disabled={loading}
              whileTap={reducedMotion || loading ? undefined : { scale: 0.99 }}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
            >
              {loading ? (
                <>
                  <SpinnerIcon className="h-4 w-4" />
                  <span>Calculando tendencia...</span>
                </>
              ) : (
                <>
                  <TrendLineIcon className="h-4 w-4" />
                  <span>Calcular tendencia</span>
                </>
              )}
            </motion.button>

            <ColdStartBanner visible={isSlow} message="Preparando el cálculo, un momento..." />
          </footer>
        </article>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />
      </section>

      {/* Columna derecha: resultados del ajuste */}
      <section className="flex flex-col gap-4 lg:col-span-7" aria-label="Resultado del ajuste">
        <AnimatePresence mode="wait">
          {loading && result === null && (
            <motion.div
              key="trend-skeleton"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.16 }}
              aria-busy="true"
              aria-label="Calculando tendencia"
              className="flex flex-col gap-4"
            >
              <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card">
                <div
                  className={`mb-3 h-6 w-56 rounded bg-surface-container ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
                <div
                  className={`h-56 rounded-md bg-surface-container-low ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
              </div>
            </motion.div>
          )}

          {result && (
            <motion.div
              key={result.id}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
              aria-live="polite"
              className={`flex flex-col gap-4 ${
                loading ? 'opacity-70 transition-opacity duration-150' : ''
              }`}
            >
              {/* Ecuación y métricas principales */}
              <article className="flex flex-col gap-4 rounded-lg border border-outline-variant bg-surface-container-lowest p-5 shadow-card sm:p-6">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-headline text-headline-md text-on-surface">
                    Tendencia estimada
                  </h3>
                  <span className="inline-flex items-center rounded-full bg-secondary-container px-3 py-1 font-label text-label-sm text-on-secondary-container">
                    {degreeLabel(result.degree)}
                  </span>
                </header>

                <div className="rounded-md border border-primary/20 bg-surface-container-low px-4 py-3">
                  <p className="font-label text-label-sm text-on-surface-variant">Ecuación</p>
                  <p className="font-mono-tabular mt-1 break-words text-headline-md font-semibold text-primary">
                    {equationText}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-label text-label-sm text-on-surface-variant">
                        Bondad de ajuste (R²)
                      </p>
                      <span
                        title={formatFullPrecision(result.r2)}
                        className="font-mono-tabular text-title-md font-semibold text-on-surface"
                      >
                        {formatSignificantSpanish(result.r2, 4)}
                      </span>
                    </div>
                    <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                      El modelo explica el{' '}
                      <strong className="font-semibold text-on-surface">
                        {formatRSquaredPercent(result.r2)}
                      </strong>{' '}
                      de la variación.
                    </p>
                  </div>

                  <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-label text-label-sm text-on-surface-variant">
                        Error típico de los residuos
                      </p>
                      <span
                        title={formatFullPrecision(result.residualStdError)}
                        className="font-mono-tabular text-title-md font-semibold text-on-surface"
                      >
                        {formatSignificantSpanish(result.residualStdError, 4)}
                      </span>
                    </div>
                    <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                      Desviación promedio entre los datos reales y la curva.
                    </p>
                  </div>
                </div>

                {/* Gráfico SVG */}
                <div className="rounded-md border border-outline-variant bg-surface-container-lowest p-3 sm:p-4">
                  <TrendChart
                    points={result.points}
                    beta={result.beta}
                    projected={result.projected}
                    residualStdError={result.residualStdError}
                    animationKey={result.id}
                  />
                </div>

                {/* Mini tabla de proyección */}
                {result.projected.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h4 className="font-label text-label-md text-on-surface-variant">
                      {result.projected.length === 1
                        ? 'Proyección del próximo periodo'
                        : `Proyección de los próximos ${result.projected.length} periodos`}
                    </h4>
                    <div className="overflow-x-auto rounded-md border border-outline-variant">
                      <table
                        className="w-full border-collapse text-left"
                        aria-label="Tabla de periodos proyectados"
                      >
                        <thead className="border-b border-outline-variant bg-surface-container-low">
                          <tr className="font-label text-label-sm text-on-surface-variant">
                            <th scope="col" className="px-3.5 py-2">
                              Periodo (X)
                            </th>
                            <th scope="col" className="px-3.5 py-2 text-right">
                              Valor proyectado (Y)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant font-mono-tabular text-mono-sm text-on-surface">
                          {result.projected.map((item, idx) => (
                            <tr
                              key={`proj-row-${idx}`}
                              className="hover:bg-surface-container-low/60"
                            >
                              <td className="px-3.5 py-2 text-on-surface-variant">
                                {formatSignificantSpanish(item.x, 4)}
                              </td>
                              <td
                                className="px-3.5 py-2 text-right font-semibold text-secondary"
                                title={formatFullPrecision(item.y)}
                              >
                                {formatSignificantSpanish(item.y, 4)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </article>

              {/* Diagnóstico de la matriz de diseño A */}
              <MatrixDiagnostics
                diagnosis={result.diagnosis}
                advice={result.diagnosis.level !== 'ok' ? DIAGNOSTIC_ADVICE : undefined}
              />

              {/* Desplegable explicativo "Cómo se calculó" */}
              <article className="rounded-lg border border-outline-variant bg-surface-container-lowest shadow-card">
                <button
                  type="button"
                  onClick={() => setHowItWorksOpen((prev) => !prev)}
                  aria-expanded={howItWorksOpen}
                  aria-controls={howItWorksId}
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left font-title text-title-md text-on-surface transition-colors hover:bg-surface-container-low/60 cursor-pointer"
                >
                  <span>Cómo se calculó</span>
                  <ChevronDownIcon
                    className={`h-4 w-4 shrink-0 text-primary transition-transform duration-150 ${
                      howItWorksOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {howItWorksOpen && (
                    <motion.div
                      id={howItWorksId}
                      key="how-it-works-content"
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={
                        reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }
                      }
                      className="overflow-hidden border-t border-outline-variant"
                    >
                      <ol className="flex flex-col gap-4 p-5">
                        <li className="flex flex-col gap-2">
                          <p className="font-body text-body-md text-on-surface">
                            <strong className="font-semibold text-primary">1.</strong> Armamos la
                            matriz <strong>A</strong> ({result.designMatrix.length}×
                            {result.degree + 1}) con tus datos usando las potencias de X en cada
                            fila.
                          </p>
                          <div className="max-h-72 overflow-y-auto rounded-md">
                            <MatrixTable
                              title="Matriz A"
                              subtitle="Diseño polinomial"
                              values={result.designMatrix}
                              decimals={4}
                              animationKey={`${result.id}-design-a`}
                            />
                          </div>
                        </li>

                        <li className="flex flex-col gap-1">
                          <p className="font-body text-body-md text-on-surface">
                            <strong className="font-semibold text-primary">2.</strong> Factorizamos{' '}
                            <strong>A = Q·R</strong> con rotaciones de Givens en el servidor (error
                            de reconstrucción:{' '}
                            <span className="font-mono-tabular">
                              {formatScientific(result.qr.checks.reconstructionError)}
                            </span>
                            ).
                          </p>
                        </li>

                        <li className="flex flex-col gap-2">
                          <p className="font-body text-body-md text-on-surface">
                            <strong className="font-semibold text-primary">3.</strong> Resolvemos el
                            sistema triangular <strong>R·β = Qᵀy</strong> para obtener los
                            coeficientes <strong>β</strong>:
                          </p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {result.beta.map((coef, idx) => (
                              <div
                                key={`beta-${idx}`}
                                title={formatFullPrecision(coef)}
                                className="flex items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-2"
                              >
                                <span className="font-label text-label-sm text-on-surface-variant">
                                  {BETA_LABELS[idx] ?? `β${idx}`}
                                </span>
                                <span className="font-mono-tabular text-mono-sm font-semibold text-on-surface">
                                  {formatSignificantSpanish(coef, 6)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </li>
                      </ol>
                    </motion.div>
                  )}
                </AnimatePresence>
              </article>
            </motion.div>
          )}

          {!loading && result === null && (
            <motion.article
              key="empty-trend"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.18 }}
              className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest/85 px-6 py-14 text-center"
            >
              <div
                className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container"
                aria-hidden="true"
              >
                <TrendLineIcon className="h-6 w-6" />
              </div>
              <div className="flex max-w-sm flex-col gap-1">
                <h3 className="font-headline text-headline-md text-on-surface">
                  Listo para estimar la tendencia
                </h3>
                <p className="font-body text-body-md text-on-surface-variant">
                  Edita o pega tu serie de datos, elige el modelo y presiona Calcular tendencia para
                  ver la curva ajustada y su proyección.
                </p>
              </div>
            </motion.article>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
