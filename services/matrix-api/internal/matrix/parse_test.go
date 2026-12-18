package matrix_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"matrix-api/internal/matrix"
)

// TestParse_Limits cubre D14 (dimensión configurable) y D15 (límite de valores).
func TestParse_Limits(t *testing.T) {
	limits := matrix.Limits{MaxDimension: 3, MaxAbsValue: 1e150}

	t.Run("accepts_value_equal_to_the_limit_in_either_sign", func(t *testing.T) { // D15
		// Arrange
		body := []byte(`[[1e150, -1e150]]`)

		// Act
		got, err := matrix.Parse(body, limits)

		// Assert
		if err != nil {
			t.Fatalf("el límite es inclusivo, pero falló: %v", err)
		}
		if got.At(0, 0) != 1e150 || got.At(0, 1) != -1e150 {
			t.Errorf("valores alterados: %v", got.Data)
		}
	})

	t.Run("rejects_value_above_the_limit_and_explains_why", func(t *testing.T) { // D15
		cases := map[string]string{
			"positive": `[[1, 2], [3, 1.0000001e150]]`,
			"negative": `[[1, 2], [3, -1.0000001e150]]`,
			"object":   `{"matrix": [[1e300]]}`,
		}
		for name, body := range cases {
			t.Run(name, func(t *testing.T) {
				// Arrange / Act
				_, err := matrix.Parse([]byte(body), limits)

				// Assert
				var validation *matrix.ValidationError
				if !errors.As(err, &validation) {
					t.Fatalf("esperaba ValidationError (422), salió %v", err)
				}
				if !strings.Contains(validation.Reason, "evita errores de cálculo") {
					t.Errorf("el mensaje debe explicar la razón del límite: %q", validation.Reason)
				}
			})
		}
	})

	t.Run("reports_the_position_of_the_offending_element", func(t *testing.T) { // D15
		// Arrange
		body := []byte(`[[1, 2], [3, 1e200]]`)

		// Act
		_, err := matrix.Parse(body, limits)

		// Assert
		if err == nil || !strings.Contains(err.Error(), "[1][1]") {
			t.Errorf("el mensaje debe nombrar el elemento [1][1]: %v", err)
		}
	})

	t.Run("dimension_limit_is_the_configured_one", func(t *testing.T) { // D14
		// Arrange
		fits := []byte(`[[1,2,3],[4,5,6],[7,8,9]]`)
		tooWide := []byte(`[[1,2,3,4]]`)

		// Act
		_, errFits := matrix.Parse(fits, limits)
		_, errWide := matrix.Parse(tooWide, limits)

		// Assert
		if errFits != nil {
			t.Errorf("3x3 cabe en un máximo de 3: %v", errFits)
		}
		var validation *matrix.ValidationError
		if !errors.As(errWide, &validation) {
			t.Errorf("1x4 excede el máximo de 3 columnas y debe dar ValidationError, salió %v", errWide)
		}
	})

	t.Run("zero_limits_disable_both_checks", func(t *testing.T) { // D14, D15
		// Arrange
		body := []byte(`[[1e300, 2, 3, 4, 5]]`)

		// Act
		_, err := matrix.Parse(body, matrix.Limits{})

		// Assert
		if err != nil {
			t.Errorf("sin límites debe aceptar la matriz: %v", err)
		}
	})
}

// Pruebas del resto del parseo (D4, D5 y D10): formas válidas, errores de
// sintaxis o estructura (400, ErrMalformed) y errores semánticos de la matriz
// (422, ValidationError). La separación entre ambos es el contrato de D5.

// parseLimits son los límites por defecto del servicio: ninguno de los cuerpos
// de estas pruebas los roza, así que el resultado depende solo de la forma.
var parseLimits = matrix.Limits{MaxDimension: 250, MaxAbsValue: matrix.DefaultMaxAbsValue}

