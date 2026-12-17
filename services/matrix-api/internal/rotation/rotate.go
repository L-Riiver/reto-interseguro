// Package rotation gira una matriz 90, 180 o 270 grados en sentido horario.
package rotation

import (
	"fmt"

	"matrix-api/internal/matrix"
)

// DefaultDegrees es el giro cuando no se indica otro.
const DefaultDegrees = 90

// Rotate devuelve una matriz nueva girada en sentido horario.
// Cada elemento se copia una vez a su posición final: O(m·n).
//
// Para una matriz de m x n:
//
//	90°:  rotada[j][m-1-i]     = original[i][j]  (resultado n x m)
//	180°: rotada[m-1-i][n-1-j] = original[i][j]  (resultado m x n)
//	270°: rotada[n-1-j][i]     = original[i][j]  (resultado n x m)
func Rotate(a matrix.Matrix, degrees int) (matrix.Matrix, error) {
	m, n := a.Rows, a.Cols

	var out matrix.Matrix
	var target func(i, j int) (int, int)
	switch degrees {
	case 90:
		out = matrix.New(n, m)
		target = func(i, j int) (int, int) { return j, m - 1 - i }
	case 180:
		out = matrix.New(m, n)
		target = func(i, j int) (int, int) { return m - 1 - i, n - 1 - j }
	case 270:
		out = matrix.New(n, m)
		target = func(i, j int) (int, int) { return n - 1 - j, i }
	default:
		return matrix.Matrix{}, fmt.Errorf("giro no soportado: %d (usa 90, 180 o 270)", degrees)
	}

	for i := range m {
		for j := range n {
			ti, tj := target(i, j)
			out.Set(ti, tj, a.At(i, j))
		}
	}
	return out, nil
}
