package qr_test

// Pruebas de la factorización QR por rotaciones de Givens.
//
// Solo cubren contratos confirmados en docs/especificacion.md (2.1, 2.4 y 5),
// docs/decisiones.md (D3, D7 y D9) y docs/avance.md. Lo que el código hace pero
// los documentos no fijan (por ejemplo, el signo de los ceros de R antes de
// serializar) no se afirma aquí: está en la lista "pendiente de decisión".
//
// Fuera del alcance de este paquete, y por eso sin prueba aquí:
//   - El rechazo de includeSteps en matrices mayores de 10x10 lo hace el handler
//     (httpapi), porque qr.Factorize no valida ni devuelve error.
//   - La respuesta 422 ante valores no finitos también es del handler. Aquí se
//     prueba la señal que ese handler usa para decidirla.

import (
	"math"
	"math/rand/v2"
	"testing"

	"gonum.org/v1/gonum/mat"

	"matrix-api/internal/matrix"
	"matrix-api/internal/qr"
)

const (
	// tol acota reconstrucción y ortogonalidad. Los errores reales son del orden
	// de 1e-16; 1e-12 deja margen sin esconder fallos.
	tol = 1e-12
	// valueTol compara valores de R contra valores conocidos o contra gonum.
	valueTol = 1e-9
)

// factorCase es una matriz de entrada con nombre. wantR es opcional: solo se
// llena con resultados verificados a mano, únicos porque la diagonal es >= 0.
type factorCase struct {
	name  string
	rows  [][]float64
	wantR [][]float64
}

// shapeCases son las formas de QR-001.
var shapeCases = []factorCase{
	{name: "1x1", rows: [][]float64{{5}}, wantR: [][]float64{{5}}},
	{name: "1xn_row", rows: [][]float64{{1, 2, 3}}, wantR: [][]float64{{1, 2, 3}}},
	{name: "mx1_column", rows: [][]float64{{3}, {4}}, wantR: [][]float64{{5}, {0}}},
	{
		name:  "square_3x3",
		rows:  [][]float64{{12, -51, 4}, {6, 167, -68}, {-4, 24, -41}},
		wantR: [][]float64{{14, 21, -14}, {0, 175, -70}, {0, 0, 35}},
	},
	{name: "tall_4x2", rows: [][]float64{{1, 2}, {3, 4}, {5, 6}, {7, 8}}},
	{name: "tall_5x3", rows: [][]float64{{2, -1, 0}, {1, 3, 4}, {0, 5, -2}, {7, 1, 1}, {-3, 2, 6}}},
	{name: "wide_2x4", rows: [][]float64{{1, 2, 3, 4}, {5, 6, 7, 9}}},
	{name: "wide_3x5", rows: [][]float64{{2, 0, 1, -1, 4}, {1, 3, -2, 5, 0}, {0, 1, 6, 2, -3}}},
}

// specialCases son los casos especiales y de borde numérico de QR-002.
var specialCases = []factorCase{
	{name: "zero_3x3", rows: [][]float64{{0, 0, 0}, {0, 0, 0}, {0, 0, 0}}},
	{name: "identity_3x3", rows: [][]float64{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}},
	{name: "upper_triangular_3x3", rows: [][]float64{{2, 1, 3}, {0, 4, 5}, {0, 0, 6}}},
	{name: "rank_deficient_tall_3x2", rows: [][]float64{{1, 2}, {2, 4}, {3, 6}}},
	{name: "rank_deficient_square_3x3", rows: [][]float64{{1, 2, 3}, {4, 5, 6}, {7, 8, 9}}},
	{name: "rank_deficient_wide_2x3", rows: [][]float64{{1, 2, 3}, {2, 4, 6}}},
	{name: "negatives_tall_3x2", rows: [][]float64{{-1, -2}, {-3, -4}, {-5, -6}}},
	{name: "negative_diagonal_triangular_2x2", rows: [][]float64{{-3, 1}, {0, -2}}},
	{name: "negative_1x1", rows: [][]float64{{-5}}},
	{name: "large_1e150_tall_3x2", rows: [][]float64{{3e150, 4e150}, {5e150, 6e150}, {1e150, -2e150}}},
	// Con 1e200 el cuadrado ya desborda (1e400): solo pasa si Hypot evita el desborde.
	{name: "large_1e200_tall_3x2", rows: [][]float64{{3e200, 4e200}, {5e200, 6e200}, {1e200, -2e200}}},
	// La norma de la columna (1.41e308) cabe en float64: Hypot la calcula sin desborde.
	{name: "large_1e308_column_2x1_fits", rows: [][]float64{{1e308}, {1e308}}},
}

