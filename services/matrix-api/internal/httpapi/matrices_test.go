package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/config"
	"matrix-api/internal/statistics"
)

// fakeStatistics simula statistics-api: responde siempre un objeto vacío.
type fakeStatistics struct{}

func (fakeStatistics) Compute(context.Context, string, []statistics.NamedMatrix) (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}
func (fakeStatistics) Ready(context.Context) error { return nil }

// postQR llama a POST /api/v1/matrices/qr con un token de usuario válido.
func postQR(t *testing.T, cfg config.Config, query, body string) (*http.Response, map[string]any) {
	t.Helper()
	issuer := newTestIssuer(t)
	token, err := issuer.IssueUser("demo")
	if err != nil {
		t.Fatal(err)
	}
	app := NewApp(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{Auth: issuer, Statistics: fakeStatistics{}})

	req := httptest.NewRequest(http.MethodPost, "/api/v1/matrices/qr"+query, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req, fiber.TestConfig{Timeout: 30 * time.Second, FailOnTimeout: true})
	if err != nil {
		t.Fatalf("la petición falló: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })

	var decoded map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		t.Fatalf("respuesta no es JSON: %v", err)
	}
	return resp, decoded
}

// denseMatrixJSON devuelve una matriz size x size con valores distintos y de
// 17 caracteres, como los que escribe un cliente real.
func denseMatrixJSON(size int) string {
	var b strings.Builder
	b.WriteString("[")
	for i := range size {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString("[")
		for j := range size {
			if j > 0 {
				b.WriteString(",")
			}
			fmt.Fprintf(&b, "%d.123456789012345", (i*7+j*13)%17+1)
		}
		b.WriteString("]")
	}
	b.WriteString("]")
	return b.String()
}

func testConfig() config.Config {
	return config.Config{MaxDimension: 250, MaxAbsValue: 1e150, MaxStepsMB: 16}
}

// TestFactorize_IncludeStepsMemoryBudget cubre D14: includeSteps se limita por
// memoria estimada y no por un tamaño fijo de 10x10.
func TestFactorize_IncludeStepsMemoryBudget(t *testing.T) {
	t.Run("accepts_includeSteps_above_10x10_while_it_fits_the_budget", func(t *testing.T) { // D14
		// Arrange
		body := denseMatrixJSON(30)

		// Act
		resp, got := postQR(t, testConfig(), "?includeSteps=true", body)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, se esperaba 200: %v", resp.StatusCode, got)
		}
		if steps, _ := got["rotations"].([]any); len(steps) == 0 {
			t.Errorf("faltan las rotaciones: %v", got["rotations"])
		}
	})

	t.Run("rejects_includeSteps_over_the_budget_with_422_and_the_numbers", func(t *testing.T) { // D14
		// Arrange: 60x60 necesita unos 50 MiB de pasos, más que los 16 MiB del presupuesto.
		body := denseMatrixJSON(60)

		// Act
		resp, got := postQR(t, testConfig(), "?includeSteps=true", body)

		// Assert
		if resp.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("status = %d, se esperaba 422", resp.StatusCode)
		}
		detail, _ := got["detail"].(string)
		if !strings.Contains(detail, "60x60") || !strings.Contains(detail, "MiB") {
			t.Errorf("el detalle debe indicar la matriz y la memoria: %q", detail)
		}
	})

	t.Run("same_matrix_without_includeSteps_is_accepted", func(t *testing.T) { // D14
		// Arrange
		body := denseMatrixJSON(60)

		// Act
		resp, got := postQR(t, testConfig(), "", body)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, se esperaba 200: %v", resp.StatusCode, got)
		}
		if _, present := got["rotations"]; present {
			t.Error("sin includeSteps no debe haber rotaciones")
		}
	})

	t.Run("budget_comes_from_configuration", func(t *testing.T) { // D14
		// Arrange: con 1 MiB de presupuesto, 30x30 (3 MiB) ya no entra.
		cfg := testConfig()
		cfg.MaxStepsMB = 1

		// Act
		resp, _ := postQR(t, cfg, "?includeSteps=true", denseMatrixJSON(30))

		// Assert
		if resp.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("status = %d, se esperaba 422", resp.StatusCode)
		}
	})
}

