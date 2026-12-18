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
- **Límites**: hasta 10 matrices de hasta 100 x 100 por petición, fijos en `schema.ts`.

## D9. Valores extremos sin errores 500

- **Contexto**: JSON admite números hasta 1.7e308. Con valores desde 1e155, sumar cuadrados para la norma de Frobenius desborda a +Inf, los `checks` saldrían NaN y Go no puede serializarlos: la respuesta sería un 500 ante una entrada válida.
- **Decisión**: las normas se acumulan con `math.Hypot` (sin desbordes intermedios). Si aun así Q, R o los `checks` no son finitos (entradas cercanas a 1.7e308), se responde 422 con un mensaje claro.
- **Además**: `-0` se convierte en `0` al serializar, y `includeSteps` con matrices de más de 10x10 responde 422 en vez de omitir los pasos sin avisar.

## D10. Mismas reglas de entrada y error en ambos servicios

- **Decisión**: Go y Node responden igual ante lo mismo: 415 si el `Content-Type` no es exactamente `application/json` (se aceptan parámetros como `charset`), 400 si el JSON está mal formado o tiene contenido sobrante, 422 si tiene campos desconocidos o valores inválidos, o si el resultado desborda `float64`. Todo error lleva `type`, `title` (frase HTTP estándar), `status`, `detail` en español e `instance` (la ruta).
- **Límites de cuerpo**: 1 MiB en Go (una matriz de 100 x 100) y 3 MB en Node (10 matrices de 100 x 100 ocupan unos 2.2 MB en JSON).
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

## Pendientes de registrar

Contrato genérico hacia Node, JWT RS256 con token de servicio, límite de tamaño en Go, Render como plataforma.
