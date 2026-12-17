import express from 'express';
import type { Express } from 'express';

/** Nombre del servicio en respuestas y logs. */
export const serviceName = 'statistics-api';

/**
 * Construye la aplicación Express sin abrir un puerto,
 * para que las pruebas la usen directamente con supertest.
 */
export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: serviceName });
  });

  return app;
}
