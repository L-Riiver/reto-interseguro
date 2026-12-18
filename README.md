# Factorización QR por rotaciones de Givens y estadísticas de matrices

Dos APIs que trabajan juntas. **matrix-api** (Go + Fiber) recibe una matriz rectangular y calcula su factorización QR con rotaciones de Givens escritas a mano. Envía Q y R a **statistics-api** (Node.js + Express), que calcula máximo, mínimo, promedio, suma total y si alguna matriz es diagonal. Ambas están protegidas con JWT, contenerizadas con Docker y desplegadas en Render.

## Servicios desplegados

| Servicio | URL |
|---|---|
| Frontend | https://matrix-frontend-7ug8.onrender.com |
| matrix-api | https://matrix-api-l128.onrender.com |
| statistics-api | https://statistics-api-782p.onrender.com |

**Credenciales de demo**: usuario `demo`. La contraseña no está en el repositorio (los secretos nunca se suben); se entrega por separado y está cargada en Render como `DEMO_PASSWORD`.

**Aviso sobre Render**: el plan gratuito duerme los servicios tras un rato sin tráfico. La primera petición puede tardar hasta 60 segundos; las siguientes responden en milisegundos.

## Arquitectura

```mermaid
sequenceDiagram
    participant C as Cliente
    participant G as matrix-api (Go)
    participant N as statistics-api (Node)
    C->>G: POST /api/v1/auth/token
    G-->>C: JWT de usuario (15 min)
    C->>G: POST /api/v1/matrices/qr + Bearer
    Note over G: valida, QR por Givens,<br/>firma token de servicio (60 s)
    G->>N: POST /api/v1/statistics { matrices: [Q, R] } + Bearer
    N-->>G: máximo, mínimo, promedio, suma, diagonales
    G-->>C: { q, r, checks, statistics }
```

Go firma los tokens con la clave privada RSA; Go y Node verifican con la pública, así que Node nunca puede emitir tokens. El frontend también llama a Node directamente para estadísticas de matrices libres.

## Correr en local

Requisito: Docker.

```bash
cp .env.example .env
node scripts/generate-keys.mjs
```

Edita `DEMO_PASSWORD` en `.env` y levanta todo con un comando:

```bash
docker compose up --build
```

```bash
curl http://localhost:8080/health
curl http://localhost:8081/health
```

## Ejemplos con curl

Cambia `BASE` por `https://matrix-api-l128.onrender.com` para probar la versión desplegada. `jq` es opcional.

```bash
BASE=http://localhost:8080
TOKEN=$(curl -s -X POST $BASE/api/v1/auth/token \
  -H 'Content-Type: application/json' \
  -d '{"username":"demo","password":"TU_CONTRASEÑA"}' | jq -r .accessToken)
```

Factorización QR de un ejemplo clásico. R sale con la diagonal positiva y ceros exactos bajo ella:

```bash
curl -s -X POST $BASE/api/v1/matrices/qr \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '[[12,-51,4],[6,167,-68],[-4,24,-41]]'
```

Resultado resumido: `r = [[14, 21, -14], [0, 175, -70], [0, 0, 35]]`, con `checks.reconstructionError` y `checks.orthogonalityError` del orden de 1e-16, y en `statistics` el máximo, mínimo, promedio, suma y las matrices diagonales entre Q y R.

Rotación geométrica de 90° en sentido horario (también 180 y 270). Una matriz de 2x3 pasa a 3x2:

```bash
curl -s -X POST "$BASE/api/v1/matrices/rotate?degrees=90" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '[[1,2,3],[4,5,6]]'
```

Resultado: `rotated = [[4, 1], [5, 2], [6, 3]]`.

Opciones de `/qr`: `mode=reduced` (Q de m x k y R de k x n) e `includeSteps=true` (la secuencia de rotaciones, limitada por memoria).

Estadísticas de cualquier conjunto de matrices, directo a Node:

```bash
curl -s -X POST https://statistics-api-782p.onrender.com/api/v1/statistics \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"matrices":[{"name":"A","values":[[1,0],[0,2]]},{"name":"B","values":[[1,2],[3,4]]}]}'
```

El token se pide siempre a matrix-api, que es quien emite. La entrada acepta `[[...]]` o `{"matrix": [[...]]}`. Los errores usan RFC 9457 (`application/problem+json`): 400, 401, 413, 415, 422, 429, 502 y 504.

## Decisiones clave

El detalle, con alternativas descartadas, está en [`docs/decisiones.md`](docs/decisiones.md).

- **Rotación y QR son lo mismo** (D1): la QR se calcula con rotaciones de Givens. Además hay un endpoint aparte para girar 90, 180 o 270 grados (D2).
- **Givens a mano, sin formar las matrices de rotación** (D3, D6): cada rotación toca solo dos filas de R y dos columnas de Q. `math.Hypot` evita desbordes y se omiten las rotaciones sobre ceros.
- **Resultado reproducible** (D7, D13, D16): diagonal de R mayor o igual que cero, ceros sin signo y pivotes que son solo ruido de redondeo fijados en 0, con un aviso en `notes`.
- **Estadísticas en una pasada con suma de Kahan-Neumaier**, y diagonal con tolerancia relativa para reconocer ruido de 1e-17 (D8).
- **Sin errores 500 por valores extremos** (D9, D15): se rechaza con 422 todo valor mayor que 1e150, que es lo que evita desbordar `float64` al calcular normas.
- **Mismas reglas de error en ambos servicios** (D5, D10, D17): 400 si no se entiende la entrada, 422 si se entiende pero no se puede procesar.
- **JWT RS256 con token de servicio** (D11): Go llama a Node con su propio token de 60 s, no con el del usuario. La sesión se cierra por inactividad y no por reloj fijo (D12).
- **Límites por memoria y configurables** (D14): `includeSteps` se acota por `MAX_STEPS_MB`, no por un tamaño fijo, y las dimensiones por `MAX_DIMENSION`.

