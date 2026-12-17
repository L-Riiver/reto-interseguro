---
name: desplegar-render
description: Pasos para el primer despliegue en Render con el Blueprint render.yaml, la carga de variables y secretos, y la verificación de los servicios desplegados. Úsala al desplegar, al agregar variables de entorno o cuando un despliegue falle.
---

# Desplegar en Render

## Lo que hace una persona (el agente no tiene acceso al panel)

1. Entrar a https://dashboard.render.com con la cuenta de GitHub.
2. New > Blueprint > elegir este repositorio > rama `main`. Render lee `render.yaml` y crea `statistics-api` y `matrix-api` en el plan gratuito.
3. Cuando pida `STATISTICS_API_URL`: dejarla vacía en el primer despliegue si aún no existe la URL de `statistics-api`. Después, en `matrix-api` > Environment, poner la URL pública de `statistics-api` (por ejemplo `https://statistics-api-xxxx.onrender.com`) y guardar; Render redespliega solo.
4. En la fase de seguridad, cargar en Environment de cada servicio: `JWT_PUBLIC_KEY` (ambos), `JWT_PRIVATE_KEY`, `DEMO_USERNAME` y `DEMO_PASSWORD` (solo `matrix-api`). Nunca en el repo ni en el chat.

## Lo que hace el agente

- Mantener `render.yaml` al día: cada variable nueva va con `value` si no es secreta o con `sync: false` si lo es.
- Tras cada push a `main`, Render redespliega solo los servicios cuyo `rootDir` cambió.
- Verificar el despliegue:

```bash
curl -fsS https://<statistics-api>.onrender.com/health
curl -fsS https://<matrix-api>.onrender.com/health
```

## Tener en cuenta

- El plan gratuito duerme el servicio tras 15 minutos sin tráfico y tarda hasta un minuto en despertar. Antes de una demo, abrir ambos `/health`.
- `healthCheckPath` es `/health`; no debe pedir autenticación o el despliegue nunca queda activo.
- Render inyecta `PORT`; ambos servicios ya lo respetan.
- Si un despliegue falla, revisar Logs en el panel: casi siempre es una variable faltante o el Dockerfile.
