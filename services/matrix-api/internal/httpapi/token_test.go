package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/auth"
	"matrix-api/internal/config"
)

// Pruebas de POST /api/v1/auth/token y de la autenticación de las rutas
// protegidas. Cubren docs/especificacion.md (2.5 y 2.5.1) y docs/decisiones.md
// (D5, D10 y D11). El refresh ya lo prueba auth_test.go.

const (
	demoUser     = "demo"
	demoPassword = "clave-demo-falsa" // valor de prueba, no es un secreto real
)

func newTokenApp(t *testing.T, issuer *auth.Issuer) *fiber.App {
	t.Helper()
	cfg := config.Config{
		DemoUsername: demoUser, DemoPassword: demoPassword,
		MaxDimension: 250, MaxAbsValue: 1e150, MaxStepsMB: 16,
	}
	return NewApp(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{Auth: issuer, Statistics: fakeStatistics{}})
}

func send(t *testing.T, app *fiber.App, req *http.Request) *http.Response {
	t.Helper()
	resp, err := app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second, FailOnTimeout: true})
	if err != nil {
		t.Fatalf("la petición falló: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func postJSON(t *testing.T, app *fiber.App, path, body string, headers map[string]string) *http.Response {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	return send(t, app, req)
}

func credentials(user, password string) string {
	b, _ := json.Marshal(map[string]string{"username": user, "password": password})
	return string(b)
}

// expectProblemResponse comprueba la forma RFC 9457 de un error.
func expectProblemResponse(t *testing.T, resp *http.Response, status int) map[string]any {
	t.Helper()
	if resp.StatusCode != status {
		body, _ := io.ReadAll(resp.Body)
		t.Fatalf("status = %d, esperaba %d: %s", resp.StatusCode, status, body)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "application/problem+json") {
		t.Errorf("Content-Type = %q, esperaba application/problem+json", ct)
	}
	var problem map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&problem); err != nil {
		t.Fatalf("el error no es JSON: %v", err)
	}
	if problem["status"] != float64(status) || problem["title"] != http.StatusText(status) || problem["type"] != "about:blank" {
		t.Errorf("problema inesperado: %v", problem)
	}
	if _, ok := problem["detail"].(string); !ok {
		t.Errorf("falta detail: %v", problem)
	}
	return problem
}

func TestAuthToken_Success(t *testing.T) {
	t.Run("valid_credentials_return_a_bearer_token_of_900_seconds", func(t *testing.T) { // AUTH-006
		// Arrange
		issuer := newTestIssuer(t)
		app := newTokenApp(t, issuer)

		// Act
		resp := postJSON(t, app, "/api/v1/auth/token", credentials(demoUser, demoPassword), nil)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, esperaba 200", resp.StatusCode)
		}
		var body tokenResponse
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
			t.Fatalf("respuesta no es JSON: %v", err)
		}
		if body.TokenType != "Bearer" || body.ExpiresIn != 900 || body.AccessToken == "" {
			t.Errorf("respuesta = %+v, esperaba tokenType Bearer y expiresIn 900", body)
		}
		if got := resp.Header.Get("Cache-Control"); got != "no-store" {
			t.Errorf("Cache-Control = %q, un token no debe quedar en cachés", got)
		}
		subject, err := issuer.Verify(body.AccessToken)
		if err != nil || subject != demoUser {
			t.Errorf("el token emitido no verifica o su sub es %q: %v", subject, err)
		}
	})

	t.Run("the_issued_token_opens_the_protected_routes", func(t *testing.T) { // AUTH-006
		// Arrange
		issuer := newTestIssuer(t)
		app := newTokenApp(t, issuer)
		var body tokenResponse
		resp := postJSON(t, app, "/api/v1/auth/token", credentials(demoUser, demoPassword), nil)
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}

		// Act
		qr := postJSON(t, app, "/api/v1/matrices/qr", `[[1,2],[3,4]]`, map[string]string{"Authorization": "Bearer " + body.AccessToken})

		// Assert
		if qr.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, esperaba 200", qr.StatusCode)
		}
	})
}

