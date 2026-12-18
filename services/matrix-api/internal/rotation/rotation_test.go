package rotation_test

import (
	"math"
	"slices"
	"testing"

	"matrix-api/internal/matrix"
	"matrix-api/internal/rotation"
)

// Pruebas de la rotación geométrica (docs/especificacion.md 2.2 y D2).
// La fórmula del enunciado, para m x n a 90° horario, es
// rotada[j][m-1-i] = original[i][j] con resultado n x m.

// shapes cubre cuadradas, rectangulares en ambos sentidos, fila, columna y 1x1.
var shapes = [][2]int{{1, 1}, {1, 5}, {5, 1}, {2, 3}, {3, 2}, {4, 4}, {3, 7}, {7, 3}}

// build crea una matriz de rows x cols con todos los valores distintos,
// negativos y fraccionarios: una celda mal ubicada nunca coincide por azar.
func build(rows, cols int) matrix.Matrix {
	m := matrix.New(rows, cols)
	for i := range rows {
		for j := range cols {
			m.Set(i, j, float64(i*cols+j+1)*1.5-7.25)
		}
	}
	return m
}

// mustRotate gira y falla la prueba si Rotate devuelve error.
func mustRotate(t *testing.T, a matrix.Matrix, degrees int) matrix.Matrix {
	t.Helper()
	out, err := rotation.Rotate(a, degrees)
	if err != nil {
		t.Fatalf("Rotate(%dx%d, %d) devolvió error: %v", a.Rows, a.Cols, degrees, err)
	}
	return out
}

// identical compara forma y bits de cada elemento: "exacta" significa que la
// rotación solo mueve valores, nunca los recalcula.
func identical(a, b matrix.Matrix) bool {
	return a.Rows == b.Rows && a.Cols == b.Cols &&
		slices.EqualFunc(a.Data, b.Data, func(x, y float64) bool {
			return math.Float64bits(x) == math.Float64bits(y)
		})
}

func TestRotate_NinetyDegrees(t *testing.T) {
	t.Run("rotates_a_2x3_matrix_into_the_exact_3x2_clockwise_result", func(t *testing.T) { // ROT-001
		// Arrange
		a := matrix.New(2, 3)
		copy(a.Data, []float64{
			1, 2, 3,
			4, 5, 6,
		})
		want := []float64{
			4, 1,
			5, 2,
			6, 3,
		}

		// Act
		got := mustRotate(t, a, 90)

		// Assert
		if got.Rows != 3 || got.Cols != 2 {
			t.Fatalf("la forma debe ser 3x2, salió %dx%d", got.Rows, got.Cols)
		}
		if !slices.Equal(got.Data, want) {
			t.Errorf("valores = %v, esperaba %v", got.Data, want)
		}
	})

	t.Run("follows_rotated_j_m_minus_1_minus_i_equals_original_i_j_for_every_shape", func(t *testing.T) { // ROT-001
		for _, shape := range shapes {
			m, n := shape[0], shape[1]

			// Arrange
			a := build(m, n)

			// Act
			got := mustRotate(t, a, 90)

			// Assert
			if got.Rows != n || got.Cols != m || len(got.Data) != n*m {
				t.Fatalf("%dx%d: la forma debe ser %dx%d con %d datos, salió %dx%d con %d",
					m, n, n, m, n*m, got.Rows, got.Cols, len(got.Data))
			}
			for i := range m {
				for j := range n {
					if math.Float64bits(got.At(j, m-1-i)) != math.Float64bits(a.At(i, j)) {
						t.Fatalf("%dx%d: rotada[%d][%d] = %v, esperaba original[%d][%d] = %v",
							m, n, j, m-1-i, got.At(j, m-1-i), i, j, a.At(i, j))
					}
				}
			}
		}
	})

	t.Run("the_default_degrees_constant_is_90", func(t *testing.T) { // ROT-001
		// Arrange
		a := build(2, 3)

		// Act
		got := mustRotate(t, a, rotation.DefaultDegrees)

		// Assert
		if !identical(got, mustRotate(t, a, 90)) {
			t.Errorf("DefaultDegrees = %d no equivale a 90", rotation.DefaultDegrees)
		}
	})
}

