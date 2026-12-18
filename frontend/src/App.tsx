import { useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import type { QrResponse, StatisticsResponse } from './api/types';
import {
  DirectStatisticsPanel,
  type DirectMatrixItem,
} from './components/DirectStatisticsPanel';
import {
  ChartBarIcon,
  ClockIcon,
  LogoutIcon,
  MatrixGridIcon,
  UserIcon,
} from './components/Icons';
import { LoginView } from './components/LoginView';
import { MatrixWorkspace, type WorkspaceResult } from './components/MatrixWorkspace';
import { useAuth } from './hooks/useAuth';
import { formatCountdown, matrixToGrid, PRESET_MATRICES } from './utils/matrix';

type ActiveTab = 'qr' | 'statistics';

const INITIAL_MAIN_GRID = matrixToGrid(PRESET_MATRICES[1].values);

const MODULE_TABS = [
  {
    id: 'qr',
    label: 'Factorización QR y rotación',
    Icon: MatrixGridIcon,
  },
  {
    id: 'statistics',
    label: 'Estadísticas de matriz',
    Icon: ChartBarIcon,
  },
] as const;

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
 * Aplicación principal de Interseguro Analítica matricial: controla la sesión,
 * la cabecera corporativa y la navegación entre factorización QR y estadísticas.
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
  const tabRefs = useRef<Record<ActiveTab, HTMLButtonElement | null>>({
    qr: null,
    statistics: null,
  });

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

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % MODULE_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + MODULE_TABS.length) % MODULE_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = MODULE_TABS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextId = MODULE_TABS[nextIndex].id;
      setActiveTab(nextId);
      tabRefs.current[nextId]?.focus();
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface text-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:font-label focus:text-label-lg focus:text-on-primary focus:shadow-elevated"
      >
        Saltar al contenido principal
      </a>

      {/* Cabecera institucional fija */}
      <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface-container-lowest/95 shadow-card backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-on-primary shadow-card"
              aria-hidden="true"
            >
              <MatrixGridIcon className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <h1 className="font-headline text-headline-md leading-tight text-primary">
                Interseguro
              </h1>
              <p className="font-body text-body-sm text-on-surface-variant">Analítica matricial</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1.5"
              aria-label="Sesión activa"
            >
              <UserIcon className="h-4 w-4 shrink-0 text-primary" />
              <span className="max-w-[8rem] truncate font-body text-body-sm font-medium text-on-surface">
                {auth.session.username}
              </span>
              {/* Mientras se usa la app la sesión se renueva sola: el reloj solo
                  aparece como aviso cuando está por cerrarse por inactividad. */}
              {expiringSoon && (
                <span
                  role="status"
                  aria-label={`La sesión se cerrará por inactividad en ${formatCountdown(auth.remainingSeconds)}`}
                  title="Se cerrará por inactividad. Interactúa con la página para mantenerla."
                  className="font-mono-tabular inline-flex items-center gap-1 rounded-full bg-warning-container px-2 py-0.5 text-mono-sm text-on-warning-container"
                >
                  <ClockIcon className="h-3 w-3 shrink-0" />
                  {formatCountdown(auth.remainingSeconds)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => auth.logout('Cerraste sesión correctamente.')}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 font-label text-label-lg text-primary transition-colors duration-150 hover:border-primary hover:bg-surface-container-low cursor-pointer"
            >
              <LogoutIcon className="h-4 w-4" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6"
      >
        {/* Pestañas principales */}
        <nav aria-label="Módulos principales">
          <div
            role="tablist"
            aria-label="Módulos de cálculo"
            className="inline-flex w-full flex-col gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest p-1 shadow-card sm:w-auto sm:flex-row"
          >
            {MODULE_TABS.map(({ id, label, Icon }, index) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  id={`tab-${id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`relative inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 font-label text-label-lg transition-colors duration-150 cursor-pointer ${
                    selected
                      ? 'text-on-primary'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId={reducedMotion ? undefined : 'main-tab-pill'}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 380, damping: 34 }
                      }
                      className="absolute inset-0 rounded-md bg-primary shadow-card"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Contenido del módulo activo */}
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
              transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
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
              transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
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
      </main>

      <footer className="mt-8 border-t border-outline-variant/60 px-4 py-4 text-center sm:px-6">
        <span className="font-body text-body-sm text-on-surface-variant">
          Interseguro · Analítica matricial
        </span>
      </footer>
    </div>
  );
}
