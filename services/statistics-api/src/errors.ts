import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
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
  errors?: FieldError[];
}

/** Error de validación del cuerpo; lo lanza el router y lo traduce el manejador. */
export class ValidationError extends Error {
  readonly issues: FieldError[];
  constructor(error: ZodError) {
    super('Validación fallida');
    this.issues = error.issues.map((issue) => ({
      path: formatPath(issue.path),
      message: issue.message,
    }));
  }
}

/** Convierte ['matrices', 0, 'values'] en "matrices[0].values". */
function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${key}]`;
    return acc === '' ? String(key) : `${acc}.${String(key)}`;
  }, '');
}

function send(res: Response, problem: Problem): void {
  res.status(problem.status).type('application/problem+json').json(problem);
}

/** Respuesta 404 para rutas que no existen. */
export const notFoundHandler: RequestHandler = (req, res) => {
  send(res, {
    type: 'about:blank',
    title: 'No encontrado',
    status: 404,
    detail: `La ruta ${req.method} ${req.path} no existe`,
  });
};

/** Identifica los errores que body-parser deja en `type` (parse fallido, body grande). */
function bodyParserType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err) {
    const type = (err as { type: unknown }).type;
    return typeof type === 'string' ? type : undefined;
  }
  return undefined;
}

function toProblem(err: unknown): Problem | undefined {
  if (err instanceof ValidationError) {
    return {
      type: 'about:blank',
      title: 'Datos inválidos',
      status: 422,
      detail: 'El cuerpo no cumple las reglas de validación',
      errors: err.issues,
    };
  }
  const type = bodyParserType(err);
  if (type === 'entity.too.large') {
    return {
      type: 'about:blank',
      title: 'Cuerpo demasiado grande',
      status: 413,
      detail: 'El cuerpo de la petición supera el límite permitido',
    };
  }
  if (type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return {
      type: 'about:blank',
      title: 'JSON malformado',
      status: 400,
      detail: 'El cuerpo no es un JSON válido',
    };
  }
  return undefined;
}

/**
 * Manejador central de errores. Los errores esperados se traducen a su
 * problema 4xx; cualquier otro responde 500 genérico, sin stack ni detalles
 * internos, y se registra en JSON para poder investigarlo en los logs.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const problem = toProblem(err);
  if (problem) {
    send(res, problem);
    return;
  }
  const error = err instanceof Error ? err : new Error(String(err));
  console.error(
    JSON.stringify({ level: 'error', msg: 'error no controlado', error: error.message, stack: error.stack }),
  );
  send(res, {
    type: 'about:blank',
    title: 'Error interno',
    status: 500,
    detail: 'Ocurrió un error inesperado',
  });
};
