# Especificación técnica

Fuente de verdad del proyecto. Resume el enunciado del reto (PDF "IS Coding-Challenge", Interseguro, división TI) y fija las decisiones de diseño. Las decisiones se razonan en `docs/decisiones.md`; el estado del trabajo está en `docs/avance.md`.

Versiones fijadas el 17/12/2026: Go 1.27.5, Fiber v3.8.0, golang-jwt v5.4.0, contrib/v3/jwt v1.2.15, gonum v0.17.0 (solo pruebas), Node 26 LTS, Express 5.3.0, TypeScript 7.0.2, jose 6.3.1, zod 4.6.7, Vitest 5.1.2, supertest 7.3.2, helmet 9.0.0, express-rate-limit 8.7.6. Actions: checkout v7, setup-go v7, setup-node v7.

## 1. El enunciado (resumen fiel del PDF)

Consideraciones técnicas:
- Go (Golang) para una API y Node.js para la otra. Fiber para Go, Express.js para Node.
- Código documentado de forma clara y concisa, con buenas prácticas.
- Docker para contenerizar y facilitar el despliegue en distintos entornos.
- Comunicación entre las dos API por un mecanismo como HTTP.
- Servicios en la nube para la implementación y el despliegue.

Arquitectura:
- API en Go: recibe la matriz original, realiza la rotación de la matriz y envía los datos resultantes a la API en Node.
- API en Node: recibe los datos de la matriz rotada, calcula estadísticas y las devuelve como resultado.

Funcionalidad requerida:
- API RESTful en Go que recibe un array de arrays de números (matriz rectangular) y devuelve la factorización QR de esa matriz.
- API RESTful en Node que recibe el resultado de las matrices devueltas por la primera API y realiza la operación adicional.
- Implementar la lógica de la rotación de la matriz y de la operación adicional de manera eficiente y correcta en cada API.

Operación adicional (Node), sobre los datos de las matrices devueltas:
- Valor máximo, valor mínimo, promedio de todos los valores, suma total de todos los valores, y verificar si alguna matriz es diagonal.

Funcionalidad opcional (se hace toda):
- Frontend que consuma **ambas** APIs y muestre los resultados de la rotación de la matriz y las estadísticas.
- JWT para proteger las consultas a las APIs.
- Pruebas unitarias **y** de integración en **ambas** APIs.

Consideraciones de evaluación:
- Sin estándar de nombres, pero coherencia de estructura y documentación.
- Ante dudas, el candidato decide y sustenta.
- Se valora eficiencia, elegancia y capacidad de defender decisiones.

Entrega (del correo, no del PDF): enlace al repo, enlace del despliegue, accesos o credenciales.

## 2. Decisiones de diseño (fijas: si cambias alguna, regístralo en `docs/decisiones.md`)

### 2.1 QR y rotación: QR por rotaciones de Givens

El PDF habla de "rotación" cuatro veces (arquitectura Go, arquitectura Node, lógica requerida, frontend) y de "factorización QR" una vez. La lectura que une todo: **la factorización QR se calcula con rotaciones de Givens**. Cada rotación anula un elemento bajo la diagonal; el producto de las rotaciones da Q y la matriz resultante es R. Así, "realizar la rotación de la matriz" y "devolver la factorización QR" son el mismo proceso.

- Implementa Givens **a mano** en Go. El enunciado pide implementar la lógica de rotación de forma eficiente y correcta; delegarla a una librería no cumple eso.
- **No formes las matrices de rotación G explícitamente** (sería O(m³) por rotación). Aplica cada rotación solo a las dos filas afectadas de R y a las dos columnas de Q: O(n) y O(m) por rotación.
- Calcula `r = math.Hypot(a, b)` para evitar desbordes; `c = a/r`, `s = b/r`. Omite la rotación si el elemento ya es 0 (gana en matrices dispersas).
- Asigna 0 exacto al elemento anulado, para que R quede triangular superior sin ruido.
- Funciona para **cualquier forma m×n**, incluidas matrices anchas (m < n).
- Devuelve **Q completa (m×m) y R (m×n)**. Soporta `mode=reduced` (Q m×k, R k×n, k = min(m, n)) como extra.
- Normaliza signos para que la diagonal de R sea ≥ 0 (cambia el signo de la fila de R y de la columna de Q). Con rango completo, la QR queda única.
- R y Q solo contienen ceros sin signo: nunca `-0` (D13).
- Si un pivote de R es solo ruido de redondeo (columna dependiente de las anteriores), se fija en 0 y se informa en `notes` (D16).
- Usa gonum (`gonum.org/v1/gonum/mat`, QR por Householder) **solo en las pruebas**, como oráculo: para matrices altas, tu R debe coincidir con la de gonum tras normalizar signos.
- Opción `includeSteps=true` (limitada por memoria, D14): devuelve la secuencia de rotaciones (`pivotRow`, `targetRow`, `column`, `c`, `s` y `r`, la matriz tras el paso). El frontend la usa para mostrar la rotación paso a paso.

