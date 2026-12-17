# Avance

Estado vivo del proyecto. Todo agente lo lee al empezar y lo actualiza al terminar cada tarea, antes del commit. Así se puede retomar desde cualquier PC.

## Plazos

- Entrega: 18/12/2026 a las 11:38 (Lima). Meta interna: todo desplegado y verificado a las 07:00 del 18/12.
- Sustentación: 18/12 a las 12:00.

## Siguiente paso

1. **Revisar el frontend en el navegador** (`frontend/`, construido por Gemini, compila con `npm run build` pero nadie lo vio todavía): `docker compose up --build`, luego `cd frontend && npm ci && npm run dev` y abrir http://localhost:5173. Probar login, QR con paso a paso, rotación, panel de estadísticas directo y errores. Pulir lo que haga falta.
2. **Render (Patrick)**: cargar los secretos (ver Bloqueos), aplicar el Blueprint para crear `matrix-frontend` y poner su URL en `ALLOWED_ORIGINS` de ambos servicios.
3. Fase de pruebas con el módulo completo (lista abajo).

## Bloqueos

- **Render necesita secretos (Patrick)**: desde la fase 3, matrix-api no arranca sin `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY` y `DEMO_PASSWORD`, y statistics-api necesita `JWT_PUBLIC_KEY`. Hasta cargarlos, Render mantiene la versión anterior y el nuevo despliegue falla. Pasos: `node scripts/generate-keys.mjs` (escribe `.env`), copiar los valores sin comillas en Environment de cada servicio, definir `DEMO_PASSWORD` y `ALLOWED_ORIGINS`.


- Confirmar en Render que matrix-api tiene `STATISTICS_API_URL=https://statistics-api-782p.onrender.com` (se comprueba en la fase 3, cuando Go llame a Node).

## Revisión de la fase 1 (17/12)

Ya correcto: Givens para cualquier forma (Q de m x m, R de m x n), ceros exactos bajo la diagonal, `math.Hypot` en cada rotación, signos de R normalizados, Qᵀ acumulada por filas; algoritmo, validación, rotación y HTTP en paquetes separados; contratos de la especificación intactos.
Ajustado: normas sin desbordes y 422 si el resultado no es finito (D9); `includeSteps` explícito hasta 10x10; `-0` fuera de la salida; mensaje en español para campos desconocidos.
Segunda revisión, con Gemini vía `agy`: 10 hallazgos verificados y aplicados (D10). Entre ellos, el desborde de la suma en Node (ahora 422) y JSON con `]` o `}` sobrante que Go aceptaba.

## Fase 3 (17/12, hecha sin pruebas)

- Go (Claude): `internal/auth` (RS256, token de usuario 15 min con audiencia para ambas APIs, token de servicio 60 s, verificación con algoritmo fijo, iss, aud, exp y 30 s de tolerancia; credenciales en tiempo constante), `POST /api/v1/auth/token`, `internal/statistics` (cliente con timeout por context, 502 y 504), `statistics` en las respuestas de `/qr` y `/rotate`, `X-Request-Id`, log por petición, helmet, CORS por `ALLOWED_ORIGINS`, rate limit (60/min matrices, 10/min token), `/ready`, confianza en el proxy de Render.
- Node (Gemini vía agy, revisado): verificación con jose, helmet, CORS propio, request id, rate limit 120/min, `/ready`.
- `scripts/generate-keys.mjs` (Node, multiplataforma), compose y `render.yaml` con las variables nuevas.
- Humo con compose correcto: login, QR con estadísticas, 401 sin token y con credenciales malas, token de usuario aceptado por Node, preflight CORS 204 en ambos, el mismo request id en los logs de Go y Node.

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
- 17/12 19:00, Claude Code + Gemini (agy): fase 3 implementada y probada con compose; frontend en curso con Gemini (gemini-4-neon-xhigh), subido a medias para continuar en otra PC.
- 17/12 19:20, Gemini (agy) terminó el frontend: compila y tipa sin errores; falta revisarlo en el navegador. CI arreglada (la prueba de /health de Node necesitaba config).
