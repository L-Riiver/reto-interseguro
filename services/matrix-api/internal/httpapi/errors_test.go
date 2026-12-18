package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/config"
	"matrix-api/internal/statistics"
)

// Pruebas de los errores HTTP de las rutas de matrices con RFC 9457:
// 415, 400, 422, 404 y 413 (D5 y D10, docs/especificacion.md 2.4).
// Los 502 y 504 de /qr y /rotate ya los cubre integration_test.go (INT-008 e
// INT-009 recorren ambas rutas).

// matrixRoutes son las dos rutas protegidas que leen una matriz del body.
var matrixRoutes = []struct{ name, path string }{
	{"qr", "/api/v1/matrices/qr"},
	{"rotate", "/api/v1/matrices/rotate"},
}

// validMatrix es un body correcto: si una petición falla con él, la causa es
// lo único que la prueba cambió (tipo de contenido, ruta o parámetro).
const validMatrix = `[[1,2],[3,4]]`

// stackTraceMarkers delatan una traza de pila o un panic volcado al cliente.
var stackTraceMarkers = []string{"goroutine", "runtime.", ".go:", "panic", "github.com/", "stack trace"}

// countingStatistics simula statistics-api y cuenta las llamadas: un error de
// entrada debe cortarse antes de molestar a Node.
type countingStatistics struct{ calls atomic.Int32 }

func (c *countingStatistics) Compute(context.Context, string, []statistics.NamedMatrix) (json.RawMessage, error) {
	c.calls.Add(1)
	return json.RawMessage(`{}`), nil
}
func (c *countingStatistics) Ready(context.Context) error { return nil }

// failingStatistics simula un fallo de statistics-api que Go no sabe clasificar
// como timeout ni como caída: es el camino de los errores inesperados.
type failingStatistics struct{ err error }

func (f failingStatistics) Compute(context.Context, string, []statistics.NamedMatrix) (json.RawMessage, error) {
	return nil, f.err
}
func (failingStatistics) Ready(context.Context) error { return nil }

// errorsEnv es una app con token válido y un Node simulado que cuenta llamadas.
type errorsEnv struct {
	app   *fiber.App
	token string
	node  *countingStatistics
}

func newErrorsEnv(t *testing.T, cfg config.Config) errorsEnv {
	t.Helper()
	issuer := newTestIssuer(t)
	node := &countingStatistics{}
	return errorsEnv{
		app:   NewApp(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{Auth: issuer, Statistics: node}),
		token: mustUserToken(t, issuer),
		node:  node,
	}
}

// request envía una petición. contentType vacío significa sin cabecera; withToken
// añade Authorization con un token de usuario válido.
func (e errorsEnv) request(t *testing.T, method, target, contentType, body string, withToken bool) *http.Response {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if withToken {
		req.Header.Set("Authorization", "Bearer "+e.token)
	}
	return send(t, e.app, req)
}

// expectRFC9457 comprueba el contrato común de todo error (D10): status esperado,
// application/problem+json, type, title estándar, detail en texto, instance con
// la ruta y ninguna traza de pila. Devuelve el problema para aserciones propias.
func expectRFC9457(t *testing.T, resp *http.Response, status int, path string) map[string]any {
	t.Helper()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("no se pudo leer la respuesta: %v", err)
	}
	for _, marker := range stackTraceMarkers {
		if strings.Contains(string(raw), marker) {
			t.Errorf("la respuesta de error parece incluir una traza (%q): %s", marker, raw)
		}
	}
	resp.Body = io.NopCloser(strings.NewReader(string(raw)))

	problem := expectProblemResponse(t, resp, status)
	if detail, _ := problem["detail"].(string); detail == "" {
		t.Errorf("detail vacío: %s", raw)
	}
	if problem["instance"] != path {
		t.Errorf("instance = %v, esperaba %q: %s", problem["instance"], path, raw)
	}
	return problem
}

