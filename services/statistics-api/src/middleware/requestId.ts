import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

// Restringe el identificador entrante para evitar inyección en cabeceras o logs.
const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Asigna un identificador de trazabilidad a cada petición y registra un log JSON
 * al terminar la respuesta. Reutiliza X-Request-Id cuando cumple el formato permitido
 * para correlacionar llamadas que llegan desde matrix-api.
 */
export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const incoming = req.header('x-request-id');
  const requestId =
    incoming !== undefined && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();

  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = performance.now();
  const { method, path } = req;

  res.on('finish', () => {
    const durationMs = Math.round((performance.now() - start) * 100) / 100;
    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'petición',
        method,
        path,
        status: res.statusCode,
        durationMs,
        requestId,
      }),
    );
  });

  next();
};
