/**
 * Decide si una matriz es diagonal a partir de dos acumulados que ya se
 * calcularon al recorrerla. Así computeStatistics no necesita una segunda pasada.
 *
 * La fórmula `maxOff <= tolerance * max(1, maxAbs)` escala el umbral en matrices
 * grandes y fija un piso absoluto igual a `tolerance`. Ese piso absorbe el ruido
 * de punto flotante en matrices cercanas a cero (como la salida de una QR), pero
 * implica un compromiso: una matriz cuyos valores sean todos menores o iguales a
 * `tolerance` (por ejemplo, todos `1e-10` con tolerancia `1e-9`) se considera
 * diagonal. La matriz cero cumple siempre.
 *
 * @param maxOffDiagonalAbs Mayor valor absoluto entre los elementos con i distinto de j.
 * @param maxAbs Mayor valor absoluto de toda la matriz.
 * @param tolerance Tolerancia positiva (relativa sobre maxAbs, con piso absoluto en 1).
 */
export function isDiagonalFromAbs(
  maxOffDiagonalAbs: number,
  maxAbs: number,
  tolerance: number,
): boolean {
  return maxOffDiagonalAbs <= tolerance * Math.max(1, maxAbs);
}

/**
 * Versión autónoma para una sola matriz (rectangulares incluidas). Hace una
 * única pasada y reutiliza {@link isDiagonalFromAbs} para mantener una sola regla.
 */
export function isDiagonal(values: number[][], tolerance: number): boolean {
  let maxAbs = 0;
  let maxOffDiagonalAbs = 0;
  for (let i = 0; i < values.length; i++) {
    const row = values[i]!;
    for (let j = 0; j < row.length; j++) {
      const abs = Math.abs(row[j]!);
      if (abs > maxAbs) maxAbs = abs;
      if (i !== j && abs > maxOffDiagonalAbs) maxOffDiagonalAbs = abs;
    }
  }
  return isDiagonalFromAbs(maxOffDiagonalAbs, maxAbs, tolerance);
}
