package httpapi

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/golang-jwt/jwt/v5"

	"matrix-api/internal/auth"
	"matrix-api/internal/config"
	"matrix-api/internal/statistics"
)

// Integración Go → Node: handlers reales con el cliente real de
// internal/statistics y un statistics-api simulado con httptest.Server.
// Cubre docs/especificacion.md (2.3, 2.5.1 y 5) y docs/decisiones.md (D10 y D11).

const nodeStatsJSON = `{"global":{"max":4,"min":1,"average":2.5,"sum":10,"count":4},` +
	`"byMatrix":[{"name":"rotated","rows":2,"columns":2,"max":4,"min":1,"average":2.5,"sum":10,"isDiagonal":false}],` +
	`"anyDiagonal":false,"diagonalMatrices":[]}`

// nodeCall es lo que el Node simulado recibió.
type nodeCall struct {
	method, path, contentType, authorization, requestID string
	body                                                []byte
}

type nodeRecorder struct {
	mu    sync.Mutex
	calls []nodeCall
}

func (r *nodeRecorder) add(c nodeCall) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, c)
}

// only devuelve la única llamada recibida o falla la prueba.
func (r *nodeRecorder) only(t *testing.T) nodeCall {
	t.Helper()
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.calls) != 1 {
		t.Fatalf("Node recibió %d peticiones, esperaba 1", len(r.calls))
	}
	return r.calls[0]
}

// startNode levanta un Node simulado. respond decide la respuesta.
func startNode(t *testing.T, respond func(w http.ResponseWriter, r *http.Request)) (*httptest.Server, *nodeRecorder) {
	t.Helper()
	rec := &nodeRecorder{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		rec.add(nodeCall{
			method:        r.Method,
			path:          r.URL.Path,
			contentType:   r.Header.Get("Content-Type"),
			authorization: r.Header.Get("Authorization"),
			requestID:     r.Header.Get("X-Request-Id"),
			body:          raw,
		})
		respond(w, r)
	}))
	t.Cleanup(server.Close)
	return server, rec
}

func okNode(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, nodeStatsJSON)
}

// keyedIssuer crea un Issuer y devuelve también su clave pública, para que la
// prueba pueda verificar el token de servicio que recibe el Node simulado.
func keyedIssuer(t *testing.T) (*auth.Issuer, *rsa.PublicKey) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	privDER, _ := x509.MarshalPKCS8PrivateKey(key)
	pubDER, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
	issuer, err := auth.New(
		string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: privDER})),
		string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pubDER})),
	)
	if err != nil {
		t.Fatal(err)
	}
	return issuer, &key.PublicKey
}

// integrationApp arma la API con el cliente real apuntando a nodeURL.
func integrationApp(issuer *auth.Issuer, nodeURL string, timeout time.Duration) *fiber.App {
	cfg := config.Config{
		MaxDimension: 250, MaxAbsValue: 1e150, MaxStepsMB: 16, StatisticsTimeout: timeout,
	}
	client := statistics.New(nodeURL, timeout, issuer.IssueService)
	return NewApp(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{Auth: issuer, Statistics: client})
}

func authorized(t *testing.T, issuer *auth.Issuer) map[string]string {
	return map[string]string{"Authorization": "Bearer " + mustUserToken(t, issuer)}
}

func TestIntegration_MatrixToNode_Success(t *testing.T) {
	t.Run("qr_sends_Q_and_R_to_node_and_returns_its_statistics_unchanged", func(t *testing.T) { // INT-005
		// Arrange
		issuer, _ := keyedIssuer(t)
		node, rec := startNode(t, okNode)
		app := integrationApp(issuer, node.URL, time.Second)

		// Act
		resp := postJSON(t, app, "/api/v1/matrices/qr", `[[1,2],[3,4]]`, authorized(t, issuer))

		// Assert
		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(resp.Body)
			t.Fatalf("status = %d: %s", resp.StatusCode, body)
		}
		var got map[string]json.RawMessage
		if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		var want, have any
		_ = json.Unmarshal([]byte(nodeStatsJSON), &want)
		_ = json.Unmarshal(got["statistics"], &have)
		if !jsonEqual(want, have) {
			t.Errorf("statistics = %s, esperaba la respuesta de Node sin cambios", got["statistics"])
		}

		call := rec.only(t)
		if call.method != http.MethodPost || call.path != "/api/v1/statistics" || call.contentType != "application/json" {
			t.Errorf("petición a Node = %s %s (%s), esperaba POST /api/v1/statistics con application/json",
				call.method, call.path, call.contentType)
		}
		if names := sentNames(t, call); !slices.Equal(names, []string{"Q", "R"}) {
			t.Errorf("matrices enviadas = %v, esperaba [Q R]", names)
		}
	})

	t.Run("rotate_sends_a_single_matrix_named_rotated", func(t *testing.T) { // INT-005
		// Arrange
		issuer, _ := keyedIssuer(t)
		node, rec := startNode(t, okNode)
		app := integrationApp(issuer, node.URL, time.Second)

		// Act
		resp := postJSON(t, app, "/api/v1/matrices/rotate?degrees=90", `[[1,2],[3,4]]`, authorized(t, issuer))

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, esperaba 200", resp.StatusCode)
		}
		call := rec.only(t)
		var body struct {
			Matrices []struct {
				Name   string      `json:"name"`
				Values [][]float64 `json:"values"`
			} `json:"matrices"`
		}
		if err := json.Unmarshal(call.body, &body); err != nil {
			t.Fatal(err)
		}
		if len(body.Matrices) != 1 || body.Matrices[0].Name != "rotated" {
			t.Fatalf("matrices enviadas = %+v, esperaba una llamada rotated", body.Matrices)
		}
		// 90 grados en sentido horario: rotada[j][m-1-i] = original[i][j].
		if want := [][]float64{{3, 1}, {4, 2}}; !jsonEqual(want, body.Matrices[0].Values) {
			t.Errorf("valores enviados = %v, esperaba %v", body.Matrices[0].Values, want)
		}
	})
}

