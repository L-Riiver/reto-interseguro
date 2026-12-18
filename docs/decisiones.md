# Registro de decisiones

Cada decisión: contexto, decisión, alternativas descartadas y consecuencias. Se agregan nuevas al final; si una cambia, se marca como reemplazada y se enlaza la nueva.

## D1. "Rotación" y "factorización QR" son el mismo proceso: QR por rotaciones de Givens

- **Contexto**: el enunciado pide "realizar la rotación de la matriz" (arquitectura, lógica requerida y frontend) y "devolver la factorización QR" (funcionalidad requerida). Además, Node debe verificar si *alguna* de las matrices devueltas es diagonal, lo que supone más de una matriz.
- **Decisión**: calcular la QR con rotaciones de Givens implementadas a mano en Go. Cada rotación anula un elemento bajo la diagonal; el producto de las rotaciones forma Q y el resultado es R. Go envía Q y R a Node.
- **Descartado**: solo rotar 90° (máximo, mínimo, promedio y suma no cambian al rotar, así que Node calcularía lo mismo que sobre la original, y "alguna matriz" pierde sentido); delegar la QR a gonum (no implementa la lógica de rotación que se pide).
- **Consecuencias**: la API funciona con matrices de cualquier forma, incluidas las anchas. gonum se usa solo en pruebas como referencia.

## D2. Rotación geométrica de 90° como endpoint adicional

- **Contexto**: "rotación de la matriz" también puede leerse como girar la matriz 90°.
- **Decisión**: ofrecer `POST /api/v1/matrices/rotate` (90, 180 o 270 grados, horario por defecto) que también envía el resultado a Node.
- **Consecuencias**: ninguna lectura del enunciado queda sin cubrir; el costo es una función O(m·n).

## D3. Givens en lugar de Householder o Gram-Schmidt

- **Decisión**: Givens aplicado sobre dos filas por paso, sin formar las matrices de rotación.
- **Descartado**: Gram-Schmidt clásico (pierde ortogonalidad con columnas casi paralelas); Householder (igual de estable, pero no es "rotación" y es lo que ya trae gonum).
- **Consecuencias**: O(n) por rotación en R y O(m) en Q; se omiten las rotaciones sobre ceros, lo que favorece matrices dispersas. `math.Hypot` evita desbordes.

## D4. Entrada: array de arrays o objeto con "matrix"

- **Decisión**: `POST /api/v1/matrices/qr` y `/rotate` aceptan `[[...]]` y `{"matrix": [[...]]}`. Campos desconocidos se rechazan.
- **Por qué**: el enunciado dice literalmente "un array de arrays de números"; el objeto deja espacio para crecer sin romper clientes.
- **Detalle**: los elementos se leen como `*float64` para detectar `null`, que `encoding/json` convertiría en 0 sin avisar.

## D5. 400 frente a 422 y RFC 9457

- **Decisión**: 400 si el JSON está mal formado o tiene campos o tipos inesperados; 422 si el JSON es correcto pero la matriz no (vacía, dentada, `null`, demasiado grande); 415 si no es `application/json`. Todos los errores con `application/problem+json`.
- **Por qué**: separa "no entiendo lo que enviaste" de "lo entiendo pero no lo puedo procesar", y RFC 9457 da un formato estándar que cualquier cliente sabe leer.

## D6. Matriz plana por filas y acumulación de Qᵀ

- **Decisión**: `matrix.Matrix` guarda los datos en un solo `[]float64` por filas. Givens gira filas de R y filas de Qᵀ (contiguas en memoria) y traspone Qᵀ una sola vez al final.
- **Descartado**: `[][]float64` (una reserva por fila) y girar columnas de Q (acceso salteado en memoria).

## D7. Signos de R normalizados y modo reducido

- **Decisión**: la diagonal de R se deja ≥ 0 cambiando el signo de la fila de R y la columna de Q correspondientes. `mode=reduced` devuelve Q de m x k y R de k x n.
- **Por qué**: la QR es única salvo signos; con diagonal positiva el resultado es reproducible y comparable con otras implementaciones.

## D8. Estadísticas en una pasada con suma compensada

