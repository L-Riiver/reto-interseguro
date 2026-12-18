import { describe, expect, it } from 'vitest';
import { DEFAULT_DIAGONAL_TOLERANCE } from '../src/config.ts';
import { computeStatistics, hasFiniteStatistics } from '../src/statistics/computeStatistics.ts';
import type { NamedMatrix } from '../src/statistics/computeStatistics.ts';
import { isDiagonal } from '../src/statistics/isDiagonal.ts';

// Pruebas unitarias de src/statistics/. Solo cubren contratos de
// docs/especificacion.md (2.4 y 5) y docs/decisiones.md (D8 y D9).

const TOLERANCE = 1e-9;

function named(name: string, values: number[][]): NamedMatrix {
  return { name, values };
}

describe('computeStatistics: casos básicos', () => {
  it('calcula todo sobre una matriz de un solo elemento', () => {
    // STAT-001
    // Arrange
    const matrices = [named('A', [[5]])];

    // Act
    const result = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(result.global).toEqual({ max: 5, min: 5, average: 5, sum: 5, count: 1 });
    expect(result.byMatrix).toEqual([
      { name: 'A', rows: 1, columns: 1, max: 5, min: 5, average: 5, sum: 5, isDiagonal: true },
    ]);
  });

  it('maneja valores negativos en máximo, mínimo, suma y promedio', () => {
    // STAT-001
    // Arrange
    const matrices = [named('N', [[-1, -2], [-3, -4]])];

    // Act
    const { global, byMatrix } = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(global).toEqual({ max: -1, min: -4, average: -2.5, sum: -10, count: 4 });
    expect(byMatrix[0]).toMatchObject({ max: -1, min: -4, average: -2.5, sum: -10 });
  });

  it('el máximo y el mínimo con signos mezclados no se confunden con el valor 0 inicial', () => {
    // STAT-001
    // Arrange: todos positivos, así que min no puede ser 0; todos negativos, así que max no puede ser 0.
    const positives = [named('P', [[3, 7], [5, 9]])];
    const negatives = [named('N', [[-3, -7], [-5, -9]])];

    // Act
    const p = computeStatistics(positives, TOLERANCE).global;
    const n = computeStatistics(negatives, TOLERANCE).global;

    // Assert
    expect([p.min, p.max]).toEqual([3, 9]);
    expect([n.min, n.max]).toEqual([-9, -3]);
  });

  it('el promedio global es suma entre total de elementos, no el promedio de promedios', () => {
    // STAT-001
    // Arrange: A tiene 3 elementos (promedio 2) y B uno (promedio 10).
    const matrices = [named('A', [[1, 2, 3]]), named('B', [[10]])];

    // Act
    const { global } = computeStatistics(matrices, TOLERANCE);

    // Assert: 16 / 4 = 4. El promedio de promedios daría (2 + 10) / 2 = 6.
    expect(global.sum).toBe(16);
    expect(global.count).toBe(4);
    expect(global.average).toBe(4);
  });

  it('global y byMatrix coinciden entre sí con varias matrices', () => {
    // STAT-001
    // Arrange
    const matrices = [
      named('Q', [[1, -2], [3, 4]]),
      named('R', [[5, 6, 7]]),
      named('S', [[-8], [9]]),
    ];

    // Act
    const { global, byMatrix } = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(byMatrix.map((m) => m.name)).toEqual(['Q', 'R', 'S']);
    expect(byMatrix.map((m) => [m.rows, m.columns])).toEqual([[2, 2], [1, 3], [2, 1]]);
    expect(global.sum).toBe(byMatrix.reduce((total, m) => total + m.sum, 0));
    expect(global.max).toBe(Math.max(...byMatrix.map((m) => m.max)));
    expect(global.min).toBe(Math.min(...byMatrix.map((m) => m.min)));
    expect(global.count).toBe(4 + 3 + 2);
    expect(global.average).toBe(global.sum / global.count);
  });
});

describe('computeStatistics: suma Kahan-Neumaier', () => {
  const orders: [string, number[][]][] = [
    ['grande, pequeño, grande opuesto, pequeño', [[1e16, 1], [-1e16, 2]]],
    ['pequeños primero, grandes al final', [[1, 2], [1e16, -1e16]]],
  ];

  it.each(orders)('conserva la precisión con magnitudes mezcladas: %s', (_label, values) => {
    // STAT-002
    // Arrange: una suma ingenua da 2 en el primer orden; el resultado exacto es 3.
    const naive = values.flat().reduce((total, v) => total + v, 0);

    // Act
    const { global, byMatrix } = computeStatistics([named('K', values)], TOLERANCE);

    // Assert
    if (values[0]![0] === 1e16) expect(naive).toBe(2); // la prueba solo vale si la suma ingenua falla
    expect(global.sum).toBe(3);
    expect(byMatrix[0]!.sum).toBe(3);
    expect(global.average).toBe(0.75);
  });

  it('no pierde muchos sumandos pequeños que siguen a uno grande', () => {
    // STAT-002
    // Arrange: 1e16 + diez veces 1. Sumando de a uno, cada 1 se pierde (1e16 + 1 = 1e16).
    const values = [[1e16, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]];

    // Act
    const { global } = computeStatistics([named('K', values)], TOLERANCE);

    // Assert
    expect(global.sum).toBe(10_000_000_000_000_010);
  });

  it('compensa también el acumulado global entre matrices distintas', () => {
    // STAT-002
    // Arrange: ninguna matriz suma 3 por sí sola; el total global sí.
    const matrices = [named('A', [[1e16, 1]]), named('B', [[-1e16, 2]])];

    // Act
    const { global } = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(global.sum).toBe(3);
  });
});