// TestFactorize_FullModeShapes cubre QR-001: cualquier forma m x n devuelve Q de
// m x m y R de m x n en modo full, también las anchas (m < n).
func TestFactorize_FullModeShapes(t *testing.T) {
	for _, tc := range shapeCases {
		t.Run(tc.name+"_returns_Q_mxm_and_R_mxn", func(t *testing.T) { // QR-001
			// Arrange
			a := fromRows(tc.rows)

			// Act
			res := qr.Factorize(a, qr.Options{})

			// Assert
			assertShape(t, a, res)
			if tc.wantR != nil {
				assertRApprox(t, res.R, tc.wantR)
			}
		})
	}
}

// TestFactorize_SpecialCases cubre QR-002: matrices con comportamiento propio.
func TestFactorize_SpecialCases(t *testing.T) {
	t.Run("zero_matrix_gives_zero_R_identity_Q_and_no_rotations", func(t *testing.T) { // QR-002
		// Arrange
		a := fromRows(findCase(t, "zero_3x3").rows)

		// Act
		res := qr.Factorize(a, qr.Options{RecordSteps: true})

		// Assert
		assertEqual(t, "R", res.R, a)
		assertEqual(t, "Q", res.Q, matrix.Identity(3))
		if len(res.Rotations) != 0 {
			t.Errorf("la matriz cero no necesita rotaciones, salieron %d", len(res.Rotations))
		}
	})

	t.Run("identity_matrix_is_a_fixed_point_without_rotations", func(t *testing.T) { // QR-002
		// Arrange
		a := fromRows(findCase(t, "identity_3x3").rows)

		// Act
		res := qr.Factorize(a, qr.Options{RecordSteps: true})

		// Assert
		assertEqual(t, "R", res.R, matrix.Identity(3))
		assertEqual(t, "Q", res.Q, matrix.Identity(3))
		if len(res.Rotations) != 0 {
			t.Errorf("la identidad no necesita rotaciones, salieron %d", len(res.Rotations))
		}
	})

	t.Run("upper_triangular_input_needs_zero_rotations_and_keeps_R_equal_A", func(t *testing.T) { // QR-002
		// Arrange
		a := fromRows(findCase(t, "upper_triangular_3x3").rows)

		// Act
		res := qr.Factorize(a, qr.Options{RecordSteps: true})

		// Assert
		if len(res.Rotations) != 0 {
			t.Errorf("una triangular superior no necesita rotaciones, salieron %d", len(res.Rotations))
		}
		assertEqual(t, "R", res.R, a)
		assertEqual(t, "Q", res.Q, matrix.Identity(3))
	})

	t.Run("skips_rotation_when_element_below_diagonal_is_already_zero", func(t *testing.T) { // QR-002
		// Arrange: en la columna 0 los dos elementos bajo la diagonal ya son 0,
		// así que la única rotación necesaria anula R[2][1].
		a := fromRows([][]float64{{1, 2}, {0, 3}, {0, 4}})

		// Act
		res := qr.Factorize(a, qr.Options{RecordSteps: true})

		// Assert
		if len(res.Rotations) != 1 {
			t.Fatalf("esperaba 1 rotación, salieron %d", len(res.Rotations))
		}
		if got := res.Rotations[0]; got.Target != 2 || got.Column != 1 {
			t.Errorf("la rotación debía anular R[2][1], anuló R[%d][%d]", got.Target, got.Column)
		}
	})

	t.Run("negative_diagonal_is_flipped_in_R_and_in_matching_Q_column", func(t *testing.T) { // QR-002
		// Arrange
		a := fromRows(findCase(t, "negative_diagonal_triangular_2x2").rows)

		// Act
		res := qr.Factorize(a, qr.Options{})

		// Assert: se invierten las filas 0 y 1 de R y las columnas 0 y 1 de Q.
		assertEqual(t, "R", res.R, fromRows([][]float64{{3, -1}, {0, 2}}))
		assertEqual(t, "Q", res.Q, fromRows([][]float64{{-1, 0}, {0, -1}}))
	})

	t.Run("negative_1x1_flips_sign_into_Q", func(t *testing.T) { // QR-002
		// Arrange
		a := fromRows(findCase(t, "negative_1x1").rows)

		// Act
		res := qr.Factorize(a, qr.Options{})

		// Assert
		assertEqual(t, "R", res.R, fromRows([][]float64{{5}}))
		assertEqual(t, "Q", res.Q, fromRows([][]float64{{-1}}))
	})

	t.Run("rank_deficient_matrices_still_give_finite_Q_and_R", func(t *testing.T) { // QR-002
		for _, name := range []string{"rank_deficient_tall_3x2", "rank_deficient_square_3x3", "rank_deficient_wide_2x3"} {
			// Arrange
			a := fromRows(findCase(t, name).rows)

			// Act
			res := qr.Factorize(a, qr.Options{})

			// Assert
			if !res.Q.AllFinite() || !res.R.AllFinite() {
				t.Errorf("%s: Q o R no son finitas", name)
			}
		}
	})

	t.Run("large_values_keep_checks_finite_and_small_thanks_to_hypot", func(t *testing.T) { // QR-002
		for _, name := range []string{"large_1e150_tall_3x2", "large_1e200_tall_3x2", "large_1e308_column_2x1_fits"} {
			// Arrange
			a := fromRows(findCase(t, name).rows)

			// Act
			res := qr.Factorize(a, qr.Options{})

			// Assert
			if !res.Q.AllFinite() || !res.R.AllFinite() {
				t.Errorf("%s: Q o R no son finitas", name)
			}
			assertReconstruction(t, a, res)
			assertOrthogonality(t, a, res)
		}
	})
}