func TestIntegration_MatrixToNode_ServiceToken(t *testing.T) {
	t.Run("node_receives_a_60s_service_token_and_not_the_user_token", func(t *testing.T) { // INT-006, D11
		// Arrange
		issuer, public := keyedIssuer(t)
		node, rec := startNode(t, okNode)
		app := integrationApp(issuer, node.URL, time.Second)
		userHeaders := authorized(t, issuer)

		// Act
		resp := postJSON(t, app, "/api/v1/matrices/qr", `[[1,2],[3,4]]`, userHeaders)

		// Assert
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, esperaba 200", resp.StatusCode)
		}
		call := rec.only(t)
		if call.authorization == userHeaders["Authorization"] {
			t.Fatal("Go reenvió el token del usuario; D11 exige un token de servicio propio")
		}
		raw, ok := strings.CutPrefix(call.authorization, "Bearer ")
		if !ok {
			t.Fatalf("Authorization = %q, esperaba esquema Bearer", call.authorization)
		}
		var claims jwt.RegisteredClaims
		parsed, err := jwt.ParseWithClaims(raw, &claims, func(*jwt.Token) (any, error) { return public, nil },
			jwt.WithValidMethods([]string{"RS256"}))
		if err != nil || !parsed.Valid {
			t.Fatalf("el token enviado a Node no verifica con la clave pública: %v", err)
		}
		if claims.Issuer != "matrix-api" || claims.Subject != "matrix-api" ||
			!slices.Equal(claims.Audience, []string{"statistics-api"}) {
			t.Errorf("claims = iss %q, sub %q, aud %v; esperaba matrix-api, matrix-api y statistics-api",
				claims.Issuer, claims.Subject, claims.Audience)
		}
		if claims.ExpiresAt == nil || claims.IssuedAt == nil || claims.ExpiresAt.Sub(claims.IssuedAt.Time) != 60*time.Second {
			t.Errorf("el token de servicio debe durar 60 s: iat %v, exp %v", claims.IssuedAt, claims.ExpiresAt)
		}
	})
}

func TestIntegration_MatrixToNode_RequestID(t *testing.T) {
	t.Run("a_client_request_id_reaches_node_and_comes_back_in_the_response", func(t *testing.T) { // INT-007
		// Arrange
		issuer, _ := keyedIssuer(t)
		node, rec := startNode(t, okNode)
		app := integrationApp(issuer, node.URL, time.Second)
		headers := authorized(t, issuer)
		headers["X-Request-Id"] = "trazado-cliente-123"

		// Act
		resp := postJSON(t, app, "/api/v1/matrices/qr", `[[1,2],[3,4]]`, headers)

		// Assert
		if got := resp.Header.Get("X-Request-Id"); got != "trazado-cliente-123" {
			t.Errorf("X-Request-Id de la respuesta = %q, esperaba el enviado", got)
		}
		if got := rec.only(t).requestID; got != "trazado-cliente-123" {
			t.Errorf("X-Request-Id que recibió Node = %q, esperaba el del cliente", got)
		}
	})

	t.Run("without_a_client_request_id_go_generates_one_and_forwards_the_same", func(t *testing.T) { // INT-007
		// Arrange
		issuer, _ := keyedIssuer(t)
		node, rec := startNode(t, okNode)
		app := integrationApp(issuer, node.URL, time.Second)

		// Act
		resp := postJSON(t, app, "/api/v1/matrices/qr", `[[1,2],[3,4]]`, authorized(t, issuer))

		// Assert
		generated := resp.Header.Get("X-Request-Id")
		if generated == "" {
			t.Fatal("la respuesta no trae X-Request-Id")
		}
		if got := rec.only(t).requestID; got != generated {
			t.Errorf("Node recibió %q y la respuesta lleva %q: deben ser el mismo id", got, generated)
		}
	})
}

