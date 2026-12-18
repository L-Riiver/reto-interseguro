package matrix

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"reflect"
	"strings"
)

// ErrMalformed indica un body que no es JSON válido o no tiene la forma esperada.
// Se responde con 400.
var ErrMalformed = errors.New("body inválido")

// ValidationError indica un JSON bien formado cuya matriz no cumple las reglas.
// Se responde con 422.
type ValidationError struct {
	Reason string
}

func (e *ValidationError) Error() string { return e.Reason }

// DefaultMaxAbsValue es el valor absoluto máximo que se acepta en un elemento.
//
// El límite existe para evitar errores de cálculo: la QR suma cuadrados al
// calcular normas, y con valores cercanos a 1.7e308 el resultado desborda
// float64 y deja de ser representable (JSON no admite infinitos). Con 1e150 y
// matrices de hasta miles de filas, normas, productos y sumas quedan lejos del
// desborde.
const DefaultMaxAbsValue = 1e150

// Limits son los topes de entrada de una matriz. Un valor cero desactiva el
// tope correspondiente.
type Limits struct {
	// MaxDimension es el máximo de filas y de columnas.
	MaxDimension int
	// MaxAbsValue es el valor absoluto máximo de cada elemento.
	MaxAbsValue float64
}

// request es la forma canónica del body: {"matrix": [[...]]}.
type request struct {
	Matrix [][]*float64 `json:"matrix"`
}

// Parse lee una matriz desde el body JSON y la valida.
//
// Acepta dos formas, porque el enunciado habla literalmente de
// "un array de arrays de números" y un objeto es más fácil de extender:
//
//	[[1, 2], [3, 4]]
//	{"matrix": [[1, 2], [3, 4]]}
//
// Los elementos se leen como *float64 para detectar null: con float64
// directo, encoding/json convierte null en 0 sin avisar.
func Parse(body []byte, limits Limits) (Matrix, error) {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 {
		return Matrix{}, fmt.Errorf("%w: el body está vacío", ErrMalformed)
	}

	var rows [][]*float64
	switch trimmed[0] {
	case '[':
		if err := decodeStrict(trimmed, &rows); err != nil {
			return Matrix{}, err
		}
	case '{':
		var req request
		if err := decodeStrict(trimmed, &req); err != nil {
			return Matrix{}, err
		}
		if req.Matrix == nil {
			return Matrix{}, fmt.Errorf("%w: falta el campo \"matrix\"", ErrMalformed)
		}
		rows = req.Matrix
	default:
		return Matrix{}, fmt.Errorf("%w: se esperaba un array de arrays o un objeto con \"matrix\"", ErrMalformed)
	}

	return fromRows(rows, limits)
}

// decodeStrict rechaza campos desconocidos y datos extra después del JSON.
func decodeStrict(data []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		// encoding/json reporta "number 1e400" cuando el número no cabe en float64.
		// El JSON es válido y el valor es el problema, como con MaxAbsValue: 422.
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) && strings.HasPrefix(typeErr.Value, "number ") {
			return &ValidationError{Reason: fmt.Sprintf(
				"el número %s no cabe en float64: el límite evita errores de cálculo",
				strings.TrimPrefix(typeErr.Value, "number "))}
		}
		return fmt.Errorf("%w: %s", ErrMalformed, describeJSONError(err))
	}
	// More() no basta: devuelve false ante un "]" o "}" sobrante, así que
	// [[1]]] pasaría. Se intenta leer otro valor y solo EOF es aceptable.
	if err := decoder.Decode(&json.RawMessage{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%w: hay contenido después del JSON", ErrMalformed)
	}
	return nil
}

// describeJSONError traduce los errores de encoding/json a un mensaje útil
// sin exponer detalles internos.
func describeJSONError(err error) string {
	var syntaxErr *json.SyntaxError
	var typeErr *json.UnmarshalTypeError
	switch {
	case errors.As(err, &syntaxErr):
		return fmt.Sprintf("JSON mal formado cerca del byte %d", syntaxErr.Offset)
	case errors.As(err, &typeErr):
		switch {
		case typeErr.Type != nil && typeErr.Type.Kind() == reflect.Slice:
			return fmt.Sprintf("se esperaba un array de filas y llegó %s", typeErr.Value)
		default:
			return fmt.Sprintf("se esperaba un número y llegó %s", typeErr.Value)
		}
	case strings.HasPrefix(err.Error(), "json: unknown field "):
		return "campo desconocido " + strings.TrimPrefix(err.Error(), "json: unknown field ")
	default:
		return err.Error()
	}
}

// fromRows valida forma, tamaño y valores, y copia a una Matrix plana.
func fromRows(rows [][]*float64, limits Limits) (Matrix, error) {
	if len(rows) == 0 {
		return Matrix{}, &ValidationError{Reason: "la matriz no tiene filas"}
	}
	cols := len(rows[0])
	if cols == 0 {
		return Matrix{}, &ValidationError{Reason: "la fila 0 está vacía"}
	}
	if limits.MaxDimension > 0 && (len(rows) > limits.MaxDimension || cols > limits.MaxDimension) {
		return Matrix{}, &ValidationError{Reason: fmt.Sprintf(
			"la matriz es de %dx%d y el máximo es %d filas y %d columnas",
			len(rows), cols, limits.MaxDimension, limits.MaxDimension)}
	}

	m := New(len(rows), cols)
	for i, row := range rows {
		if len(row) != cols {
			return Matrix{}, &ValidationError{Reason: fmt.Sprintf(
				"la matriz no es rectangular: la fila 0 tiene %d columnas y la fila %d tiene %d",
				cols, i, len(row))}
		}
		for j, value := range row {
			if value == nil {
				return Matrix{}, &ValidationError{Reason: fmt.Sprintf("el elemento [%d][%d] es null", i, j)}
			}
			if limits.MaxAbsValue > 0 && math.Abs(*value) > limits.MaxAbsValue {
				return Matrix{}, &ValidationError{Reason: fmt.Sprintf(
					"el elemento [%d][%d] vale %g y el valor absoluto máximo es %g: el límite evita errores de cálculo por desborde de float64",
					i, j, *value, limits.MaxAbsValue)}
			}
			m.Set(i, j, *value)
		}
	}
	return m, nil
}