// TestFactorize_Invariants cubre QR-003: las cuatro invariantes se cumplen en
// todos los casos de QR-001 y QR-002. La quinta comprueba el contrato de D9: el
// -0 no llega a la salida serializada.
func TestFactorize_Invariants(t *testing.T) {
	all := append(append([]factorCase{}, shapeCases...), specialCases...)

	for _, tc := range all {
		t.Run(tc.name, func(t *testing.T) {
			t.Run("reconstruction_QR_equals_A", func(t *testing.T) { // QR-003
				// Arrange
				a := fromRows(tc.rows)

				// Act
				res := qr.Factorize(a, qr.Options{})

				// Assert
				assertReconstruction(t, a, res)
			})

			t.Run("orthogonality_QtQ_is_identity", func(t *testing.T) { // QR-003
				// Arrange
				a := fromRows(tc.rows)

				// Act
				res := qr.Factorize(a, qr.Options{})

				// Assert
				assertOrthogonality(t, a, res)
			})

			t.Run("R_below_diagonal_is_exactly_zero", func(t *testing.T) { // QR-003
				// Arrange
				a := fromRows(tc.rows)

				// Act
				res := qr.Factorize(a, qr.Options{})

				// Assert
				assertExactlyUpperTriangular(t, res.R)
			})

			t.Run("R_diagonal_is_non_negative", func(t *testing.T) { // QR-003
				// Arrange
				a := fromRows(tc.rows)

				// Act
				res := qr.Factorize(a, qr.Options{})

				// Assert
				assertNonNegativeDiagonal(t, res.R)
			})

			t.Run("serialized_R_has_no_negative_zero", func(t *testing.T) { // QR-003
				// Arrange
				a := fromRows(tc.rows)

				// Act
				res := qr.Factorize(a, qr.Options{})

				// Assert
				for i, row := range res.R.ToRows() {
					for j, v := range row {
						if v == 0 && math.Signbit(v) {
							t.Errorf("R[%d][%d] serializado es -0", i, j)
						}
					}
				}
			})
		})
	}
}

