// Package config lee la configuración del servicio desde variables de entorno.
package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

// Config agrupa los valores que el servicio necesita para arrancar.
type Config struct {
	// Port es el puerto HTTP. Render y otras plataformas lo inyectan en PORT.
	Port string
	// StatisticsAPIURL es la URL base de statistics-api (Node).
	StatisticsAPIURL string
	// StatisticsTimeout limita cuánto espera Go la respuesta de Node.
	StatisticsTimeout time.Duration
	// MaxDimension es el máximo de filas y de columnas aceptado por matriz.
	MaxDimension int
}

// Load arma la configuración con valores por defecto seguros para desarrollo.
func Load() (Config, error) {
	timeoutMs, err := intFromEnv("STATISTICS_TIMEOUT_MS", 3000)
	if err != nil {
		return Config{}, err
	}
	maxDimension, err := intFromEnv("MAX_DIMENSION", 100)
	if err != nil {
		return Config{}, err
	}

	return Config{
		Port:              stringFromEnv("PORT", "8080"),
		StatisticsAPIURL:  stringFromEnv("STATISTICS_API_URL", "http://localhost:3000"),
		StatisticsTimeout: time.Duration(timeoutMs) * time.Millisecond,
		MaxDimension:      maxDimension,
	}, nil
}

func stringFromEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok && value != "" {
		return value
	}
	return fallback
}

func intFromEnv(key string, fallback int) (int, error) {
	raw, ok := os.LookupEnv(key)
	if !ok || raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value <= 0 {
		return 0, fmt.Errorf("%s debe ser un entero positivo, se recibió %q", key, raw)
	}
	return value, nil
}
