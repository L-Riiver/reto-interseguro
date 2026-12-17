import { DEFAULT_DIAGONAL_TOLERANCE } from '../config.ts';
import { isDiagonalFromAbs } from './isDiagonal.ts';

/** Matriz con nombre tal como llega en el cuerpo de la petición. */
export interface NamedMatrix {
  name: string;
  values: number[][];
}

/** Estadísticas de un conjunto de valores. */
export interface BasicStatistics {
  max: number;
  min: number;
  average: number;
  sum: number;
}

/** Estadísticas de una matriz concreta. */
export interface MatrixStatistics extends BasicStatistics {
  name: string;
  rows: number;
  columns: number;
  isDiagonal: boolean;
}

/** Resultado completo de {@link computeStatistics}. */
export interface StatisticsResult {
  global: BasicStatistics & { count: number };
  byMatrix: MatrixStatistics[];
  anyDiagonal: boolean;
  diagonalMatrices: string[];
}

/** Suma compensada: guarda el total y el error de redondeo acumulado. */
interface Accumulator {
  sum: number;
  compensation: number;
  max: number;
  min: number;
  count: number;
}

function newAccumulator(): Accumulator {
  return { sum: 0, compensation: 0, max: -Infinity, min: Infinity, count: 0 };
}

/**
 * Suma de Kahan-Neumaier. Una suma ingenua pierde los bits bajos cuando se
 * mezclan magnitudes muy distintas (por ejemplo 1e16 con 1); aquí se guarda
 * aparte lo que se perdió en cada paso y se reinyecta al final. A diferencia
 * de Kahan clásico, también compensa cuando el sumando es mayor que el total.
 */
function add(acc: Accumulator, value: number): void {
  const total = acc.sum + value;
  if (Math.abs(acc.sum) >= Math.abs(value)) {
    acc.compensation += acc.sum - total + value;
  } else {
    acc.compensation += value - total + acc.sum;
  }
  acc.sum = total;
  if (value > acc.max) acc.max = value;
  if (value < acc.min) acc.min = value;
  acc.count++;
}

function result(acc: Accumulator): BasicStatistics {
  const sum = acc.sum + acc.compensation;
  return { max: acc.max, min: acc.min, average: sum / acc.count, sum };
}

/**
 * Calcula estadísticas globales y por matriz en una sola pasada O(N): cada
 * valor actualiza a la vez el acumulado global, el de su matriz y los máximos
 * absolutos que luego deciden si la matriz es diagonal.
 *
 * El promedio es suma / total de elementos, no el promedio de promedios, para
 * que matrices de distinto tamaño pesen según su contenido.
 *
 * @param matrices Matrices no vacías y rectangulares (el esquema ya lo garantiza).
 * @param tolerance Tolerancia relativa para la detección de matrices diagonales.
 */
export function computeStatistics(
  matrices: NamedMatrix[],
  tolerance: number = DEFAULT_DIAGONAL_TOLERANCE,
): StatisticsResult {
  const globalAcc = newAccumulator();
  const byMatrix: MatrixStatistics[] = [];

  for (const matrix of matrices) {
    const acc = newAccumulator();
    let maxAbs = 0;
    let maxOffDiagonalAbs = 0;

    for (let i = 0; i < matrix.values.length; i++) {
      const row = matrix.values[i]!;
      for (let j = 0; j < row.length; j++) {
        const value = row[j]!;
        const abs = Math.abs(value);
        add(acc, value);
        add(globalAcc, value);
        if (abs > maxAbs) maxAbs = abs;
        if (i !== j && abs > maxOffDiagonalAbs) maxOffDiagonalAbs = abs;
      }
    }

    byMatrix.push({
      name: matrix.name,
      rows: matrix.values.length,
      columns: matrix.values[0]!.length,
      ...result(acc),
      isDiagonal: isDiagonalFromAbs(maxOffDiagonalAbs, maxAbs, tolerance),
    });
  }

  const diagonalMatrices = byMatrix.filter((m) => m.isDiagonal).map((m) => m.name);
  return {
    global: { ...result(globalAcc), count: globalAcc.count },
    byMatrix,
    anyDiagonal: diagonalMatrices.length > 0,
    diagonalMatrices,
  };
}

function isFiniteBasic(stats: BasicStatistics): boolean {
  return (
    Number.isFinite(stats.max) &&
    Number.isFinite(stats.min) &&
    Number.isFinite(stats.sum) &&
    Number.isFinite(stats.average)
  );
}

/**
 * Comprueba que todas las estadísticas calculadas sean finitas.
 * Aunque cada entrada sea finita, su suma puede desbordar a Infinity o NaN.
 */
export function hasFiniteStatistics(stats: StatisticsResult): boolean {
  return isFiniteBasic(stats.global) && stats.byMatrix.every(isFiniteBasic);
}