func TestParse_ValidShapes(t *testing.T) {
	t.Run("object_and_bare_array_forms_produce_the_same_matrix", func(t *testing.T) { // PARSE-001, D4
		cases := []struct {
			name       string
			rows       string
			rowsN      int
			colsN      int
			wantByRows []float64
		}{
			{"square_2x2", `[[1,2],[3,4]]`, 2, 2, []float64{1, 2, 3, 4}},
			{"wide_2x3", `[[1,2,3],[4,5,6]]`, 2, 3, []float64{1, 2, 3, 4, 5, 6}},
			{"tall_3x2", `[[1,2],[3,4],[5,6]]`, 3, 2, []float64{1, 2, 3, 4, 5, 6}},
			{"single_row_1x3", `[[7,8,9]]`, 1, 3, []float64{7, 8, 9}},
			{"single_column_3x1", `[[7],[8],[9]]`, 3, 1, []float64{7, 8, 9}},
			{"single_element_1x1", `[[42]]`, 1, 1, []float64{42}},
			{"negatives_decimals_and_exponents", `[[-2.5,3e2],[1E-2,0]]`, 2, 2, []float64{-2.5, 300, 0.01, 0}},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				// Arrange
				bare := []byte(tc.rows)
				wrapped := []byte(`{"matrix": ` + tc.rows + `}`)

				// Act
				fromBare, errBare := matrix.Parse(bare, parseLimits)
				fromObject, errObject := matrix.Parse(wrapped, parseLimits)

				// Assert
				if errBare != nil || errObject != nil {
					t.Fatalf("ambas formas deben ser válidas: array=%v objeto=%v", errBare, errObject)
				}
				for label, got := range map[string]matrix.Matrix{"array": fromBare, "objeto": fromObject} {
					if got.Rows != tc.rowsN || got.Cols != tc.colsN {
						t.Errorf("%s: forma %dx%d, esperaba %dx%d", label, got.Rows, got.Cols, tc.rowsN, tc.colsN)
					}
					if !slices.Equal(got.Data, tc.wantByRows) {
						t.Errorf("%s: datos %v, esperaba %v (por filas)", label, got.Data, tc.wantByRows)
					}
				}
			})
		}
	})

	t.Run("whitespace_and_line_breaks_are_ignored", func(t *testing.T) { // PARSE-001, D4
		// Arrange
		pretty := []byte("\n\t  {\n  \"matrix\": [\n    [1, 2],\n    [3, 4]\n  ]\n}\n\n")

		// Act
		got, err := matrix.Parse(pretty, parseLimits)

		// Assert
		if err != nil {
			t.Fatalf("el JSON con espacios y saltos de línea es válido: %v", err)
		}
		if got.Rows != 2 || got.Cols != 2 || !slices.Equal(got.Data, []float64{1, 2, 3, 4}) {
			t.Errorf("matriz inesperada: %dx%d %v", got.Rows, got.Cols, got.Data)
		}
	})
}

// malformedBodies son cuerpos que no son JSON válido o no tienen la forma
// esperada. Cada grupo corresponde a un modo de falla distinto.
var malformedBodies = []struct{ name, body string }{
	// JSON truncado o con sintaxis inválida.
	{"truncated_array", `[[1,2],[3`},
	{"truncated_object", `{"matrix": [[1,2],[3,4]]`},
	{"missing_closing_bracket", `[[1,2],[3,4]`},
	{"trailing_comma_in_row", `[[1,2],[3,]]`},
	{"missing_comma_between_numbers", `[[1 2]]`},
	{"double_comma", `[[1,2],,[3,4]]`},
	{"unquoted_key", `{matrix: [[1]]}`},
	{"single_quoted_string", `[['1']]`},
	{"trailing_comma_in_object", `{"matrix": [[1]],}`},
	{"nan_literal", `[[NaN]]`},
	{"infinity_literal", `[[Infinity]]`},
	{"leading_zero", `[[01]]`},
	{"explicit_plus_sign", `[[+1]]`},
	{"number_without_integer_part", `[[.5]]`},
	{"number_without_decimals", `[[1.]]`},
	// Contenido sobrante después del JSON.
	{"extra_closing_bracket", `[[1]]]`},
	{"extra_closing_brackets", `[[1]]]]`},
	{"extra_closing_brace", `{"matrix": [[1]]}}`},
	{"second_json_value", `[[1]] [[2]]`},
	{"second_object", `{"matrix":[[1]]} {"matrix":[[2]]}`},
	{"garbage_after_json", `[[1]] x`},
	// Tipos que no son número.
	{"string_in_cell", `[["1"]]`},
	{"string_among_numbers", `[[1,"a"]]`},
	{"boolean_true_in_cell", `[[true]]`},
	{"boolean_false_in_cell", `[[false]]`},
	{"object_in_cell", `[[{}]]`},
	{"nested_array_in_cell", `[[[1]]]`},
	{"string_in_cell_of_object_form", `{"matrix": [["1"]]}`},
	{"rows_are_numbers", `[1,2,3]`},
	{"rows_are_strings", `["a"]`},
	{"matrix_field_is_a_number", `{"matrix": 5}`},
	{"matrix_field_is_a_string", `{"matrix": "[[1]]"}`},
	{"matrix_field_is_an_object", `{"matrix": {"a": 1}}`},
	// Campos desconocidos (D4).
	{"unknown_field_after_matrix", `{"matrix": [[4]], "extra": 1}`},
	{"unknown_field_before_matrix", `{"extra": 1, "matrix": [[4]]}`},
	{"unknown_field_with_null", `{"matrix": [[4]], "extra": null}`},
	{"only_an_unknown_field", `{"data": [[4]]}`},
}

// goInternals son fragmentos que delatarían un error crudo de encoding/json o
// de los tipos internos: el mensaje debe ser para el cliente, no para el log.
var goInternals = []string{"json:", "*float64", "[]*", "struct", "cannot unmarshal", "matrix.request", "Go value"}

