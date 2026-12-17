---
name: verificar
description: Comandos para verificar todo el monorepo (formato, vet, tipos, pruebas de Go y Node, imágenes Docker y prueba de humo con docker compose). Úsala al terminar una tarea, antes de cada commit y antes de desplegar.
---

# Verificar

Corre solo lo que tocaste; antes de un push o un despliegue, corre todo.

## matrix-api (Go)

Con Go instalado, desde `services/matrix-api`:

```bash
gofmt -l .            # no debe listar nada
go vet ./...
go test -race ./...
```

Sin Go instalado, con Docker (PowerShell, desde `services/matrix-api`):

```powershell
docker run --rm -v "${PWD}:/src" -w /src golang:1.27-alpine sh -c "gofmt -l . ; go vet ./... && go test ./..."
```

Desde Git Bash, antepón `MSYS_NO_PATHCONV=1` y usa `$(pwd -W)` en el volumen.

## statistics-api (Node)

Desde `services/statistics-api`:

```bash
npm ci
npm run typecheck
npm test
npm audit --omit=dev
```

## Todo junto

Desde la raíz:

```bash
docker compose up --build -d
curl -fsS http://localhost:8080/health
curl -fsS http://localhost:8081/health
docker compose down
```

## Antes de un push

- `git diff --staged` sin secretos (`.env`, `.pem`, tokens).
- `docs/avance.md` actualizado.
- La CI (`.github/workflows/ci.yml`) corre lo mismo en cada push a `main`.
