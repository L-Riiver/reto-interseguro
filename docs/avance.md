# Avance

Estado vivo del proyecto. Todo agente lo lee al empezar y lo actualiza al terminar cada tarea, antes del commit. Así se puede retomar desde cualquier PC.

## Plazos

- Entrega: 18/12/2026 a las 11:38 (Lima). Meta interna: todo desplegado y verificado a las 07:00 del 18/12.
- Sustentación: 18/12 a las 12:00.

## Siguiente paso

1. **Entrega cerrada en producción (18/12)**. Fase de pruebas P0, Docker, README y `docs/decisiones.md` (D1 a D20) hechos; la rama se unió a `main` (`dbc3257`) y Render redesplegó ambas APIs. Verificado en producción con sesión iniciada por API (ver bitácora).
   - [ ] Revisar a ojo el frontend con sesión iniciada en el navegador (QR, paso a paso, estadísticas): no se pudo desde la sesión. Lo único que queda abierto.
2. Frontend rediseñado con el diseño de Stitch (`docs/diseno/stitch/`, paleta Interseguro, sin textos técnicos). Build correcto y login revisado en local; falta revisar en el navegador las pantallas con sesión iniciada (QR, paso a paso, estadísticas).

## Bloqueos

Ninguno. Los secretos de Render se cargaron el 17/12 (claves generadas con `scripts/generate-keys.mjs`).

- Confirmar que el QR en el frontend de producción muestra estadísticas: prueba que `STATISTICS_API_URL` de matrix-api apunta bien a statistics-api.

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
- [x] Cliente Go hacia Node con timeout, 502 y 504, `X-Request-Id`
- [x] JWT RS256: `scripts/generate-keys`, `POST /api/v1/auth/token`, middleware en ambos, token de servicio
- [x] helmet, rate limit, CORS por `ALLOWED_ORIGINS`

### Fase de pruebas (P0, con el módulo completo y prompts precisos)
- [x] Go: tabla de casos de Givens (1x1, 1xn, mx1, cuadrada, alta, ancha, cero, rango deficiente, valores 1e150, ya triangular), propiedades Q·R ≈ A, QᵀQ ≈ I, R triangular con ceros exactos, diagonal de R ≥ 0, oráculo gonum (`internal/qr/givens_test.go`)
- [x] Go: rotación (2x3 → 3x2, cuatro giros de 90 = original), parseo y validación, handlers con `app.Test` (`internal/rotation/rotation_test.go`, `internal/matrix/parse_test.go`, `internal/httpapi/errors_test.go`)
- [x] Node: estadísticas (negativos, un elemento, varias matrices, precisión de la suma, diagonal en cuadradas, rectangulares, cero y ruido 1e-17), rutas con supertest
- [x] Integración Go → Node con `httptest.Server` (ok, 500, timeout) y JWT

### Fase 4. Entrega (P0)
- [x] Despliegue en Render con secretos cargados: los tres servicios en línea
- [x] Redespliegue final en Render con las pruebas, D13 a D17 y la documentación (rama unida a `main`, `dbc3257`)
- [x] README completo, `docs/decisiones.md` completo

### Fase 5. Extras (P1 y P2)
- [x] Frontend (Vite + React + TS) que consume ambas APIs, paso a paso de Givens: https://matrix-frontend-7ug8.onrender.com
- [ ] OpenAPI 3.1 de ambos servicios
- [ ] `/ready`, fuzzing, benchmarks, `mode=reduced`, smoke test en CI

## Decisiones de Patrick sobre Givens (18/12), ya aplicadas

Registradas en `docs/decisiones.md` D13 a D16.

1. Ceros sin signo en Q y R (D13).
2. `includeSteps` por presupuesto de memoria (`MAX_STEPS_MB`) y dimensión, matrices y cuerpo configurables, en lugar del tope fijo de 10x10 (D14).
3. Límite de valor absoluto 1e150 con mensaje que explica que evita errores de cálculo (D15).
4. Pivotes de ruido fijados en 0 y avisados en `notes` (D16).

## Resumen de la fase de pruebas (18/12)

