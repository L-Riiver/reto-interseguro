# Factorización QR por rotaciones de Givens y estadísticas de matrices

Dos APIs que trabajan juntas:

- **matrix-api** (Go + Fiber): recibe una matriz rectangular, calcula su factorización QR con rotaciones de Givens y envía Q y R a la segunda API.
- **statistics-api** (Node.js + Express): calcula máximo, mínimo, promedio, suma total y si alguna matriz es diagonal.

> Proyecto en construcción. El avance está en [`docs/avance.md`](docs/avance.md).

## Despliegue

| Servicio | URL |
|---|---|
| matrix-api | https://matrix-api-l128.onrender.com |
| statistics-api | https://statistics-api-782p.onrender.com |

Plan gratuito de Render: si el servicio estuvo inactivo, la primera respuesta puede tardar hasta un minuto.

## Correr en local

Requisito: Docker.

```bash
docker compose up --build
curl http://localhost:8080/health
curl http://localhost:8081/health
```

## Documentación

- [Especificación técnica](docs/especificacion.md)
- [Decisiones de diseño](docs/decisiones.md)
- [Avance](docs/avance.md)
