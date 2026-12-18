package matrix_test

import (
	"errors"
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
