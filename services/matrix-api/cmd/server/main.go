// Comando server arranca matrix-api: recibe matrices, calcula su factorización QR
// con rotaciones de Givens y consulta estadísticas a statistics-api.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gofiber/fiber/v3"

	"matrix-api/internal/auth"
	"matrix-api/internal/config"
	"matrix-api/internal/httpapi"
	"matrix-api/internal/statistics"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	cfg, err := config.Load()
	if err != nil {
		logger.Error("configuración inválida", "error", err)
		os.Exit(1)
	}

	issuer, err := auth.New(cfg.JWTPrivateKey, cfg.JWTPublicKey)
	if err != nil {
		logger.Error("claves JWT inválidas", "error", err)
		os.Exit(1)
	}
	stats := statistics.New(cfg.StatisticsAPIURL, cfg.StatisticsTimeout, issuer.IssueService)

	app := httpapi.NewApp(cfg, logger, httpapi.Deps{Auth: issuer, Statistics: stats})

	// Render y Docker envían SIGTERM al reiniciar: se cierran las conexiones abiertas antes de salir.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := app.ShutdownWithContext(shutdownCtx); err != nil {
			logger.Error("cierre con errores", "error", err)
		}
	}()

	logger.Info("matrix-api escuchando", "port", cfg.Port)
	if err := app.Listen(":"+cfg.Port, fiber.ListenConfig{DisableStartupMessage: true}); err != nil {
		logger.Error("el servidor se detuvo", "error", err)
		os.Exit(1)
	}
}
