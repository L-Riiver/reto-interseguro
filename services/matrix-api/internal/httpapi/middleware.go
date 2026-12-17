package httpapi

import (
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"

	"matrix-api/internal/auth"
)

const (
	localRequestID = "requestId"
	localSubject   = "subject"
)

// validRequestID acota lo que se acepta del cliente: el id va a los logs y a
// statistics-api, que aplica la misma regla.
var validRequestID = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

// requestID reutiliza X-Request-Id si es válido o genera uno nuevo, y lo
// devuelve en la respuesta para poder seguir una petición entre servicios.
func requestID() fiber.Handler {
	return func(c fiber.Ctx) error {
		id := c.Get(fiber.HeaderXRequestID)
		if !validRequestID.MatchString(id) {
			id = uuid.NewString()
		}
		c.Locals(localRequestID, id)
		c.Set(fiber.HeaderXRequestID, id)
		return c.Next()
	}
}

// requestIDFrom devuelve el id de la petición en curso.
func requestIDFrom(c fiber.Ctx) string {
	id, _ := c.Locals(localRequestID).(string)
	return id
}

// requestLogger escribe una línea JSON por petición al terminar.
func requestLogger(logger *slog.Logger) fiber.Handler {
	return func(c fiber.Ctx) error {
		start := time.Now()
		err := c.Next()
		status := c.Response().StatusCode()
		if err != nil {
			// El error todavía no pasó por errorHandler: se estima su status.
			status = statusOf(err)
		}
		logger.Info("petición",
			"method", c.Method(),
			"path", c.Path(),
			"status", status,
			"durationMs", time.Since(start).Milliseconds(),
			"requestId", requestIDFrom(c),
		)
		return err
	}
}

// requireAuth exige un JWT de usuario válido para matrix-api.
func requireAuth(issuer *auth.Issuer) fiber.Handler {
	return func(c fiber.Ctx) error {
		token, ok := strings.CutPrefix(c.Get(fiber.HeaderAuthorization), "Bearer ")
		if !ok || strings.TrimSpace(token) == "" {
			return unauthorized(c, "token ausente")
		}
		if issuer == nil {
			return unauthorized(c, auth.ErrInvalidToken.Error())
		}
		subject, err := issuer.Verify(strings.TrimSpace(token))
		if err != nil {
			return unauthorized(c, auth.ErrInvalidToken.Error())
		}
		c.Locals(localSubject, subject)
		return c.Next()
	}
}

func unauthorized(c fiber.Ctx, detail string) error {
	c.Set(fiber.HeaderWWWAuthenticate, "Bearer")
	return newProblem(http.StatusUnauthorized, detail)
}