// TestFactorize_GonumOracle cubre QR-004: para matrices altas, R coincide con la
// de gonum (Householder) una vez normalizados los signos de su diagonal. Con
// rango completo y diagonal >= 0 la R es única, así que la comparación es exacta
// salvo error de punto flotante.
func TestFactorize_GonumOracle(t *testing.T) {
	type oracleCase struct {
		name string
		a    matrix.Matrix
	}
	cases := []oracleCase{
		{"tall_4x2", fromRows(findCase(t, "tall_4x2").rows)},
		{"tall_5x3", fromRows(findCase(t, "tall_5x3").rows)},
		{"random_tall_3x2", randomMatrix(3, 2, 11)},
		{"random_tall_6x3", randomMatrix(6, 3, 12)},
		{"random_tall_10x4", randomMatrix(10, 4, 13)},
		{"random_tall_25x10", randomMatrix(25, 10, 14)},
		{"random_tall_60x30", randomMatrix(60, 30, 15)},
	}

	for _, tc := range cases {
		t.Run(tc.name+"_R_matches_gonum_after_sign_normalization", func(t *testing.T) { // QR-004
			// Arrange
			want := gonumNormalizedR(tc.a)

			// Act
			res := qr.Factorize(tc.a, qr.Options{})

			// Assert: las n primeras filas de R coinciden con la R de gonum (n x n).
			// Las filas restantes son cero exacto y ya las cubre QR-003.
			assertRApprox(t, res.R, want)
		})
	}
}

// TestFactorize_ExtremeValuesAndSteps cubre QR-005.
func TestFactorize_ExtremeValuesAndSteps(t *testing.T) {
	t.Run("inputs_that_overflow_float64_are_flagged_non_finite", func(t *testing.T) { // QR-005
		// Con 1.7e308 la norma de la columna supera MaxFloat64: Hypot da +Inf,
		// c y s salen 0 y Q y R quedan en ceros finitos pero erróneos. Lo que
		// delata el desborde es que los checks no son finitos.
		cases := []struct {
			name string
			rows [][]float64
		}{
			{"column_2x1", [][]float64{{1.7e308}, {1.7e308}}},
			{"square_2x2", [][]float64{{1.7e308, 1.7e308}, {1.7e308, 1.7e308}}},
			{"mixed_signs_2x2", [][]float64{{-1.7e308, 1.7e308}, {1.7e308, -1.7e308}}},
		}
		for _, tc := range cases {
			// Arrange
			a := fromRows(tc.rows)

			// Act
			res := qr.Factorize(a, qr.Options{})
			flagged := hasNonFiniteSignal(a, res)

			// Assert
			if !flagged {
				t.Errorf("%s: el desborde de float64 debe dejar Q, R o checks no finitos", tc.name)
			}
		}
	})

	t.Run("extreme_values_that_fit_are_not_flagged_non_finite", func(t *testing.T) { // QR-005
		// Un valor extremo que cabe en float64 no debe confundirse con un desborde.
		cases := []struct {
			name string
			rows [][]float64
		}{
			{"single_1.7e308", [][]float64{{1.7e308}}},
			{"column_1e308_norm_1.41e308", [][]float64{{1e308}, {1e308}}},
		}
		for _, tc := range cases {
			// Arrange
			a := fromRows(tc.rows)

			// Act
			res := qr.Factorize(a, qr.Options{})
			flagged := hasNonFiniteSignal(a, res)

			// Assert
			if flagged {
				t.Errorf("%s: Q, R y checks deben ser finitos", tc.name)
			}
		}
	})

	t.Run("max_steps_dimension_is_10", func(t *testing.T) { // QR-005
		// Arrange
		const want = 10

		// Act
		got := qr.MaxStepsDimension

		// Assert
		if got != want {
			t.Errorf("MaxStepsDimension = %d, el contrato fija %d", got, want)
		}
	})

	t.Run("includeSteps_on_10x10_records_rotations_with_10x10_snapshots", func(t *testing.T) { // QR-005
		// Arrange
		a := randomMatrix(10, 10, 21)

		// Act
		res := qr.Factorize(a, qr.Options{RecordSteps: true})

		// Assert
		if len(res.Rotations) == 0 {
			t.Fatal("una matriz densa de 10x10 debe registrar rotaciones")
		}
		for i, rot := range res.Rotations {
			if rot.RAfter.Rows != 10 || rot.RAfter.Cols != 10 {
				t.Fatalf("rotación %d: RAfter es %dx%d, esperaba 10x10", i, rot.RAfter.Rows, rot.RAfter.Cols)
			}
			if rot.Target <= rot.Column || rot.Target >= 10 || rot.Pivot < 0 {
				t.Fatalf("rotación %d: índices fuera de contrato (pivot %d, target %d, column %d)",
					i, rot.Pivot, rot.Target, rot.Column)
			}
		}

		// El último paso es R antes de normalizar signos: triangular exacta y
		// igual a la R final salvo el signo de cada fila.
		last := res.Rotations[len(res.Rotations)-1].RAfter
		assertExactlyUpperTriangular(t, last)
		for i := range 10 {
			for j := range 10 {
				if math.Abs(math.Abs(last.At(i, j))-math.Abs(res.R.At(i, j))) > valueTol {
					t.Fatalf("|RAfter[%d][%d]| = %g difiere de |R[%d][%d]| = %g",
						i, j, math.Abs(last.At(i, j)), i, j, math.Abs(res.R.At(i, j)))
				}
			}
		}
		assertReconstruction(t, a, res)
		assertOrthogonality(t, a, res)
	})
}

