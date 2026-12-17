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

## Pendientes de registrar

Contrato genérico hacia Node, JWT RS256 con token de servicio, tolerancia de diagonal, suma Kahan-Neumaier, límite de tamaño, Render como plataforma.
