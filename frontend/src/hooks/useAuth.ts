import { useCallback, useEffect, useState } from 'react';
import type { TokenResponse } from '../api/types';

const SESSION_STORAGE_KEY = 'qr_givens_auth_session_v1';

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
    setNotice('La sesión expiró o el token fue rechazado (401). Vuelve a iniciar sesión.');
  }, []);

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  useEffect(() => {
    if (!session) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= session.expiresAt) {
        persistSession(null);
        setSession(null);
        setNotice('Tu sesión venció. Inicia sesión nuevamente para continuar.');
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