// --- ayudas ---

func fromRows(rows [][]float64) matrix.Matrix {
	m := matrix.New(len(rows), len(rows[0]))
	for i, row := range rows {
		copy(m.Row(i), row)
	}
	return m
}

// findCase busca un caso por nombre en las dos tablas.
func findCase(t *testing.T, name string) factorCase {
	t.Helper()
	for _, tc := range shapeCases {
		if tc.name == name {
			return tc
		}
	}
	for _, tc := range specialCases {
		if tc.name == name {
			return tc
		}
	}
	t.Fatalf("no existe el caso %q", name)
	return factorCase{}
}

// randomMatrix devuelve una matriz gaussiana determinista: misma semilla, misma
// matriz. Con probabilidad 1 tiene rango completo.
func randomMatrix(rows, cols int, seed uint64) matrix.Matrix {
	rng := rand.New(rand.NewPCG(seed, seed*7919+1))
	m := matrix.New(rows, cols)
	for i := range m.Data {
		m.Data[i] = rng.NormFloat64()
	}
	return m
}

// gonumNormalizedR devuelve la R (n x n) de gonum con la diagonal >= 0.
func gonumNormalizedR(a matrix.Matrix) [][]float64 {
	var f mat.QR
	f.Factorize(mat.NewDense(a.Rows, a.Cols, append([]float64(nil), a.Data...)))
	var r mat.Dense
	f.RTo(&r)

	n := a.Cols
	out := make([][]float64, n)
	for i := range n {
		out[i] = make([]float64, n)
		for j := range n {
			out[i][j] = r.At(i, j)
		}
	}
	for k := range n {
		if out[k][k] < 0 {
			for j := range out[k] {
				out[k][j] = -out[k][j]
			}
		}
	}
	return out
}

// hasNonFiniteSignal replica la condición con la que el handler responde 422.
func hasNonFiniteSignal(a matrix.Matrix, res qr.Result) bool {
	checks := qr.Verify(a, res)
	return !res.Q.AllFinite() || !res.R.AllFinite() ||
		!isFinite(checks.ReconstructionError) || !isFinite(checks.OrthogonalityError)
}