| Área | Archivo | Pruebas | Estado |
|---|---|---|---|
| Go, Givens | `internal/qr/givens_test.go` | 167 (QR-001 a QR-005, más D13, D14 y D16) | listo |
| Go, parseo | `internal/matrix/parse_test.go` | 70 (7 de límites D14 y D15; 63 nuevas: PARSE-001 a PARSE-003) | listo |
| Go, handlers: reglas D14 a D16 | `internal/httpapi/matrices_test.go` | 14 (más 6 previas de salud y refresh) | listo |
| Go, errores HTTP | `internal/httpapi/errors_test.go` | 57 (HTTP-001 a HTTP-006) | listo; 502 y 504 los cubre `integration_test.go` |
| Node, límites | `test/limits.test.ts` | 6 | listo |
| Node, estadísticas (unitarias) | `test/statistics.test.ts` | 28 (STAT-001 a STAT-004) | listo |
| Node, rutas (supertest) | `test/routes.test.ts` | 42 (ROUTE-001 a ROUTE-004, más 413 y 404) | listo |
| Go, rotación | `internal/rotation/rotation_test.go` | 9 (ROT-001 y ROT-002) | listo |
| Go, JWT | `internal/auth/auth_test.go` | 47 (AUTH-001 a AUTH-005) | listo |
| Go, cliente a Node | `internal/statistics/client_test.go` | 21 (INT-001 a INT-004) | listo |
| Go, token y rutas protegidas | `internal/httpapi/token_test.go` | 34 (AUTH-006 y AUTH-007) | listo |
| Go, integración Go → Node | `internal/httpapi/integration_test.go` | 21 (INT-005 a INT-010) | listo |

Cobertura de Go: `auth` 91 %, `qr` 91 %, `statistics` 87 %, `httpapi` 93 %, `matrix` 49 %, `rotation` 100 %. `config` y `cmd/server` siguen en 0 % (sin pruebas). Las pruebas de Givens se validaron con 12 mutaciones sobre una copia (rotaciones sin omitir, sin cero exacto, sin normalizar signos, sin Hypot, sin limpiar `-0`, sin anular pivotes, umbral global, sin límite de valor, presupuesto ignorado, body fijo): las 12 fallan como deben. El último bloque de Go se validó con 33 mutaciones sobre una copia (giros mal orientados o con alias, ángulos extra aceptados, sin rechazo de campos desconocidos, de contenido sobrante, de `null`, de filas dentadas ni de matriz vacía, 422 y 400 intercambiados, prefijo de `Content-Type` en lugar de igualdad, errores inesperados que filtran detalles, límite de body ignorado, sin `instance`): 31 fallan como deben y 2 sobreviven a propósito, porque corresponden a pendientes que no se fijan (`{}` sin `matrix` y `mode` inválido).

## Pendientes de decisión (pruebas de Node, 18/12)

Comportamientos de `statistics-api` comprobados al probar, que la especificación no fija. No se afirman en las pruebas.

1. **Resuelto (D17), se deja como está**: `express.json` corre antes del 401, así que sin token un JSON malformado da 400 y un cuerpo grande da 413. Se documenta como costo asumido.
2. **Desborde intermedio**: `[1e308, 1e308, -1e308, -1e308]` da suma NaN (Inf - Inf) y respondería 422, aunque la suma exacta es 0. D9 solo habla de resultados que desbordan.
3. **Piso absoluto de la diagonal**: toda matriz con valores menores o iguales a la tolerancia (por ejemplo cuatro `1e-10`) es diagonal. Es consecuencia de `tol x max(1, maxAbs)`; falta confirmar que es lo buscado.
4. **`sub` obligatorio**: `auth.ts` exige `sub` no vacío; la especificación 2.5.1 no lo lista entre las verificaciones, aunque ambos tokens lo llevan.
5. **Nombres repetidos**: dos matrices con el mismo `name` se aceptan y `diagonalMatrices` repite el nombre.
6. **Sin cobertura**: rate limit 429, CORS de peticiones reales y formato del `X-Request-Id` entrante inválido. Están en la especificación pero no se pidieron en este bloque. Node no emite 403, 502 ni 504, que solo aplican a Go.

## Pendientes de decisión (JWT e integración Go → Node, 18/12)

Comportamientos que el código tiene y la especificación no fija. No se afirman en las pruebas.

