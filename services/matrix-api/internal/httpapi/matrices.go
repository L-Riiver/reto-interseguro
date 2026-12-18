package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"mime"
	"net/http"
	"strconv"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/matrix"
	"matrix-api/internal/qr"
	"matrix-api/internal/rotation"
	"matrix-api/internal/statistics"
)

// errOutOfRange se usa cuando los valores son tan grandes que el resultado
// desborda float64. JSON no puede representar infinitos, así que se responde 422
// en lugar de fallar al serializar.
const errOutOfRange = "los valores de la matriz son demasiado grandes: el resultado desborda float64"

// matrixHandlers agrupa los endpoints de matrices y su configuración.
type matrixHandlers struct {
	limits matrix.Limits
	// maxStepsBytes es la memoria máxima que puede ocupar includeSteps.
	maxStepsBytes int64
	statistics    StatisticsService
}

// dimensions describe el tamaño de una matriz en las respuestas.
type dimensions struct {
	Rows    int `json:"rows"`
	Columns int `json:"columns"`
}

// rotationStep es una rotación de Givens tal como se expone en la API.
type rotationStep struct {
	PivotRow  int         `json:"pivotRow"`
	TargetRow int         `json:"targetRow"`
	Column    int         `json:"column"`
	C         float64     `json:"c"`
	S         float64     `json:"s"`
	R         [][]float64 `json:"r"`
}

// qrChecks expone qr.Checks con nombres JSON.
type qrChecks struct {
	ReconstructionError float64 `json:"reconstructionError"`
	OrthogonalityError  float64 `json:"orthogonalityError"`
}

// qrResponse es la respuesta de POST /api/v1/matrices/qr.
type qrResponse struct {
	Dimensions dimensions  `json:"dimensions"`
	Method     string      `json:"method"`
	Mode       string      `json:"mode"`
	Q          [][]float64 `json:"q"`
	R          [][]float64 `json:"r"`
	Checks     qrChecks    `json:"checks"`
	// omitzero: ausente si no se pidieron pasos (nil); [] si se pidieron y
	// la matriz no necesitó rotaciones (ya era triangular superior).
	Rotations []rotationStep `json:"rotations,omitzero"`
	// Notes avisa de los cambios que la API hizo sobre el resultado puro del
	// algoritmo. Ausente si no hubo ninguno.
	Notes []string `json:"notes,omitempty"`
	// Statistics es la respuesta de statistics-api sobre Q y R, sin cambios.
	Statistics json.RawMessage `json:"statistics"`
}

// rotateResponse es la respuesta de POST /api/v1/matrices/rotate.
type rotateResponse struct {
	Degrees    int         `json:"degrees"`
	Direction  string      `json:"direction"`
	Dimensions dimensions  `json:"dimensions"`
	Rotated    [][]float64 `json:"rotated"`
	// Statistics es la respuesta de statistics-api sobre la matriz rotada.
	Statistics json.RawMessage `json:"statistics"`
}

// factorize maneja POST /api/v1/matrices/qr.
// Query: mode=full|reduced (por defecto full), includeSteps=true|false.
func (h matrixHandlers) factorize(c fiber.Ctx) error {
	mode := c.Query("mode", "full")
	if mode != "full" && mode != "reduced" {
		return newProblem(http.StatusBadRequest, `mode debe ser "full" o "reduced"`)
	}
	includeSteps, err := boolQuery(c, "includeSteps")
	if err != nil {
		return err
	}

	a, err := h.readMatrix(c)
	if err != nil {
		return err
	}
	// Los pasos guardan una copia de R por rotación: el límite es de memoria,
	// no de tamaño, para aceptar matrices grandes mientras el servidor aguante.
	if need := qr.StepsBytes(a.Rows, a.Cols); includeSteps && need > h.maxStepsBytes {
		return newProblem(http.StatusUnprocessableEntity, fmt.Sprintf(
			"includeSteps no admite una matriz de %dx%d: guardar los pasos ocuparía unos %.1f MiB y el máximo es %.1f MiB",
			a.Rows, a.Cols, mib(need), mib(h.maxStepsBytes)))
	}

	result := qr.Factorize(a, qr.Options{Reduced: mode == "reduced", RecordSteps: includeSteps})
	checks := qr.Verify(a, result)
	if !result.Q.AllFinite() || !result.R.AllFinite() ||
		!isFinite(checks.ReconstructionError) || !isFinite(checks.OrthogonalityError) {
		return newProblem(http.StatusUnprocessableEntity, errOutOfRange)
	}

	q, r := result.Q.ToRows(), result.R.ToRows()
	stats, err := h.fetchStatistics(c, []statistics.NamedMatrix{{Name: "Q", Values: q}, {Name: "R", Values: r}})
	if err != nil {
		return err
	}

	response := qrResponse{
		Dimensions: dimensions{Rows: a.Rows, Columns: a.Cols},
		Method:     "givens",
		Mode:       mode,
		Q:          q,
		R:          r,
		Checks:     qrChecks{ReconstructionError: checks.ReconstructionError, OrthogonalityError: checks.OrthogonalityError},
		Notes:      zeroedPivotNotes(result.ZeroedPivots),
		Statistics: stats,
	}
	if includeSteps {
		response.Rotations = toRotationSteps(result.Rotations)
	}
	return c.JSON(response)
}