// TestFactorize_ValueLimit cubre D15: el límite de valores responde 422 y dice por qué.
func TestFactorize_ValueLimit(t *testing.T) {
	t.Run("rejects_values_above_the_limit_with_422_and_the_reason", func(t *testing.T) { // D15
		// Arrange
		body := `[[1e151, 1], [1, 1]]`

		// Act
		resp, got := postQR(t, testConfig(), "", body)

		// Assert
		if resp.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("status = %d, se esperaba 422", resp.StatusCode)
		}
		if detail, _ := got["detail"].(string); !strings.Contains(detail, "evita errores de cálculo") {
			t.Errorf("el detalle debe explicar la razón del límite: %q", detail)
		}
	})

	t.Run("accepts_values_at_the_limit_with_finite_checks", func(t *testing.T) { // D15
		// Arrange
		body := `[[1e150, 1e150], [1e150, -1e150], [1e150, 1e150]]`

		// Act
		resp, got := postQR(t, testConfig(), "", body)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, se esperaba 200: %v", resp.StatusCode, got)
		}
		checks, _ := got["checks"].(map[string]any)
		if rec, _ := checks["reconstructionError"].(float64); !(rec < 1e-12) {
			t.Errorf("reconstructionError = %v", checks["reconstructionError"])
		}
	})
}

// TestFactorize_Notes cubre D16: la respuesta avisa cuando un pivote se fijó en 0.
func TestFactorize_Notes(t *testing.T) {
	t.Run("rank_deficient_matrix_reports_the_zeroed_pivot", func(t *testing.T) { // D16
		// Arrange
		body := `[[1,2],[2,4],[3,6]]`

		// Act
		resp, got := postQR(t, testConfig(), "", body)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, se esperaba 200: %v", resp.StatusCode, got)
		}
		notes, _ := got["notes"].([]any)
		if len(notes) != 1 || !strings.Contains(fmt.Sprint(notes[0]), "R[1][1]") {
			t.Fatalf("esperaba una nota sobre R[1][1], salió %v", got["notes"])
		}
		r, _ := got["r"].([]any)
		row1, _ := r[1].([]any)
		if row1[1] != 0.0 {
			t.Errorf("R[1][1] = %v, debe ser 0", row1[1])
		}
	})

	t.Run("full_rank_matrix_has_no_notes_field", func(t *testing.T) { // D16
		// Arrange
		body := `[[1,2],[3,4],[5,6]]`

		// Act
		_, got := postQR(t, testConfig(), "", body)

		// Assert
		if _, present := got["notes"]; present {
			t.Errorf("sin cambios no debe haber notes: %v", got["notes"])
		}
	})
}

// TestFactorize_LargerDimensions cubre D14: el máximo por dimensión es configurable
// y el límite del body se deriva de él.
func TestFactorize_LargerDimensions(t *testing.T) {
	t.Run("accepts_the_default_maximum_dimension_and_its_body", func(t *testing.T) { // D14
		// Arrange: 250x250 pesa más de 1 MiB, el antiguo límite del body.
		body := denseMatrixJSON(250)
		if len(body) <= 1<<20 {
			t.Fatalf("la prueba pierde sentido: el body pesa %d bytes y cabría en el límite anterior", len(body))
		}

		// Act
		resp, got := postQR(t, testConfig(), "", body)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, se esperaba 200: %v", resp.StatusCode, got["detail"])
		}
	})

	t.Run("rejects_a_dimension_above_the_configured_maximum", func(t *testing.T) { // D14
		// Arrange
		cfg := testConfig()
		cfg.MaxDimension = 20

		// Act
		resp, _ := postQR(t, cfg, "", denseMatrixJSON(21))

		// Assert
		if resp.StatusCode != http.StatusUnprocessableEntity {
			t.Fatalf("status = %d, se esperaba 422", resp.StatusCode)
		}
	})
}
