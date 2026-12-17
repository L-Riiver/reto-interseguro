// Package httpapi expone la API HTTP de matrix-api con Fiber v3.
package httpapi

import (
	"log/slog"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/config"
)

// serviceName identifica al servicio en respuestas y logs.
const serviceName = "matrix-api"

// NewApp construye la aplicación Fiber con sus rutas.
// Se separa de main para poder probarla con app.Test sin abrir un puerto.
func NewApp(cfg config.Config, logger *slog.Logger) *fiber.App {
	app := fiber.New(fiber.Config{
		AppName:      serviceName,
		BodyLimit:    1 << 20, // 1 MiB: una matriz de 100x100 cabe con holgura
		ErrorHandler: errorHandler(logger),
	})

	app.Get("/health", health)

	matrices := matrixHandlers{maxDimension: cfg.MaxDimension}
	api := app.Group("/api/v1")
	api.Post("/matrices/qr", matrices.factorize)
	api.Post("/matrices/rotate", matrices.rotate)

	return app
}

// health responde si el proceso está vivo. No depende de servicios externos.
func health(c fiber.Ctx) error {
	return c.JSON(fiber.Map{"status": "ok", "service": serviceName})
}