func mib(bytes int64) float64 { return float64(bytes) / (1 << 20) }

// zeroedPivotNotes explica al cliente cada pivote de R que se fijó en 0.
// Se informa porque el valor devuelto difiere del que salió del cálculo.
func zeroedPivotNotes(pivots []qr.ZeroedPivot) []string {
	var notes []string
	for _, p := range pivots {
		notes = append(notes, fmt.Sprintf(
			"R[%[1]d][%[1]d] valía %[2]g, solo ruido de redondeo, y se fijó en 0: la columna %[1]d depende linealmente de las anteriores",
			p.Index, p.Value))
	}
	return notes
}

// rotate maneja POST /api/v1/matrices/rotate.
// Query: degrees=90|180|270 en sentido horario (por defecto 90).
func (h matrixHandlers) rotate(c fiber.Ctx) error {
	degrees := rotation.DefaultDegrees
	if raw := c.Query("degrees"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil {
			return newProblem(http.StatusBadRequest, "degrees debe ser 90, 180 o 270")
		}
		degrees = parsed
	}

	a, err := h.readMatrix(c)
	if err != nil {
		return err
	}

	rotated, err := rotation.Rotate(a, degrees)
	if err != nil {
		return newProblem(http.StatusBadRequest, err.Error())
	}

	values := rotated.ToRows()
	stats, err := h.fetchStatistics(c, []statistics.NamedMatrix{{Name: "rotated", Values: values}})
	if err != nil {
		return err
	}

	return c.JSON(rotateResponse{
		Degrees:    degrees,
		Direction:  "clockwise",
		Dimensions: dimensions{Rows: rotated.Rows, Columns: rotated.Cols},
		Rotated:    values,
		Statistics: stats,
	})
}

// fetchStatistics pide las estadísticas a statistics-api y traduce sus fallos:
// 504 si no respondió a tiempo, 502 si falló o no se pudo contactar.
func (h matrixHandlers) fetchStatistics(c fiber.Ctx, matrices []statistics.NamedMatrix) (json.RawMessage, error) {
	if h.statistics == nil {
		return nil, newProblem(http.StatusBadGateway, statistics.ErrUnavailable.Error())
	}
	stats, err := h.statistics.Compute(c.Context(), requestIDFrom(c), matrices)
	switch {
	case err == nil:
		return stats, nil
	case errors.Is(err, statistics.ErrTimeout):
		return nil, newProblem(http.StatusGatewayTimeout, statistics.ErrTimeout.Error())
	case errors.Is(err, statistics.ErrUnavailable):
		return nil, newProblem(http.StatusBadGateway, statistics.ErrUnavailable.Error())
	default:
		return nil, err
	}
}

// readMatrix exige JSON, lee la matriz y traduce sus errores a códigos HTTP:
// 415 si no es JSON, 400 si el JSON no tiene la forma esperada, 422 si la matriz no es válida.
func (h matrixHandlers) readMatrix(c fiber.Ctx) (matrix.Matrix, error) {
	// Igualdad exacta del tipo, ignorando parámetros como charset:
	// un prefijo aceptaría también application/json-patch+json.
	mediaType, _, err := mime.ParseMediaType(c.Get(fiber.HeaderContentType))
	if err != nil || mediaType != fiber.MIMEApplicationJSON {
		return matrix.Matrix{}, newProblem(http.StatusUnsupportedMediaType, "el body debe ser application/json")
	}

	a, err := matrix.Parse(c.Body(), h.limits)
	var validationErr *matrix.ValidationError
	switch {
	case err == nil:
		return a, nil
	case errors.As(err, &validationErr):
		return matrix.Matrix{}, newProblem(http.StatusUnprocessableEntity, validationErr.Reason)
	case errors.Is(err, matrix.ErrMalformed):
		return matrix.Matrix{}, newProblem(http.StatusBadRequest, err.Error())
	default:
		return matrix.Matrix{}, err
	}
}

func isFinite(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0)
}

// boolQuery lee un parámetro booleano opcional; ausente equivale a false.
func boolQuery(c fiber.Ctx, key string) (bool, error) {
	raw := c.Query(key)
	if raw == "" {
		return false, nil
	}
	value, err := strconv.ParseBool(raw)
	if err != nil {
		return false, newProblem(http.StatusBadRequest, key+" debe ser true o false")
	}
	return value, nil
}

// Siempre devuelve un slice no nil, para que se serialice como [] y no se omita.
func toRotationSteps(rotations []qr.Rotation) []rotationStep {
	steps := make([]rotationStep, len(rotations))
	for i, rot := range rotations {
		steps[i] = rotationStep{
			PivotRow: rot.Pivot, TargetRow: rot.Target, Column: rot.Column,
			C: rot.C + 0, S: rot.S + 0, R: rot.RAfter.ToRows(), // + 0 convierte -0 en 0
		}
	}
	return steps
}
