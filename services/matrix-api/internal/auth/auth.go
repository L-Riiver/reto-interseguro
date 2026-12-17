// Package auth emite y verifica los JWT RS256 del sistema.
//
// matrix-api es el único emisor: guarda la clave privada. statistics-api solo
// tiene la pública, así que puede verificar tokens pero nunca crearlos.
package auth

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	// IssuerName es el iss de todos los tokens.
	IssuerName = "matrix-api"
	// AudienceMatrix es la audiencia que exige matrix-api.
	AudienceMatrix = "matrix-api"
	// AudienceStatistics es la audiencia que exige statistics-api.
	AudienceStatistics = "statistics-api"

	// UserTokenTTL es la vida de un token de usuario.
	UserTokenTTL = 15 * time.Minute
	// ServiceTokenTTL es la vida del token que matrix-api usa con statistics-api.
	// Es corto porque solo sirve para una llamada interna.
	ServiceTokenTTL = 60 * time.Second

	// clockSkew tolera relojes algo desfasados entre servicios.
	clockSkew = 30 * time.Second
)

// ErrInvalidToken agrupa cualquier fallo de verificación. El motivo exacto
// no se devuelve al cliente para no dar pistas a quien prueba tokens.
var ErrInvalidToken = errors.New("token inválido o vencido")

// Issuer firma y verifica tokens con un par de claves RSA.
type Issuer struct {
	private *rsa.PrivateKey
	public  *rsa.PublicKey
	parser  *jwt.Parser
}

// New lee las claves PEM (privada PKCS#8 o PKCS#1, pública SPKI) y comprueba
// que formen un par: con claves cruzadas, los tokens emitidos no verificarían.
func New(privatePEM, publicPEM string) (*Issuer, error) {
	private, err := jwt.ParseRSAPrivateKeyFromPEM([]byte(privatePEM))
	if err != nil {
		return nil, fmt.Errorf("JWT_PRIVATE_KEY inválida: %w", err)
	}
	public, err := jwt.ParseRSAPublicKeyFromPEM([]byte(publicPEM))
	if err != nil {
		return nil, fmt.Errorf("JWT_PUBLIC_KEY inválida: %w", err)
	}
	if !private.PublicKey.Equal(public) {
		return nil, errors.New("JWT_PRIVATE_KEY y JWT_PUBLIC_KEY no forman un par")
	}
	if private.N.BitLen() < 2048 {
		return nil, errors.New("la clave RSA debe tener al menos 2048 bits")
	}

	parser := jwt.NewParser(
		// Algoritmo fijo: descarta "none" y la confusión RS256/HS256.
		jwt.WithValidMethods([]string{jwt.SigningMethodRS256.Alg()}),
		jwt.WithIssuer(IssuerName),
		jwt.WithAudience(AudienceMatrix),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(clockSkew),
	)
	return &Issuer{private: private, public: public, parser: parser}, nil
}

// IssueUser emite un token de usuario válido en ambas APIs, porque el
// frontend llama a las dos directamente.
func (i *Issuer) IssueUser(subject string) (string, error) {
	return i.issue(subject, []string{AudienceMatrix, AudienceStatistics}, UserTokenTTL)
}

// IssueService emite el token con el que matrix-api llama a statistics-api.
// Su audiencia es solo statistics-api: no sirve para volver a entrar a matrix-api.
func (i *Issuer) IssueService() (string, error) {
	return i.issue(IssuerName, []string{AudienceStatistics}, ServiceTokenTTL)
}

func (i *Issuer) issue(subject string, audience []string, ttl time.Duration) (string, error) {
	id, err := randomID()
	if err != nil {
		return "", err
	}
	now := time.Now()
	claims := jwt.RegisteredClaims{
		Issuer:    IssuerName,
		Subject:   subject,
		Audience:  audience,
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		ID:        id,
	}
	return jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(i.private)
}

// Verify valida un token dirigido a matrix-api y devuelve su sub.
func (i *Issuer) Verify(token string) (string, error) {
	claims := &jwt.RegisteredClaims{}
	_, err := i.parser.ParseWithClaims(token, claims, func(*jwt.Token) (any, error) {
		return i.public, nil
	})
	if err != nil || claims.Subject == "" {
		return "", ErrInvalidToken
	}
	return claims.Subject, nil
}

// CheckCredentials compara usuario y contraseña en tiempo constante.
// Se comparan los hash SHA-256 para que el tiempo tampoco dependa del largo.
func CheckCredentials(username, password, wantUsername, wantPassword string) bool {
	u, wu := sha256.Sum256([]byte(username)), sha256.Sum256([]byte(wantUsername))
	p, wp := sha256.Sum256([]byte(password)), sha256.Sum256([]byte(wantPassword))
	userOK := subtle.ConstantTimeCompare(u[:], wu[:])
	passOK := subtle.ConstantTimeCompare(p[:], wp[:])
	return userOK&passOK == 1
}

func randomID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("no se pudo generar el jti: %w", err)
	}
	return hex.EncodeToString(b), nil
}
