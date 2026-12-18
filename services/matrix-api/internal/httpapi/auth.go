package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/auth"
)

// tokenHandler emite tokens de usuario para las credenciales de demo.
type tokenHandler struct {
	issuer   *auth.Issuer
	username string
	password string
}

type tokenRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type tokenResponse struct {
	AccessToken string `json:"accessToken"`
	TokenType   string `json:"tokenType"`
	ExpiresIn   int    `json:"expiresIn"`
}

// issue responde POST /api/v1/auth/token.
func (h tokenHandler) issue(c fiber.Ctx) error {
	var req tokenRequest
	decoder := json.NewDecoder(bytes.NewReader(c.Body()))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return newProblem(http.StatusBadRequest, "se esperaba {\"username\": \"...\", \"password\": \"...\"}")
	}
	if h.issuer == nil || h.password == "" ||
		!auth.CheckCredentials(req.Username, req.Password, h.username, h.password) {
		c.Set(fiber.HeaderWWWAuthenticate, "Bearer")
		return newProblem(http.StatusUnauthorized, "credenciales inválidas")
	}

	return h.respond(c, req.Username)
}

// refresh responde POST /api/v1/auth/refresh: cambia un token de usuario
// vigente por otro con 15 minutos nuevos. requireAuth ya rechazó los tokens
// vencidos y los de servicio (su audiencia no incluye matrix-api).
func (h tokenHandler) refresh(c fiber.Ctx) error {
	subject, _ := c.Locals(localSubject).(string)
	return h.respond(c, subject)
}

// respond firma un token de usuario y lo devuelve con el formato común.
func (h tokenHandler) respond(c fiber.Ctx, subject string) error {
	token, err := h.issuer.IssueUser(subject)
	if err != nil {
		return err
	}
	// El token no debe quedar en cachés intermedias.
	c.Set(fiber.HeaderCacheControl, "no-store")
	return c.JSON(tokenResponse{
		AccessToken: token,
		TokenType:   "Bearer",
		ExpiresIn:   int(auth.UserTokenTTL.Seconds()),
	})
}
