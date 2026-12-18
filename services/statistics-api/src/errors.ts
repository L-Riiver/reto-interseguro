import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import type { ZodError } from 'zod';

/** Detalle de un campo inválido dentro de un problema de validación. */
export interface FieldError {
  path: string;
  message: string;
}

/** Cuerpo de error según RFC 9457. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  errors?: FieldError[];
}

/** Error de validación del cuerpo; lo lanza el router y lo traduce el manejador. */
export class ValidationError extends Error {
  readonly issues: FieldError[];
  /**
   * Verdadero si el cuerpo trae campos que el contrato no define. D4 y D5 los
   * tratan como "no entiendo lo que enviaste" (400), igual que Go, y no como
   * un valor inválido (422).
   */
  readonly hasUnknownFields: boolean;
  constructor(error: ZodError) {
    super('Validación fallida');
    this.hasUnknownFields = error.issues.some((issue) => issue.code === 'unrecognized_keys');
    this.issues = error.issues.map((issue) => ({
      path: formatPath(issue.path),
      message: issue.message,
    }));
  }
}

/** Error cuando el cálculo desborda el rango finito de punto flotante. */
export class OutOfRangeError extends Error {
  constructor(
    message = 'Los valores son demasiado grandes: la suma desborda el rango de número de punto flotante',
  ) {
    super(message);
  }
}

/** Error cuando la petición no envía el Content-Type esperado. */
export class UnsupportedMediaTypeError extends Error {
  constructor(message = 'Content-Type debe ser application/json') {
    super(message);
  }
}

/** Convierte ['matrices', 0, 'values'] en "matrices[0].values". */
function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${key}]`;
    return acc === '' ? String(key) : `${acc}.${String(key)}`;
  }, '');
}

/**
 * Construye un cuerpo de error RFC 9457 usando el título HTTP estándar del código.
 *
 * @param status Código HTTP del error.
 * @param detail Mensaje legible en español sin detalles internos.
 * @param instance Ruta de la petición que falló.
 * @param errors Lista opcional de errores por campo.
 */
export function buildProblem(
  status: number,
  detail: string,
  instance: string,
  errors?: FieldError[],
): Problem {
  const problem: Problem = {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    detail,
    instance,
  };
  if (errors !== undefined) {
    problem.errors = errors;
  }
  return problem;
}

/** Envía un error RFC 9457 con Content-Type application/problem+json. */
export function sendProblem(res: Response, problem: Problem): void {
  res.status(problem.status).type('application/problem+json').json(problem);
}

/** Respuesta 404 para rutas que no existen. */
export const notFoundHandler: RequestHandler = (req, res) => {
  sendProblem(res, buildProblem(404, `La ruta ${req.method} ${req.path} no existe`, req.path));
};

/** Identifica los errores que body-parser deja en `type` (parse fallido, body grande). */
function bodyParserType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err) {
    const type = (err as { type: unknown }).type;
    return typeof type === 'string' ? type : undefined;
  }
  return undefined;
}

function toProblem(err: unknown, req: Request): Problem | undefined {
  if (err instanceof ValidationError && err.hasUnknownFields) {
    return buildProblem(400, 'El cuerpo tiene campos desconocidos', req.path, err.issues);
  }
  if (err instanceof ValidationError) {
    return buildProblem(422, 'El cuerpo no cumple las reglas de validación', req.path, err.issues);
  }
  if (err instanceof OutOfRangeError) {
    return buildProblem(422, err.message, req.path);
  }
  if (err instanceof UnsupportedMediaTypeError) {
    return buildProblem(415, err.message, req.path);
  }
  const type = bodyParserType(err);
  if (type === 'entity.too.large') {
    return buildProblem(413, 'El cuerpo de la petición supera el límite permitido', req.path);
  }
  // Solo los errores de parseo del cuerpo son 400; otros SyntaxError internos deben ser 500.
  if (type === 'entity.parse.failed') {
    return buildProblem(400, 'El cuerpo no es un JSON válido', req.path);
  }
  return undefined;
}

/**
 * Manejador central de errores. Los errores esperados se traducen a su
 * problema 4xx; cualquier otro responde 500 genérico, sin stack ni detalles
 * internos, y se registra en JSON para poder investigarlo en los logs.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const problem = toProblem(err, req);
  if (problem) {
    sendProblem(res, problem);
    return;
  }
  const error = err instanceof Error ? err : new Error(String(err));
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'error no controlado',
      requestId,
      error: error.message,
      stack: error.stack,
    }),
  );
  sendProblem(res, buildProblem(500, 'Ocurrió un error inesperado', req.path));
};
