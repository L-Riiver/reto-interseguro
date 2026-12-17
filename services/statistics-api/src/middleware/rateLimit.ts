import { rateLimit } from 'express-rate-limit';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import { buildProblem, sendProblem } from '../errors.ts';

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_MINUTE = 120;

/**
 * Crea el limitador de peticiones por IP para POST /api/v1/statistics.
 * Se instancia por aplicación para que las pruebas no compartan contadores en memoria.
 * Responde 429 en formato RFC 9457; express-rate-limit añade la cabecera Retry-After.
 */
export function createStatisticsRateLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit: MAX_REQUESTS_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      sendProblem(
        res,
        buildProblem(
          429,
          'Se superó el límite de peticiones por minuto; intenta de nuevo más tarde',
          `${req.baseUrl}${req.path}`,
        ),
      );
    },
  });
}