- **Decisión**: `computeStatistics` recorre cada valor una sola vez y actualiza a la vez el acumulado global, el de su matriz y los máximos absolutos que deciden si es diagonal. La suma usa Kahan-Neumaier.
- **Diagonal**: todo elemento fuera de la diagonal cumple |a| ≤ `DIAGONAL_TOLERANCE` × max(1, máximo absoluto de la matriz). La tolerancia es relativa para que el ruido de punto flotante de la QR (valores como 1e-17) no impida reconocer una diagonal. Vale para rectangulares; la matriz cero es diagonal.
- **Límites**: configurables por entorno en Node (D14); los valores por defecto son 20 matrices de hasta 250 x 250 y 8 MB de cuerpo.

## D9. Valores extremos sin errores 500

- **Contexto**: JSON admite números hasta 1.7e308. Con valores desde 1e155, sumar cuadrados para la norma de Frobenius desborda a +Inf, los `checks` saldrían NaN y Go no puede serializarlos: la respuesta sería un 500 ante una entrada válida.
- **Decisión**: las normas se acumulan con `math.Hypot` (sin desbordes intermedios). Si aun así Q, R o los `checks` no son finitos (entradas cercanas a 1.7e308), se responde 422 con un mensaje claro.
- **Además**: `-0` se convierte en `0` al serializar (desde D13 ya no sale de `qr`) y `includeSteps` que no cabe en el presupuesto responde 422 en vez de omitir los pasos sin avisar (D14 reemplaza el tope fijo de 10x10).

## D10. Mismas reglas de entrada y error en ambos servicios

- **Decisión**: Go y Node responden igual ante lo mismo: 415 si el `Content-Type` no es exactamente `application/json` (se aceptan parámetros como `charset`), 400 si el JSON está mal formado, tiene contenido sobrante o campos desconocidos (D17), 422 si tiene valores inválidos (incluido un número que no cabe en `float64`) o si el resultado desborda `float64`. Todo error lleva `type`, `title` (frase HTTP estándar), `status`, `detail` en español e `instance` (la ruta).
- **Límites de cuerpo**: valores iniciales de 1 MiB en Go y 3 MB en Node; D14 los reemplazó (Go lo deriva de `MAX_DIMENSION`, Node usa `BODY_LIMIT_MB`).
- **Robustez**: timeouts de lectura, escritura e inactividad en Fiber; `PORT` validado y apagado con límite de 10 s en Node.
- **Origen**: revisión del proyecto con Gemini vía `agy` el 17/12; los 10 hallazgos se verificaron antes de aplicarse.

## D11. JWT RS256 con golang-jwt directo y token de servicio

- **Decisión**: matrix-api firma con la clave privada y verifica con un middleware propio sobre `golang-jwt/jwt/v5`; statistics-api solo tiene la pública y verifica con jose. Go llama a Node con un token propio de 60 s y audiencia `statistics-api`, no con el del usuario.
- **Descartado**: `gofiber/contrib/v3/jwt` (una dependencia más para 20 líneas, y menos control sobre iss, aud y algoritmo); HS256 (Node tendría el secreto y podría emitir tokens); reenviar el token del usuario (Node no distinguiría llamadas internas y el token valdría para más de lo necesario).
- **Consecuencias**: el token de usuario lleva audiencia para ambas APIs porque el frontend llama a las dos. Sin claves válidas los servicios no arrancan.

## D12. Sesión que se cierra por inactividad y no por reloj fijo

- **Contexto**: el reto solo pide JWT para proteger las consultas, sin duración de sesión. Con un token fijo de 15 min, quien estaba trabajando era expulsado a mitad de un cálculo.
- **Decisión**: el token de usuario sigue durando 15 min, pero `POST /api/v1/auth/refresh` lo cambia por otro vigente. Como en la banca en línea, se renueva con cada acción real (factorizar, rotar, calcular estadísticas, cargar la rotada) o con el botón "Extender" de la cabecera, donde el reloj está siempre visible. A los 2 min del cierre aparece un aviso con "Seguir conectado" y "Cerrar sesión". Mover el ratón o desplazarse no renueva: estar mirando no es usar. Sin acciones nadie renueva y el token vence, así que el cierre lo hace cumplir el servidor, no solo el navegador.
- **Descartado**: refresh tokens de larga vida (más superficie para una demo sin base de datos ni revocación); solo un temporizador en el navegador (el token seguiría valiendo aunque la pestaña quede abierta sin uso); alargar el token (una filtración duraría más).
- **Consecuencias**: un token robado vale como mucho 15 min sin renovar, igual que antes. No hay revocación: cerrar sesión borra el token del navegador.

