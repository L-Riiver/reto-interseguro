import { useState, type SyntheticEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { loginWithCredentials } from '../api/client';
import { ApiError, type TokenResponse } from '../api/types';
import { ColdStartBanner } from './ColdStartBanner';
import { ErrorBanner } from './ErrorBanner';
import {
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LoginIcon,
  MatrixGridIcon,
  SpinnerIcon,
  UserIcon,
} from './Icons';

interface LoginViewProps {
  notice: string | null;
  onDismissNotice: () => void;
  onAuthenticated: (tokenResponse: TokenResponse, username: string) => void;
}

/**
 * Pantalla de inicio de sesión de Factorización QR en tema claro corporativo.
 */
export function LoginView({ notice, onDismissNotice, onAuthenticated }: LoginViewProps) {
  const reducedMotion = useReducedMotion();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanUser = username.trim();
    if (cleanUser.length === 0 || password.length === 0) {
      setError('Ingresa tu usuario y contraseña para continuar.');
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
        setError(caught);
      } else {
        setError('No pudimos iniciar sesión. Intenta nuevamente en unos segundos.');
      }
    } finally {
      setSubmitting(false);
      setIsSlow(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-surface text-on-surface">
      {/* Barra institucional superior */}
      <header className="border-b border-outline-variant bg-surface-container-lowest">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1221] shadow-card ring-1 ring-primary/15"
              aria-hidden="true"
            >
              <MatrixGridIcon className="h-7 w-7" />
            </div>
            <div className="flex flex-col">
              <span className="font-title text-title-md leading-tight text-primary">
                Factorización QR
              </span>
              <span className="font-body text-body-sm text-on-surface-variant">
                Analítica matricial
              </span>
            </div>
          </div>

          <span className="font-body text-body-sm text-on-surface-variant">Portal seguro</span>
        </div>
      </header>

      {/* Contenedor central de acceso */}
      <main
        id="main-content"
        className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6"
      >
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
          className="flex w-full max-w-md flex-col gap-6"
        >
          <div className="flex flex-col gap-1 text-center">
            <h1 className="font-headline text-display-lg-mobile text-on-surface sm:text-display-lg">
              Bienvenido
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Ingresa tus credenciales para acceder a la herramienta.
            </p>
          </div>

          <article className="flex flex-col gap-5 rounded-lg border border-outline-variant bg-surface-container-lowest p-6 shadow-card sm:p-8">
            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2.5 rounded-input border border-secondary/25 bg-secondary-container/60 px-3.5 py-2.5 font-body text-body-sm text-on-secondary-container"
              >
                <ClockIcon className="h-4 w-4 shrink-0 text-secondary" />
                <span>{notice}</span>
              </div>
            )}

            <ErrorBanner error={error} onDismiss={() => setError(null)} />

            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              {/* Campo de usuario */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="login-username"
                  className="font-label text-label-md text-on-surface"
                >
                  Usuario
                </label>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 text-on-surface-variant"
                  >
                    <UserIcon className="h-4 w-4" />
                  </span>
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    disabled={submitting}
                    placeholder="Ingresa tu usuario"
                    className="w-full rounded-input border border-outline-variant bg-surface-container-lowest py-2.5 pl-10 pr-4 font-body text-body-md text-on-surface placeholder:text-on-surface-variant/75 transition-colors duration-150 hover:border-outline focus:border-primary focus:ring-2 focus:ring-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Campo de contraseña */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="login-password"
                  className="font-label text-label-md text-on-surface"
                >
                  Contraseña
                </label>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 text-on-surface-variant"
                  >
                    <LockIcon className="h-4 w-4" />
                  </span>
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={submitting}
                    placeholder="Ingresa tu contraseña"
                    className="w-full rounded-input border border-outline-variant bg-surface-container-lowest py-2.5 pl-10 pr-11 font-body text-body-md text-on-surface placeholder:text-on-surface-variant/75 transition-colors duration-150 hover:border-outline focus:border-primary focus:ring-2 focus:ring-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={showPassword}
                    disabled={submitting}
                    className="absolute right-2 inline-flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary cursor-pointer disabled:opacity-50"
                  >
                    {showPassword ? (
                      <EyeOffIcon className="h-4 w-4" />
                    ) : (
                      <EyeIcon className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Acción principal */}
              <div className="pt-2">
                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileTap={reducedMotion || submitting ? undefined : { scale: 0.99 }}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 font-label text-label-lg text-on-primary shadow-card transition-colors duration-150 hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-65 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <SpinnerIcon className="h-4 w-4" />
                      <span>Ingresando...</span>
                    </>
                  ) : (
                    <>
                      <LoginIcon className="h-4 w-4" />
                      <span>Ingresar</span>
                    </>
                  )}
                </motion.button>
              </div>

              <ColdStartBanner visible={isSlow} message="Conectando, un momento..." />
            </form>
          </article>
        </motion.div>
      </main>

      <footer className="px-4 py-4 text-center sm:px-6">
        <span className="font-body text-body-sm text-on-surface-variant">
          Factorización QR · Analítica matricial
        </span>
      </footer>
    </div>
  );
}