// expectNodeUntouched comprueba que el error se cortó antes de llamar a Node.
func expectNodeUntouched(t *testing.T, env errorsEnv) {
	t.Helper()
	if calls := env.node.calls.Load(); calls != 0 {
		t.Errorf("statistics-api recibió %d llamadas pese al error de entrada", calls)
	}
}

func TestMatrixRoutes_UnsupportedMediaType(t *testing.T) {
	contentTypes := []struct{ name, value string }{
		{"text_plain", "text/plain"},
		{"text_plain_with_charset", "text/plain; charset=utf-8"},
		{"form_urlencoded", "application/x-www-form-urlencoded"},
		{"xml", "application/xml"},
		{"json_patch_which_only_starts_with_json", "application/json-patch+json"},
		{"missing_header", ""},
	}
	for _, route := range matrixRoutes {
		for _, ct := range contentTypes {
			t.Run(route.name+"_"+ct.name+"_gets_415_problem_json", func(t *testing.T) { // HTTP-001, D10
				// Arrange: el body es una matriz válida, así que solo el tipo puede causar el error.
				env := newErrorsEnv(t, testConfig())

				// Act
				resp := env.request(t, http.MethodPost, route.path, ct.value, validMatrix, true)

				// Assert
				expectRFC9457(t, resp, http.StatusUnsupportedMediaType, route.path)
				expectNodeUntouched(t, env)
			})
		}

		t.Run(route.name+"_json_with_a_charset_parameter_is_accepted", func(t *testing.T) { // HTTP-001, D10
			// Arrange
			env := newErrorsEnv(t, testConfig())

			// Act
			resp := env.request(t, http.MethodPost, route.path, "application/json; charset=utf-8", validMatrix, true)

			// Assert
			if resp.StatusCode != http.StatusOK {
				body, _ := io.ReadAll(resp.Body)
				t.Fatalf("status = %d, esperaba 200: %s", resp.StatusCode, body)
			}
		})
	}
}

func TestMatrixRoutes_BadRequest(t *testing.T) {
	bodies := []struct{ name, body string }{
		{"truncated_json", `[[1,2],[3`},
		{"malformed_json", `[[1,2],[3,]]`},
		{"extra_closing_bracket", `[[1,2],[3,4]]]`},
		{"extra_closing_brace", `{"matrix": [[1,2],[3,4]]}}`},
		{"unknown_field", `{"matrix": [[4]], "extra": 1}`},
		{"string_in_cell", `[[1,"2"],[3,4]]`},
		{"boolean_in_cell", `[[1,true],[3,4]]`},
	}
	for _, route := range matrixRoutes {
		for _, tc := range bodies {
			t.Run(route.name+"_"+tc.name+"_gets_400_problem_json", func(t *testing.T) { // HTTP-002, D5
				// Arrange
				env := newErrorsEnv(t, testConfig())

				// Act
				resp := env.request(t, http.MethodPost, route.path, "application/json", tc.body, true)

				// Assert
				expectRFC9457(t, resp, http.StatusBadRequest, route.path)
				expectNodeUntouched(t, env)
			})
		}
	}
}

func TestMatrixRoutes_UnprocessableMatrix(t *testing.T) {
	bodies := []struct{ name, body string }{
		{"empty_array", `[]`},
		{"empty_row", `[[]]`},
		{"empty_matrix_in_object_form", `{"matrix": []}`},
		{"ragged_rows", `[[1,2],[3]]`},
		{"ragged_rows_in_object_form", `{"matrix": [[1,2,3],[4,5]]}`},
		{"null_in_a_row", `[[1,null],[3,4]]`},
		{"null_in_object_form", `{"matrix": [[null]]}`},
	}
	for _, route := range matrixRoutes {
		for _, tc := range bodies {
			t.Run(route.name+"_"+tc.name+"_gets_422_problem_json", func(t *testing.T) { // HTTP-003, D5
				// Arrange
				env := newErrorsEnv(t, testConfig())

				// Act
				resp := env.request(t, http.MethodPost, route.path, "application/json", tc.body, true)

				// Assert
				expectRFC9457(t, resp, http.StatusUnprocessableEntity, route.path)
				expectNodeUntouched(t, env)
			})
		}

		t.Run(route.name+"_matrix_above_the_configured_dimension_gets_422", func(t *testing.T) { // HTTP-003, D5, D14
			// Arrange: D5 incluye "demasiado grande" entre los 422.
			cfg := testConfig()
			cfg.MaxDimension = 3
			env := newErrorsEnv(t, cfg)

			// Act
			resp := env.request(t, http.MethodPost, route.path, "application/json", `[[1,2,3,4]]`, true)

			// Assert
			expectRFC9457(t, resp, http.StatusUnprocessableEntity, route.path)
			expectNodeUntouched(t, env)
		})
	}
}