## D13. Ceros sin signo en Q y R

- **Contexto**: `normalizeSigns` niega la fila entera de R, así que los ceros ya anulados bajo la diagonal quedaban como `-0`. Una entrada `-0` dejaba la diagonal en `-0`.
- **Decisión**: `Factorize` entrega Q, R y los `RAfter` de cada paso con `+0` en todo cero (`cleanZeros`). El signo del cero se decide en un solo sitio.
- **Consecuencias**: `ToRows` sigue convirtiendo `-0` por seguridad, pero ya no tiene trabajo en la QR.

## D14. Límites por memoria y configurables, no por tamaño fijo

- **Contexto**: `includeSteps` se limitaba a 10x10 y la dimensión a 100, valores pensados para una demo. El uso real (matrices grandes) pide más, mientras el servidor no se caiga.
- **Decisión**: el costo de `includeSteps` se estima con `qr.StepsBytes` (una copia de R por rotación) y se compara con `MAX_STEPS_MB` (16 MiB por defecto, matrices densas de hasta unos 45x45). `MAX_DIMENSION` sube a 250 y el límite del body de Go se deriva de ella (`dimensión² x 32 bytes`). En Node, `MAX_DIMENSION` (250), `MAX_MATRICES` (20) y `BODY_LIMIT_MB` (8) son variables de entorno; el cuerpo es el tope real de volumen.
- **Por qué memoria y no filas y columnas**: los pasos crecen con el cubo de la dimensión; una matriz ancha de 5x500 cuesta poco y una de 60x60 mucho.
- **Descartado**: quitar los límites (un cliente puede agotar la RAM de un servicio de Render); mantener 10x10 (rechaza usos legítimos).
- **Consecuencias**: el presupuesto se ajusta sin recompilar. `MAX_DIMENSION` de Node debe ser al menos el de Go, porque Go le envía Q de m x m. El frontend sigue limitando su editor a 10x10 y su panel directo a 10 matrices; es un tope de interfaz, no de la API.

## D15. Límite de valor absoluto por elemento

- **Contexto**: con valores cercanos a 1.7e308 la norma de una columna desborda float64: Q y R salen en ceros erróneos y solo el NaN de `reconstructionError` lo delata (D9 lo convertía en 422 al final).
- **Decisión**: se rechaza con 422, antes de calcular, todo elemento con |valor| mayor que `MAX_ABS_VALUE` (1e150 por defecto, inclusivo). El mensaje nombra el elemento y dice que el límite existe para evitar errores de cálculo.
- **Por qué 1e150**: sus cuadrados (1e300) aún caben, y con hasta miles de filas normas, productos y sumas quedan lejos de 1.8e308.
- **Consecuencias**: la comprobación de no finitos de D9 queda como segunda defensa. El paquete `qr` no impone el límite: lo aplica `matrix.Parse`.

## D16. Pivotes de ruido fijados en 0, con aviso

- **Contexto**: con columnas dependientes la teoría da R[k][k] = 0, pero el cálculo dejaba un residuo (2.2e-16) que parecía un pivote real.
- **Decisión**: tras normalizar signos, un pivote se fija en 0 si no supera `max(m, n) x epsilon x ‖columna k de A‖`, el criterio de rango numérico de NumPy y LAPACK aplicado por columna. `Result.ZeroedPivots` lo registra y la respuesta añade `notes` con el pivote y su valor original. Si el algoritmo ya deja 0 exacto, no hay cambio ni nota.
- **Por qué por columna**: un umbral global anularía pivotes legítimos en matrices con columnas de escalas muy distintas (`diag(1e20, 1)` conserva su 1).
- **Consecuencias**: el resultado difiere del cálculo puro en un valor del tamaño del error de redondeo, así que `Q·R` sigue igualando A. Cambia el contrato de respuesta: `notes` es un campo nuevo y opcional.

## D17. Códigos de error de entrada iguales en Go y Node

