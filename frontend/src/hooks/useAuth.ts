import { useCallback, useEffect, useRef, useState } from 'react';
import { refreshAccessToken } from '../api/client';
import { ApiError, type TokenResponse } from '../api/types';

const SESSION_STORAGE_KEY = 'qr_givens_auth_session_v1';

/** Como mucho una renovación automática por minuto ante acciones seguidas. */
const REFRESH_THROTTLE_MS = 60_000;
/** Por debajo de este margen la renovación por acción no espera el minuto. */
const URGENT_REFRESH_MS = 120_000;
/** Con menos margen conviene dejar que el cierre o la extensión manual actúen. */
const MIN_REMAINING_TO_REFRESH_MS = 5_000;
const IDLE_NOTICE = 'Cerramos tu sesión tras 15 minutos sin actividad. Inicia sesión nuevamente.';

/** Sesión autenticada guardada en memoria y replicada en sessionStorage. */
export interface AuthSession {
  accessToken: string;
  username: string;
  expiresAt: number;
}

/** Opciones para renovar la sesión activa bajo demanda. */
export interface RenewSessionOptions {
  force?: boolean;
}

interface StoredLoadResult {
  session: AuthSession | null;
  expiredNotice: string | null;
}

function readStoredSession(): StoredLoadResult {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return { session: null, expiredNotice: null };

    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as AuthSession).accessToken !== 'string' ||
      typeof (parsed as AuthSession).username !== 'string' ||
      typeof (parsed as AuthSession).expiresAt !== 'number'
    ) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return { session: null, expiredNotice: null };
    }

    const candidate = parsed as AuthSession;
    if (candidate.accessToken.length === 0 || Date.now() >= candidate.expiresAt) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return {
        session: null,
        expiredNotice: 'Tu sesión anterior expiró. Inicia sesión nuevamente.',
      };
    }

    return { session: candidate, expiredNotice: null };
  } catch {
    return { session: null, expiredNotice: null };
  }
}

function persistSession(session: AuthSession | null): void {
  try {
    if (session === null) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Si sessionStorage no está disponible, la sesión permanece solo en memoria.
  }
}

/** Estado y acciones de sesión autenticada para el frontend. */
export interface UseAuthResult {
  session: AuthSession | null;
  isAuthenticated: boolean;
  remainingSeconds: number;
  notice: string | null;
  saveSession: (tokenResponse: TokenResponse, username: string) => void;
  renewSession: (options?: RenewSessionOptions) => Promise<void>;
  logout: (reason?: string) => void;
  handleUnauthorized: () => void;
  clearNotice: () => void;
}

/**
 * Gestiona la sesión en memoria y en sessionStorage, supervisa su vencimiento
 * en tiempo real y permite renovarla por acción real o extensión manual.
 */
export function useAuth(): UseAuthResult {
  const [initial] = useState<StoredLoadResult>(() => readStoredSession());
  const [session, setSession] = useState<AuthSession | null>(initial.session);
  const [notice, setNotice] = useState<string | null>(initial.expiredNotice);
  const [now, setNow] = useState<number>(() => Date.now());

  const sessionRef = useRef<AuthSession | null>(session);
  sessionRef.current = session;
  const lastRefreshRef = useRef<number>(initial.session ? Date.now() : 0);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const saveSession = useCallback((tokenResponse: TokenResponse, username: string) => {
    const savedAt = Date.now();
    const expiresAt = savedAt + Math.max(1, tokenResponse.expiresIn) * 1000;
    const nextSession: AuthSession = {
      accessToken: tokenResponse.accessToken,
      username,
      expiresAt,
    };
    inFlightRefreshRef.current = null;
    lastRefreshRef.current = savedAt;
    sessionRef.current = nextSession;
    persistSession(nextSession);
    setSession(nextSession);
    setNow(savedAt);
    setNotice(null);
  }, []);

  const logout = useCallback((reason?: string) => {
    inFlightRefreshRef.current = null;
    sessionRef.current = null;
    persistSession(null);
    setSession(null);
    setNotice(reason ?? null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    inFlightRefreshRef.current = null;
    sessionRef.current = null;
    persistSession(null);
    setSession(null);
    setNotice(IDLE_NOTICE);
  }, []);

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const renewSession = useCallback((options?: RenewSessionOptions): Promise<void> => {
    const force = options?.force ?? false;
    const current = sessionRef.current;
    if (!current) {
      return Promise.resolve();
    }

    // Reutiliza la renovación en curso para evitar llamadas simultáneas.
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const nowMs = Date.now();
    const remainingMs = current.expiresAt - nowMs;

    if (remainingMs <= 0) {
      sessionRef.current = null;
      persistSession(null);
      setSession(null);
      setNotice(IDLE_NOTICE);
      return Promise.resolve();
    }

    if (!force) {
      const throttled =
        nowMs - lastRefreshRef.current < REFRESH_THROTTLE_MS &&
        remainingMs > URGENT_REFRESH_MS;
      if (throttled || remainingMs < MIN_REMAINING_TO_REFRESH_MS) {
        return Promise.resolve();
      }
    }

    const request = refreshAccessToken(current.accessToken)
      .then((response) => {
        // Si entretanto se cerró o cambió la sesión, no la sobrescribimos.
        if (sessionRef.current?.accessToken !== current.accessToken) return;
        const refreshedAt = Date.now();
        const next: AuthSession = {
          accessToken: response.accessToken,
          username: current.username,
          expiresAt: refreshedAt + Math.max(1, response.expiresIn) * 1000,
        };
        lastRefreshRef.current = refreshedAt;
        sessionRef.current = next;
        persistSession(next);
        setSession(next);
        setNow(refreshedAt);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          sessionRef.current = null;
          persistSession(null);
          setSession(null);
          setNotice(IDLE_NOTICE);
          return;
        }
        // Ante fallo de red conservamos la sesión y devolvemos el error para mostrarlo.
        throw error;
      })
      .finally(() => {
        inFlightRefreshRef.current = null;
      });

    inFlightRefreshRef.current = request;
    return request;
  }, []);

  useEffect(() => {
    if (!session) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= session.expiresAt) {
        inFlightRefreshRef.current = null;
        sessionRef.current = null;
        persistSession(null);
        setSession(null);
        setNotice(IDLE_NOTICE);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [session]);

  const remainingSeconds = session
    ? Math.max(0, Math.ceil((session.expiresAt - now) / 1000))
    : 0;

  return {
    session,
    isAuthenticated: session !== null && remainingSeconds > 0,
    remainingSeconds,
    notice,
    saveSession,
    renewSession,
    logout,
    handleUnauthorized,
    clearNotice,
  };
}
