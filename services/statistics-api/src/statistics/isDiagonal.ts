/**
 * Decide si una matriz es diagonal a partir de dos acumulados que ya se
 * calcularon al recorrerla. Así computeStatistics no necesita una segunda pasada.
 *
 * El umbral es relativo (tolerance * max(1, maxAbs)): una matriz con valores
 * enormes tolera más ruido absoluto, y una con valores pequeños no se vuelve
 * "diagonal" por error. La matriz cero cumple siempre.
 *
 * @param maxOffDiagonalAbs Mayor valor absoluto entre los elementos con i distinto de j.
 * @param maxAbs Mayor valor absoluto de toda la matriz.
 * @param tolerance Tolerancia relativa positiva.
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
