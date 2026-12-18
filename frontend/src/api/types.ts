/** Credenciales enviadas a POST /api/v1/auth/token en matrix-api. */
export interface TokenRequest {
  username: string;
  password: string;
}

/** Respuesta de autenticación emitida por matrix-api. */
export interface TokenResponse {
  accessToken: string;
  tokenType?: string;
  expiresIn: number;
}

/** Dimensiones de una matriz en respuestas de la API. */
export interface MatrixDimensions {
  rows: number;
  columns: number;
}

/** Modo de factorización QR soportado por matrix-api. */
export type QrMode = 'full' | 'reduced';

/** Ángulos de rotación geométrica en sentido horario. */
export type RotateDegrees = 90 | 180 | 270;

/** Errores numéricos de verificación de la factorización QR. */
export interface QrChecks {
  reconstructionError: number;
  orthogonalityError: number;
}

/** Paso individual de una rotación de Givens aplicado sobre R. */
export interface GivensRotationStep {
  pivotRow: number;
  targetRow: number;
  column: number;
  c: number;
  s: number;
  r: number[][];
}

/** Matriz con nombre enviada a statistics-api. */
export interface NamedMatrix {
  name: string;
  values: number[][];
}

/** Estadísticas básicas compartidas entre el bloque global y por matriz. */
export interface BasicStatistics {
  max: number;
  min: number;
  average: number;
  sum: number;
}

/** Estadísticas detalladas para una matriz individual. */
export interface MatrixStatistics extends BasicStatistics {
  name: string;
  rows: number;
  columns: number;
  isDiagonal: boolean;
}

/** Respuesta de POST /api/v1/statistics (y bloque anidado en matrix-api). */
export interface StatisticsResponse {
  global: BasicStatistics & { count: number };
  byMatrix: MatrixStatistics[];
  anyDiagonal: boolean;
  diagonalMatrices: string[];
}

/** Cuerpo enviado a POST /api/v1/statistics. */
export interface StatisticsRequest {
  matrices: NamedMatrix[];
}

/** Respuesta de POST /api/v1/matrices/qr. */
export interface QrResponse {
  dimensions: MatrixDimensions;
  method: string;
  mode: QrMode;
  q: number[][];
  r: number[][];
  checks: QrChecks;
  rotations?: GivensRotationStep[];
  /** Avisos de ajustes numéricos aplicados (por ejemplo, pivotes de ruido fijados en 0). */
  notes?: string[];
  statistics?: StatisticsResponse;
}

/** Respuesta de POST /api/v1/matrices/rotate. */
export interface RotateResponse {
  degrees: number;
  direction: string;
  dimensions: MatrixDimensions;
  rotated: number[][];
  statistics?: StatisticsResponse;
}

/** Detalle de error en un campo concreto devuelto en problem+json. */
export interface FieldError {
  path: string;
  message: string;
}

/** Cuerpo de error estándar RFC 9457 (application/problem+json). */
export interface ProblemDetails {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: FieldError[];
}

/**
 * Error estructurado de peticiones HTTP o de red.
 * Unifica respuestas RFC 9457 de ambas APIs y fallos de conectividad.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails;
  readonly requestId?: string;
  readonly retryAfter?: string;
  readonly isNetworkError: boolean;

  constructor(options: {
    status: number;
    problem: ProblemDetails;
    requestId?: string;
    retryAfter?: string;
    isNetworkError?: boolean;
  }) {
    super(options.problem.detail ?? options.problem.title);
    this.name = 'ApiError';
    this.status = options.status;
    this.problem = options.problem;
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
    this.isNetworkError = options.isNetworkError ?? false;
  }

  /** Indica si el servidor rechazó la petición por token ausente, inválido o expirado. */
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}
