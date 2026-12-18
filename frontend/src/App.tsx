import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import type { NamedMatrix, StatisticsResponse } from './api/types';
import {
  DirectStatisticsPanel,
  type DirectMatrixItem,
} from './components/DirectStatisticsPanel';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  LogoutIcon,
  MatrixGridIcon,
  RefreshIcon,
  SpinnerIcon,
  UserIcon,
} from './components/Icons';
import { LoginView } from './components/LoginView';
import { MatrixWorkspace, type WorkspaceResult } from './components/MatrixWorkspace';
import { SessionExpiryDialog } from './components/SessionExpiryDialog';
import { StepBar, type WorkflowStepId, type WorkflowStepItem } from './components/StepBar';
import {
  TrendFitPanel,
  type TrendDataSource,
  type TrendFitResult,
} from './components/TrendFitPanel';
import { useAuth } from './hooks/useAuth';
import { createSampleTrendRows, type TrendRow } from './utils/leastSquares';
import { formatCountdown, matrixToGrid, PRESET_MATRICES } from './utils/matrix';

const INITIAL_MAIN_GRID = matrixToGrid(PRESET_MATRICES[1].values);

function createInitialDirectItems(): DirectMatrixItem[] {
  return [
    {
      id: 'initial-diag',
      name: 'D',
      grid: matrixToGrid([
        [3, 0],
        [0, 4],
      ]),
    },
    {
      id: 'initial-rect',
      name: 'B',
      grid: matrixToGrid([
        [1, 2, 3],
        [4, 5, 6],
      ]),
    },
  ];
}

/**
 * Aplicación principal de Factorización QR (Analítica matricial): controla la sesión,
 * la cabecera compacta y el flujo guiado de 3 pasos (Factorizar -> Estadísticas -> Tendencia).
 */
export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppShell />
    </MotionConfig>
  );
}

