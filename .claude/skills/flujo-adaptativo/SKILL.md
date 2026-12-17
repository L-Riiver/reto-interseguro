---
name: flujo-adaptativo
description: Úsala antes de cualquier tarea que cambie código en este repo (implementar, corregir, refactorizar, configurar). Elige modo directo, secuencial o paralelo, reparte el trabajo entre subagentes con el modelo adecuado y define cómo verificar. No aplica a preguntas que se responden sin editar código.
---

# Flujo adaptativo

Objetivo: terminar rápido y bien, con el proceso que la tarea justifica. Lo que acelera de verdad no es el modelo sino tres cosas: contratos fijos antes de paralelizar, tareas chicas y verificación al final.

## 1. Elegir modo

Anúncialo en una línea antes de empezar.

- **Directo**: 1 a 3 archivos, un solo propósito. Sin plan ni subagentes. Ejemplo: agregar una validación, ajustar el Dockerfile.
- **Secuencial**: archivos acoplados. Plan de pocas líneas; primero lo compartido (tipos, contratos), luego lo que lo consume. Ejemplo: JWT, que toca Go, Node y la configuración.
- **Paralelo**: 2 o más partes independientes, en archivos distintos, cada una con lógica propia. Solo cuando el contrato entre ellas ya está escrito.

Si el alcance cambia a mitad de camino, cambia de modo y dilo.

## 2. Unidades paralelizables de este proyecto

Con `docs/especificacion.md` (sección 2.4, contratos) fijo, estas unidades no comparten archivos:

| Unidad | Archivos | Nivel |
|---|---|---|
| A. QR por Givens y rotación | `services/matrix-api/internal/qr/`, `internal/rotation/`, `internal/matrix/` | complejo |
| B. Estadísticas | `services/statistics-api/src/statistics/` | normal |
| C. Frontend | `frontend/` | normal |
| D. OpenAPI y documentación | `docs/openapi/`, `README.md` | mecánico |

Estas van en **secuencial** porque cruzan servicios: cliente Go hacia Node, JWT, CORS, despliegue.

Archivos compartidos que solo edita el hilo principal: `docs/especificacion.md`, `docs/decisiones.md`, `docs/avance.md`, `docker-compose.yml`, `render.yaml`, `.github/workflows/`, `.env.example`, `AGENTS.md`.

## 3. Modelo por subagente

Usa el modelo más económico capaz de hacer bien la parte. Ante la duda, el superior.

| Nivel | Claude Code | Gemini vía `agy` |
|---|---|---|
| Mecánico: mover, renombrar, aplicar un patrón, textos, configuración | `haiku` | sufijo `-low` |
| Normal: un endpoint o componente con contrato definido | `sonnet` | sufijo `-medium` |
| Complejo: algoritmo numérico, seguridad, concurrencia, errores sin causa conocida | `opus` | sufijo `-high` |

Si un subagente entrega algo dudoso, no lo relances con el mismo modelo: corrígelo en el hilo principal o súbelo de nivel.

## 3b. Subagentes Gemini con agy (Antigravity CLI)

`agy` permite delegar a modelos Gemini (y también Claude) desde cualquier agente con terminal.

- Ejecutable: `%USERPROFILE%\.gemini\bin\agy.exe` (no siempre está en el PATH; en una PC nueva, `agy install` lo agrega y `agy login` inicia sesión).
- Modelos disponibles: `agy models`. Elige el nivel con el sufijo (`-low`, `-medium`, `-high`, `-xhigh`).
- Revisión o análisis, solo lectura: `agy -p "<prompt>" --mode plan --model <modelo> --print-timeout 15m`.
- Implementar una unidad: `agy -p "<prompt>" --mode accept-edits --model <modelo>`. Edita archivos pero no ejecuta comandos; la verificación la corre el hilo principal.
- Nunca uses `--dangerously-skip-permissions`.
- En modo `-p` (sin interfaz) los comandos de terminal se deniegan solos y la sesión termina sin respuesta. Empieza el prompt con: "No ejecutes comandos de terminal; usa solo herramientas de lectura y edición de archivos".
- Corre `agy` desde la raíz del repo para que lea `AGENTS.md`. Usa el mismo formato de prompt de la sección 4.
- Antes de integrar: revisa el diff (`git diff`), corre la skill `verificar` y descarta lo que salga del alcance.

## 4. Prompt de cada subagente

Los subagentes no heredan las reglas del repo. Incluye siempre:

```
Objetivo: <qué debe quedar hecho>
Archivos de tu parte: <lista>
Contrato fijo (no cambiar): <sección de docs/especificacion.md>
Reglas: lee AGENTS.md; no edites archivos compartidos; no leas .env; escribe las pruebas de tu parte.
Listo cuando: <criterio verificable, por ejemplo "go test ./internal/qr/... en verde">
Respuesta: 1 o 2 líneas: qué hiciste, archivos fuera de tu parte, cambios que necesitas en archivos compartidos.
```

## 5. Verificación

- En este repo las pruebas **sí** son parte de cada tarea (la especificación las exige).
- Al terminar, corre la skill `verificar` una vez, no después de cada archivo.
- Revisa los puntos de contacto entre unidades y los archivos extra que reportaron los subagentes.
- Cierra con `docs/avance.md` actualizado, commit y push.

## 6. Respuesta final

Una a tres líneas: qué quedó hecho, qué falta y cualquier riesgo.
