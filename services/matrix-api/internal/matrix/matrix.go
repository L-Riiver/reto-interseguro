// Package matrix define la matriz densa que usan la QR y la rotación,
// y cómo se lee y valida desde JSON.
package matrix

import "math"

// Matrix es una matriz densa de Rows x Cols guardada por filas en un solo slice.
//
// Un slice plano, en lugar de [][]float64, da una sola reserva de memoria y
// filas contiguas: las rotaciones de Givens recorren filas, así que el acceso
// es secuencial y aprovecha la caché.
type Matrix struct {
	Rows int
	Cols int
	Data []float64
}

// New crea una matriz de ceros de rows x cols.
func New(rows, cols int) Matrix {
	return Matrix{Rows: rows, Cols: cols, Data: make([]float64, rows*cols)}
}

// Identity crea la identidad de n x n.
func Identity(n int) Matrix {
	m := New(n, n)
	for i := range n {
		m.Data[i*n+i] = 1
	}
	return m
}

// At devuelve el elemento de la fila i y columna j.
func (m Matrix) At(i, j int) float64 {
	return m.Data[i*m.Cols+j]
}

// Set asigna el elemento de la fila i y columna j.
func (m Matrix) Set(i, j int, value float64) {
	m.Data[i*m.Cols+j] = value
}

// Row devuelve la fila i como subslice: modificarla modifica la matriz.
func (m Matrix) Row(i int) []float64 {
	return m.Data[i*m.Cols : (i+1)*m.Cols]
}

// Clone devuelve una copia independiente.
func (m Matrix) Clone() Matrix {
	data := make([]float64, len(m.Data))
	copy(data, m.Data)
	return Matrix{Rows: m.Rows, Cols: m.Cols, Data: data}
}

// Transpose devuelve la traspuesta.
func (m Matrix) Transpose() Matrix {
	t := New(m.Cols, m.Rows)
	for i := range m.Rows {
		for j := range m.Cols {
			t.Data[j*t.Cols+i] = m.Data[i*m.Cols+j]
		}
	}
	return t
}

// Mul devuelve el producto m·other. Supone dimensiones compatibles;
// solo se usa internamente con matrices que la QR garantiza compatibles.
func (m Matrix) Mul(other Matrix) Matrix {
	out := New(m.Rows, other.Cols)
	for i := range m.Rows {
		outRow := out.Row(i)
		for k := range m.Cols {
			a := m.Data[i*m.Cols+k]
			if a == 0 {
				continue
			}
			otherRow := other.Row(k)
			for j := range other.Cols {
				outRow[j] += a * otherRow[j]
			}
		}
	}
	return out
}

// SubMatrix copia las filas [0, rows) y columnas [0, cols).
func (m Matrix) SubMatrix(rows, cols int) Matrix {
	out := New(rows, cols)
	for i := range rows {
		copy(out.Row(i), m.Data[i*m.Cols:i*m.Cols+cols])
	}
	return out
}

// FrobeniusDistance devuelve ||m - other||F. Supone dimensiones iguales.
//
// Se acumula con math.Hypot en lugar de sumar cuadrados: con valores desde
// 1e155 el cuadrado ya desborda a +Inf y la norma saldría infinita.
func (m Matrix) FrobeniusDistance(other Matrix) float64 {
	var norm float64
	for i, v := range m.Data {
		norm = math.Hypot(norm, v-other.Data[i])
	}
	return norm
}

// FrobeniusNorm devuelve ||m||F, sin desbordes por la misma razón.
func (m Matrix) FrobeniusNorm() float64 {
	var norm float64
	for _, v := range m.Data {
		norm = math.Hypot(norm, v)
	}
	return norm
}

// AllFinite indica si ningún elemento es NaN ni infinito.
// JSON no puede representar esos valores, así que se revisa antes de responder.
func (m Matrix) AllFinite() bool {
	for _, v := range m.Data {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return false
		}
	}
	return true
}

// ToRows convierte la matriz al formato JSON de array de arrays.
// Convierte -0 en 0: es el mismo número, pero en JSON se vería como "-0".
func (m Matrix) ToRows() [][]float64 {
	rows := make([][]float64, m.Rows)
	for i := range m.Rows {
		row := make([]float64, m.Cols)
		for j, v := range m.Row(i) {
			if v == 0 {
				v = 0
			}
			row[j] = v
		}
		rows[i] = row
	}
	return rows
}