func TestParse_MalformedBodiesAreErrMalformed(t *testing.T) {
	for _, tc := range malformedBodies {
		t.Run(tc.name+"_is_ErrMalformed_and_not_a_validation_error", func(t *testing.T) { // PARSE-002, D5
			// Arrange
			body := []byte(tc.body)

			// Act
			got, err := matrix.Parse(body, parseLimits)

			// Assert
			if err == nil {
				t.Fatalf("%s debía fallar y devolvió una matriz %dx%d: %v", tc.body, got.Rows, got.Cols, got.Data)
			}
			if !errors.Is(err, matrix.ErrMalformed) {
				t.Errorf("%s: esperaba ErrMalformed (400), salió %T: %v", tc.body, err, err)
			}
			var validation *matrix.ValidationError
			if errors.As(err, &validation) {
				t.Errorf("%s: un body mal formado no debe ser ValidationError (422): %v", tc.body, err)
			}
			if got.Data != nil || got.Rows != 0 || got.Cols != 0 {
				t.Errorf("%s: con error no debe devolver matriz parcial: %dx%d", tc.body, got.Rows, got.Cols)
			}
			for _, leak := range goInternals {
				if strings.Contains(err.Error(), leak) {
					t.Errorf("%s: el mensaje filtra detalles internos (%q): %s", tc.body, leak, err)
				}
			}
		})
	}
}

// invalidMatrices son JSON bien formado cuya matriz no es válida.
var invalidMatrices = []struct{ name, body string }{
	// Matriz vacía.
	{"empty_array", `[]`},
	{"empty_row", `[[]]`},
	{"empty_array_in_object", `{"matrix": []}`},
	{"empty_row_in_object", `{"matrix": [[]]}`},
	{"two_empty_rows", `[[], []]`},
	// Filas dentadas.
	{"second_row_shorter", `[[1,2],[3]]`},
	{"second_row_longer", `[[1],[2,3]]`},
	{"third_row_shorter", `[[1,2,3],[4,5],[6]]`},
	{"second_row_empty", `[[1,2],[]]`},
	{"ragged_in_object_form", `{"matrix": [[1,2],[3]]}`},
	// null dentro de una fila: nunca debe convertirse en 0 (D4).
	{"null_as_only_element", `[[null]]`},
	{"null_at_the_end_of_first_row", `[[1,null]]`},
	{"null_in_second_row", `[[1,2],[3,null]]`},
	{"null_at_the_start", `[[null,2],[3,4]]`},
	{"all_nulls", `[[null,null],[null,null]]`},
	{"null_in_object_form", `{"matrix": [[1,null]]}`},
	{"null_only_in_object_form", `{"matrix": [[null]]}`},
	// Número que no cabe en float64: el JSON es válido y el valor no (D15).
	{"number_beyond_float64", `[[1e400]]`},
	{"negative_number_beyond_float64", `[[1, -1e400]]`},
	{"number_beyond_float64_in_object_form", `{"matrix": [[1e999]]}`},
}

func TestParse_InvalidMatricesAreValidationErrors(t *testing.T) {
	for _, tc := range invalidMatrices {
		t.Run(tc.name+"_is_a_ValidationError_and_not_ErrMalformed", func(t *testing.T) { // PARSE-003, D4, D5
			// Arrange
			body := []byte(tc.body)

			// Act
			got, err := matrix.Parse(body, parseLimits)

			// Assert
			if err == nil {
				t.Fatalf("%s debía fallar y devolvió una matriz %dx%d: %v", tc.body, got.Rows, got.Cols, got.Data)
			}
			var validation *matrix.ValidationError
			if !errors.As(err, &validation) {
				t.Fatalf("%s: esperaba ValidationError (422), salió %T: %v", tc.body, err, err)
			}
			if validation.Reason == "" {
				t.Errorf("%s: el error no explica el motivo", tc.body)
			}
			if errors.Is(err, matrix.ErrMalformed) {
				t.Errorf("%s: un JSON bien formado no debe ser ErrMalformed (400): %v", tc.body, err)
			}
			if got.Data != nil || got.Rows != 0 || got.Cols != 0 {
				t.Errorf("%s: con error no debe devolver matriz parcial: %dx%d", tc.body, got.Rows, got.Cols)
			}
		})
	}

	t.Run("a_null_is_never_read_as_zero", func(t *testing.T) { // PARSE-003, D4
		// Arrange: con float64 directo encoding/json aceptaría este cuerpo y daría [[1, 0]].
		body := []byte(`[[1,null]]`)

		// Act
		got, err := matrix.Parse(body, parseLimits)

		// Assert
		if err == nil {
			t.Fatalf("el null se aceptó como valor: %v", got.Data)
		}
	})
}
