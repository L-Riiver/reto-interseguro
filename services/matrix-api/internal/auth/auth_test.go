package auth_test

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"matrix-api/internal/auth"
)

// Pruebas de internal/auth. Solo cubren contratos de docs/especificacion.md
// (2.5 y 2.5.1) y docs/decisiones.md (D11 y D12). Los tokens que el Issuer no
// puede emitir (vencidos, sin exp, con otro iss) se firman a mano con la misma
// clave, para probar la verificación sin tocar el código de producción.

// keyPair es un par RSA de 2048 bits en los formatos de scripts/generate-keys.mjs.
type keyPair struct {
	private    *rsa.PrivateKey
	privatePEM string
	publicPEM  string
}

var (
	keysOnce sync.Once
	keys     [2]keyPair // [0] es la clave del sistema, [1] una clave ajena
)

func testKeys(t *testing.T) (system, foreign keyPair) {
	t.Helper()
	keysOnce.Do(func() {
		for i := range keys {
			key, err := rsa.GenerateKey(rand.Reader, 2048)
			if err != nil {
				panic(err)
			}
			privDER, err := x509.MarshalPKCS8PrivateKey(key)
			if err != nil {
				panic(err)
			}
			pubDER, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
			if err != nil {
				panic(err)
			}
			keys[i] = keyPair{
				private:    key,
				privatePEM: string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: privDER})),
				publicPEM:  string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pubDER})),
			}
		}
	})
	return keys[0], keys[1]
}

func newIssuer(t *testing.T) *auth.Issuer {
	t.Helper()
	system, _ := testKeys(t)
	issuer, err := auth.New(system.privatePEM, system.publicPEM)
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	return issuer
}

