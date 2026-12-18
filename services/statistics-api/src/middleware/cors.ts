import type { RequestHandler } from 'express';

const ALLOWED_METHODS = 'GET, POST, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type, X-Request-Id';
const EXPOSED_HEADERS = 'X-Request-Id, Retry-After';
const MAX_AGE_SECONDS = '600';

/**
 * Middleware CORS propio sin dependencias externas. Solo autoriza los orígenes
 * exactos de la lista configurada y responde el preflight OPTIONS con 204 antes
 * de la autenticación. Si el origen no está permitido, omite las cabeceras CORS
 * para que el navegador bloquee la petición.
 *
 * @param allowedOrigins Orígenes exactos permitidos (por ejemplo http://localhost:5173).
 */
export function createCorsMiddleware(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req, res, next) => {
    const origin = req.header('origin');
    if (origin !== undefined && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      // Evita que caches intermedias sirvan la cabecera CORS de un origen a otro.
      res.vary('Origin');
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      res.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
      res.setHeader('Access-Control-Max-Age', MAX_AGE_SECONDS);
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