func TestRotate_AlgebraicProperties(t *testing.T) {
	t.Run("180_equals_two_90_rotations_exactly", func(t *testing.T) { // ROT-002
		for _, shape := range shapes {
			// Arrange
			a := build(shape[0], shape[1])

			// Act
			direct := mustRotate(t, a, 180)
			twice := mustRotate(t, mustRotate(t, a, 90), 90)

			// Assert
			if !identical(direct, twice) {
				t.Errorf("%dx%d: 180° = %v y 2x90° = %v", shape[0], shape[1], direct.Data, twice.Data)
			}
		}
	})

	t.Run("270_equals_three_90_rotations_exactly", func(t *testing.T) { // ROT-002
		for _, shape := range shapes {
			// Arrange
			a := build(shape[0], shape[1])

			// Act
			direct := mustRotate(t, a, 270)
			thrice := mustRotate(t, mustRotate(t, mustRotate(t, a, 90), 90), 90)

			// Assert
			if !identical(direct, thrice) {
				t.Errorf("%dx%d: 270° = %v y 3x90° = %v", shape[0], shape[1], direct.Data, thrice.Data)
			}
		}
	})

	t.Run("four_90_rotations_return_the_exact_original", func(t *testing.T) { // ROT-002
		for _, shape := range shapes {
			// Arrange
			a := build(shape[0], shape[1])

			// Act
			got := a
			for range 4 {
				got = mustRotate(t, got, 90)
			}

			// Assert
			if !identical(got, a) {
				t.Errorf("%dx%d: tras 4 giros salió %dx%d %v, esperaba %v",
					shape[0], shape[1], got.Rows, got.Cols, got.Data, a.Data)
			}
		}
	})

	t.Run("a_1x1_matrix_is_the_same_for_every_valid_angle", func(t *testing.T) { // ROT-002
		// Arrange
		a := build(1, 1)

		for _, degrees := range []int{90, 180, 270} {
			// Act
			got := mustRotate(t, a, degrees)

			// Assert
			if !identical(got, a) {
				t.Errorf("%d°: salió %v, esperaba %v", degrees, got.Data, a.Data)
			}
		}
	})

	t.Run("the_input_is_not_modified_and_the_result_does_not_share_its_memory", func(t *testing.T) { // ROT-002
		for _, degrees := range []int{90, 180, 270} {
			// Arrange
			a := build(3, 4)
			snapshot := a.Clone()

			// Act
			got := mustRotate(t, a, degrees)
			got.Data[0] = math.Pi // escribir en el resultado no debe llegar a la entrada

			// Assert
			if !identical(a, snapshot) {
				t.Errorf("%d°: la entrada cambió: %v, era %v", degrees, a.Data, snapshot.Data)
			}
		}
	})
}

func TestRotate_InvalidAngles(t *testing.T) {
	t.Run("angles_other_than_90_180_270_return_a_controlled_error_and_no_matrix", func(t *testing.T) { // ROT-002
		cases := []int{0, 1, 45, 89, 91, 135, 360, 450, -90, -180, -270, math.MaxInt, math.MinInt}
		for _, degrees := range cases {
			// Arrange
			a := build(2, 3)

			// Act
			got, err := rotation.Rotate(a, degrees)

			// Assert
			if err == nil {
				t.Errorf("%d°: debía devolver error y devolvió %dx%d", degrees, got.Rows, got.Cols)
				continue
			}
			if got.Rows != 0 || got.Cols != 0 || got.Data != nil {
				t.Errorf("%d°: con error no debe devolver matriz, salió %dx%d", degrees, got.Rows, got.Cols)
			}
			if err.Error() == "" {
				t.Errorf("%d°: el error no tiene mensaje", degrees)
			}
		}
	})
}
