import express from 'express';
import type { Express } from 'express';
import { loadConfig } from './config.ts';
import type { Config } from './config.ts';
import { errorHandler, notFoundHandler } from './errors.ts';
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
  // 10 matrices de 100x100 en JSON ocupan unos 2.2 MB.
  app.use(express.json({ limit: '3mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: serviceName });
  });

  app.use(createStatisticsRouter(config.diagonalTolerance));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