### 2.2 Rotación geométrica de 90° (extra para cubrir la lectura literal)

Endpoint aparte que rota la matriz (`degrees` = 90, 180 o 270, por defecto 90 en sentido horario) y envía la rotada a Node. Para 90° horario sobre m×n: `rotada[j][m-1-i] = original[i][j]`, resultado n×m. O(m·n).

### 2.3 Flujo principal

```
cliente (JWT) → Go  POST /api/v1/matrices/qr
                  valida → QR por Givens → firma token de servicio
                  → Node  POST /api/v1/statistics  { matrices: [ {name:"Q",...}, {name:"R",...} ] }
                  ← estadísticas
cliente ← { q, r, rotations?, checks, statistics }
```

El frontend también llama a Node directamente (el PDF pide que consuma ambas APIs): panel "estadísticas de cualquier matriz".

### 2.4 Contratos

Entrada de Go: acepta `{"matrix": [[...]]}` (forma canónica) y también el array de arrays desnudo `[[...]]`, porque el PDF dice literalmente "array de arrays de números". Documenta ambas.

Validación (400 o 422 con detalle): no vacía, todas las filas del mismo largo y > 0, solo números finitos, máximo configurable `MAX_DIMENSION` (por defecto 250 por lado), valor absoluto máximo por elemento `MAX_ABS_VALUE` (por defecto 1e150, D15) y límite de body derivado de la dimensión (D14). Explica en el README que los límites existen porque el costo crece O(m·n·(m+n)) y para evitar desbordes de float64.

Respuesta de Go para QR:

```json
{
  "dimensions": { "rows": 3, "columns": 2 },
  "method": "givens",
  "q": [[...]],
  "r": [[...]],
  "checks": { "reconstructionError": 1.2e-16, "orthogonalityError": 3.1e-16 },
  "rotations": [ ... ],
  "notes": [ "R[1][1] valía 2.2e-16 ... se fijó en 0 ..." ],
  "statistics": { ... }
}
```

`notes` solo aparece si la API cambió algo del resultado puro del algoritmo (hoy, pivotes de ruido fijados en 0).

Parámetros de `/qr`: `mode=full|reduced` (por defecto `full`) e `includeSteps=true` (acotado por `MAX_STEPS_MB`, por defecto 16 MiB, que admite matrices densas de hasta unos 45×45; si los pasos no caben responde 422 con la memoria necesaria). Cada paso de `rotations` tiene `pivotRow`, `targetRow`, `column`, `c`, `s` y `r` (R tras la rotación, antes de normalizar signos). La respuesta incluye además `mode`.

Respuesta de `/rotate?degrees=90|180|270`: `{ "degrees", "direction": "clockwise", "dimensions", "rotated" }`.

`reconstructionError` = ‖Q·R − A‖F / max(1, ‖A‖F); `orthogonalityError` = ‖QᵀQ − I‖F. Son la prueba visible de que la factorización es correcta.

Contrato de Node (genérico: no sabe qué operación produjo las matrices):

```json
POST /api/v1/statistics
{ "matrices": [ { "name": "Q", "values": [[...]] }, { "name": "R", "values": [[...]] } ] }

200
{
  "global": { "max": 0, "min": 0, "average": 0, "sum": 0, "count": 0 },
  "byMatrix": [ { "name": "Q", "rows": 3, "columns": 3, "max": 0, "min": 0, "average": 0, "sum": 0, "isDiagonal": false } ],
  "anyDiagonal": true,
  "diagonalMatrices": ["R"]
}
```

