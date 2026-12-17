const DEFAULT_MATRIX_API_URL = 'http://localhost:8080';
const DEFAULT_STATISTICS_API_URL = 'http://localhost:8081';

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim() ?? '';
  const value = trimmed.length > 0 ? trimmed : fallback;
  return value.replace(/\/+$/, '');
}

/**
 * URLs base de ambas APIs leídas desde variables de entorno de Vite.
 * Se normalizan sin barra final para construir rutas de forma uniforme.
 */
export const API_CONFIG = {
  matrixApiUrl: normalizeBaseUrl(import.meta.env.VITE_MATRIX_API_URL, DEFAULT_MATRIX_API_URL),
  statisticsApiUrl: normalizeBaseUrl(
    import.meta.env.VITE_STATISTICS_API_URL,
    DEFAULT_STATISTICS_API_URL,
  ),
} as const;

/** Tiempo en ms tras el cual se muestra el aviso de arranque en frío de Render. */
export const COLD_START_THRESHOLD_MS = 3000;

/** Tiempo máximo de espera por intento para tolerar el arranque en frío (60 s + margen). */
export const REQUEST_TIMEOUT_MS = 65000;

/** Pausa breve antes de reintentar una petición que falló por error de red. */
export const NETWORK_RETRY_DELAY_MS = 1200;