func TestRotate_InvalidDegrees(t *testing.T) {
	const path = "/api/v1/matrices/rotate"

	t.Run("degrees_outside_90_180_270_is_a_client_error_never_a_500", func(t *testing.T) { // HTTP-003
		for _, degrees := range []string{"0", "45", "91", "360", "-90", "450", "abc", "90.5", "1e2", "9999999999999999999"} {
			// Arrange
			env := newErrorsEnv(t, testConfig())

			// Act
			resp := env.request(t, http.MethodPost, path+"?degrees="+degrees, "application/json", validMatrix, true)

			// Assert: el contrato implementado es 400; se admite 422 porque la
			// especificación no fija cuál de los dos (pendiente de decisión).
			if resp.StatusCode != http.StatusBadRequest && resp.StatusCode != http.StatusUnprocessableEntity {
				body, _ := io.ReadAll(resp.Body)
				t.Errorf("degrees=%s: status = %d, esperaba 400 o 422: %s", degrees, resp.StatusCode, body)
				continue
			}
			expectRFC9457(t, resp, resp.StatusCode, path)
			expectNodeUntouched(t, env)
		}
	})

	t.Run("the_valid_angles_are_accepted_so_the_rejections_depend_on_the_value", func(t *testing.T) { // HTTP-003
		for _, degrees := range []int{90, 180, 270} {
			// Arrange
			env := newErrorsEnv(t, testConfig())

			// Act
			resp := env.request(t, http.MethodPost, path+"?degrees="+itoa(degrees), "application/json", validMatrix, true)

			// Assert
			if resp.StatusCode != http.StatusOK {
				body, _ := io.ReadAll(resp.Body)
				t.Errorf("degrees=%d: status = %d, esperaba 200: %s", degrees, resp.StatusCode, body)
			}
		}
	})
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestUnknownRoutes(t *testing.T) {
	cases := []struct {
		name, method, path string
		withToken          bool
	}{
		{"get_unknown_root_path", http.MethodGet, "/nope", false},
		{"post_unknown_root_path", http.MethodPost, "/nope", false},
		{"get_unknown_path_under_api", http.MethodGet, "/api/v1/nope", false},
		{"post_unknown_path_under_api", http.MethodPost, "/api/v1/nope", true},
		{"get_unknown_matrix_operation", http.MethodGet, "/api/v1/matrices/nope", true},
		{"post_unknown_matrix_operation", http.MethodPost, "/api/v1/matrices/nope", true},
		{"unversioned_path", http.MethodPost, "/api/matrices/qr", true},
	}
	for _, tc := range cases {
		t.Run(tc.name+"_gets_404_problem_json_without_stack_trace", func(t *testing.T) { // HTTP-004, D10
			// Arrange
			env := newErrorsEnv(t, testConfig())
			body := ""
			if tc.method == http.MethodPost {
				body = validMatrix
			}

			// Act
			resp := env.request(t, tc.method, tc.path, "application/json", body, tc.withToken)

			// Assert
			problem := expectRFC9457(t, resp, http.StatusNotFound, tc.path)
			if detail, _ := problem["detail"].(string); !strings.Contains(detail, tc.path) {
				t.Errorf("el detail debe nombrar la ruta %q: %q", tc.path, detail)
			}
			expectNodeUntouched(t, env)
		})
	}
}

func TestMatrixRoutes_BodyTooLarge(t *testing.T) {
	for _, route := range matrixRoutes {
		t.Run(route.name+"_body_over_the_limit_gets_413_problem_json", func(t *testing.T) { // HTTP-005, spec 2.4
			// Arrange: app.Test no puede probar este caso, porque fasthttp corta
			// antes de entregar la petición y devuelve un error en lugar de la
			// respuesta. Se usa un servidor real y un socket que declara un
			// Content-Length de 2 MiB, mayor que el mínimo de 1 MiB (MaxDimension 2).
			cfg := testConfig()
			cfg.MaxDimension = 2
			env := newErrorsEnv(t, cfg)
			declared := 2 << 20
			if declared <= bodyLimit(cfg.MaxDimension) {
				t.Fatalf("el tamaño declarado (%d) no supera el límite (%d)", declared, bodyLimit(cfg.MaxDimension))
			}
			addr := listen(t, env.app)

			// Act
			resp := rawPost(t, addr, route.path, env.token, declared)

			// Assert
			expectRFC9457(t, resp, http.StatusRequestEntityTooLarge, route.path)
			expectNodeUntouched(t, env)
		})
	}
}

// listen levanta la app en un puerto libre de loopback y la apaga al terminar.
func listen(t *testing.T, app *fiber.App) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("no se pudo abrir un puerto: %v", err)
	}
	go func() { _ = app.Listener(ln, fiber.ListenConfig{DisableStartupMessage: true}) }()
	t.Cleanup(func() { _ = app.Shutdown() })
	return ln.Addr().String()
}

