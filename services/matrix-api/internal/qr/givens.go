// Package qr calcula la factorización QR con rotaciones de Givens.
//
// Cada rotación de Givens gira dos filas para anular un elemento bajo la
// diagonal. Al terminar, la matriz girada es R (triangular superior) y el
// producto de todas las rotaciones es Qᵀ. Así se cumple A = Q·R con Q
// ortogonal. Funciona con matrices de cualquier forma, también anchas.
package qr

import (
	"math"

	"matrix-api/internal/matrix"
)

// MaxStepsDimension es el tamaño máximo recomendado para RecordSteps:
// se guarda una copia de R por rotación, así que la memoria crece rápido.
// El paquete no lo impone; lo valida quien expone la opción (la API HTTP).
const MaxStepsDimension = 10

// Options ajusta la factorización.
type Options struct {
	// Reduced devuelve la QR reducida: Q de m x k y R de k x n, con k = min(m, n).
	Reduced bool
	// RecordSteps guarda cada rotación con el estado de R tras aplicarla.
	// Ver MaxStepsDimension.
	RecordSteps bool
}

// Rotation describe una rotación de Givens aplicada sobre las filas Pivot y Target
// para anular R[Target][Column].
type Rotation struct {
	Pivot  int
	Target int
	Column int
	C      float64
	S      float64
	// RAfter es R justo después de esta rotación. Solo existe si se pidió RecordSteps.
	// Es previo a la normalización de signos, que se aplica una vez al final.
	RAfter matrix.Matrix
}

// Result es la factorización A = Q·R.
type Result struct {
	Q         matrix.Matrix
	R         matrix.Matrix
	Rotations []Rotation
}

// Factorize calcula la QR de a con rotaciones de Givens.
//
// Decisiones de eficiencia:
//   - Nunca se forma la matriz de rotación completa (sería m x m por paso).
//     Cada rotación toca solo dos filas: O(n) sobre R y O(m) sobre Qᵀ.
//   - Se acumula Qᵀ girando sus filas, que son contiguas en memoria, y se
//     traspone una sola vez al final.
//   - Si el elemento ya es cero, no se rota: las matrices dispersas salen más baratas.
//
// Costo: O(m·n·min(m, n)) para R y O(m²·min(m, n)) para Q.
func Factorize(a matrix.Matrix, opts Options) Result {
	m, n := a.Rows, a.Cols
	r := a.Clone()
	qt := matrix.Identity(m)

	var rotations []Rotation

	// Por columna, de abajo hacia arriba: cada rotación empuja el valor
	// hacia la fila de arriba hasta que solo queda en la diagonal.
	for col := 0; col < min(m-1, n); col++ {
		for target := m - 1; target > col; target-- {
			b := r.At(target, col)
			if b == 0 {
				continue
			}
			pivot := target - 1
			a := r.At(pivot, col)

			// Hypot evita desbordes y pérdidas al elevar al cuadrado valores extremos.
			h := math.Hypot(a, b)
			c, s := a/h, b/h

			rotateRows(r.Row(pivot)[col:], r.Row(target)[col:], c, s)
			r.Set(target, col, 0) // cero exacto, no un residuo de 1e-17
			rotateRows(qt.Row(pivot), qt.Row(target), c, s)

			if opts.RecordSteps {
				rotations = append(rotations, Rotation{
					Pivot: pivot, Target: target, Column: col, C: c, S: s, RAfter: r.Clone(),
				})
			}
		}
	}

	normalizeSigns(r, qt)

	q := qt.Transpose()
	if opts.Reduced {
		k := min(m, n)
		q = q.SubMatrix(m, k)
		r = r.SubMatrix(k, n)
	}

	return Result{Q: q, R: r, Rotations: rotations}
}

// rotateRows aplica la rotación [c s; -s c] a dos filas, en el lugar.
func rotateRows(top, bottom []float64, c, s float64) {
	for j := range top {
		x, y := top[j], bottom[j]
		top[j] = c*x + s*y
		bottom[j] = -s*x + c*y
	}
}

// normalizeSigns deja la diagonal de R mayor o igual a cero.
//
// La QR es única salvo signos: si se cambia el signo de la fila k de R y de la
// columna k de Q (fila k de Qᵀ), el producto no cambia. Con diagonal positiva
// el resultado es único para matrices de rango completo y comparable con
// cualquier otra implementación.
func normalizeSigns(r, qt matrix.Matrix) {
	for k := 0; k < min(r.Rows, r.Cols); k++ {
		if r.At(k, k) >= 0 {
			continue
		}
		negate(r.Row(k))
		negate(qt.Row(k))
	}
}

// negate cambia el signo de una fila en el lugar.
func negate(row []float64) {
	for j, v := range row {
		row[j] = -v
	}
}