describe('isDiagonal y matrices diagonales', () => {
  it('reconoce una matriz cuadrada diagonal exacta', () => {
    // STAT-003
    // Arrange
    const values = [[2, 0, 0], [0, -3, 0], [0, 0, 4]];

    // Act
    const result = computeStatistics([named('D', values)], TOLERANCE);

    // Assert
    expect(isDiagonal(values, TOLERANCE)).toBe(true);
    expect(result.byMatrix[0]!.isDiagonal).toBe(true);
    expect(result.anyDiagonal).toBe(true);
    expect(result.diagonalMatrices).toEqual(['D']);
  });

  it('acepta ruido de 1e-17 fuera de la diagonal por tolerancia relativa', () => {
    // STAT-003
    // Arrange: ruido de punto flotante como el que deja una QR.
    const values = [[2, 1e-17], [-1e-17, 3]];

    // Act
    const result = computeStatistics([named('N', values)], TOLERANCE);

    // Assert
    expect(isDiagonal(values, TOLERANCE)).toBe(true);
    expect(result.diagonalMatrices).toEqual(['N']);
  });

  it('rechaza una matriz cuadrada con un valor fuera de tolerancia', () => {
    // STAT-003
    // Arrange
    const values = [[1, 1e-3], [0, 1]];

    // Act
    const result = computeStatistics([named('X', values)], TOLERANCE);

    // Assert
    expect(isDiagonal(values, TOLERANCE)).toBe(false);
    expect(result.byMatrix[0]!.isDiagonal).toBe(false);
    expect(result.anyDiagonal).toBe(false);
    expect(result.diagonalMatrices).toEqual([]);
  });

  it('la tolerancia es relativa: el mismo valor fuera de la diagonal depende del máximo absoluto', () => {
    // STAT-003
    // Arrange: 1e-4 fuera de la diagonal. Con diagonal 1e6 el umbral es 1e-9 * 1e6 = 1e-3.
    const small = [[1, 1e-4], [0, 1]];
    const large = [[1e6, 1e-4], [0, 1e6]];

    // Act
    const smallIsDiagonal = isDiagonal(small, TOLERANCE);
    const largeIsDiagonal = isDiagonal(large, TOLERANCE);

    // Assert
    expect(smallIsDiagonal).toBe(false);
    expect(largeIsDiagonal).toBe(true);
  });

  it('con valores menores que 1 el umbral es la tolerancia absoluta, no tolerancia * maxAbs', () => {
    // STAT-003
    // Arrange: maxAbs 0.5 y fuera de la diagonal 8e-10. Con piso max(1, maxAbs) el umbral es
    // 1e-9 y la matriz es diagonal; sin el piso sería 5e-10 y dejaría de serlo. Es el caso de
    // una Q de una QR, cuyos valores no pasan de 1.
    const values = [[0.5, 8e-10], [0, 0.5]];

    // Act
    const result = isDiagonal(values, TOLERANCE);

    // Assert
    expect(result).toBe(true);
  });

  it('el umbral es inclusivo: un valor exactamente igual a tolerancia * max(1, maxAbs) es diagonal', () => {
    // STAT-003
    // Arrange: tolerancia 0.5, maxAbs 2, umbral 1. Todos los números son exactos en binario.
    const atThreshold = [[2, 1], [0, 2]];
    const overThreshold = [[2, 1.5], [0, 2]];

    // Act
    const at = isDiagonal(atThreshold, 0.5);
    const over = isDiagonal(overThreshold, 0.5);

    // Assert
    expect(at).toBe(true);
    expect(over).toBe(false);
  });

  const rectangular: [string, number[][], boolean][] = [
    ['2x3 con ceros fuera de i == j', [[1, 0, 0], [0, 2, 0]], true],
    ['3x2 con ceros fuera de i == j', [[1, 0], [0, 2], [0, 0]], true],
    ['2x3 con un valor fuera de la diagonal', [[1, 0, 7], [0, 2, 0]], false],
    ['3x2 con un valor fuera de la diagonal', [[1, 0], [0, 2], [0, 5]], false],
  ];

  it.each(rectangular)('matriz rectangular %s', (_label, values, expected) => {
    // STAT-003
    // Arrange
    const matrices = [named('Rect', values)];

    // Act
    const result = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(isDiagonal(values, TOLERANCE)).toBe(expected);
    expect(result.byMatrix[0]!.isDiagonal).toBe(expected);
    expect(result.anyDiagonal).toBe(expected);
  });

  it('la matriz cero es diagonal', () => {
    // STAT-003
    // Arrange
    const values = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

    // Act
    const result = computeStatistics([named('Z', values)], TOLERANCE);

    // Assert
    expect(isDiagonal(values, TOLERANCE)).toBe(true);
    expect(result.diagonalMatrices).toEqual(['Z']);
    expect(result.global).toEqual({ max: 0, min: 0, average: 0, sum: 0, count: 9 });
  });

  it('con varias matrices, diagonalMatrices lista solo las diagonales y en el orden recibido', () => {
    // STAT-003
    // Arrange
    const matrices = [
      named('D', [[1, 0], [0, 2]]),
      named('X', [[1, 5], [0, 2]]),
      named('R', [[1, 0, 0], [0, 2, 0]]),
      named('Z', [[0, 0], [0, 0]]),
    ];

    // Act
    const result = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(result.byMatrix.map((m) => m.isDiagonal)).toEqual([true, false, true, true]);
    expect(result.diagonalMatrices).toEqual(['D', 'R', 'Z']);
    expect(result.anyDiagonal).toBe(true);
  });

  it('usa la tolerancia por defecto de 1e-9 cuando no se indica una', () => {
    // STAT-003
    // Arrange
    const justInside = [[1, 5e-10], [0, 1]];
    const justOutside = [[1, 5e-9], [0, 1]];

    // Act
    const inside = computeStatistics([named('A', justInside)]).byMatrix[0]!.isDiagonal;
    const outside = computeStatistics([named('B', justOutside)]).byMatrix[0]!.isDiagonal;

    // Assert
    expect(DEFAULT_DIAGONAL_TOLERANCE).toBe(1e-9);
    expect(inside).toBe(true);
    expect(outside).toBe(false);
  });

  it('una tolerancia mayor reclasifica la matriz', () => {
    // STAT-003
    // Arrange
    const values = [[1, 1e-4], [0, 1]];

    // Act
    const strict = computeStatistics([named('A', values)], 1e-9).byMatrix[0]!.isDiagonal;
    const loose = computeStatistics([named('A', values)], 1e-3).byMatrix[0]!.isDiagonal;

    // Assert
    expect(strict).toBe(false);
    expect(loose).toBe(true);
  });
});