- Estadísticas globales y por matriz en **una sola pasada** O(N).
- Suma con Kahan-Neumaier para no perder precisión; documenta por qué.
- Promedio = suma / total de elementos (no de matrices).
- Diagonal: todo elemento con i ≠ j cumple |a| ≤ tol, con tol = `DIAGONAL_TOLERANCE` (por defecto 1e-9) × max(1, máximo absoluto de esa matriz). Vale para rectangulares. La matriz cero es diagonal.

Errores en ambos servicios con RFC 9457 (`application/problem+json`): 400, 401, 403, 413, 422, 502 (Node caído o error), 504 (timeout hacia Node). Nunca stack traces al cliente.

Códigos de entrada (D5, D10 y D17): 400 si el JSON está mal formado, tiene contenido sobrante o campos desconocidos, o si `degrees` no es 90, 180 o 270; 415 si el tipo de contenido no es `application/json`; 422 si la matriz no es válida (vacía, dentada, `null`, demasiado grande, valor fuera de límite o número que no cabe en `float64`).

### 2.5 Seguridad

- JWT RS256. Go guarda la clave privada (variable de entorno) y emite tokens; Go y Node verifican con la pública. Node nunca puede emitir tokens.
- `POST /api/v1/auth/token` en Go con credenciales de demo desde entorno (`DEMO_USERNAME`, `DEMO_PASSWORD`), comparación en tiempo constante. Token de usuario: `exp` 15 min, `iss` = `matrix-api`, `aud` = `["matrix-api", "statistics-api"]`, `sub` = usuario.
- Go → Node: token de servicio propio de 60 s, `sub` = `matrix-api`, `aud` = `statistics-api`.
- Validar algoritmo fijo, `exp`, `iss`, `aud`. Rechazar `none`.
- CORS solo para el origen del frontend (`ALLOWED_ORIGINS`). Cabeceras de seguridad (helmet en Express, middleware helmet de Fiber). Rate limit en ambos. Límite de body.
- Ningún secreto en el repo. `.env.example` con valores falsos. Script `scripts/generate-keys` para crear el par de claves local.
- Contenedores sin root.

### 2.5.1 Contrato fijado para la fase 3 (17/12)

Claves:
- `JWT_PRIVATE_KEY` (solo Go): PEM PKCS#8 de RSA 2048. `JWT_PUBLIC_KEY` (Go y Node): PEM SPKI. Si el valor trae `\n` literales (paneles que no aceptan saltos de línea), se reemplazan por saltos reales antes de leerlo.
- Sin claves válidas, o con `DEMO_PASSWORD` vacío en Go, el servicio no arranca.

Tokens (RS256, header `typ: JWT`):

| Token | `iss` | `aud` | `sub` | `exp` |
|---|---|---|---|---|
| Usuario | `matrix-api` | `["matrix-api", "statistics-api"]` | usuario de demo | 15 min |
| Servicio (Go → Node) | `matrix-api` | `statistics-api` | `matrix-api` | 60 s |

Ambos llevan `iat` y `jti`. Verificación: algoritmo fijo RS256, `iss` = `matrix-api`, `aud` contiene el nombre del servicio que verifica, `exp` obligatorio, tolerancia de reloj de 30 s.

Endpoints:
- `POST /api/v1/auth/token` (Go, público): `{ "username", "password" }` → `200 { "accessToken", "tokenType": "Bearer", "expiresIn": 900 }`; credenciales malas → 401.
- `POST /api/v1/auth/refresh` (Go, con token de usuario vigente): devuelve otro token de 15 min con la misma forma. El frontend lo llama con cada acción real o con el botón "Extender" (por acción, como mucho una vez por minuto salvo en los últimos 2 min), así la sesión se cierra tras 15 min sin uso (D12). Rate limit 30 por minuto.
- Rutas protegidas con `Authorization: Bearer <token>`: `POST /api/v1/matrices/qr`, `POST /api/v1/matrices/rotate` (Go) y `POST /api/v1/statistics` (Node). Sin token o con token inválido → 401 problem+json con cabecera `WWW-Authenticate: Bearer`.
- Públicos: `/health`, `/ready` y el preflight `OPTIONS`.
- `/rotate` envía a Node `{ "matrices": [ { "name": "rotated", "values": ... } ] }` y añade `statistics` a su respuesta, igual que `/qr` con Q y R.