function AppShell() {
  const reducedMotion = useReducedMotion();
  const auth = useAuth();

  const [activeStep, setActiveStep] = useState<WorkflowStepId>('qr');
  const [mainGrid, setMainGrid] = useState<string[][]>(() => INITIAL_MAIN_GRID);
  const [workspaceResult, setWorkspaceResult] = useState<WorkspaceResult | null>(null);

  // Estado del Paso 2 (conectado al Paso 1 o matrices personalizadas).
  const [useCustomStats, setUseCustomStats] = useState(false);
  const [visitedStatsForResultId, setVisitedStatsForResultId] = useState<string | null>(null);
  const [step1StatsCache, setStep1StatsCache] = useState<Record<string, StatisticsResponse>>({});
  const [directItems, setDirectItems] = useState<DirectMatrixItem[]>(() =>
    createInitialDirectItems(),
  );
  const [directResult, setDirectResult] = useState<StatisticsResponse | null>(null);
  const [directResultMatrices, setDirectResultMatrices] = useState<NamedMatrix[]>([]);

  // Estado del Paso 3 (conectado a la matriz A del Paso 1 o datos propios).
  const [trendSource, setTrendSource] = useState<TrendDataSource>('custom');
  const [trendSelectedRow, setTrendSelectedRow] = useState(0);
  const [trendSelectedCol, setTrendSelectedCol] = useState(0);
  const [trendRows, setTrendRows] = useState<TrendRow[]>(() => createSampleTrendRows());
  const [trendIsSample, setTrendIsSample] = useState(true);
  const [trendResult, setTrendResult] = useState<TrendFitResult | null>(null);

  const [extendingSession, setExtendingSession] = useState(false);
  const [extendError, setExtendError] = useState<string | null>(null);

  // Cada renovación hace que el reloj vuelva a 15:00. Se resalta con un pulso
  // y un aviso breve para que el reinicio no pase desapercibido.
  const [renewTick, setRenewTick] = useState(0);
  const [showRenewToast, setShowRenewToast] = useState(false);
  const lastExpiresAtRef = useRef<number | null>(null);
  const expiresAt = auth.session?.expiresAt ?? null;
  useEffect(() => {
    const previous = lastExpiresAtRef.current;
    lastExpiresAtRef.current = expiresAt;
    // Solo cuenta como renovación si el vencimiento avanza (no el login inicial).
    if (previous === null || expiresAt === null || expiresAt - previous < 5_000) return;
    setRenewTick((tick) => tick + 1);
    setShowRenewToast(true);
    const timer = window.setTimeout(() => setShowRenewToast(false), 2600);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  // Marca el Paso 2 como revisado cuando el usuario entra con resultados del Paso 1 listos.
  useEffect(() => {
    if (activeStep === 'statistics' && workspaceResult && !useCustomStats) {
      setVisitedStatsForResultId(workspaceResult.id);
    }
  }, [activeStep, workspaceResult, useCustomStats]);

  const handleWorkspaceResultChange = useCallback((next: WorkspaceResult | null) => {
    setWorkspaceResult(next);
    if (next !== null) {
      setUseCustomStats(false);
      setTrendSource('col');
      setTrendSelectedCol(0);
      setTrendSelectedRow(0);
    }
  }, []);

  const handleCacheStep1Stats = useCallback((resultId: string, stats: StatisticsResponse) => {
    setStep1StatsCache((prev) => ({ ...prev, [resultId]: stats }));
  }, []);

  const handleUserAction = useCallback(() => {
    setExtendError(null);
    void auth.renewSession().catch(() => undefined);
  }, [auth.renewSession]);

  const handleHeaderExtend = useCallback(async () => {
    setExtendingSession(true);
    setExtendError(null);
    try {
      await auth.renewSession({ force: true });
    } catch {
      setExtendError('No pudimos extender tu sesión. Revisa tu conexión e intenta nuevamente.');
    } finally {
      setExtendingSession(false);
    }
  }, [auth.renewSession]);

  const handleDialogExtend = useCallback(async () => {
    setExtendError(null);
    await auth.renewSession({ force: true });
  }, [auth.renewSession]);

  const step2Completed =
    directResult !== null ||
    (workspaceResult !== null && visitedStatsForResultId === workspaceResult.id);

  const workflowSteps = useMemo<readonly WorkflowStepItem[]>(
    () => [
      { id: 'qr', number: 1, label: 'Factorizar', completed: workspaceResult !== null },
      { id: 'statistics', number: 2, label: 'Estadísticas', completed: step2Completed },
      { id: 'trend', number: 3, label: 'Tendencia', completed: trendResult !== null },
    ],
    [workspaceResult, step2Completed, trendResult],
  );

  if (!auth.isAuthenticated || !auth.session) {
    return (
      <>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:font-label focus:text-label-lg focus:text-on-primary focus:shadow-elevated"
        >
          Saltar al contenido principal
        </a>
        <LoginView
          notice={auth.notice}
          onDismissNotice={auth.clearNotice}
          onAuthenticated={auth.saveSession}
        />
      </>
    );
  }

  const expiringSoon = auth.remainingSeconds <= 120;
  const countdownText = formatCountdown(auth.remainingSeconds);

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-on-surface lg:h-dvh lg:overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:font-label focus:text-label-lg focus:text-on-primary focus:shadow-elevated"
      >
        Saltar al contenido principal
      </a>

      {/* Cabecera compacta (~56 px) */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-outline-variant bg-surface-container-lowest/95 shadow-card backdrop-blur-sm">
        <div className="mx-auto flex min-h-14 max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B1221] shadow-card ring-1 ring-primary/15"
              aria-hidden="true"
            >
              <MatrixGridIcon className="h-6 w-6" />
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="font-headline text-title-md leading-tight text-primary sm:text-headline-md">
                Factorización QR
              </h1>
              <span className="hidden font-body text-body-sm text-on-surface-variant sm:inline">
                Analítica matricial
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-1"
              aria-label="Sesión activa"
            >
              <UserIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="max-w-[7rem] truncate font-body text-body-sm font-medium text-on-surface">
                {auth.session.username}
              </span>
              <motion.span
                key={renewTick}
                initial={
                  renewTick > 0 && !reducedMotion
                    ? { scale: 1.2, backgroundColor: '#B3FFF3' }
                    : false
                }
                // Hex de los tokens: motion no interpola variables CSS.
                animate={{ scale: 1, backgroundColor: expiringSoon ? '#FFDCC3' : '#E7ECF7' }}
                transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}
                role="status"
                aria-label={`Tiempo restante de sesión: ${countdownText}`}
                title={
                  expiringSoon
                    ? 'Tu sesión está por expirar. Usa Extender para continuar conectado.'
                    : 'Tiempo restante de sesión activa.'
                }
                className={`font-mono-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-mono-sm transition-colors duration-150 ${
                  expiringSoon
                    ? 'bg-warning-container font-semibold text-on-warning-container'
                    : 'bg-surface-container text-on-surface-variant'
                }`}
              >
                <ClockIcon className="h-3 w-3 shrink-0" />
                {countdownText}
              </motion.span>
              <button
                type="button"
                onClick={() => void handleHeaderExtend()}
                disabled={extendingSession}
                aria-label="Extender sesión"
                title="Extender sesión"
                className="inline-flex h-6 items-center justify-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
              >
                {extendingSession ? (
                  <SpinnerIcon className="h-3 w-3 shrink-0" />
                ) : (
                  <RefreshIcon className="h-3 w-3 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {extendingSession ? 'Extendiendo...' : 'Extender'}
                </span>
              </button>
            </div>

            <AnimatePresence>
              {showRenewToast && (
                <motion.div
                  key="renew-toast"
                  role="status"
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                  className="absolute right-4 top-full mt-2 inline-flex items-center gap-2 rounded-full bg-success-container px-3 py-1 font-label text-label-sm text-on-success-container shadow-elevated sm:right-5"
                >
                  <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                  Sesión extendida: 15:00
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={() => auth.logout('Cerraste sesión correctamente.')}
              className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low cursor-pointer"
            >
              <LogoutIcon className="h-3.5 w-3.5" />
              <span>Salir</span>
            </button>
          </div>
        </div>

        <AnimatePresence>
          {extendError && (
            <motion.div
              key="extend-session-error"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={reducedMotion ? { duration: 0.1 } : { duration: 0.16, ease: 'easeOut' }}
              className="border-t border-error/25 bg-error-container/80"
            >
              <div
                role="alert"
                className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-1.5 font-body text-body-sm text-on-error-container sm:px-5"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangleIcon className="h-4 w-4 shrink-0 text-error" />
                  <span>{extendError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setExtendError(null)}
                  aria-label="Cerrar aviso de renovación"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-error-container transition-colors hover:bg-error/15 cursor-pointer"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Área principal: barra de pasos (~48 px) + espacio de trabajo en alto disponible */}
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-3 px-4 py-3 sm:px-5 lg:min-h-0 lg:overflow-hidden"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <StepBar
            steps={workflowSteps}
            activeStep={activeStep}
            onSelectStep={setActiveStep}
          />
        </div>

        <div className="flex flex-1 flex-col lg:min-h-0 lg:overflow-hidden">
          <AnimatePresence mode="wait">
            {activeStep === 'qr' ? (
              <motion.div
                key="step-qr"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.15, ease: 'easeOut' }}
                className="flex flex-1 flex-col lg:min-h-0"
              >
                <MatrixWorkspace
                  token={auth.session.accessToken}
                  grid={mainGrid}
                  onGridChange={setMainGrid}
                  result={workspaceResult}
                  onResultChange={handleWorkspaceResultChange}
                  onNextStep={() => setActiveStep('statistics')}
                  onUserAction={handleUserAction}
                  onUnauthorized={auth.handleUnauthorized}
                />
              </motion.div>
            ) : activeStep === 'statistics' ? (
              <motion.div
                key="step-statistics"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.15, ease: 'easeOut' }}
                className="flex flex-1 flex-col lg:min-h-0"
              >
                <DirectStatisticsPanel
                  token={auth.session.accessToken}
                  items={directItems}
                  onItemsChange={setDirectItems}
                  result={directResult}
                  onResultChange={setDirectResult}
                  resultMatrices={directResultMatrices}
                  onResultMatricesChange={setDirectResultMatrices}
                  workspaceResult={workspaceResult}
                  useCustomMode={useCustomStats}
                  onUseCustomModeChange={setUseCustomStats}
                  cachedStep1Stats={
                    workspaceResult ? (step1StatsCache[workspaceResult.id] ?? null) : null
                  }
                  onCacheStep1Stats={handleCacheStep1Stats}
                  onGoToStep1={() => setActiveStep('qr')}
                  onNextStep={() => setActiveStep('trend')}
                  onUserAction={handleUserAction}
                  onUnauthorized={auth.handleUnauthorized}
                />
              </motion.div>
            ) : (
              <motion.div
                key="step-trend"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.15, ease: 'easeOut' }}
                className="flex flex-1 flex-col lg:min-h-0"
              >
                <TrendFitPanel
                  token={auth.session.accessToken}
                  step1Matrix={workspaceResult?.inputMatrix ?? null}
                  source={trendSource}
                  onSourceChange={setTrendSource}
                  selectedRow={trendSelectedRow}
                  onSelectedRowChange={setTrendSelectedRow}
                  selectedCol={trendSelectedCol}
                  onSelectedColChange={setTrendSelectedCol}
                  rows={trendRows}
                  onRowsChange={setTrendRows}
                  isSampleData={trendIsSample}
                  onIsSampleDataChange={setTrendIsSample}
                  result={trendResult}
                  onResultChange={setTrendResult}
                  onUserAction={handleUserAction}
                  onUnauthorized={auth.handleUnauthorized}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <SessionExpiryDialog
        open={expiringSoon}
        remainingSeconds={auth.remainingSeconds}
        onExtend={handleDialogExtend}
        onLogout={() => auth.logout('Cerraste sesión correctamente.')}
      />

      <footer className="mt-4 border-t border-outline-variant/60 px-4 py-3 text-center lg:hidden">
        <span className="font-body text-body-sm text-on-surface-variant">
          Factorización QR · Analítica matricial
        </span>
      </footer>
    </div>
  );
}