- **Decisión**: un campo desconocido en el cuerpo es 400 en ambos servicios (antes Node respondía 422); un número que no cabe en `float64` (`1e400`) es 422 en Go (antes 400); un `degrees` inválido en `/rotate` es 400. Node sigue autenticando después de parsear el cuerpo, de modo que sin token un JSON malformado da 400 y uno demasiado grande 413.
- **Por qué**: D5 separa "no entiendo lo que enviaste" (400) de "lo entiendo pero no lo puedo procesar" (422). Un campo que el contrato no define es lo primero; un valor que no se puede representar es lo segundo, como el límite de D15. `degrees` es un parámetro de la query que no se reconoce, no un valor de la matriz.
- **Costo asumido**: el orden de parseo y autenticación de Node no se cambia el día de la entrega: mover el middleware JWT antes de `express.json` obliga a reprobar todas las rutas. El riesgo es que un cliente anónimo haga parsear hasta `BODY_LIMIT_MB`; el rate limit de 120 por minuto lo acota. Queda como mejora posible.
- **Pendiente aparte**: un valor de tipo equivocado (texto o booleano en una celda) sigue siendo 400 en Go y 422 en Node.

## D18. Contrato genérico hacia Node y llamada HTTP síncrona

- **Contexto**: Go produce varias matrices (Q y R, o la rotada) y Node debe decir si alguna es diagonal. Hay que fijar qué se envía y cómo se comunican.
- **Decisión**: Node expone `POST /api/v1/statistics` con `{ "matrices": [ { "name", "values" } ] }` y no sabe qué operación las produjo. Go lo llama por HTTP, de forma síncrona, con `context` y timeout (`STATISTICS_TIMEOUT_MS`), y reenvía `X-Request-Id`. Si Node responde con error o no se alcanza, Go responde 502; si no responde a tiempo, 504. El cuerpo de error de Node nunca llega al cliente.
- **Descartado**: un endpoint de Node por operación (acopla Node a Go y repite validación); colas o mensajería (mucha infraestructura para una consulta que el cliente espera); gRPC (el enunciado habla de HTTP y añadiría un contrato y una herramienta de generación para un solo endpoint).
- **Consecuencias**: el mismo endpoint sirve a `/qr`, a `/rotate` y al panel del frontend que llama a Node directamente. Si Node cae, `/ready` de Go responde 503 y las rutas de matrices responden 502.

## D19. Render con Docker y despliegue declarado en `render.yaml`

- **Contexto**: el enunciado pide servicios en la nube y contenedores.
- **Decisión**: dos Web Services con Docker y un Static Site para el frontend, definidos en `render.yaml`. Los secretos (`JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `DEMO_PASSWORD`, `ALLOWED_ORIGINS`) llevan `sync: false` y se cargan a mano en el panel. Las claves se generan en local con `scripts/generate-keys.mjs`. Las imágenes usan etapas mínimas: Go compila un binario estático hacia `distroless` sin root y Node corre TypeScript nativo con el usuario `node`.
- **Descartado**: Fly.io o Cloud Run (más configuración de cuenta para el mismo resultado); un solo contenedor con ambos servicios (rompe la idea de dos APIs independientes).
- **Consecuencias**: el plan gratuito duerme los servicios y la primera petición puede tardar hasta un minuto; el README lo avisa y el frontend muestra el arranque en frío. Las variables nuevas de límites tienen valor por defecto, así que no obligan a tocar el panel.

## D20. Estrategia de pruebas: oráculo externo y mutaciones sobre copias

- **Contexto**: una QR puede pasar pruebas de reconstrucción y aun así estar mal en casos límite (signos, ceros, escalas).
- **Decisión**: las pruebas combinan propiedades (`Q·R = A`, `QᵀQ = I`, triangular con ceros exactos), una tabla de formas y valores extremos, y gonum como oráculo, solo en archivos `_test.go`. Para validar las pruebas mismas se aplicaron mutaciones a mano sobre copias fuera del repo (quitar `Hypot`, no omitir rotaciones, no normalizar signos, aceptar prefijos de `Content-Type`, no rechazar campos desconocidos, entre otras) y se comprobó que cada una hace fallar alguna prueba.
- **Pendientes no afirmados**: lo que la especificación no fija se lista en `docs/avance.md` como pendiente de decisión y no se prueba, para que una prueba no convierta una suposición en contrato.
- **Consecuencias**: gonum no entra en el binario. Faltan fuzzing y benchmarks (P2).
