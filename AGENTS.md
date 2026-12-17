# Instrucciones para agentes

Este archivo es la fuente única de instrucciones para cualquier agente (Claude Code, Gemini CLI, Antigravity, Codex u otro). `CLAUDE.md` y `GEMINI.md` solo lo importan.

## El proyecto

Dos APIs: **matrix-api** (Go 1.27 + Fiber v3) calcula la factorización QR por rotaciones de Givens y envía Q y R a **statistics-api** (Node 26 + Express 5 + TypeScript), que calcula máximo, mínimo, promedio, suma y si alguna matriz es diagonal. Docker, Render, JWT, pruebas y un frontend opcional.

Documentos, en este orden de prioridad:

1. `docs/especificacion.md`: qué construir. Es la fuente de verdad.
2. `docs/decisiones.md`: por qué. Toda decisión nueva se registra ahí.
3. `docs/avance.md`: qué está hecho y cuál es el siguiente paso.

## Al empezar una sesión

1. `git pull --ff-only`.
2. Lee `docs/avance.md` y toma el "Siguiente paso".
3. Si vas a cambiar código, aplica la skill `flujo-adaptativo` (modo de trabajo y reparto).

## Al terminar cada tarea

1. Corre la skill `verificar` (o sus comandos).
2. Actualiza `docs/avance.md`: marca lo hecho, escribe el siguiente paso y agrega una línea a la bitácora.
3. Commit chico y `git push`. El trabajo debe poder retomarse desde otra PC en cualquier momento: nada importante queda solo en local.

## Convenciones

- Código, rutas y campos JSON en inglés; README, documentación, comentarios y mensajes de commit en español.
- Mismos nombres de campos JSON en ambos servicios (`camelCase`).
- Conventional Commits en español: `feat(qr): rotaciones de Givens para cualquier forma`.
- Comentarios que explican el porqué, no el qué. Godoc en todo lo exportado de Go, TSDoc en lo exportado de TypeScript.
- Sin guiones largos (ni raya ni semirraya) en ningún texto. Tono concreto, sin relleno.
- Funciones cortas y puras para la lógica (QR, rotación, estadísticas); los handlers solo traducen HTTP.

## Trampas conocidas

- **Fiber v3, no v2**: el contexto es `fiber.Ctx` (interfaz), no `*fiber.Ctx`. El middleware JWT es `github.com/gofiber/contrib/v3/jwt`, no `github.com/gofiber/jwt/v3` (ese es para Fiber v2). Muchos ejemplos en internet son de v2.
- **TypeScript nativo de Node**: no se compila. Prohibido `enum`, `namespace` con código y parameter properties. Los imports de tipos usan `import type`. Los imports locales llevan extensión `.ts`.
- **gonum** solo en archivos `_test.go`. Su QR hace panic con matrices anchas; nuestra QR no.
- **npm en Windows poda el lock**: `npm install <paquete>` en Windows puede borrar del `package-lock.json` los binarios opcionales de otras plataformas (rolldown, lightningcss). Entonces `npm ci` falla en Docker y en la CI, y Vitest puede decir "Cannot find native binding". Después de agregar un paquete: borra `node_modules` y `package-lock.json`, corre `npm install` y comprueba con `docker build` que la imagen construye.
- **Docker desde Git Bash**: antepón `MSYS_NO_PATHCONV=1` a `docker run` con volúmenes, o usa PowerShell.

## Seguridad

- Nunca subas secretos: `.env`, claves `.pem`, tokens. Solo `.env.example` con valores falsos.
- Antes de cada push, revisa el diff en busca de secretos.
- Las claves JWT se generan en local con `scripts/generate-keys` y se cargan a mano en Render.

## Límites

- Puedes: editar archivos del repo, correr go, npm, docker y git, hacer commit y push a este repositorio.
- No puedes: escribir correos o mensajes a terceros, cambiar la visibilidad del repo, crear cuentas, cargar secretos en paneles, copiar código de soluciones publicadas de este reto.
- Si te bloqueas en algo que solo una persona puede hacer, anótalo en `docs/avance.md` bajo "Bloqueos", sigue con lo demás y avisa.

## Skills del repo

Están en `.agents/skills/` (las leen Gemini CLI y Antigravity) con copia idéntica en `.claude/skills/` (las lee Claude Code). Si editas una, edita ambas.

- `flujo-adaptativo`: elegir modo directo, secuencial o paralelo y repartir el trabajo entre subagentes de Claude o de Gemini (vía `agy`, Antigravity CLI).
- `verificar`: comandos de verificación de todo el monorepo.
- `desplegar-render`: primer despliegue y redespliegues en Render.

Agentes de revisión (Claude Code): `.claude/agents/revisor-go.md` y `.claude/agents/revisor-seguridad.md`.
