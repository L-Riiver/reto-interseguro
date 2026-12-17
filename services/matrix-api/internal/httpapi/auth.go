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

	token, err := h.issuer.IssueUser(req.Username)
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