func TestAuthToken_Rejections(t *testing.T) {
	bad := []struct{ name, body string }{
		{"wrong_password", credentials(demoUser, "otra-clave")},
		{"wrong_username", credentials("otro", demoPassword)},
		{"both_wrong", credentials("otro", "otra-clave")},
		{"empty_credentials", credentials("", "")},
		{"missing_password", `{"username":"demo"}`},
		{"password_with_different_case", credentials(demoUser, strings.ToUpper(demoPassword))},
	}
	for _, tc := range bad {
		t.Run("bad_credentials_get_401_without_a_token_"+tc.name, func(t *testing.T) { // AUTH-006
			// Arrange
			app := newTokenApp(t, newTestIssuer(t))

			// Act
			resp := postJSON(t, app, "/api/v1/auth/token", tc.body, nil)

			// Assert
			if got := resp.Header.Get("WWW-Authenticate"); got != "Bearer" {
				t.Errorf("WWW-Authenticate = %q, esperaba Bearer", got)
			}
			problem := expectProblemResponse(t, resp, http.StatusUnauthorized)
			if _, leaked := problem["accessToken"]; leaked {
				t.Error("un 401 no debe incluir token")
			}
		})
	}

	malformed := []struct{ name, body string }{
		{"empty_body", ``},
		{"truncated_json", `{"username":`},
		{"unknown_field", `{"username":"demo","password":"x","rol":"admin"}`},
		{"array_instead_of_object", `["demo","x"]`},
		{"numbers_instead_of_text", `{"username":1,"password":2}`},
	}
	for _, tc := range malformed {
		t.Run("malformed_body_gets_400_"+tc.name, func(t *testing.T) { // AUTH-006
			// Arrange
			app := newTokenApp(t, newTestIssuer(t))

			// Act
			resp := postJSON(t, app, "/api/v1/auth/token", tc.body, nil)

			// Assert
			expectProblemResponse(t, resp, http.StatusBadRequest)
		})
	}

	t.Run("the_eleventh_request_in_a_minute_gets_429_with_retry_after", func(t *testing.T) { // AUTH-006
		// Arrange: el contrato fija 10 por minuto y por IP en /auth/token.
		app := newTokenApp(t, newTestIssuer(t))
		for i := range 10 {
			if resp := postJSON(t, app, "/api/v1/auth/token", credentials(demoUser, demoPassword), nil); resp.StatusCode != http.StatusOK {
				t.Fatalf("petición %d: status = %d, esperaba 200", i+1, resp.StatusCode)
			}
		}

		// Act
		resp := postJSON(t, app, "/api/v1/auth/token", credentials(demoUser, demoPassword), nil)

		// Assert
		if resp.Header.Get("Retry-After") == "" {
			t.Error("falta la cabecera Retry-After")
		}
		expectProblemResponse(t, resp, http.StatusTooManyRequests)
	})
}

func TestProtectedRoutes_Authentication(t *testing.T) {
	routes := []string{"/api/v1/matrices/qr", "/api/v1/matrices/rotate"}

	for _, route := range routes {
		rejected := []struct {
			name   string
			header func(t *testing.T, issuer *auth.Issuer) (value string, present bool)
		}{
			{"no_authorization_header", func(*testing.T, *auth.Issuer) (string, bool) { return "", false }},
			{"empty_header", func(*testing.T, *auth.Issuer) (string, bool) { return "", true }},
			{"bearer_without_token", func(*testing.T, *auth.Issuer) (string, bool) { return "Bearer ", true }},
			{"basic_scheme", func(*testing.T, *auth.Issuer) (string, bool) { return "Basic ZGVtbzpkZW1v", true }},
			{"token_without_scheme", func(t *testing.T, i *auth.Issuer) (string, bool) { return mustUserToken(t, i), true }},
			{"garbage_token", func(*testing.T, *auth.Issuer) (string, bool) { return "Bearer abc.def.ghi", true }},
			{"service_token_audience_is_statistics_api_only", func(t *testing.T, i *auth.Issuer) (string, bool) {
				token, err := i.IssueService()
				if err != nil {
					t.Fatal(err)
				}
				return "Bearer " + token, true
			}},
		}
		for _, tc := range rejected {
			t.Run(strings.TrimPrefix(route, "/api/v1/matrices/")+"_rejects_"+tc.name, func(t *testing.T) { // AUTH-007
				// Arrange
				issuer := newTestIssuer(t)
				app := newTokenApp(t, issuer)
				headers := map[string]string{}
				if value, present := tc.header(t, issuer); present {
					headers["Authorization"] = value
				}

				// Act
				resp := postJSON(t, app, route, `[[1,2],[3,4]]`, headers)

				// Assert
				if got := resp.Header.Get("WWW-Authenticate"); got != "Bearer" {
					t.Errorf("WWW-Authenticate = %q, esperaba Bearer", got)
				}
				expectProblemResponse(t, resp, http.StatusUnauthorized)
			})
		}

		t.Run(strings.TrimPrefix(route, "/api/v1/matrices/")+"_accepts_a_valid_user_token", func(t *testing.T) { // AUTH-007
			// Arrange
			issuer := newTestIssuer(t)
			app := newTokenApp(t, issuer)

			// Act
			resp := postJSON(t, app, route, `[[1,2],[3,4]]`, map[string]string{"Authorization": "Bearer " + mustUserToken(t, issuer)})

			// Assert
			if resp.StatusCode != http.StatusOK {
				t.Fatalf("status = %d, esperaba 200", resp.StatusCode)
			}
		})
	}

	t.Run("health_and_ready_need_no_token", func(t *testing.T) { // AUTH-007
		// Arrange
		app := newTokenApp(t, newTestIssuer(t))

		for _, path := range []string{"/health", "/ready"} {
			// Act
			resp := send(t, app, httptest.NewRequest(http.MethodGet, path, nil))

			// Assert: sin token nunca responde 401; /ready además depende de Node.
			if resp.StatusCode == http.StatusUnauthorized {
				t.Errorf("%s respondió 401, es público", path)
			}
		}
	})
}

// mustUserToken emite un token de usuario o falla la prueba.
func mustUserToken(t *testing.T, issuer *auth.Issuer) string {
	t.Helper()
	token, err := issuer.IssueUser(demoUser)
	if err != nil {
		t.Fatal(err)
	}
	return token
}