CORS: `ALLOWED_ORIGINS` (lista separada por comas, por ejemplo `http://localhost:5173`). Métodos `GET, POST, OPTIONS`; cabeceras `Authorization, Content-Type, X-Request-Id`; expone `X-Request-Id`. Sin credenciales de cookie.

Request id: si llega `X-Request-Id` se reutiliza, si no se genera un UUID; se devuelve en la respuesta, va en cada log y Go lo reenvía a Node.

Rate limit por IP: Go 60 peticiones por minuto en rutas de matrices y 10 por minuto en `/auth/token`; Node 120 por minuto en `/api/v1/statistics`. Al exceder, 429 problem+json con `Retry-After`. Ambos confían en un proxy (`trust proxy`), porque Render pone uno delante.

Variables nuevas: `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `DEMO_USERNAME`, `DEMO_PASSWORD`, `ALLOWED_ORIGINS`. Frontend: `VITE_MATRIX_API_URL`, `VITE_STATISTICS_API_URL`.

### 2.6 Operación

- `GET /health` (vivo) y `GET /ready` (Go comprueba que Node responde) en ambos.
- Logs JSON a stdout con `requestId`; Go reenvía `X-Request-Id` a Node para seguir la llamada.
- Cierre limpio con SIGTERM.
- Configuración solo por variables de entorno (`PORT`, `STATISTICS_API_URL`, `STATISTICS_TIMEOUT_MS`, etc.).
- Cliente HTTP de Go con timeout y `context`; nunca `http.DefaultClient` sin timeout.

## 3. Stack

Al iniciar, confirma la última versión estable de cada pieza con `go list -m -versions` y `npm view <paquete> version`, y fija versiones exactas. Nada en beta ni abandonado. Referencia verificada el 17/12/2026:

- Go 1.27.x, Fiber v3 (v3.7.0 o posterior), `github.com/gofiber/contrib/v3/jwt`, `github.com/golang-jwt/jwt/v5` (v5.3.1), `log/slog`, `testing` + `httptest`, gonum v0.17 solo en pruebas. Ojo: en Fiber v3 el contexto es `fiber.Ctx` (interfaz), no `*fiber.Ctx`. No uses ejemplos de Fiber v2 ni `gofiber/jwt/v3` (es para v2).
- Node 26 LTS, Express 5.x, TypeScript ejecutado con el type stripping nativo de Node (sin enums, sin namespaces, sin parameter properties, `import type` para tipos; `tsc --noEmit` para revisar tipos), jose 6.x, zod 4.x, Vitest 5.x, supertest 7.x.
- Frontend: Vite + React + TypeScript en sus versiones estables vigentes.
- Docker: Go con `golang:1.27-alpine` para compilar (`CGO_ENABLED=0`) y `gcr.io/distroless/static-debian13:nonroot` al final. Node con `node:26-alpine`, usuario `node`. `.dockerignore` en cada servicio.
- Nube: Render (dos Web Services con Docker y un Static Site para el frontend) definido en `render.yaml`. Los secretos van con `sync: false` y se cargan a mano en el panel.
- CI: GitHub Actions con formato, vet, `tsc --noEmit`, pruebas de ambos servicios, `govulncheck`, `npm audit --omit=dev` y build de las imágenes.

## 4. Estructura del repositorio

```
/
├── services/
│   ├── matrix-api/          Go + Fiber
│   │   ├── cmd/server/main.go
│   │   └── internal/
│   │       ├── matrix/       tipo Matrix y validación
│   │       ├── qr/           Givens (givens.go) y pruebas
│   │       ├── rotation/     rotación 90/180/270
│   │       ├── statistics/   cliente HTTP hacia Node
│   │       ├── auth/         emisión y verificación JWT
│   │       ├── httpapi/      rutas, handlers, errores RFC 9457
│   │       └── config/
│   └── statistics-api/      Node + Express + TS
│       └── src/ (app.ts, server.ts, statistics/, routes/, middleware/, errors.ts, config.ts)
├── frontend/
├── docs/ (decisiones.md, arquitectura.md, openapi/matrix-api.yaml, openapi/statistics-api.yaml)
├── scripts/
├── docker-compose.yml
├── render.yaml
└── .github/workflows/ci.yml
```

Nombres: código y rutas en inglés; README y documentación en español. Coherencia total entre ambos servicios (mismos nombres de campos JSON).

## 5. Pruebas

Go:
- Unitarias de Givens con tabla de casos: 1×1, 1×n, m×1, cuadrada, alta, ancha, matriz cero, rango deficiente, negativos, valores grandes (1e150, comprueba que `Hypot` evita desbordes), matriz ya triangular (sin rotaciones), identidad.
- Propiedades en todos los casos: Q·R ≈ A, QᵀQ ≈ I, R triangular superior con ceros exactos, diagonal de R ≥ 0.
- Oráculo gonum en matrices altas.
- Fuzzing nativo (`go test -fuzz`) con matrices aleatorias pequeñas verificando las propiedades.
- Rotación: 2×3 → 3×2, cuatro rotaciones de 90 vuelven a la original, 180 = dos de 90.
- Integración: handlers con `app.Test`, Node simulado con `httptest.Server` (respuesta ok, 500, timeout → 502 y 504), JWT (sin token, vencido, audiencia errónea, válido).
- Benchmarks (`go test -bench`) de Givens para 10×10, 50×50 y 100×100; pon los números en el README.

Node:
- Unitarias de estadísticas: negativos, un elemento, varias matrices, precisión de la suma, diagonal en cuadradas, rectangulares, cero y con ruido 1e-17.
- Integración con supertest: contrato, validación, JWT (usuario y servicio), errores RFC 9457.

Extremo a extremo: script `scripts/smoke-test` que con `docker compose up` pide token, llama a QR y verifica la respuesta. Lo corre la CI.

## 6. Documentación

- README en español, en este orden: qué es (3 líneas), URLs desplegadas y credenciales de demo, aviso de que Render despierta en hasta 60 s, diagrama Mermaid, cómo correr con Docker en un comando, `curl` de ejemplo copiables, decisiones clave resumidas con enlace a `docs/decisiones.md`, complejidad de cada operación, cómo correr pruebas, límites conocidos y qué haría en producción.
- `docs/decisiones.md`: un registro por decisión (contexto, decisión, alternativas descartadas, consecuencias). Como mínimo: Givens vs Householder vs Gram-Schmidt, interpretación de "rotación", rotación de 90° como extra, contrato genérico hacia Node, RS256 y token de servicio, tolerancia de diagonal, Kahan-Neumaier, límite de tamaño, Render.
- OpenAPI 3.1 de ambos servicios.
- Comentarios de documentación en todo lo exportado (godoc y TSDoc). Comenta el porqué, no el qué.
- Tono: concreto, frases cortas, sin relleno ni frases de marketing. **Sin guiones largos (ni raya ni semirraya)** en ningún texto.

## 7. Frontend

Una sola página, limpia y accesible:
- Login con las credenciales de demo (mostradas en pantalla porque es una demo).
- Editor de matriz: filas y columnas ajustables, celdas editables, pegar JSON, ejemplos precargados (alta, cuadrada, ancha, una que dé R diagonal).
- Botones: "Factorizar QR (Givens)" y "Rotar 90°".
- Resultados: Q y R en tablas, `checks`, tarjeta de estadísticas, insignia de qué matrices son diagonales.
- Paso a paso de las rotaciones de Givens (avanzar y retroceder, resaltando el elemento que se anula).
- Panel que llama directo a la API de Node con matrices libres.
- Manejo visible de errores y del arranque en frío de Render.

## 8. Prioridades

- **P0 (sin esto no se entrega)**: Givens correcto para cualquier forma, estadísticas, llamada Go → Node, validaciones, JWT, pruebas unitarias y de integración de ambos, Docker y compose, despliegue funcionando, README, `docs/decisiones.md`.
- **P1**: frontend completo, rotación de 90°, CI, OpenAPI, `checks`, RFC 9457, `/ready`, request id, rate limit.
- **P2**: paso a paso de Givens en el frontend, fuzzing, benchmarks, `mode=reduced`, smoke test en CI.

Si el tiempo aprieta, termina P0 completo antes de tocar P1.
