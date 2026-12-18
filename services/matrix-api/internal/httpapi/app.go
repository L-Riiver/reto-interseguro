// Package httpapi expone la API HTTP de matrix-api con Fiber v3.
package httpapi

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/cors"
	"github.com/gofiber/fiber/v3/middleware/helmet"
	"github.com/gofiber/fiber/v3/middleware/limiter"
	"github.com/gofiber/fiber/v3/middleware/recover"

	"matrix-api/internal/auth"
	"matrix-api/internal/config"
	"matrix-api/internal/matrix"
	"matrix-api/internal/statistics"
)

// serviceName identifica al servicio en respuestas y logs.
const serviceName = "matrix-api"

// StatisticsService es lo que matrix-api necesita de statistics-api.
// Es una interfaz para poder simular Node en las pruebas.
type StatisticsService interface {
	Compute(ctx context.Context, requestID string, matrices []statistics.NamedMatrix) (json.RawMessage, error)
	Ready(ctx context.Context) error
}

// Deps son las piezas externas que la API recibe ya construidas.
type Deps struct {
	Auth       *auth.Issuer
	Statistics StatisticsService
}

// minBodyLimit es el tope mínimo del body: 1 MiB.
const minBodyLimit = 1 << 20

// bytesPerNumber es una cota del texto de un número en JSON (por ejemplo
// "-1.2345678901234567e+150," ocupa 25 bytes).
const bytesPerNumber = 32

// bodyLimit deriva el límite del body de la dimensión máxima: una matriz de
// maxDimension x maxDimension siempre cabe y nada mucho mayor pasa. Así subir
// MAX_DIMENSION no obliga a tocar otro valor ni deja un límite desfasado.
func bodyLimit(maxDimension int) int {
	return max(minBodyLimit, maxDimension*maxDimension*bytesPerNumber+64<<10)
}

// NewApp construye la aplicación Fiber con sus rutas y middlewares.
// Se separa de main para poder probarla con app.Test sin abrir un puerto.
func NewApp(cfg config.Config, logger *slog.Logger, deps Deps) *fiber.App {
	app := fiber.New(fiber.Config{
		AppName:      serviceName,
		BodyLimit:    bodyLimit(cfg.MaxDimension),
		ErrorHandler: errorHandler(logger),
		// Sin estos límites un cliente lento puede retener conexiones sin fin.
		// La escritura incluye la espera a statistics-api, así que le da margen.
		ReadTimeout:  10 * time.Second,
		WriteTimeout: cfg.StatisticsTimeout + 20*time.Second,
		IdleTimeout:  60 * time.Second,
		// Render pone un proxy delante (IP privada). Sin esto, el rate limit
		// vería a todos los clientes con la IP del proxy.
		TrustProxy:       true,
		TrustProxyConfig: fiber.TrustProxyConfig{Private: true, Loopback: true},
		ProxyHeader:      fiber.HeaderXForwardedFor,
	})

	app.Use(requestID(), requestLogger(logger), recover.New(), helmet.New())
	// cors.New sin orígenes permitiría "*", así que solo se monta si hay lista.
	if len(cfg.AllowedOrigins) > 0 {
		app.Use(cors.New(cors.Config{
			AllowOrigins:  cfg.AllowedOrigins,
			AllowMethods:  []string{fiber.MethodGet, fiber.MethodPost, fiber.MethodOptions},
			AllowHeaders:  []string{fiber.HeaderAuthorization, fiber.HeaderContentType, fiber.HeaderXRequestID},
			ExposeHeaders: []string{fiber.HeaderXRequestID, "Retry-After"},
			MaxAge:        600,
		}))
	}

	app.Get("/health", health)
	app.Get("/ready", ready(deps.Statistics))

	api := app.Group("/api/v1")

	tokens := tokenHandler{issuer: deps.Auth, username: cfg.DemoUsername, password: cfg.DemoPassword}
	api.Post("/auth/token", rateLimit(10), tokens.issue)
	// El frontend renueva solo mientras hay actividad: un token que nadie
	// renueva vence a los 15 minutos y eso es el cierre por inactividad.
	api.Post("/auth/refresh", rateLimit(30), requireAuth(deps.Auth), tokens.refresh)

	matrices := matrixHandlers{
		limits:        matrix.Limits{MaxDimension: cfg.MaxDimension, MaxAbsValue: cfg.MaxAbsValue},
		maxStepsBytes: int64(cfg.MaxStepsMB) << 20,
		statistics:    deps.Statistics,
	}
	protected := api.Group("/matrices", rateLimit(60), requireAuth(deps.Auth))
	protected.Post("/qr", matrices.factorize)
	protected.Post("/rotate", matrices.rotate)

	return app
}

// health responde si el proceso está vivo. No depende de servicios externos.
func health(c fiber.Ctx) error {
	return c.JSON(fiber.Map{"status": "ok", "service": serviceName})
}

// ready responde si el servicio puede atender peticiones completas,
// es decir, si statistics-api también responde.
func ready(stats StatisticsService) fiber.Handler {
	return func(c fiber.Ctx) error {
		if stats == nil || stats.Ready(c.Context()) != nil {
			return newProblem(http.StatusServiceUnavailable, "statistics-api no responde")
		}
		return c.JSON(fiber.Map{"status": "ready", "service": serviceName})
	}
}

// rateLimit limita peticiones por IP y por minuto, con respuesta RFC 9457.
func rateLimit(perMinute int) fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        perMinute,
		Expiration: time.Minute,
		LimitReached: func(fiber.Ctx) error {
			return newProblem(http.StatusTooManyRequests, "demasiadas peticiones, espera un momento")
		},
	})
}
