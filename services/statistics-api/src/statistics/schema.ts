import { z } from 'zod';

/** Límites de entrada: el costo de la API crece con el tamaño, así que se acotan. */
export const MAX_MATRICES = 10;
export const MAX_DIMENSION = 100;

const finiteNumber = z
  .number({ error: 'Debe ser un número' })
  .finite('Debe ser un número finito');

const row = z
  .array(finiteNumber, { error: 'Cada fila debe ser un arreglo de números' })
  .min(1, 'Las filas no pueden estar vacías')
  .max(MAX_DIMENSION, `Máximo ${MAX_DIMENSION} columnas`);

const values = z
  .array(row, { error: 'values debe ser un arreglo de filas' })
  .min(1, 'La matriz no puede estar vacía')
  .max(MAX_DIMENSION, `Máximo ${MAX_DIMENSION} filas`)
  .refine((rows) => rows.every((r) => r.length === rows[0]!.length), {
    error: 'Todas las filas deben tener el mismo largo',
  });

const matrix = z.strictObject(
  {
    name: z
      .string({ error: 'name debe ser texto' })
      .min(1, 'name no puede estar vacío'),
    values,
  },
  { error: 'Cada matriz debe ser un objeto con name y values' },
);

/** Esquema del cuerpo de POST /api/v1/statistics. */
export const statisticsBodySchema = z.strictObject(
  {
    matrices: z
      .array(matrix, { error: 'matrices debe ser un arreglo' })
      .min(1, 'Se requiere al menos una matriz')
      .max(MAX_MATRICES, `Máximo ${MAX_MATRICES} matrices`),
  },
  { error: 'El cuerpo debe ser un objeto con la propiedad matrices' },
);

/** Cuerpo ya validado. */
export type StatisticsBody = z.infer<typeof statisticsBodySchema>;