1. **`sub` obligatorio**: `Verify` rechaza un token sin `sub`; la especificación 2.5.1 no lo lista entre las verificaciones (Node hace lo mismo, ver pendiente 4 de Node).
2. **Esquema `Bearer`**: Go solo acepta `Bearer ` con esa capitalización exacta; Node acepta cualquier capitalización. `bearer <token>` da 401 en Go y 200 en Node.
3. **`iat` futuro**: Go rechaza un `iat` posterior a la hora actual más 30 s (`WithIssuedAt`); Node no lo comprueba.
4. **Respuesta de Node que no es JSON válido** (con 200) se trata como 502, y una respuesta mayor de 4 MiB se trunca y también da 502. La especificación solo dice "Node caído o error → 502".
5. **Fallo del generador de token** de servicio y **cancelación del cliente**: el primero sale como 500 y la segunda como 502, no como 504. No están especificados.
6. **Claves**: `auth.New` exige RSA de al menos 2048 bits y acepta también PKCS#1; la especificación fija PKCS#8 de 2048 y no dice qué pasa con otras.
7. **`/ready` con Node caído**: devuelve 503; la especificación solo dice que Go comprueba que Node responde. Las pruebas exigen solo que no sea 200.
8. **Faltante en el prompt del bloque 3**: llegó cortado en el INT-001; se cubrió lo que fijan la especificación y el plan (200, 500 a 502, timeout a 504, reenvío de `X-Request-Id`, token de servicio).

## Pendientes de decisión (rotación, parseo y errores HTTP de Go, 18/12)

Comportamientos que el código tiene y la especificación no fija. No se afirman en las pruebas, salvo donde se indica.

