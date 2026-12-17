// Package config lee la configuración del servicio desde variables de entorno.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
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
	// JWTPrivateKey y JWTPublicKey son PEM; la privada firma, la pública verifica.
	JWTPrivateKey string
	JWTPublicKey  string
	// DemoUsername y DemoPassword son las credenciales de la demo.
	DemoUsername string
	DemoPassword string
	// AllowedOrigins son los orígenes con permiso CORS (el frontend).
	AllowedOrigins []string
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

	cfg := Config{
		Port:              stringFromEnv("PORT", "8080"),
		StatisticsAPIURL:  stringFromEnv("STATISTICS_API_URL", "http://localhost:3000"),
		StatisticsTimeout: time.Duration(timeoutMs) * time.Millisecond,
		MaxDimension:      maxDimension,
		JWTPrivateKey:     pemFromEnv("JWT_PRIVATE_KEY"),
		JWTPublicKey:      pemFromEnv("JWT_PUBLIC_KEY"),
		DemoUsername:      stringFromEnv("DEMO_USERNAME", "demo"),
		DemoPassword:      os.Getenv("DEMO_PASSWORD"),
		AllowedOrigins:    listFromEnv("ALLOWED_ORIGINS"),
	}
	// Sin estos valores la API quedaría abierta o sin poder emitir tokens:
	// es mejor no arrancar y que el error se vea en el log del despliegue.
	switch {
	case cfg.JWTPrivateKey == "" || cfg.JWTPublicKey == "":
		return Config{}, errors.New("faltan JWT_PRIVATE_KEY o JWT_PUBLIC_KEY (genéralas con scripts/generate-keys)")
	case cfg.DemoPassword == "":
		return Config{}, errors.New("falta DEMO_PASSWORD")
	}
	return cfg, nil
}

// pemFromEnv lee una clave PEM. Acepta "\n" literales porque algunos paneles
// de variables de entorno no permiten saltos de línea.
func pemFromEnv(key string) string {
	return strings.TrimSpace(strings.ReplaceAll(os.Getenv(key), `\n`, "\n"))
}

// listFromEnv lee una lista separada por comas, sin vacíos.
func listFromEnv(key string) []string {
	var out []string
	for item := range strings.SplitSeq(os.Getenv(key), ",") {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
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
