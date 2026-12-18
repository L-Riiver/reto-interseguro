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

// pivotNoiseFactor escala el umbral bajo el cual un pivote de R se considera
// ruido de redondeo: max(m, n)·epsilon·‖columna de A‖. Es el mismo criterio de
// rango numérico que usan NumPy y LAPACK, aplicado por columna para que una
// matriz con columnas de escalas muy distintas no pierda pivotes legítimos.
const pivotNoiseFactor = 2.220446049250313e-16 // epsilon de float64

// StepsBytes estima los bytes que ocupan los pasos de RecordSteps para una
// matriz de rows x cols: una copia de R (rows·cols float64) por rotación, con
// como máximo una rotación por elemento bajo la diagonal.
//
// El paquete no impone ningún tope; lo decide quien expone la opción (la API
// HTTP, con un presupuesto de memoria configurable). Se mide en bytes y no en
// filas y columnas porque el costo real crece con el cubo de la dimensión.
func StepsBytes(rows, cols int) int64 {
	k := int64(min(rows-1, cols))
	if k <= 0 {
		return 0
	}
	rotations := k*int64(rows-1) - k*(k-1)/2
	return rotations * int64(rows) * int64(cols) * 8
}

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

// ZeroedPivot registra un pivote de R que valía solo ruido de redondeo y se
// fijó en 0. Ocurre cuando una columna de A depende linealmente de las
// anteriores (rango deficiente).
type ZeroedPivot struct {
	// Index es la posición k del pivote R[k][k], contando desde 0.
	Index int
	// Value es el valor que tenía antes de fijarlo en 0.
	Value float64
}

// Result es la factorización A = Q·R.
type Result struct {
	Q         matrix.Matrix
	R         matrix.Matrix
	Rotations []Rotation
	// ZeroedPivots lista los pivotes que Factorize fijó en 0 por ser ruido.
	// Quien responde al cliente debe informarlo: el resultado fue modificado.
	ZeroedPivots []ZeroedPivot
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
// Salida:
//   - R y Q no contienen -0: todo cero es +0 (ver cleanZeros).
//   - Un pivote de R que sea solo ruido de redondeo se fija en 0 y se registra
//     en Result.ZeroedPivots (ver zeroNoisePivots).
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
	zeroed := zeroNoisePivots(a, r)

	q := qt.Transpose()
	cleanZeros(q)
	cleanZeros(r)
	if opts.Reduced {
		k := min(m, n)
		q = q.SubMatrix(m, k)
		r = r.SubMatrix(k, n)
	}

	return Result{Q: q, R: r, Rotations: rotations, ZeroedPivots: zeroed}
}

// snapshot copia r para un paso registrado, sin -0.
func snapshot(r matrix.Matrix) matrix.Matrix {
	c := r.Clone()
	cleanZeros(c)
	return c
}

// cleanZeros reemplaza todo -0 por +0, en el lugar.
//
// Niega filas enteras (normalizeSigns) y por eso aparece -0 en ceros que ya
// estaban anulados. Para los números es lo mismo, pero se imprimiría "-0" y
// hay que decidir el signo en un solo sitio: aquí, no en cada consumidor.
func cleanZeros(m matrix.Matrix) {
	for i, v := range m.Data {
		if v == 0 {
			m.Data[i] = 0
		}
	}
}

// zeroNoisePivots fija en 0 los pivotes de R que son solo ruido de redondeo y
// devuelve cuáles cambió. Debe llamarse con la diagonal ya normalizada (>= 0).
//
// Con columnas dependientes, la teoría da R[k][k] = 0 pero el cálculo deja
// un residuo como 2.2e-16 que parece un pivote real. Un pivote es ruido si
// no supera max(m, n)·epsilon·‖columna k de A‖. El cambio es del tamaño del
// error de redondeo que ya tenía el resultado, así que Q·R sigue igualando A.
func zeroNoisePivots(a, r matrix.Matrix) []ZeroedPivot {
	var zeroed []ZeroedPivot
	factor := float64(max(a.Rows, a.Cols)) * pivotNoiseFactor
	for k := 0; k < min(r.Rows, r.Cols); k++ {
		pivot := r.At(k, k)
		if pivot == 0 {
			continue
		}
		var norm float64
		for i := range a.Rows {
			norm = math.Hypot(norm, a.At(i, k))
		}
		if pivot <= factor*norm {
			zeroed = append(zeroed, ZeroedPivot{Index: k, Value: pivot})
			r.Set(k, k, 0)
		}
	}
	return zeroed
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