1. **Resuelto (D17)**: campos desconocidos son 400 en Go y en Node (Node cambió; su prueba ROUTE-003 ahora espera 400).
2. **Cuerpo sin `matrix`**: `{}`, `{"matrix": null}`, cuerpo vacío, `null` o un escalar dan 400 en Go. La especificación no los cubre. Mutante sobreviviente a propósito.
3. **Nombre de campo sin distinguir mayúsculas y claves repetidas**: `{"Matrix": [[1]]}` se acepta (comportamiento de `encoding/json`) y en `{"matrix": [[1]], "matrix": [[2]]}` gana la última. D4 solo dice que los campos desconocidos se rechazan.
4. **Resuelto (D17)**: `1e400` es 422 en Go.
5. **Fila `null`** (`[null]`, `[[1], null]`): 422, pero con el mensaje de "fila vacía" o "no rectangular", no de `null`. Solo se fija el 422 de los `null` dentro de una fila.
6. **`degrees` inválido**: resuelto en D17, es 400 y la prueba HTTP-003 lo exige. Sigue abierto que `degrees=` vacío usa el valor por defecto 90.
7. **`mode` e `includeSteps` inválidos**: 400 en Go; la especificación solo lista los valores válidos. Sin prueba (mutante sobreviviente a propósito).
8. **Rutas desconocidas bajo `/api/v1/matrices/`** sin token dan 401, no 404, porque el grupo exige autenticación antes de resolver la ruta; fuera de ese prefijo dan 404. Un `GET` a `/qr` o `/rotate` da 405, que la especificación no lista. Las pruebas de 404 usan token en esas rutas.
9. **Mensaje del 413**: el detalle dice siempre "1 MiB", pero el límite real se deriva de `MAX_DIMENSION` y con 250 es de unos 1.97 MiB. Además, `app.Test` no puede probar el 413 (fasthttp corta antes y devuelve un error), así que HTTP-005 usa un servidor real y un socket.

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
- 17/12, Claude Code: `.env` con claves JWT y contraseña demo generado en local; humo en Render correcto (health, ready, 401 sin token o con token falso, CORS solo para el frontend de producción, el bundle apunta a las APIs de Render). El login autenticado lo probó Patrick desde el frontend.
- 17/12 23:00, Claude Code + Gemini (agy, gemini-4-neon-high) + Sonnet (agy, revisión): frontend rediseñado según Stitch (tema claro Interseguro, sin nombres de servicios ni avisos técnicos); revisión con 9 hallazgos, 8 corregidos; build correcto. En esta PC no hay Docker ni Go, así que no se probó con sesión iniciada.
- 17/12, Claude Code: sesión por inactividad (D12): `POST /api/v1/auth/refresh` en Go con pruebas y renovación por actividad en el frontend. Build del frontend correcto; Go sin compilar en esta PC (sin Go), lo valida la CI.
- 17/12, Claude Code: la renovación cuenta también mover el ratón y el scroll, renueva sin esperar el minuto cuando faltan menos de 2 min, y el reloj solo aparece como aviso en esos 2 min. Probado en local con una API simulada.
- 17/12, Claude Code + Gemini (agy, gemini-4-neon-high; Sonnet vía agy no pudo por permisos de terminal): sesión al estilo banca (reloj visible, botón Extender, renovación por acción, aviso a los 2 min) y cámara rápida de QR, giro y estadísticas con motion. Probado en local con una API simulada (QR por Givens real en JS).
- 18/12, Claude Code + Gemini (agy, gemini-4-neon-high): editor con selección de rangos, pegado inteligente (Excel, CSV, espacios, JSON, MATLAB, LaTeX, coma decimal) que hace crecer la matriz, y arrastre o Alt+flechas que intercambian valores sin huecos (celdas, bloques, filas y columnas). Probado: 9 formatos, pegado 4x5 sobre 3x3, Alt+flecha y arrastre real. Importación desde foto analizada: viable, queda como trabajo futuro.
- 18/12, Claude Code + Gemini (agy, gemini-4-neon-high, dos tareas en paralelo): diagnóstico de la matriz (corregido por Claude: número de condición real de R, no el cociente de la diagonal), ajuste de tendencias por mínimos cuadrados con la QR de la API, pizarra que resuelve cada rotación a mano, geometría del giro, mapa de ceros, narración por voz, ayudas "?" en las opciones, soltar texto externo en varias celdas, eliminar/insertar filas y columnas, deshacer y rehacer. Cuentas verificadas con datos conocidos y probado en local con API simulada. La fase de pruebas de las APIs sigue pendiente.
- 18/12, Claude Code + Gemini (agy, gemini-4-neon-high): interfaz como flujo de 3 pasos conectados (Factorizar, Estadísticas con Q y R del paso 1, Tendencia con una fila o columna de A), sin scroll en 1366x768, explicación paso a paso como acción principal, cámara rápida retirada, precisión y diagnóstico plegados. Probado en local con API simulada.
- 18/12, Claude Code: `internal/qr/givens_test.go` (QR-001 a QR-005: formas, casos especiales, invariantes, oráculo gonum, desborde y pasos 10x10). gonum v0.17.0 no estaba en `go.mod`: se agregó solo para pruebas. Verificado con mutaciones sobre una copia (6 de 6 detectadas). Quedan 4 pendientes de decisión arriba.
- 18/12, Claude Code: decisiones de Patrick aplicadas (D13 a D16): ceros sin signo, `includeSteps` por memoria, límites configurables en Go y Node, límite de valor 1e150 y pivotes de ruido a 0 con `notes`. Pruebas nuevas en `qr`, `matrix`, `httpapi` y Node; las 12 mutaciones fallan. Falta redesplegar en Render (variables nuevas con valores por defecto, no hace falta cargarlas) y que el frontend muestre `notes`.
- 18/12, Claude Code: bloque 2 de pruebas, Node completo: `statistics.test.ts` (28), `routes.test.ts` (42) y `limits.test.ts` (6), 77 en total con la prueba de salud previa. 12 mutaciones sobre una copia: 11 fallan como deben y 1 es equivalente (HS256 en la lista de algoritmos, que `jose` rechaza igual con clave RSA); una detectó un hueco, el piso `max(1, ...)`, ya cubierto. 6 pendientes de decisión arriba.
- 18/12, Claude Code: bloque 3 de pruebas de Go: `auth_test.go` (47), `client_test.go` (21), `token_test.go` (34) e `integration_test.go` (21). 24 mutaciones sobre una copia, todas detectadas (4 se rehicieron porque no compilaban y 1 porque era débil). 8 pendientes de decisión arriba. Sin cambios de producción.
- 18/12, Claude Code: último bloque P0 de Go (`rotation_test.go`, ampliación de `parse_test.go`, `errors_test.go`); suite completa en verde con `-race`, 33 mutaciones (31 detectadas, 2 intencionales), 9 pendientes nuevos. Falta `docker compose build`, README, `decisiones.md` y el redespliegue en Render.
- 18/12, Claude Code: decididos y aplicados cuatro pendientes (D17): campos desconocidos 400 en Node, `1e400` 422 en Go, `degrees` 400 fijo, orden de parseo de Node documentado. Go y Node en verde.
- 18/12, Claude Code: Docker validado en el entorno de la sesión (Docker 29.9.3). `docker compose config` correcto con las variables nuevas (`MAX_*`, `BODY_LIMIT_MB`). Las dos imágenes construyen sin errores (`go mod download` y `npm ci` pasan, así que el lock está sano). Prueba de humo con las imágenes y claves efímeras: health y ready (Go llama a Node con su token de servicio), 401 sin token, QR clásico con R = [[14, 21, -14], [0, 175, -70], [0, 0, 35]], rotación 90 de 2x3 a 3x2, D17 (campo extra 400, 1e400 422, degrees 45 400) y una matriz de 250x250 en 0.17 s con 25 MiB de memoria en Go. Limitación: dentro del sandbox las imágenes solo construyen con una capa extra que instala la CA del proxy (copias fuera del repo); los Dockerfiles del repo no cambian y en Render no hace falta.
- 18/12, Claude Code: README completo en el orden de la especificación (qué es, URLs y credenciales, aviso de Render, Mermaid, Docker, curl, decisiones, complejidad, pruebas, límites y producción) y `docs/decisiones.md` con D18 (contrato hacia Node), D19 (Render) y D20 (estrategia de pruebas). La contraseña de demo no se publica: el README dice que se entrega aparte. Falta el redespliegue final en Render.
- 18/12, Claude Code: `origin/main` traía 3 commits de frontend (sesión al estilo banca, editor con pegado inteligente) que la rama no tenía; se fusionó `main` en la rama (único conflicto, la bitácora de este archivo, resuelto conservando ambos lados). Tras la fusión: Go con `-race` en verde, Node 78 de 78, frontend con `tsc` y build correctos. Desde la sesión no se puede alcanzar Render (el proxy bloquea `onrender.com`), así que el redespliegue y la prueba en producción quedan para hacerlos con acceso.
- 18/12, Claude Code: producción verificada sin sesión: `/health` de ambas APIs, `/ready` de Go y el frontend responden 200 tras el arranque en frío (unos 12 s). No se pudo saber qué commit está desplegado ni probar el QR autenticado (falta la contraseña de demo). Se creó un entorno personal de la sesión con los tres hosts de Render permitidos.
- 18/12, Claude Code: rama unida a `main` (`dbc3257`, avance rápido tras traer 5 commits de frontend de `main`; Go con `-race`, Node 78 de 78 y frontend con `tsc` y build en verde). Render redesplegó y se verificó en producción con login: QR clásico con R = [[14, 21, -14], [0, 175, -70], [0, 0, 35]], `checks` del orden de 1e-16 y `statistics` de Q y R (global, `diagonalMatrices`), rotación 90 de 2x3 a 3x2 con estadísticas, `notes` de D16 en una matriz de rango deficiente, `includeSteps` de 30x30 con 200 (D14), D17 en Go (campo extra 400, `degrees=45` 400, `1e400` 422, sin token 401) y en Node (campo extra 400), Node directo con el token de usuario, y CORS del frontend con 204. Falta la revisión visual del frontend en el navegador.
- 18/12, Antigravity: pulido previo a la entrega: `STATISTICS_TIMEOUT_MS` subido a 45000 en `render.yaml`, workflow `keep-alive.yml` (lun-vie 09:00 a 18:00 Lima, cada 10 min + manual), job de build del `frontend` en `ci.yml`, `snapshot(r)` y comentario `StepsBytes` en `givens.go`, `recover.New()` en Fiber, `Retry-After` expuesto en CORS de ambos servicios, verificación diagonal de `StatisticsCard` alineada con D8 (rectangulares y tolerancia 1e-9) y despliegue de `notes` en `QrResultsPanel`. Node 78/78 y frontend `tsc` + `vite build` en verde; Go sin compilar en esta PC (lo valida la CI al subir). Falta la revisión visual en producción con sesión iniciada.
- 18/12, Antigravity: icono `MatrixGridIcon` refinado (espaciado cuadrado 3x3 uniforme, bordes redondeados y pesos tonales) + `favicon.svg` en el frontend. Build en verde.
- 18/12, Antigravity: cabecera, login, pie y título del frontend cambiados de "Interseguro" a "Factorización QR"; icono y favicon actualizados con fondo oscuro `#0B1221` y 3 tonalidades explícitas de azul (`#182A4A`, `#1F5CB8`, `#3B82F6`). Build en verde.
- 18/12, Antigravity: fondo oscuro retirado del icono y favicon (ahora transparente con `#264775`, `#163056`, `#2164C4` y `#4A98FF`). Build en verde.