// rawPost envía solo las cabeceras de un POST JSON que declara contentLength
// bytes y lee la respuesta. El servidor responde 413 al ver la cabecera, sin
// esperar el cuerpo, así que no hace falta enviar megabytes.
func rawPost(t *testing.T, addr, path, token string, contentLength int) *http.Response {
	t.Helper()
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatalf("no se pudo conectar: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))

	_, err = fmt.Fprintf(conn, "POST %s HTTP/1.1\r\nHost: matrix-api\r\nContent-Type: application/json\r\n"+
		"Authorization: Bearer %s\r\nContent-Length: %d\r\nConnection: close\r\n\r\n[[1]]", path, token, contentLength)
	if err != nil {
		t.Fatalf("no se pudo enviar la petición: %v", err)
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatalf("no se pudo leer la respuesta: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func TestMatrixRoutes_UnexpectedErrors(t *testing.T) {
	for _, route := range matrixRoutes {
		t.Run(route.name+"_an_unexpected_error_becomes_a_generic_500_without_internal_details", func(t *testing.T) { // HTTP-006, spec 2.4
			// Arrange: el mensaje del error imita lo que no debe llegar al cliente.
			const secret = "fallo-interno /srv/app/internal/statistics/client.go:99 goroutine 7"
			issuer := newTestIssuer(t)
			app := NewApp(testConfig(), slog.New(slog.NewTextHandler(io.Discard, nil)),
				Deps{Auth: issuer, Statistics: failingStatistics{err: errors.New(secret)}})
			env := errorsEnv{app: app, token: mustUserToken(t, issuer)}

			// Act
			resp := env.request(t, http.MethodPost, route.path, "application/json", validMatrix, true)

			// Assert
			raw, _ := io.ReadAll(resp.Body)
			if strings.Contains(string(raw), "fallo-interno") || strings.Contains(string(raw), "client.go") {
				t.Errorf("el 500 filtra el mensaje interno: %s", raw)
			}
			resp.Body = io.NopCloser(strings.NewReader(string(raw)))
			expectRFC9457(t, resp, http.StatusInternalServerError, route.path)
		})
	}
}
