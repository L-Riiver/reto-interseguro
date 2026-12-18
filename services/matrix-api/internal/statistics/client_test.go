package statistics_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"matrix-api/internal/statistics"
)

// Pruebas del cliente de statistics-api, con Node simulado por httptest.Server.
// Cubren docs/especificacion.md (2.3, 2.4, 2.5.1, 2.6 y 5) y docs/decisiones.md
// (D10 y D11): POST con JSON, token de servicio, X-Request-Id, 502 y 504.

const nodeStats = `{"global":{"max":5,"min":-0.8,"average":0.775,"sum":6.2,"count":8},` +
	`"byMatrix":[{"name":"Q","rows":2,"columns":2,"max":0.8,"min":-0.8,"average":0.3,"sum":1.2,"isDiagonal":false}],` +
	`"anyDiagonal":true,"diagonalMatrices":["R"]}`

func fixedToken(token string) statistics.TokenSource {
	return func() (string, error) { return token, nil }
}

var sampleMatrices = []statistics.NamedMatrix{
	{Name: "Q", Values: [][]float64{{0.6, -0.8}, {0.8, 0.6}}},
	{Name: "R", Values: [][]float64{{5, 0}, {0, 0}}},
}

// received es lo que el Node simulado vio en una petición.
type received struct {
	method, path, contentType, authorization, requestID string
	body                                                []byte
}

// nodeLog guarda lo que recibió el Node simulado; el handler corre en otra
// goroutine, así que el acceso va con mutex.
type nodeLog struct {
	mu   sync.Mutex
	list []received
}

func (l *nodeLog) add(r received) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.list = append(l.list, r)
}

func (l *nodeLog) at(i int) received {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.list[i]
}

func (l *nodeLog) len() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.list)
}

