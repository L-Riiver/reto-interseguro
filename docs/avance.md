# Avance

Estado vivo del proyecto. Todo agente lo lee al empezar y lo actualiza al terminar cada tarea, antes del commit. Así se puede retomar desde cualquier PC.

## Plazos

- Entrega: 18/12/2026 a las 11:38 (Lima). Meta interna: todo desplegado y verificado a las 07:00 del 18/12.
- Sustentación: 18/12 a las 12:00.

## Siguiente paso

Fase 1: implementar QR por Givens en `services/matrix-api/internal/qr` con sus pruebas (ver especificación 2.1 y 5).

## Bloqueos

- Confirmar en Render que matrix-api tiene `STATISTICS_API_URL=https://statistics-api-782p.onrender.com` (se comprueba en la fase 3, cuando Go llame a Node).

## Fases

### Fase 0. Base (hecha)
- [x] Monorepo, `.gitignore`, `.gitattributes`, `.env.example`
- [x] matrix-api: Fiber v3, `/health`, config por entorno, cierre limpio, prueba, Dockerfile distroless
- [x] statistics-api: Express 5 + TypeScript nativo, `/health`, prueba, Dockerfile
- [x] `docker-compose.yml`, `render.yaml`, CI en GitHub Actions
- [x] AGENTS.md, CLAUDE.md, GEMINI.md, skills y agentes de revisión
- [x] Repo privado en GitHub: https://github.com/L-Riiver/reto-interseguro (notas en `L-Riiver/reto-interseguro-notas`, privado)
- [x] Primer despliegue en Render: matrix-api https://matrix-api-l128.onrender.com y statistics-api https://statistics-api-782p.onrender.com (`/health` 200)

### Fase 1. Núcleo Go (P0)
- [ ] `internal/matrix`: tipo Matrix, parseo de `{"matrix": ...}` y de array desnudo, validación
- [ ] `internal/qr`: Givens para cualquier forma, signos de R, `checks`, pruebas de propiedades, oráculo gonum
- [ ] `internal/rotation`: 90, 180 y 270 grados
- [ ] Errores RFC 9457

### Fase 2. Núcleo Node (P0)
- [ ] `computeStatistics`: global y por matriz en una pasada, Kahan-Neumaier
- [ ] `isDiagonal` con tolerancia relativa
- [ ] `POST /api/v1/statistics` con validación zod y errores RFC 9457

### Fase 3. Integración y seguridad (P0)
- [ ] Cliente Go hacia Node con timeout, 502 y 504, `X-Request-Id`
- [ ] JWT RS256: `scripts/generate-keys`, `POST /api/v1/auth/token`, middleware en ambos, token de servicio
- [ ] Pruebas de integración en ambos servicios
- [ ] helmet, rate limit, CORS por `ALLOWED_ORIGINS`

### Fase 4. Entrega (P0)
- [ ] Despliegue final en Render con secretos cargados
- [ ] README completo, `docs/decisiones.md` completo

### Fase 5. Extras (P1 y P2)
- [ ] Frontend (Vite + React + TS) que consume ambas APIs, paso a paso de Givens
- [ ] OpenAPI 3.1 de ambos servicios
- [ ] `/ready`, fuzzing, benchmarks, `mode=reduced`, smoke test en CI

## Bitácora

Una línea por sesión: fecha, PC o agente, qué se hizo, qué quedó pendiente.

- 17/12 15:50, Claude Code (PC del trabajo): fase 0 completa en local; pruebas de ambos servicios en verde.
- 17/12 16:10, Claude Code: repos privados creados y subidos; commits con correo noreply de GitHub.
- 17/12 16:20, Claude Code: ambos servicios desplegados en Render y respondiendo `/health`.
