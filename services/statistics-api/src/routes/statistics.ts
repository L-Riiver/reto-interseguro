import { Router } from 'express';
import { OutOfRangeError, UnsupportedMediaTypeError, ValidationError } from '../errors.ts';
import { computeStatistics, hasFiniteStatistics } from '../statistics/computeStatistics.ts';
import { statisticsBodySchema } from '../statistics/schema.ts';

/**
 * Router de estadísticas. Solo traduce HTTP: valida el cuerpo y delega el
 * cálculo en la función pura, para poder probar la lógica sin Express.
 *
 * @param diagonalTolerance Tolerancia relativa para detectar matrices diagonales.
 */
export function createStatisticsRouter(diagonalTolerance: number): Router {
  const router = Router();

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