func isFinite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

func assertShape(t *testing.T, a matrix.Matrix, res qr.Result) {
	t.Helper()
	m, n := a.Rows, a.Cols
	if res.Q.Rows != m || res.Q.Cols != m || len(res.Q.Data) != m*m {
		t.Fatalf("Q debe ser %dx%d, salió %dx%d (len %d)", m, m, res.Q.Rows, res.Q.Cols, len(res.Q.Data))
	}
	if res.R.Rows != m || res.R.Cols != n || len(res.R.Data) != m*n {
		t.Fatalf("R debe ser %dx%d, salió %dx%d (len %d)", m, n, res.R.Rows, res.R.Cols, len(res.R.Data))
	}
}

// assertReconstruction comprueba ‖Q·R − A‖F / max(1, ‖A‖F) con la función Verify.
// La forma "!(x <= tol)" también falla con NaN.
func assertReconstruction(t *testing.T, a matrix.Matrix, res qr.Result) {
	t.Helper()
	if got := qr.Verify(a, res).ReconstructionError; !(got <= tol) {
		t.Errorf("error de reconstrucción %g supera %g", got, tol)
	}
}

// assertOrthogonality comprueba ‖QᵀQ − I‖F.
func assertOrthogonality(t *testing.T, a matrix.Matrix, res qr.Result) {
	t.Helper()
	if got := qr.Verify(a, res).OrthogonalityError; !(got <= tol) {
		t.Errorf("error de ortogonalidad %g supera %g", got, tol)
	}
}

// assertExactlyUpperTriangular exige == 0 bajo la diagonal. Se usa igualdad
// exacta a propósito: el contrato es cero asignado, no "casi cero".
func assertExactlyUpperTriangular(t *testing.T, r matrix.Matrix) {
	t.Helper()
	for i := range r.Rows {
		for j := 0; j < min(i, r.Cols); j++ {
			if r.At(i, j) != 0 {
				t.Errorf("R[%d][%d] = %g, debe ser 0 exacto", i, j, r.At(i, j))
			}
		}
	}
}

func assertNonNegativeDiagonal(t *testing.T, r matrix.Matrix) {
	t.Helper()
	for k := range min(r.Rows, r.Cols) {
		// "!(v >= 0)" también falla con NaN.
		if v := r.At(k, k); !(v >= 0) || math.Signbit(v) {
			t.Errorf("R[%d][%d] = %g, la diagonal debe ser >= 0", k, k, v)
		}
	}
}

// assertEqual compara dos matrices elemento a elemento con ==, así que 0 y -0
// cuentan como iguales.
func assertEqual(t *testing.T, name string, got, want matrix.Matrix) {
	t.Helper()
	if got.Rows != want.Rows || got.Cols != want.Cols {
		t.Fatalf("%s: dimensiones %dx%d, esperaba %dx%d", name, got.Rows, got.Cols, want.Rows, want.Cols)
	}
	for i, v := range got.Data {
		if v != want.Data[i] {
			t.Errorf("%s[%d][%d] = %g, esperaba %g", name, i/got.Cols, i%got.Cols, v, want.Data[i])
		}
	}
}

// assertRApprox compara las primeras len(want) filas de R con want.
func assertRApprox(t *testing.T, r matrix.Matrix, want [][]float64) {
	t.Helper()
	if r.Rows < len(want) || r.Cols != len(want[0]) {
		t.Fatalf("R es %dx%d y no contiene el bloque %dx%d esperado", r.Rows, r.Cols, len(want), len(want[0]))
	}
	for i, row := range want {
		for j, w := range row {
			if got := r.At(i, j); math.Abs(got-w) > valueTol*math.Max(1, math.Abs(w)) {
				t.Errorf("R[%d][%d] = %g, esperaba %g", i, j, got, w)
			}
		}
	}
}
