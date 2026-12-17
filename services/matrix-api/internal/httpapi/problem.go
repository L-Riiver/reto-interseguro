package httpapi

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/gofiber/fiber/v3"
)

// problemContentType es el tipo de contenido de RFC 9457.
const problemContentType = "application/problem+json"

// Problem es un error HTTP con el formato de RFC 9457 (Problem Details).
// Los handlers lo devuelven como error y errorHandler lo escribe.
type Problem struct {
	Type     string `json:"type"`
	Title    string `json:"title"`
	Status   int    `json:"status"`
	Detail   string `json:"detail,omitempty"`
	Instance string `json:"instance,omitempty"`
}

func (p *Problem) Error() string { return p.Title + ": " + p.Detail }

// newProblem crea un Problem con type "about:blank", que según RFC 9457
// significa que el código HTTP ya explica el error.
func newProblem(status int, detail string) *Problem {
	return &Problem{Type: "about:blank", Title: http.StatusText(status), Status: status, Detail: detail}
}

// errorHandler convierte cualquier error en una respuesta problem+json.
// Los errores no previstos se registran completos y al cliente solo le llega un 500 genérico.
func errorHandler(logger *slog.Logger) fiber.ErrorHandler {
	return func(c fiber.Ctx, err error) error {
		var problem *Problem
		var fiberErr *fiber.Error

		switch {
		case errors.As(err, &problem):
		case errors.As(err, &fiberErr):
			problem = newProblem(fiberErr.Code, fiberDetail(c, fiberErr))
		default:
			logger.Error("error no controlado", "error", err, "method", c.Method(), "path", c.Path(), "requestId", requestIDFrom(c))
			problem = newProblem(http.StatusInternalServerError, "ocurrió un error inesperado")
		}

		problem.Instance = c.Path()
		return c.Status(problem.Status).JSON(problem, problemContentType)
	}
}

// fiberDetail traduce los errores propios de Fiber (ruta inexistente, método
// no permitido) para que el detail esté en español como el resto de la API.
func fiberDetail(c fiber.Ctx, err *fiber.Error) string {
	switch err.Code {
	case http.StatusNotFound:
		return fmt.Sprintf("la ruta %s %s no existe", c.Method(), c.Path())
	case http.StatusMethodNotAllowed:
		return fmt.Sprintf("el método %s no está permitido en %s", c.Method(), c.Path())
	case http.StatusRequestEntityTooLarge:
		return "el body supera el límite de 1 MiB"
	default:
		return err.Message
	}
}

// statusOf da el código HTTP que errorHandler usará para err.
func statusOf(err error) int {
	var problem *Problem
	var fiberErr *fiber.Error
	switch {
	case errors.As(err, &problem):
		return problem.Status
	case errors.As(err, &fiberErr):
		return fiberErr.Code
	default:
		return http.StatusInternalServerError
	}
}