// nodeServer crea un Node simulado que guarda la petición y responde con status y body.
func nodeServer(t *testing.T, status int, body string) (*httptest.Server, *nodeLog) {
	t.Helper()
	seen := &nodeLog{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		seen.add(received{
			method:        r.Method,
			path:          r.URL.Path,
			contentType:   r.Header.Get("Content-Type"),
			authorization: r.Header.Get("Authorization"),
			requestID:     r.Header.Get("X-Request-Id"),
			body:          raw,
		})
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(server.Close)
	return server, seen
}

// slowServer es un Node que no responde hasta que el cliente se rinde.
func slowServer(t *testing.T) *httptest.Server {
	t.Helper()
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	// Server.Close espera a los handlers: se les avisa antes para que terminen.
	t.Cleanup(func() { close(release); server.Close() })
	return server
}

// closedServerURL devuelve la URL de un servidor que ya no escucha (Node caído).
func closedServerURL(t *testing.T) string {
	t.Helper()
	server := httptest.NewServer(http.NotFoundHandler())
	url := server.URL
	server.Close()
	return url
}

func TestCompute_Success(t *testing.T) {
	t.Run("posts_json_with_service_token_and_request_id_and_returns_the_body_untouched", func(t *testing.T) { // INT-001
		// Arrange
		server, seen := nodeServer(t, http.StatusOK, nodeStats)
		client := statistics.New(server.URL, time.Second, fixedToken("token-de-servicio"))

		// Act
		got, err := client.Compute(context.Background(), "trazado-123", sampleMatrices)

		// Assert
		if err != nil {
			t.Fatalf("Compute: %v", err)
		}
		if string(got) != nodeStats {
			t.Errorf("el cuerpo debe devolverse tal cual:\n got  %s\n want %s", got, nodeStats)
		}
		if seen.len() != 1 {
			t.Fatalf("Node recibió %d peticiones, esperaba 1", seen.len())
		}
		req := seen.at(0)
		if req.method != http.MethodPost || req.path != "/api/v1/statistics" {
			t.Errorf("petición %s %s, esperaba POST /api/v1/statistics", req.method, req.path)
		}
		if req.contentType != "application/json" {
			t.Errorf("Content-Type = %q, esperaba application/json", req.contentType)
		}
		if req.authorization != "Bearer token-de-servicio" {
			t.Errorf("Authorization = %q, esperaba el token de servicio con esquema Bearer", req.authorization)
		}
		if req.requestID != "trazado-123" {
			t.Errorf("X-Request-Id = %q, esperaba el recibido", req.requestID)
		}
	})

	t.Run("sends_the_generic_matrices_contract_with_names_and_values", func(t *testing.T) { // INT-001
		// Arrange
		server, seen := nodeServer(t, http.StatusOK, nodeStats)
		client := statistics.New(server.URL, time.Second, fixedToken("t"))

		// Act
		_, err := client.Compute(context.Background(), "id", sampleMatrices)

		// Assert
		if err != nil {
			t.Fatalf("Compute: %v", err)
		}
		var body struct {
			Matrices []struct {
				Name   string      `json:"name"`
				Values [][]float64 `json:"values"`
			} `json:"matrices"`
		}
		if err := json.Unmarshal(seen.at(0).body, &body); err != nil {
			t.Fatalf("el cuerpo enviado no es JSON: %v", err)
		}
		if len(body.Matrices) != 2 || body.Matrices[0].Name != "Q" || body.Matrices[1].Name != "R" {
			t.Fatalf("matrices enviadas = %+v, esperaba Q y R en orden", body.Matrices)
		}
		if body.Matrices[0].Values[0][1] != -0.8 || body.Matrices[1].Values[0][0] != 5 {
			t.Errorf("los valores no coinciden con los enviados: %+v", body.Matrices)
		}
	})

	t.Run("accepts_a_base_url_with_a_trailing_slash", func(t *testing.T) { // INT-001
		// Arrange
		server, seen := nodeServer(t, http.StatusOK, nodeStats)
		client := statistics.New(server.URL+"/", time.Second, fixedToken("t"))

		// Act
		_, err := client.Compute(context.Background(), "id", sampleMatrices)

		// Assert
		if err != nil || seen.at(0).path != "/api/v1/statistics" {
			t.Fatalf("Compute = %v, ruta %q", err, seen.at(0).path)
		}
	})

	t.Run("asks_the_token_source_for_a_token_on_every_call", func(t *testing.T) { // INT-001
		// Arrange: el token de servicio dura 60 s, así que no puede cachearse para siempre.
		server, seen := nodeServer(t, http.StatusOK, nodeStats)
		var calls atomic.Int32
		source := func() (string, error) {
			return "token-" + string(rune('0'+calls.Add(1))), nil
		}
		client := statistics.New(server.URL, time.Second, source)

		// Act
		_, err1 := client.Compute(context.Background(), "a", sampleMatrices)
		_, err2 := client.Compute(context.Background(), "b", sampleMatrices)

		// Assert
		if err1 != nil || err2 != nil {
			t.Fatalf("Compute: %v, %v", err1, err2)
		}
		if seen.at(0).authorization != "Bearer token-1" || seen.at(1).authorization != "Bearer token-2" {
			t.Errorf("tokens enviados = %q y %q, esperaba uno nuevo por llamada",
				seen.at(0).authorization, seen.at(1).authorization)
		}
	})
}

func TestCompute_NodeErrorsMapToUnavailable(t *testing.T) {
	statuses := []int{
		http.StatusBadRequest,
		http.StatusUnauthorized,
		http.StatusUnprocessableEntity,
		http.StatusInternalServerError,
		http.StatusBadGateway,
		http.StatusServiceUnavailable,
	}
	for _, status := range statuses {
		t.Run("node_"+http.StatusText(status)+"_is_ErrUnavailable", func(t *testing.T) { // INT-002
			// Arrange
			server, _ := nodeServer(t, status, `{"detail":"error interno de Node"}`)
			client := statistics.New(server.URL, time.Second, fixedToken("t"))

			// Act
			got, err := client.Compute(context.Background(), "id", sampleMatrices)

			// Assert
			if !errors.Is(err, statistics.ErrUnavailable) {
				t.Fatalf("error = %v, esperaba ErrUnavailable (502)", err)
			}
			if errors.Is(err, statistics.ErrTimeout) {
				t.Error("un error de Node no es un timeout")
			}
			if got != nil {
				t.Errorf("no debe devolver cuerpo ante un error, devolvió %s", got)
			}
		})
	}

	t.Run("unreachable_node_is_ErrUnavailable", func(t *testing.T) { // INT-002
		// Arrange
		client := statistics.New(closedServerURL(t), time.Second, fixedToken("t"))

		// Act
		_, err := client.Compute(context.Background(), "id", sampleMatrices)

		// Assert
		if !errors.Is(err, statistics.ErrUnavailable) || errors.Is(err, statistics.ErrTimeout) {
			t.Fatalf("error = %v, esperaba ErrUnavailable y no ErrTimeout", err)
		}
	})
}

func TestCompute_Timeouts(t *testing.T) {
	t.Run("node_slower_than_the_client_timeout_is_ErrTimeout", func(t *testing.T) { // INT-003
		// Arrange
		server := slowServer(t)
		client := statistics.New(server.URL, 50*time.Millisecond, fixedToken("t"))
		start := time.Now()

		// Act
		_, err := client.Compute(context.Background(), "id", sampleMatrices)

		// Assert
		if !errors.Is(err, statistics.ErrTimeout) {
			t.Fatalf("error = %v, esperaba ErrTimeout (504)", err)
		}
		if errors.Is(err, statistics.ErrUnavailable) {
			t.Error("un timeout no debe confundirse con ErrUnavailable")
		}
		if elapsed := time.Since(start); elapsed > 2*time.Second {
			t.Errorf("tardó %v: el timeout por llamada no cortó la espera", elapsed)
		}
	})

	t.Run("a_shorter_deadline_in_the_caller_context_is_ErrTimeout", func(t *testing.T) { // INT-003
		// Arrange: el cliente permitiría 5 s, pero el contexto de la petición vence antes.
		server := slowServer(t)
		client := statistics.New(server.URL, 5*time.Second, fixedToken("t"))
		ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
		defer cancel()

		// Act
		_, err := client.Compute(ctx, "id", sampleMatrices)

		// Assert
		if !errors.Is(err, statistics.ErrTimeout) {
			t.Fatalf("error = %v, esperaba ErrTimeout", err)
		}
	})
}

func TestReady(t *testing.T) {
	t.Run("returns_nil_when_node_answers_ready_with_200", func(t *testing.T) { // INT-004
		// Arrange
		server, seen := nodeServer(t, http.StatusOK, `{"status":"ready"}`)
		client := statistics.New(server.URL, time.Second, fixedToken("t"))

		// Act
		err := client.Ready(context.Background())

		// Assert
		if err != nil {
			t.Fatalf("Ready: %v", err)
		}
		if req := seen.at(0); req.method != http.MethodGet || req.path != "/ready" {
			t.Errorf("petición %s %s, esperaba GET /ready", req.method, req.path)
		}
	})

	t.Run("returns_ErrUnavailable_when_node_does_not_answer_200", func(t *testing.T) { // INT-004
		// Arrange
		server, _ := nodeServer(t, http.StatusServiceUnavailable, `{}`)
		client := statistics.New(server.URL, time.Second, fixedToken("t"))

		// Act
		err := client.Ready(context.Background())

		// Assert
		if !errors.Is(err, statistics.ErrUnavailable) {
			t.Fatalf("error = %v, esperaba ErrUnavailable", err)
		}
	})

	t.Run("returns_ErrUnavailable_when_node_is_down", func(t *testing.T) { // INT-004
		// Arrange
		client := statistics.New(closedServerURL(t), time.Second, fixedToken("t"))

		// Act
		err := client.Ready(context.Background())

		// Assert
		if !errors.Is(err, statistics.ErrUnavailable) {
			t.Fatalf("error = %v, esperaba ErrUnavailable", err)
		}
	})

	t.Run("returns_ErrTimeout_when_node_hangs", func(t *testing.T) { // INT-004
		// Arrange
		client := statistics.New(slowServer(t).URL, 50*time.Millisecond, fixedToken("t"))

		// Act
		err := client.Ready(context.Background())

		// Assert
		if !errors.Is(err, statistics.ErrTimeout) {
			t.Fatalf("error = %v, esperaba ErrTimeout", err)
		}
	})
}