describe('hasFiniteStatistics: desborde de float64', () => {
  it('detecta una suma que desborda aunque cada valor sea finito', () => {
    // STAT-004
    // Arrange: 1.7e308 es finito, 1.7e308 + 1.7e308 no cabe en float64.
    const matrices = [named('Big', [[1.7e308, 1.7e308]])];

    // Act
    const stats = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(hasFiniteStatistics(stats)).toBe(false);
  });

  it('detecta un desborde que solo ocurre en la suma global entre matrices', () => {
    // STAT-004
    // Arrange: cada matriz suma 1e308 (finito); juntas suman 2e308 (no finito).
    const matrices = [named('A', [[1e308]]), named('B', [[1e308]])];

    // Act
    const stats = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(stats.byMatrix.every((m) => Number.isFinite(m.sum))).toBe(true);
    expect(Number.isFinite(stats.global.sum)).toBe(false);
    expect(hasFiniteStatistics(stats)).toBe(false);
  });

  it('detecta el desborde negativo', () => {
    // STAT-004
    // Arrange
    const matrices = [named('Neg', [[-1.7e308, -1.7e308]])];

    // Act
    const stats = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(hasFiniteStatistics(stats)).toBe(false);
  });

  it('no marca como desborde un valor extremo que sí cabe', () => {
    // STAT-004
    // Arrange: cada matriz está cerca del límite, pero se anulan entre sí en el total global.
    const matrices = [named('Max', [[1.7e308]]), named('Opposite', [[-1.7e308]])];

    // Act
    const stats = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(hasFiniteStatistics(stats)).toBe(true);
    expect(stats.byMatrix[0]!.sum).toBe(1.7e308);
    expect(stats.global.sum).toBe(0);
  });

  it('una matriz normal tiene todas las estadísticas finitas', () => {
    // STAT-004
    // Arrange
    const matrices = [named('A', [[1, 2], [3, 4]])];

    // Act
    const stats = computeStatistics(matrices, TOLERANCE);

    // Assert
    expect(hasFiniteStatistics(stats)).toBe(true);
  });
});