// parseIssued lee un token emitido: comprueba la firma con la clave pública del
// sistema y devuelve su cabecera y sus claims, sin aplicar las reglas de audiencia.
func parseIssued(t *testing.T, token string) (header map[string]any, claims jwt.RegisteredClaims) {
	t.Helper()
	system, _ := testKeys(t)
	parsed, err := jwt.ParseWithClaims(token, &claims, func(*jwt.Token) (any, error) {
		return &system.private.PublicKey, nil
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithoutClaimsValidation())
	if err != nil {
		t.Fatalf("el token emitido no verifica con la clave pública: %v", err)
	}
	return parsed.Header, claims
}

// baseClaims devuelve los claims de un token de usuario válido para matrix-api.
func baseClaims() jwt.MapClaims {
	now := time.Now()
	return jwt.MapClaims{
		"iss": "matrix-api",
		"aud": []string{"matrix-api", "statistics-api"},
		"sub": "demo",
		"iat": now.Unix(),
		"exp": now.Add(15 * time.Minute).Unix(),
		"jti": "id-de-prueba",
	}
}

// sign firma claims con el método y la clave indicados.
func sign(t *testing.T, method jwt.SigningMethod, key any, claims jwt.MapClaims) string {
	t.Helper()
	token, err := jwt.NewWithClaims(method, claims).SignedString(key)
	if err != nil {
		t.Fatalf("no se pudo firmar el token de prueba: %v", err)
	}
	return token
}

func TestIssueUser_ContractClaims(t *testing.T) {
	t.Run("user_token_is_RS256_with_the_contract_claims", func(t *testing.T) { // AUTH-001
		// Arrange
		issuer := newIssuer(t)
		before := time.Now().Add(-2 * time.Second)

		// Act
		token, err := issuer.IssueUser("demo")

		// Assert
		if err != nil {
			t.Fatalf("IssueUser: %v", err)
		}
		header, claims := parseIssued(t, token)
		if header["alg"] != "RS256" || header["typ"] != "JWT" {
			t.Errorf("cabecera = %v, el contrato es alg RS256 y typ JWT", header)
		}
		if claims.Issuer != "matrix-api" {
			t.Errorf("iss = %q, esperaba matrix-api", claims.Issuer)
		}
		if want := []string{"matrix-api", "statistics-api"}; !slices.Equal(claims.Audience, want) {
			t.Errorf("aud = %v, esperaba %v", claims.Audience, want)
		}
		if claims.Subject != "demo" {
			t.Errorf("sub = %q, esperaba el usuario", claims.Subject)
		}
		if claims.ID == "" {
			t.Error("falta jti")
		}
		if claims.IssuedAt == nil || claims.IssuedAt.Before(before) || claims.IssuedAt.After(time.Now().Add(2*time.Second)) {
			t.Errorf("iat = %v, esperaba la hora actual", claims.IssuedAt)
		}
		if claims.ExpiresAt == nil || claims.IssuedAt == nil {
			t.Fatal("faltan iat o exp")
		}
		if got := claims.ExpiresAt.Sub(claims.IssuedAt.Time); got != 15*time.Minute {
			t.Errorf("exp - iat = %v, esperaba 15 minutos", got)
		}
	})

	t.Run("service_token_is_RS256_for_statistics_api_only", func(t *testing.T) { // AUTH-001
		// Arrange
		issuer := newIssuer(t)

		// Act
		token, err := issuer.IssueService()

		// Assert
		if err != nil {
			t.Fatalf("IssueService: %v", err)
		}
		header, claims := parseIssued(t, token)
		if header["alg"] != "RS256" || header["typ"] != "JWT" {
			t.Errorf("cabecera = %v, el contrato es alg RS256 y typ JWT", header)
		}
		if claims.Issuer != "matrix-api" {
			t.Errorf("iss = %q, esperaba matrix-api", claims.Issuer)
		}
		if want := []string{"statistics-api"}; !slices.Equal(claims.Audience, want) {
			t.Errorf("aud = %v, esperaba solo %v", claims.Audience, want)
		}
		if claims.Subject != "matrix-api" {
			t.Errorf("sub = %q, esperaba matrix-api", claims.Subject)
		}
		if claims.ID == "" || claims.IssuedAt == nil || claims.ExpiresAt == nil {
			t.Fatalf("faltan jti, iat o exp: %+v", claims)
		}
		if got := claims.ExpiresAt.Sub(claims.IssuedAt.Time); got != 60*time.Second {
			t.Errorf("exp - iat = %v, esperaba 60 segundos", got)
		}
	})

	t.Run("each_token_has_its_own_jti", func(t *testing.T) { // AUTH-001
		// Arrange
		issuer := newIssuer(t)

		// Act
		first, err1 := issuer.IssueUser("demo")
		second, err2 := issuer.IssueUser("demo")

		// Assert
		if err1 != nil || err2 != nil {
			t.Fatalf("IssueUser: %v, %v", err1, err2)
		}
		_, a := parseIssued(t, first)
		_, b := parseIssued(t, second)
		if a.ID == b.ID {
			t.Errorf("dos tokens comparten jti %q", a.ID)
		}
	})
}

func TestVerify_AcceptsValidTokens(t *testing.T) {
	t.Run("accepts_an_issued_user_token_and_returns_its_subject", func(t *testing.T) { // AUTH-002
		// Arrange
		issuer := newIssuer(t)
		token, err := issuer.IssueUser("demo")
		if err != nil {
			t.Fatal(err)
		}

		// Act
		subject, err := issuer.Verify(token)

		// Assert
		if err != nil || subject != "demo" {
			t.Fatalf("Verify = %q, %v; esperaba demo sin error", subject, err)
		}
	})

	t.Run("accepts_a_token_expired_within_the_30s_clock_tolerance", func(t *testing.T) { // AUTH-002
		// Arrange
		system, _ := testKeys(t)
		claims := baseClaims()
		claims["exp"] = time.Now().Add(-10 * time.Second).Unix()
		token := sign(t, jwt.SigningMethodRS256, system.private, claims)

		// Act
		subject, err := newIssuer(t).Verify(token)

		// Assert
		if err != nil || subject != "demo" {
			t.Fatalf("Verify = %q, %v; un token vencido hace 10 s entra en la tolerancia", subject, err)
		}
	})

	t.Run("accepts_a_single_string_audience_naming_matrix_api", func(t *testing.T) { // AUTH-002
		// Arrange
		system, _ := testKeys(t)
		claims := baseClaims()
		claims["aud"] = "matrix-api"
		token := sign(t, jwt.SigningMethodRS256, system.private, claims)

		// Act
		_, err := newIssuer(t).Verify(token)

		// Assert
		if err != nil {
			t.Fatalf("Verify: %v", err)
		}
	})

	t.Run("accepts_a_token_refreshed_from_a_valid_one", func(t *testing.T) { // AUTH-002, D12
		// Arrange: el refresh de D12 emite otro token de usuario con el mismo sub.
		issuer := newIssuer(t)
		first, _ := issuer.IssueUser("demo")
		subject, err := issuer.Verify(first)
		if err != nil {
			t.Fatal(err)
		}

		// Act
		second, _ := issuer.IssueUser(subject)
		got, err := issuer.Verify(second)

		// Assert
		if err != nil || got != "demo" {
			t.Fatalf("Verify = %q, %v", got, err)
		}
	})
}

func TestVerify_RejectsInvalidTokens(t *testing.T) {
	system, foreign := testKeys(t)

	type tokenCase struct {
		name  string
		token func(t *testing.T) string
	}
	mutated := func(change func(jwt.MapClaims)) func(t *testing.T) string {
		return func(t *testing.T) string {
			claims := baseClaims()
			change(claims)
			return sign(t, jwt.SigningMethodRS256, system.private, claims)
		}
	}

	cases := []tokenCase{
		{"empty_string", func(*testing.T) string { return "" }},
		{"only_spaces", func(*testing.T) string { return "   " }},
		{"not_a_jwt", func(*testing.T) string { return "abc.def.ghi" }},
		{"missing_segments", func(*testing.T) string { return "abc.def" }},
		{"signature_removed", func(t *testing.T) string {
			token := sign(t, jwt.SigningMethodRS256, system.private, baseClaims())
			return token[:strings.LastIndex(token, ".")+1]
		}},
		{"payload_tampered", func(t *testing.T) string {
			a := sign(t, jwt.SigningMethodRS256, system.private, baseClaims())
			other := baseClaims()
			other["sub"] = "intruso"
			b := sign(t, jwt.SigningMethodRS256, system.private, other)
			pa, pb := strings.Split(a, "."), strings.Split(b, ".")
			return pa[0] + "." + pb[1] + "." + pa[2]
		}},
		{"expired_60s_ago_outside_tolerance", mutated(func(c jwt.MapClaims) {
			c["exp"] = time.Now().Add(-60 * time.Second).Unix()
		})},
		{"expired_one_hour_ago", mutated(func(c jwt.MapClaims) {
			c["exp"] = time.Now().Add(-time.Hour).Unix()
		})},
		{"without_exp", mutated(func(c jwt.MapClaims) { delete(c, "exp") })},
		{"wrong_issuer", mutated(func(c jwt.MapClaims) { c["iss"] = "otro-emisor" })},
		{"missing_issuer", mutated(func(c jwt.MapClaims) { delete(c, "iss") })},
		{"audience_only_statistics_api", mutated(func(c jwt.MapClaims) { c["aud"] = "statistics-api" })},
		{"audience_list_without_matrix_api", mutated(func(c jwt.MapClaims) {
			c["aud"] = []string{"statistics-api", "otra-api"}
		})},
		{"audience_unrelated", mutated(func(c jwt.MapClaims) { c["aud"] = "otra-api" })},
		{"missing_audience", mutated(func(c jwt.MapClaims) { delete(c, "aud") })},
		{"signed_with_a_foreign_rsa_key", func(t *testing.T) string {
			return sign(t, jwt.SigningMethodRS256, foreign.private, baseClaims())
		}},
		{"algorithm_none", func(t *testing.T) string {
			return sign(t, jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, baseClaims())
		}},
		{"HS256_with_a_shared_secret", func(t *testing.T) string {
			return sign(t, jwt.SigningMethodHS256, []byte("un-secreto-compartido-de-al-menos-32-bytes"), baseClaims())
		}},
		{"HS256_using_the_public_key_as_secret", func(t *testing.T) string {
			return sign(t, jwt.SigningMethodHS256, []byte(system.publicPEM), baseClaims())
		}},
		{"RS512_instead_of_RS256", func(t *testing.T) string {
			return sign(t, jwt.SigningMethodRS512, system.private, baseClaims())
		}},
	}

	for _, tc := range cases {
		t.Run("rejects_"+tc.name, func(t *testing.T) { // AUTH-003
			// Arrange
			issuer := newIssuer(t)
			token := tc.token(t)

			// Act
			subject, err := issuer.Verify(token)

			// Assert
			if !errors.Is(err, auth.ErrInvalidToken) {
				t.Fatalf("Verify = %q, %v; esperaba ErrInvalidToken", subject, err)
			}
			if subject != "" {
				t.Errorf("un token rechazado no debe devolver sub, devolvió %q", subject)
			}
		})
	}

	t.Run("rejects_the_service_token_because_its_audience_is_statistics_api_only", func(t *testing.T) { // AUTH-003
		// Arrange
		issuer := newIssuer(t)
		token, err := issuer.IssueService()
		if err != nil {
			t.Fatal(err)
		}

		// Act
		_, err = issuer.Verify(token)

		// Assert
		if !errors.Is(err, auth.ErrInvalidToken) {
			t.Fatalf("Verify = %v; el token de servicio no debe servir en matrix-api", err)
		}
	})

	t.Run("rejects_a_token_issued_by_another_key_pair_system", func(t *testing.T) { // AUTH-003
		// Arrange: un sistema completo con otras claves emite un token perfecto para su propio par.
		other, err := auth.New(foreign.privatePEM, foreign.publicPEM)
		if err != nil {
			t.Fatal(err)
		}
		token, err := other.IssueUser("demo")
		if err != nil {
			t.Fatal(err)
		}

		// Act
		_, err = newIssuer(t).Verify(token)

		// Assert
		if !errors.Is(err, auth.ErrInvalidToken) {
			t.Fatalf("Verify = %v, esperaba ErrInvalidToken", err)
		}
	})
}

func TestNew_RequiresAValidKeyPair(t *testing.T) {
	system, foreign := testKeys(t)

	cases := []struct {
		name       string
		priv, pub  string
		wantErrHas string
	}{
		{"empty_private_key", "", system.publicPEM, "JWT_PRIVATE_KEY"},
		{"empty_public_key", system.privatePEM, "", "JWT_PUBLIC_KEY"},
		{"private_key_is_not_a_pem", "no-es-un-pem", system.publicPEM, "JWT_PRIVATE_KEY"},
		{"public_key_is_not_a_pem", system.privatePEM, "no-es-un-pem", "JWT_PUBLIC_KEY"},
		{"public_key_does_not_match_private", system.privatePEM, foreign.publicPEM, "no forman un par"},
	}
	for _, tc := range cases {
		t.Run("fails_with_"+tc.name, func(t *testing.T) { // AUTH-004
			// Arrange / Act
			issuer, err := auth.New(tc.priv, tc.pub)

			// Assert
			if err == nil || issuer != nil {
				t.Fatalf("New = %v, %v; sin un par de claves válido no debe crearse", issuer, err)
			}
			if !strings.Contains(err.Error(), tc.wantErrHas) {
				t.Errorf("el error %q debe nombrar %q", err, tc.wantErrHas)
			}
		})
	}

	t.Run("accepts_the_pkcs8_and_spki_pair_of_generate_keys", func(t *testing.T) { // AUTH-004
		// Arrange / Act
		issuer, err := auth.New(system.privatePEM, system.publicPEM)

		// Assert
		if err != nil || issuer == nil {
			t.Fatalf("New = %v, %v", issuer, err)
		}
	})
}

func TestCheckCredentials(t *testing.T) {
	cases := []struct {
		name               string
		user, pass         string
		wantUser, wantPass string
		want               bool
	}{
		{"matching_credentials", "demo", "clave-demo", "demo", "clave-demo", true},
		{"wrong_password", "demo", "otra", "demo", "clave-demo", false},
		{"wrong_username", "otro", "clave-demo", "demo", "clave-demo", false},
		{"both_wrong", "otro", "otra", "demo", "clave-demo", false},
		{"empty_attempt", "", "", "demo", "clave-demo", false},
		{"password_with_different_case", "demo", "CLAVE-DEMO", "demo", "clave-demo", false},
		{"password_that_is_a_prefix", "demo", "clave", "demo", "clave-demo", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) { // AUTH-005
			// Arrange / Act
			got := auth.CheckCredentials(tc.user, tc.pass, tc.wantUser, tc.wantPass)

			// Assert
			if got != tc.want {
				t.Errorf("CheckCredentials = %v, esperaba %v", got, tc.want)
			}
		})
	}
}
