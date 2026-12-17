import { useState, type SyntheticEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { loginWithCredentials } from '../api/client';
import { API_CONFIG } from '../api/config';
import { ApiError, type TokenResponse } from '../api/types';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import { LockIcon, MatrixGridIcon } from './Icons';

interface LoginViewProps {
  notice: string | null;
  onDismissNotice: () => void;
  onAuthenticated: (tokenResponse: TokenResponse, username: string) => void;
}

/**
 * Pantalla de acceso por JWT (RS256) contra matrix-api.
 * Muestra el usuario de demo "demo" sin incluir ninguna contraseña en el código.
 */
export function LoginView({ notice, onDismissNotice, onAuthenticated }: LoginViewProps) {
  const reducedMotion = useReducedMotion();
  const [username, setUsername] = useState('demo');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanUser = username.trim();
    if (cleanUser.length === 0 || password.length === 0) {
      setError('Ingresa el usuario y la contraseña para solicitar el token.');
      return;
    }

    setSubmitting(true);
    setError(null);
    onDismissNotice();

    try {
      const response = await loginWithCredentials(
        { username: cleanUser, password },
        { onSlowRequestChange: setIsSlow },
      );
      onAuthenticated(response, cleanUser);
    } catch (caught: unknown) {
      if (caught instanceof ApiError) {
        if (caught.isUnauthorized) {
          setError(
            new ApiError({
              status: 401,
              requestId: caught.requestId,
              problem: {
                ...caught.problem,
                title: caught.problem.title || 'Credenciales inválidas',
                detail:
                  caught.problem.detail ||
                  'El usuario o la contraseña no coinciden con las credenciales configuradas.',
              },
            }),
          );
        } else {
          setError(caught);
        }
      } else {
        setError('Ocurrió un error inesperado al iniciar sesión.');
      }
    } finally {
      setSubmitting(false);
      setIsSlow(false);
    }
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center px-4 py-12"
    >
      <motion.div
        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.28, ease: 'easeOut' }}
        className="w-full max-w-md"
      >
        <div className="mb-6 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 shadow-lg shadow-cyan-950/40">
            <MatrixGridIcon className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50">
            QR por rotaciones de Givens
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Factorización matricial en Go y estadísticas en Node protegidas con JWT RS256.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0d1421]/95 p-6 shadow-2xl shadow-black/50 backdrop-blur-sm">
          <div className="mb-5 flex items-center justify-between gap-2 border-b border-slate-800/80 pb-4">
            <div className="flex items-center gap-2 text-slate-200">
              <LockIcon className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold">Iniciar sesión</h2>
            </div>
            <span className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 text-xs text-slate-300">
              Usuario demo: <strong className="font-mono-tabular text-cyan-300">demo</strong>
            </span>
          </div>

          <div className="space-y-4">
            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-cyan-500/35 bg-cyan-950/35 px-3.5 py-2.5 text-xs leading-relaxed text-cyan-100"
              >
                {notice}
              </div>
            )}

            <ColdStartBanner visible={isSlow} />
            <ErrorBanner error={error} onDismiss={() => setError(null)} />
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-username"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
              >
                Usuario
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700/90 bg-[#080d16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors hover:border-slate-600 focus:border-cyan-400 disabled:opacity-60"
                placeholder="demo"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-300"
              >
                Contraseña
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700/90 bg-[#080d16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors hover:border-slate-600 focus:border-cyan-400 disabled:opacity-60"
                placeholder="Ingresa la contraseña de acceso"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                Solicita un token de 15 minutos válido para ambas APIs (matrix-api y
                statistics-api).
              </p>
            </div>

            <motion.button
              type="submit"
              disabled={submitting}
              whileTap={reducedMotion ? undefined : { scale: 0.985 }}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-md shadow-cyan-500/20 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Autenticando...' : 'Obtener token y entrar'}
            </motion.button>
          </form>
        </div>

        <footer className="mt-5 rounded-xl border border-slate-800/70 bg-slate-950/50 px-4 py-3 text-xs text-slate-400">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">matrix-api (Go)</span>
              <code className="font-mono-tabular truncate text-slate-300">
                {API_CONFIG.matrixApiUrl}
              </code>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">statistics-api (Node)</span>
              <code className="font-mono-tabular truncate text-slate-300">
                {API_CONFIG.statisticsApiUrl}
              </code>
            </div>
          </div>
        </footer>
      </motion.div>
    </main>
  );
}
