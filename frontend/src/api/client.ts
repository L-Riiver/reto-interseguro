import {
  API_CONFIG,
  COLD_START_THRESHOLD_MS,
  NETWORK_RETRY_DELAY_MS,
  REQUEST_TIMEOUT_MS,
} from './config';
import {
  ApiError,
  type FieldError,
  type NamedMatrix,
  type ProblemDetails,
  type QrMode,
  type QrResponse,
  type RotateDegrees,
  type RotateResponse,
  type StatisticsRequest,
  type StatisticsResponse,
  type TokenRequest,
  type TokenResponse,
} from './types';

/** Opciones de control de estado y cancelación para llamadas a las APIs. */
export interface ApiCallOptions {
  signal?: AbortSignal;
  onSlowRequestChange?: (isSlow: boolean) => void;
}

interface InternalRequestOptions extends ApiCallOptions {
  body: unknown;
  token?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFieldErrors(raw: unknown): FieldError[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed: FieldError[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item.message === 'string') {
      parsed.push({
        path: typeof item.path === 'string' ? item.path : '',
        message: item.message,
      });
    }
  }
  return parsed.length > 0 ? parsed : undefined;
}

function parseProblemBody(raw: unknown, status: number, statusText: string): ProblemDetails {
  if (isRecord(raw)) {
    const title =
      typeof raw.title === 'string' && raw.title.trim().length > 0
        ? raw.title
        : statusText || `Error HTTP ${status}`;
    const detail = typeof raw.detail === 'string' ? raw.detail : undefined;
    const type = typeof raw.type === 'string' ? raw.type : undefined;
    const instance = typeof raw.instance === 'string' ? raw.instance : undefined;
    const errors = parseFieldErrors(raw.errors);
    return {
      type,
      title,
      status: typeof raw.status === 'number' ? raw.status : status,
      detail,
      instance,
      errors,
    };
  }

  return {
    title: statusText || `Error HTTP ${status}`,
    status,
    detail: 'El servidor respondió con un error sin detalle estructurado.',
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Petición cancelada', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Petición cancelada', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchOnce<T>(url: string, options: InternalRequestOptions): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new DOMException('Petición cancelada', 'AbortError');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, application/problem+json',
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(options.body),
      signal: controller.signal,
    });

    const requestId = response.headers.get('X-Request-Id') ?? undefined;
    const retryAfter = response.headers.get('Retry-After') ?? undefined;

    const text = await response.text();
    let parsedBody: unknown = undefined;
    if (text.length > 0) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = undefined;
      }
    }

    if (!response.ok) {
      const problem = parseProblemBody(parsedBody, response.status, response.statusText);
      throw new ApiError({
        status: response.status,
        problem,
        requestId,
        retryAfter,
      });
    }

    return parsedBody as T;
  } catch (error: unknown) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (options.signal?.aborted) {
      throw error;
    }
    if (timedOut) {
      throw new ApiError({
        status: 0,
        isNetworkError: true,
        problem: {
          title: 'Tiempo de espera agotado',
          status: 0,
          detail:
            'El servidor no respondió dentro del plazo esperado. Si está despertando en Render gratuito, vuelve a intentarlo.',
        },
      });
    }
    throw new ApiError({
      status: 0,
      isNetworkError: true,
      problem: {
        title: 'Error de conexión',
        status: 0,
        detail:
          'No se pudo establecer conexión con el servidor. Comprueba que el servicio esté activo y accesible.',
      },
    });
  } finally {
    window.clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Ejecuta una petición POST JSON con detección de arranque en frío (> 3 s)
 * y un reintento automático si falla por un error de red.
 */
async function postJson<T>(url: string, options: InternalRequestOptions): Promise<T> {
  let slowNotified = false;
  const slowTimer = window.setTimeout(() => {
    slowNotified = true;
    options.onSlowRequestChange?.(true);
  }, COLD_START_THRESHOLD_MS);

  try {
    try {
      return await fetchOnce<T>(url, options);
    } catch (firstError: unknown) {
      const shouldRetry =
        firstError instanceof ApiError &&
        firstError.isNetworkError &&
        !options.signal?.aborted;

      if (!shouldRetry) {
        throw firstError;
      }

      // Al reintentar tras un fallo de red, el servidor gratuito puede estar despertando.
      if (!slowNotified) {
        slowNotified = true;
        options.onSlowRequestChange?.(true);
      }
      await sleep(NETWORK_RETRY_DELAY_MS, options.signal);
      return await fetchOnce<T>(url, options);
    }
  } finally {
    window.clearTimeout(slowTimer);
    if (slowNotified) {
      options.onSlowRequestChange?.(false);
    }
  }
}

/** Solicita un JWT de usuario a matrix-api con las credenciales proporcionadas. */
export function loginWithCredentials(
  credentials: TokenRequest,
  options?: ApiCallOptions,
): Promise<TokenResponse> {
  return postJson<TokenResponse>(`${API_CONFIG.matrixApiUrl}/api/v1/auth/token`, {
    body: credentials,
    signal: options?.signal,
    onSlowRequestChange: options?.onSlowRequestChange,
  });
}

/**
 * Cambia un JWT de usuario vigente por otro con su vida completa. Se llama solo
 * cuando hay actividad, así la sesión se cierra tras 15 minutos sin uso.
 */
export function refreshAccessToken(token: string): Promise<TokenResponse> {
  return postJson<TokenResponse>(`${API_CONFIG.matrixApiUrl}/api/v1/auth/refresh`, {
    body: {},
    token,
  });
}

/** Solicita la factorización QR por rotaciones de Givens a matrix-api. */
export function factorizeMatrixQr(
  matrix: number[][],
  mode: QrMode,
  includeSteps: boolean,
  token: string,
  options?: ApiCallOptions,
): Promise<QrResponse> {
  const params = new URLSearchParams({
    mode,
    includeSteps: includeSteps ? 'true' : 'false',
  });
  return postJson<QrResponse>(
    `${API_CONFIG.matrixApiUrl}/api/v1/matrices/qr?${params.toString()}`,
    {
      body: { matrix },
      token,
      signal: options?.signal,
      onSlowRequestChange: options?.onSlowRequestChange,
    },
  );
}

/** Solicita la rotación geométrica en sentido horario (90, 180 o 270 grados) a matrix-api. */
export function rotateMatrix(
  matrix: number[][],
  degrees: RotateDegrees,
  token: string,
  options?: ApiCallOptions,
): Promise<RotateResponse> {
  const params = new URLSearchParams({ degrees: String(degrees) });
  return postJson<RotateResponse>(
    `${API_CONFIG.matrixApiUrl}/api/v1/matrices/rotate?${params.toString()}`,
    {
      body: { matrix },
      token,
      signal: options?.signal,
      onSlowRequestChange: options?.onSlowRequestChange,
    },
  );
}

/** Llama directamente a statistics-api (Node) con una o varias matrices con nombre. */
export function computeMatrixStatistics(
  matrices: NamedMatrix[],
  token: string,
  options?: ApiCallOptions,
): Promise<StatisticsResponse> {
  const payload: StatisticsRequest = { matrices };
  return postJson<StatisticsResponse>(`${API_CONFIG.statisticsApiUrl}/api/v1/statistics`, {
    body: payload,
    token,
    signal: options?.signal,
    onSlowRequestChange: options?.onSlowRequestChange,
  });
}