func TestIntegration_MatrixToNode_Failures(t *testing.T) {
	routes := []struct{ name, path string }{
		{"qr", "/api/v1/matrices/qr"},
		{"rotate", "/api/v1/matrices/rotate"},
	}
	for _, route := range routes {
		for _, status := range []int{http.StatusInternalServerError, http.StatusUnauthorized, http.StatusServiceUnavailable} {
			t.Run(route.name+"_node_"+http.StatusText(status)+"_becomes_502_without_leaking_its_body", func(t *testing.T) { // INT-008
				// Arrange
				issuer, _ := keyedIssuer(t)
				node, _ := startNode(t, func(w http.ResponseWriter, _ *http.Request) {
					w.WriteHeader(status)
					_, _ = io.WriteString(w, `{"detail":"TypeError en statistics.ts:42 secreto-interno"}`)
				})
				app := integrationApp(issuer, node.URL, time.Second)

				// Act
				resp := postJSON(t, app, route.path, `[[1,2],[3,4]]`, authorized(t, issuer))

				// Assert
				body, _ := io.ReadAll(resp.Body)
				if strings.Contains(string(body), "secreto-interno") || strings.Contains(string(body), "statistics.ts") {
					t.Errorf("la respuesta filtra el cuerpo de Node: %s", body)
				}
				resp.Body = io.NopCloser(strings.NewReader(string(body)))
				expectProblemResponse(t, resp, http.StatusBadGateway)
			})
		}

		t.Run(route.name+"_node_down_becomes_502", func(t *testing.T) { // INT-008
			// Arrange
			issuer, _ := keyedIssuer(t)
			dead := httptest.NewServer(http.NotFoundHandler())
			url := dead.URL
			dead.Close()
			app := integrationApp(issuer, url, time.Second)

			// Act
			resp := postJSON(t, app, route.path, `[[1,2],[3,4]]`, authorized(t, issuer))

			// Assert
			expectProblemResponse(t, resp, http.StatusBadGateway)
		})

		t.Run(route.name+"_node_timeout_becomes_504", func(t *testing.T) { // INT-009
			// Arrange
			issuer, _ := keyedIssuer(t)
			node, _ := startNode(t, func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
			app := integrationApp(issuer, node.URL, 100*time.Millisecond)

			// Act
			resp := postJSON(t, app, route.path, `[[1,2],[3,4]]`, authorized(t, issuer))

			// Assert
			expectProblemResponse(t, resp, http.StatusGatewayTimeout)
		})
	}
}

func TestIntegration_Ready(t *testing.T) {
	t.Run("ready_is_200_when_node_answers_and_not_200_when_it_is_down", func(t *testing.T) { // INT-010
		// Arrange
		issuer, _ := keyedIssuer(t)
		node, rec := startNode(t, func(w http.ResponseWriter, _ *http.Request) {
			_, _ = io.WriteString(w, `{"status":"ready"}`)
		})
		up := integrationApp(issuer, node.URL, time.Second)
		dead := httptest.NewServer(http.NotFoundHandler())
		url := dead.URL
		dead.Close()
		down := integrationApp(issuer, url, time.Second)

		// Act
		respUp := send(t, up, httptest.NewRequest(http.MethodGet, "/ready", nil))
		respDown := send(t, down, httptest.NewRequest(http.MethodGet, "/ready", nil))

		// Assert
		if respUp.StatusCode != http.StatusOK {
			t.Errorf("con Node arriba, /ready = %d, esperaba 200", respUp.StatusCode)
		}
		if call := rec.only(t); call.method != http.MethodGet || call.path != "/ready" {
			t.Errorf("Go consultó %s %s, esperaba GET /ready", call.method, call.path)
		}
		if respDown.StatusCode == http.StatusOK {
			t.Error("con Node caído, /ready no debe responder 200")
		}
	})
}

// sentNames devuelve los nombres de las matrices que Go envió a Node.
func sentNames(t *testing.T, call nodeCall) []string {
	t.Helper()
	var body struct {
		Matrices []struct {
			Name string `json:"name"`
		} `json:"matrices"`
	}
	if err := json.Unmarshal(call.body, &body); err != nil {
		t.Fatalf("el cuerpo enviado a Node no es JSON: %v", err)
	}
	names := make([]string, len(body.Matrices))
	for i, m := range body.Matrices {
		names[i] = m.Name
	}
	return names
}

// jsonEqual compara dos valores por su serialización JSON canónica.
func jsonEqual(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}
