import { useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { API_CONFIG } from './api/config';
import type { QrResponse, StatisticsResponse } from './api/types';
import {
  DirectStatisticsPanel,
  type DirectMatrixItem,
} from './components/DirectStatisticsPanel';
import { ChartBarIcon, LogoutIcon, MatrixGridIcon } from './components/Icons';
import { LoginView } from './components/LoginView';
import { MatrixWorkspace, type WorkspaceResult } from './components/MatrixWorkspace';
import { useAuth } from './hooks/useAuth';
import { formatCountdown, matrixToGrid, PRESET_MATRICES } from './utils/matrix';

type ActiveTab = 'qr' | 'statistics';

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
 * Aplicación principal: controla la sesión JWT, la barra superior y el cambio
 * animado entre el flujo QR/Rotación (Go -> Node) y estadísticas directas (Node).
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

  const [activeTab, setActiveTab] = useState<ActiveTab>('qr');
  const [mainGrid, setMainGrid] = useState<string[][]>(() => INITIAL_MAIN_GRID);
  const [workspaceResult, setWorkspaceResult] = useState<WorkspaceResult | null>(null);
  const [latestQr, setLatestQr] = useState<QrResponse | null>(null);
  const [directItems, setDirectItems] = useState<DirectMatrixItem[]>(() =>
    createInitialDirectItems(),
  );
  const [directResult, setDirectResult] = useState<StatisticsResponse | null>(null);

  if (!auth.isAuthenticated || !auth.session) {
    return (
      <>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-cyan-400 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-950"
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

  return (
    <div className="min-h-screen pb-14">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-cyan-400 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-950"
      >
        Saltar al contenido principal
      </a>

      {/* Cabecera fija con estado de sesión */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070b12]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
              <MatrixGridIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-50 sm:text-base">
                QR por rotaciones de Givens
              </h1>
              <p className="text-xs text-slate-400">
                matrix-api (Go + Fiber) y statistics-api (Node + Express)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#0d1421] px-3 py-1.5 text-xs">
              <span className="text-slate-400">Sesión:</span>
              <span className="font-mono-tabular font-semibold text-slate-100">
                {auth.session.username}
              </span>
              <span
                aria-label={`Tiempo restante de sesión: ${formatCountdown(auth.remainingSeconds)}`}
                className={`font-mono-tabular rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                  expiringSoon
                    ? 'border border-amber-500/40 bg-amber-500/15 text-amber-200'
                    : 'border border-cyan-500/30 bg-cyan-500/10 text-cyan-200'
                }`}
              >
                {formatCountdown(auth.remainingSeconds)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => auth.logout('Cerraste sesión correctamente.')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0d1421] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:bg-slate-900 hover:text-slate-100"
            >
              <LogoutIcon className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {/* Pestañas principales */}
        <nav aria-label="Secciones de la aplicación" className="mb-6">
          <div
            role="tablist"
            className="inline-flex w-full flex-col gap-1 rounded-2xl border border-slate-800/90 bg-[#0b111d]/90 p-1.5 sm:w-auto sm:flex-row"
          >
            {(
              [
                {
                  id: 'qr',
                  label: 'Factorización QR y rotación',
                  caption: 'Go -> Node',
                  Icon: MatrixGridIcon,
                },
                {
                  id: 'statistics',
                  label: 'Estadísticas de cualquier matriz',
                  caption: 'Node directo',
                  Icon: ChartBarIcon,
                },
              ] as const
            ).map(({ id, label, caption, Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  id={`tab-${id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`panel-${id}`}
                  onClick={() => setActiveTab(id)}
                  className={`relative inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                    selected ? 'text-slate-950' : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId={reducedMotion ? undefined : 'main-tab-pill'}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 360, damping: 32 }
                      }
                      className="absolute inset-0 rounded-xl bg-cyan-400 shadow-md shadow-cyan-500/20"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-2">
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                    <span
                      className={`font-mono-tabular rounded px-1.5 py-0.5 text-[11px] ${
                        selected ? 'bg-slate-950/15 text-slate-900' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {caption}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Contenido de la pestaña activa */}
        <AnimatePresence mode="wait">
          {activeTab === 'qr' ? (
            <motion.div
              key="panel-qr"
              id="panel-qr"
              role="tabpanel"
              aria-labelledby="tab-qr"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
            >
              <MatrixWorkspace
                token={auth.session.accessToken}
                grid={mainGrid}
                onGridChange={setMainGrid}
                result={workspaceResult}
                onResultChange={setWorkspaceResult}
                onQrComputed={setLatestQr}
                onUnauthorized={auth.handleUnauthorized}
              />
            </motion.div>
          ) : (
            <motion.div
              key="panel-statistics"
              id="panel-statistics"
              role="tabpanel"
              aria-labelledby="tab-statistics"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' }}
            >
              <DirectStatisticsPanel
                token={auth.session.accessToken}
                items={directItems}
                onItemsChange={setDirectItems}
                result={directResult}
                onResultChange={setDirectResult}
                latestQr={latestQr}
                onUnauthorized={auth.handleUnauthorized}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Pie técnico discreto con endpoints configurados */}
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-4 text-xs text-slate-500">
          <span>Reto técnico Interseguro: QR por Givens y estadísticas en una pasada.</span>
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Go: <code className="font-mono-tabular text-slate-400">{API_CONFIG.matrixApiUrl}</code>
            </span>
            <span>
              Node:{' '}
              <code className="font-mono-tabular text-slate-400">
                {API_CONFIG.statisticsApiUrl}
              </code>
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
}
