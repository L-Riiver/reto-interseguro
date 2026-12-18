import { useCallback, useEffect, useRef, useState } from 'react';
import { refreshAccessToken } from '../api/client';
import { ApiError, type TokenResponse } from '../api/types';

const SESSION_STORAGE_KEY = 'qr_givens_auth_session_v1';

/** Interacciones que cuentan como uso de la app (mover el ratón o desplazarse incluido). */
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;
/** Como mucho una renovación por minuto aunque haya mucha actividad. */
const REFRESH_THROTTLE_MS = 60_000;
/** Por debajo de este margen se renueva sin esperar el minuto: evita cerrar a quien sí está usando la app. */
const URGENT_REFRESH_MS = 120_000;
/** Con menos margen el token podría vencer en camino; mejor dejarlo cerrar. */
const MIN_REMAINING_TO_REFRESH_MS = 5_000;
const IDLE_NOTICE = 'Cerramos tu sesión tras 15 minutos sin actividad. Inicia sesión nuevamente.';

/** Sesión autenticada guardada en memoria y replicada en sessionStorage. */
export interface AuthSession {
  accessToken: string;
  username: string;
  expiresAt: number;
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
    // Si sessionStorage no está disponible, el token permanece solo en memoria.
  }
}

/** Estado y acciones de autenticación JWT para el frontend. */
export interface UseAuthResult {
  session: AuthSession | null;
  isAuthenticated: boolean;
  remainingSeconds: number;
  notice: string | null;
  saveSession: (tokenResponse: TokenResponse, username: string) => void;
  logout: (reason?: string) => void;
  handleUnauthorized: () => void;
  clearNotice: () => void;
}

/**
 * Gestiona el token JWT en memoria y en sessionStorage, supervisa su
 * vencimiento en tiempo real y redirige al login ante expiración o 401.
 */
export function useAuth(): UseAuthResult {
  const [initial] = useState<StoredLoadResult>(() => readStoredSession());
  const [session, setSession] = useState<AuthSession | null>(initial.session);
  const [notice, setNotice] = useState<string | null>(initial.expiredNotice);
  const [now, setNow] = useState<number>(() => Date.now());

  const saveSession = useCallback((tokenResponse: TokenResponse, username: string) => {
    const expiresAt = Date.now() + Math.max(1, tokenResponse.expiresIn) * 1000;
    const nextSession: AuthSession = {
      accessToken: tokenResponse.accessToken,
      username,
      expiresAt,
    };
    persistSession(nextSession);
    setSession(nextSession);
    setNow(Date.now());
    setNotice(null);
  }, []);

  const logout = useCallback((reason?: string) => {
    persistSession(null);
    setSession(null);
    setNotice(reason ?? null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    persistSession(null);
    setSession(null);
    setNotice('Tu sesión expiró. Inicia sesión nuevamente.');
  }, []);

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  // Renovación por actividad: cada interacción extiende el token, como mucho
  // una vez por minuto. Sin interacción nadie lo renueva y vence solo, así que
  // el cierre por inactividad lo hace cumplir también el servidor.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const lastRefreshRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    if (!session) return;
    // Recién emitido (login o recarga): no hace falta renovar en el primer minuto.
    lastRefreshRef.current = Date.now();

    const onActivity = () => {
      const current = sessionRef.current;
      const nowMs = Date.now();
      if (
        !current ||
        refreshingRef.current ||
        (nowMs - lastRefreshRef.current < REFRESH_THROTTLE_MS &&
          current.expiresAt - nowMs > URGENT_REFRESH_MS) ||
        current.expiresAt - nowMs < MIN_REMAINING_TO_REFRESH_MS
      ) {
        return;
      }
      refreshingRef.current = true;
      lastRefreshRef.current = nowMs;
      refreshAccessToken(current.accessToken)
        .then((response) => {
          // Si entretanto se cerró la sesión, no la revivimos.
          if (sessionRef.current?.accessToken !== current.accessToken) return;
          const next: AuthSession = {
            accessToken: response.accessToken,
            username: current.username,
            expiresAt: Date.now() + Math.max(1, response.expiresIn) * 1000,
          };
          persistSession(next);
          setSession(next);
        })
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 401) {
            persistSession(null);
            setSession(null);
            setNotice(IDLE_NOTICE);
          }
          // Un fallo de red no cierra la sesión: se reintenta con la próxima interacción.
        })
        .finally(() => {
          refreshingRef.current = false;
        });
    };

    for (const type of ACTIVITY_EVENTS) {
      // En captura para ver también el scroll de paneles internos, que no burbujea.
      window.addEventListener(type, onActivity, { passive: true, capture: true });
    }
    return () => {
      for (const type of ACTIVITY_EVENTS) {
        window.removeEventListener(type, onActivity, { capture: true });
      }
    };
    // Solo depende de si hay sesión: los datos vigentes se leen de sessionRef
    // para no reinstalar los listeners en cada renovación.
  }, [session !== null]);

  useEffect(() => {
    if (!session) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= session.expiresAt) {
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
    logout,
    handleUnauthorized,
    clearNotice,
  };
}
