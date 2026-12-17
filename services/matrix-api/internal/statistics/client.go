// Package statistics es el cliente HTTP de matrix-api hacia statistics-api.
package statistics

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

// maxResponseBytes evita leer sin límite una respuesta inesperada.
const maxResponseBytes = 4 << 20

var (
	// ErrTimeout indica que statistics-api no respondió a tiempo (se responde 504).
	ErrTimeout = errors.New("statistics-api no respondió a tiempo")
	// ErrUnavailable indica que statistics-api falló o no se pudo contactar (se responde 502).
	ErrUnavailable = errors.New("statistics-api no está disponible")
)

// NamedMatrix es una matriz con nombre, como la espera statistics-api.
type NamedMatrix struct {
	Name   string      `json:"name"`
	Values [][]float64 `json:"values"`
}

// TokenSource entrega el token de servicio para cada llamada.
type TokenSource func() (string, error)

// Client llama a statistics-api con timeout, token de servicio y request id.
type Client struct {
	baseURL string
	timeout time.Duration
	http    *http.Client
	token   TokenSource
}

// New crea el cliente. El timeout se aplica por llamada con context; el
// http.Client lleva uno de respaldo por si alguien olvida el context.
func New(baseURL string, timeout time.Duration, token TokenSource) *Client {
	return &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		timeout: timeout,
		http:    &http.Client{Timeout: timeout + 5*time.Second},
		token:   token,
	}
}

// Compute envía las matrices y devuelve el JSON de estadísticas tal cual.
// No se decodifica: matrix-api solo lo reenvía, y así el contrato de Node
// no queda duplicado en Go.
func (c *Client) Compute(ctx context.Context, requestID string, matrices []NamedMatrix) (json.RawMessage, error) {
	token, err := c.token()
	if err != nil {
		return nil, fmt.Errorf("token de servicio: %w", err)
	}
	payload, err := json.Marshal(struct {
		Matrices []NamedMatrix `json:"matrices"`
	}{matrices})
	if err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/v1/statistics", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	if requestID != "" {
		req.Header.Set("X-Request-Id", requestID)
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, classify(err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return nil, classify(err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: respondió %d", ErrUnavailable, resp.StatusCode)
	}
	if !json.Valid(body) {
		return nil, fmt.Errorf("%w: respuesta que no es JSON", ErrUnavailable)
	}
	return body, nil
}

// Ready comprueba que statistics-api responde en /ready.
func (c *Client) Ready(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/ready", nil)
	if err != nil {
		return err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return classify(err)
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%w: /ready respondió %d", ErrUnavailable, resp.StatusCode)
	}
	return nil
}

// classify separa el timeout (504) de cualquier otro fallo de red (502).
func classify(err error) error {
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
		return fmt.Errorf("%w: %v", ErrTimeout, err)
	}
	return fmt.Errorf("%w: %v", ErrUnavailable, err)
}
