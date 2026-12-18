import { Router } from 'express';
import { OutOfRangeError, UnsupportedMediaTypeError, ValidationError } from '../errors.ts';
import { computeStatistics, hasFiniteStatistics } from '../statistics/computeStatistics.ts';
import { createStatisticsBodySchema } from '../statistics/schema.ts';
import type { InputLimits } from '../statistics/schema.ts';

/**
 * Router de estadísticas. Solo traduce HTTP: valida el cuerpo y delega el
 * cálculo en la función pura, para poder probar la lógica sin Express.
 *
 * @param diagonalTolerance Tolerancia relativa para detectar matrices diagonales.
 * @param limits Máximo de matrices y de filas y columnas por petición.
 */
export function createStatisticsRouter(diagonalTolerance: number, limits: InputLimits): Router {
  const router = Router();
  const statisticsBodySchema = createStatisticsBodySchema(limits);

  router.post('/api/v1/statistics', (req, res) => {
    if (!req.is('application/json')) throw new UnsupportedMediaTypeError();
    const parsed = statisticsBodySchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError(parsed.error);
    const stats = computeStatistics(parsed.data.matrices, diagonalTolerance);
    if (!hasFiniteStatistics(stats)) throw new OutOfRangeError();
    res.json(stats);
  });

  return router;
}
