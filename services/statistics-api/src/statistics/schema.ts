import { z } from 'zod';

/** Límites de entrada: el costo de la API crece con el tamaño, así que se acotan. */
export interface InputLimits {
  /** Máximo de matrices por petición. */
  maxMatrices: number;
  /** Máximo de filas y de columnas por matriz. */
  maxDimension: number;
}

const finiteNumber = z
  .number({ error: 'Debe ser un número' })
  .finite('Debe ser un número finito');

/**
 * Construye el esquema del cuerpo de POST /api/v1/statistics con los límites
 * configurados. Es una función y no una constante para que subir un límite sea
 * cambiar una variable de entorno, no editar código.
 */
export function createStatisticsBodySchema({ maxMatrices, maxDimension }: InputLimits) {
  const row = z
    .array(finiteNumber, { error: 'Cada fila debe ser un arreglo de números' })
    .min(1, 'Las filas no pueden estar vacías')
    .max(maxDimension, `Máximo ${maxDimension} columnas`);

  const values = z
    .array(row, { error: 'values debe ser un arreglo de filas' })
    .min(1, 'La matriz no puede estar vacía')
    .max(maxDimension, `Máximo ${maxDimension} filas`)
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

  return z.strictObject(
    {
      matrices: z
        .array(matrix, { error: 'matrices debe ser un arreglo' })
        .min(1, 'Se requiere al menos una matriz')
        .max(maxMatrices, `Máximo ${maxMatrices} matrices`),
    },
    { error: 'El cuerpo debe ser un objeto con la propiedad matrices' },
  );
}

/** Cuerpo ya validado. */
export type StatisticsBody = z.infer<ReturnType<typeof createStatisticsBodySchema>>;
