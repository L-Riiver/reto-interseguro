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
	"testing"

	"matrix-api/internal/auth"
	"matrix-api/internal/config"
)

// newTestIssuer crea un Issuer con un par RSA efímero, en los mismos formatos
// (PKCS#8 y SPKI) que produce scripts/generate-keys.mjs.
func newTestIssuer(t *testing.T) *auth.Issuer {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("no se pudo generar la clave: %v", err)
	}
	privDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	pubDER, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	privPEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: privDER})
	pubPEM := pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pubDER})
	issuer, err := auth.New(string(privPEM), string(pubPEM))
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	return issuer
}

func postRefresh(t *testing.T, issuer *auth.Issuer, bearer string) *http.Response {
	t.Helper()
	app := NewApp(config.Config{}, slog.New(slog.NewTextHandler(io.Discard, nil)), Deps{Auth: issuer})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("la petición falló: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func TestRefreshRenuevaTokenDeUsuario(t *testing.T) {
	issuer := newTestIssuer(t)
	token, err := issuer.IssueUser("demo")
	if err != nil {
		t.Fatal(err)
	}

	resp := postRefresh(t, issuer, token)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, se esperaba 200", resp.StatusCode)
	}
	var body tokenResponse
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("respuesta no es JSON: %v", err)
	}
	if body.ExpiresIn != int(auth.UserTokenTTL.Seconds()) || body.TokenType != "Bearer" {
		t.Fatalf("respuesta inesperada: %+v", body)
	}
	// El token nuevo conserva el usuario y sirve para matrix-api.
	subject, err := issuer.Verify(body.AccessToken)
	if err != nil || subject != "demo" {
		t.Fatalf("token renovado inválido: sub=%q err=%v", subject, err)
	}
}

func TestRefreshRechazaSinTokenOTokenDeServicio(t *testing.T) {
	issuer := newTestIssuer(t)
	service, err := issuer.IssueService()
	if err != nil {
		t.Fatal(err)
	}

	cases := map[string]string{
		"sin token":         "",
		"token falso":       "abc.def.ghi",
		"token de servicio": service, // su audiencia es solo statistics-api
	}
	for name, bearer := range cases {
		t.Run(name, func(t *testing.T) {
			if resp := postRefresh(t, issuer, bearer); resp.StatusCode != http.StatusUnauthorized {
				t.Fatalf("status = %d, se esperaba 401", resp.StatusCode)
			}
		})
	}
}
