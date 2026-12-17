package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"matrix-api/internal/config"
)

func TestHealth(t *testing.T) {
	app := NewApp(config.Config{}, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{})

	resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/health", nil))
	if err != nil {
		t.Fatalf("la petición falló: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, se esperaba %d", resp.StatusCode, http.StatusOK)
	}

	var body map[string]string
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("respuesta no es JSON: %v", err)
	}
	if body["status"] != "ok" || body["service"] != serviceName {
		t.Fatalf("respuesta inesperada: %v", body)
	}
}
