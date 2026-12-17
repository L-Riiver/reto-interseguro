# Avance

Estado vivo del proyecto. Todo agente lo lee al empezar y lo actualiza al terminar cada tarea, antes del commit. Así se puede retomar desde cualquier PC.

## Plazos

- Entrega: 18/12/2026 a las 11:38 (Lima). Meta interna: todo desplegado y verificado a las 07:00 del 18/12.
- Sustentación: 18/12 a las 12:00.

## Siguiente paso

Fase 3: cliente Go hacia Node (timeout, 502 y 504, `X-Request-Id`) para que `/api/v1/matrices/qr` y `/rotate` devuelvan `statistics`; luego JWT. Las pruebas van después, en la fase de pruebas, con el módulo completo.

## Bloqueos


- Confirmar en Render que matrix-api tiene `STATISTICS_API_URL=https://statistics-api-782p.onrender.com` (se comprueba en la fase 3, cuando Go llame a Node).

## Revisión de la fase 1 (17/12)

Ya correcto: Givens para cualquier forma (Q de m x m, R de m x n), ceros exactos bajo la diagonal, `math.Hypot` en cada rotación, signos de R normalizados, Qᵀ acumulada por filas; algoritmo, validación, rotación y HTTP en paquetes separados; contratos de la especificación intactos.
Ajustado: normas sin desbordes y 422 si el resultado no es finito (D9); `includeSteps` explícito hasta 10x10; `-0` fuera de la salida; mensaje en español para campos desconocidos.
Segunda revisión, con Gemini vía `agy`: 10 hallazgos verificados y aplicados (D10). Entre ellos, el desborde de la suma en Node (ahora 422) y JSON con `]` o `}` sobrante que Go aceptaba.

## Fases

### Fase 0. Base (hecha)
- [x] Monorepo, `.gitignore`, `.gitattributes`, `.env.example`
- [x] matrix-api: Fiber v3, `/health`, config por entorno, cierre limpio, prueba, Dockerfile distroless
- [x] statistics-api: Express 5 + TypeScript nativo, `/health`, prueba, Dockerfile
- [x] `docker-compose.yml`, `render.yaml`, CI en GitHub Actions
- [x] AGENTS.md, CLAUDE.md, GEMINI.md, skills y agentes de revisión
- [x] Repo privado en GitHub: https://github.com/L-Riiver/reto-interseguro (notas en `L-Riiver/reto-interseguro-notas`, privado)
- [x] Primer despliegue en Render: matrix-api https://matrix-api-l128.onrender.com y statistics-api https://statistics-api-782p.onrender.com (`/health` 200)

### Fase 1. Núcleo Go (P0, hecha sin pruebas)
- [x] `internal/matrix`: matriz plana por filas, parseo de `{"matrix": ...}` y de array desnudo, validación (vacía, dentada, null, tamaño)
- [x] `internal/qr`: Givens para cualquier forma, signos de R, modo reducido, pasos (hasta 10x10), `checks`
- [x] `internal/rotation`: 90, 180 y 270 grados
- [x] `POST /api/v1/matrices/qr` y `POST /api/v1/matrices/rotate`, errores RFC 9457 (400, 404, 413, 415, 422, 500)

### Fase 2. Núcleo Node (P0, hecha sin pruebas)
- [x] `computeStatistics`: global y por matriz en una pasada, Kahan-Neumaier
- [x] `isDiagonal` con tolerancia relativa, calculada en la misma pasada
- [x] `POST /api/v1/statistics` con validación zod y errores RFC 9457 (400, 404, 413, 422, 500)

### Fase 3. Integración y seguridad (P0)
- [ ] Cliente Go hacia Node con timeout, 502 y 504, `X-Request-Id`
- [ ] JWT RS256: `scripts/generate-keys`, `POST /api/v1/auth/token`, middleware en ambos, token de servicio
- [ ] helmet, rate limit, CORS por `ALLOWED_ORIGINS`

### Fase de pruebas (P0, con el módulo completo y prompts precisos)
- [ ] Go: tabla de casos de Givens (1x1, 1xn, mx1, cuadrada, alta, ancha, cero, rango deficiente, valores 1e150, ya triangular), propiedades Q·R ≈ A, QᵀQ ≈ I, R triangular con ceros exactos, diagonal de R ≥ 0, oráculo gonum
- [ ] Go: rotación (2x3 → 3x2, cuatro giros de 90 = original), parseo y validación, handlers con `app.Test`
- [ ] Node: estadísticas (negativos, un elemento, varias matrices, precisión de la suma, diagonal en cuadradas, rectangulares, cero y ruido 1e-17), rutas con supertest
- [ ] Integración Go → Node con `httptest.Server` (ok, 500, timeout) y JWT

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
- 17/12 16:45, Claude Code + subagente sonnet: fases 1 (Go) y 2 (Node) implementadas sin pruebas; prueba de humo con compose correcta (QR del ejemplo clásico da R = [[14, 21], [0, 175]]).
- 17/12 17:05, Claude Code: revisión de la fase 1 con los criterios de Patrick; ajustes D9 aplicados, build y vet limpios, sin pruebas nuevas.
- 17/12 18:10, Claude Code + Gemini (agy, gemini-4-neon): revisión externa del proyecto; Go corregido por Claude, Node por Gemini, diff revisado; typecheck, build, vet y humo con compose correctos.