## Complejidad

Para una matriz de m x n, con k = min(m-1, n):

| Operación | Tiempo | Memoria |
|---|---|---|
| QR por Givens | O(m·n·(m+n)): unas m·n rotaciones y cada una cuesta O(n) en R y O(m) en Q. Para matrices cuadradas, O(n³) | O(m² + m·n) |
| QR con `includeSteps` | igual | más una copia de R por rotación, unos `rotaciones · m · n · 8` bytes |
| Rotación de 90, 180 o 270 | O(m·n) | O(m·n) |
| Estadísticas en Node | O(N), una pasada sobre los N elementos | O(1) más la entrada |
| Validación de la entrada | O(m·n) | O(m·n) |

## Pruebas

Go (desde `services/matrix-api`):

```bash
go vet ./...
go test ./... -race
```

Node (desde `services/statistics-api`):

```bash
npm ci
npm run typecheck
npm test
```

Qué cubren:

- **QR**: tabla de formas (1x1, fila, columna, cuadrada, alta, ancha, cero, rango deficiente, valores 1e150, ya triangular), reconstrucción `Q·R = A`, ortogonalidad `QᵀQ = I`, ceros exactos bajo la diagonal y comparación contra gonum (solo en pruebas).
- **Rotación**: 2x3 pasa a 3x2, cuatro giros de 90° devuelven la original, 180° son dos de 90°.
- **Entrada y errores HTTP**: JSON malformado, campos desconocidos, `null`, filas dentadas y matriz vacía; 400, 401, 404, 413, 415, 422, 429.
- **JWT**: emisión, expiración con tolerancia de 30 s, `iss` y `aud`, algoritmo `none`, HS256 con la clave pública, otra clave.
- **Integración Go a Node** con un `httptest.Server`: respuesta correcta, 500 a 502, timeout a 504, reenvío de `X-Request-Id` y token de servicio.
- **Estadísticas en Node** con supertest: negativos, un elemento, varias matrices, precisión de la suma, diagonales en matrices cuadradas y rectangulares, cero y ruido de 1e-17.

El estado y las cifras de cobertura están en [`docs/avance.md`](docs/avance.md). La CI de GitHub Actions corre formato, `go vet`, pruebas, `tsc --noEmit`, `npm audit`, el build de ambas imágenes y el build del frontend. Un flujo aparte (`keep-alive.yml`) hace ping a `/health` de ambas APIs de lunes a viernes de 09:00 a 18:00 (hora Lima) para mantenerlas activas en Render.

## Variables de entorno

Todas tienen valor por defecto salvo las claves y la contraseña. Mira `.env.example`.

| Variable | Servicio | Por defecto | Para qué |
|---|---|---|---|
| `MAX_DIMENSION` | ambos | 250 | filas y columnas máximas |
| `MAX_ABS_VALUE` | Go | 1e150 | valor absoluto máximo por elemento |
| `MAX_STEPS_MB` | Go | 16 | memoria máxima de `includeSteps` |
| `MAX_MATRICES` | Node | 20 | matrices por petición |
| `BODY_LIMIT_MB` | Node | 8 | tamaño máximo del cuerpo |
| `DIAGONAL_TOLERANCE` | Node | 1e-9 | tolerancia relativa de diagonal |
| `STATISTICS_TIMEOUT_MS` | Go | 3000 | espera máxima a Node |
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `DEMO_PASSWORD` | Go (y la pública en Node) | sin valor | sin ellas el servicio no arranca |

## Límites conocidos

- Las matrices están acotadas a 250 x 250 y 20 matrices por petición (configurable). `includeSteps` admite hasta unos 45 x 45 densas con 16 MiB.
- Un valor con módulo mayor que 1e150 se rechaza con 422, aunque `float64` llegue a 1.8e308.
- Si una columna depende linealmente de las anteriores, el pivote se fija en 0 y se avisa en `notes`; el resultado difiere del cálculo puro en un valor del tamaño del error de redondeo.
- Un campo con tipo equivocado (texto en una celda) da 400 en Go y 422 en Node todavía.
- Node procesa el cuerpo antes de comprobar el token (D17): sin token, un JSON malformado da 400 y uno demasiado grande 413. El rate limit acota el costo.
- No hay revocación de tokens ni base de datos: cerrar sesión borra el token del navegador.
- El rate limit vive en memoria de cada instancia.
- Aún no hay OpenAPI, fuzzing ni benchmarks (quedaron como P1 y P2), y el frontend limita su editor a 10 x 10.

## Qué haría en producción

- Reemplazar la credencial única de demo por un proveedor de identidad y añadir rotación de claves con `kid`.
- Revocación de tokens y un rate limit compartido (Redis) para varias instancias.
- Autenticar antes de parsear el cuerpo en Node.
- Publicar OpenAPI 3.1 de ambos servicios y generar clientes desde ahí.
- Trazas distribuidas (OpenTelemetry) sobre el `X-Request-Id` actual, métricas y alertas.
- Planes de pago en Render para evitar el arranque en frío, y despliegues sin tiempo de inactividad.
- Fuzzing y benchmarks en la CI para vigilar regresiones numéricas y de rendimiento.

## Documentación

- [Especificación técnica](docs/especificacion.md)
- [Decisiones de diseño](docs/decisiones.md)
- [Avance](docs/avance.md)
