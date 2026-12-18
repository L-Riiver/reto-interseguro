import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { loadConfig } from './config.ts';
import type { Config } from './config.ts';
import { errorHandler, notFoundHandler } from './errors.ts';
import { createAuthMiddleware } from './middleware/auth.ts';
import { createCorsMiddleware } from './middleware/cors.ts';
import { createStatisticsRateLimiter } from './middleware/rateLimit.ts';
import { requestIdMiddleware } from './middleware/requestId.ts';
import { createStatisticsRouter } from './routes/statistics.ts';

/** Nombre del servicio en respuestas y logs. */
export const serviceName = 'statistics-api';

/**
 * Construye la aplicación Express sin abrir un puerto,
 * para que las pruebas la usen directamente con supertest.
 */
export function createApp(config: Config = loadConfig()): Express {
  const app = express();
  app.disable('x-powered-by');
  // Render coloca un proxy delante; confiar en un salto permite identificar la IP real.
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(createCorsMiddleware(config.allowedOrigins));
  // El tamaño del cuerpo es el tope real de volumen; maxMatrices y maxDimension
  // solo dan mensajes más claros cuando el cuerpo cabe pero excede la forma.
  app.use(express.json({ limit: `${config.bodyLimitMb}mb` }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: serviceName });
  });

  app.get('/ready', (_req, res) => {
    res.json({ status: 'ready', service: serviceName });
  });

  app.post(
    '/api/v1/statistics',
    createStatisticsRateLimiter(),
    createAuthMiddleware(config.jwtPublicKey),
  );
  app.use(
    createStatisticsRouter(config.diagonalTolerance, {
      maxMatrices: config.maxMatrices,
      maxDimension: config.maxDimension,
    }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
