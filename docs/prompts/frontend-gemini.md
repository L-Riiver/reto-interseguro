No ejecutes comandos de terminal; usa solo herramientas de lectura y edición de archivos.

Objetivo: construir el frontend del reto en frontend/ (ya creado con Vite 8 + React 19 + TypeScript 7 + Tailwind CSS 4 vía @tailwindcss/vite + motion 15 para animaciones, todo instalado). Lee primero AGENTS.md y docs/especificacion.md: secciones 2.1 a 2.5.1 (contratos JSON de ambas APIs, autenticación, CORS) y 7 (Frontend). Los contratos de las APIs son fijos.

Archivos de tu parte: frontend/src/** y frontend/index.html. No edites package.json, el lock, vite.config.ts ni tsconfig.json (dime si necesitas cambiarlos). Nada fuera de frontend/.

Restricciones: TypeScript estricto (noUnusedLocals, verbatimModuleSyntax: usa import type para tipos). Sin dependencias nuevas: solo react, react-dom, motion (import { motion, AnimatePresence } from 'motion/react') y Tailwind. No escribas pruebas. Interfaz y textos en español; código en inglés. Sin guiones largos (ni raya ni semirraya) en ningún texto visible ni comentario. No inventes credenciales: el usuario de demo se muestra como "demo" y la contraseña se escribe a mano (no la pongas en el código).

Configuración: import.meta.env.VITE_MATRIX_API_URL (por defecto http://localhost:8080) y VITE_STATISTICS_API_URL (por defecto http://localhost:8081).

Funcionalidad (sección 7 de la especificación):
1. Login: POST {matrix}/api/v1/auth/token con { username, password } → { accessToken, expiresIn }. Guarda el token en memoria y en sessionStorage; al vencer o recibir 401, vuelve al login con un aviso.
2. Editor de matriz: filas y columnas ajustables (1 a 10 en la UI), celdas numéricas editables con navegación por teclado (flechas, Tab), pegar JSON de array de arrays, y ejemplos precargados: alta [[12,-51,4],[6,167,-68],[-4,24,-41],[1,2,3]], cuadrada [[12,-51,4],[6,167,-68],[-4,24,-41]], ancha [[1,2,3,4],[5,6,7,8]], y una que dé R diagonal [[3,0],[0,4]].
3. Acciones: "Factorizar QR (Givens)" → POST {matrix}/api/v1/matrices/qr?includeSteps=true (y un selector de modo full/reduced); "Rotar 90°" (con selector 90/180/270) → POST {matrix}/api/v1/matrices/rotate?degrees=N. Body: { "matrix": [[...]] }. Header Authorization: Bearer.
4. Resultados: Q y R como tablas (números con formato legible, 4 a 6 decimales, y los ceros exactos destacados en R), los checks (reconstructionError, orthogonalityError) como insignias "verificado" si son menores a 1e-10, tarjeta de estadísticas (global y por matriz) e insignia de qué matrices son diagonales.
5. Paso a paso de Givens: recorre rotations con botones anterior y siguiente, teclado y reproducción automática; en cada paso muestra la matriz r de ese paso, resalta las filas pivotRow y targetRow, y anima el elemento (targetRow, column) que se anula hasta 0; muestra c, s y el ángulo θ = atan2(s, c) en grados con un pequeño círculo unitario SVG animado que gira al ángulo.
6. Panel "Estadísticas de cualquier matriz" que llama directo a Node: POST {statistics}/api/v1/statistics con { matrices: [{ name, values }] } y el mismo token (el token de usuario tiene audiencia para ambas APIs). Permite agregar varias matrices con nombre.
7. Errores: muestra los problem+json (title y detail, y la lista errors si existe) de forma clara. Arranque en frío de Render: si una petición tarda más de 3 s, muestra un aviso animado "Despertando el servidor gratuito, puede tardar hasta 60 s" y reintenta una vez si falla por red.

Diseño (lo más importante para que se vea profesional y único, sin exagerar):
- Estética moderna y sobria tipo producto técnico: tema oscuro por defecto con buen contraste, un acento de color, tipografía del sistema con números tabulares (font-variant-numeric: tabular-nums) en las matrices.
- Animaciones con motion con propósito: entrada escalonada de celdas al mostrar Q y R, transición de layout al cambiar dimensiones, el elemento anulado que se desvanece a 0 en el paso a paso, transiciones entre pestañas, microinteracciones en botones. Respeta prefers-reduced-motion (useReducedMotion) desactivando el movimiento.
- Accesible: etiquetas en inputs, foco visible, roles y aria-live para resultados y errores, contraste AA, usable con teclado, responsive (móvil a escritorio).
- Componentes pequeños en archivos separados (por ejemplo src/api/, src/components/, src/hooks/). Un cliente de API tipado con los tipos de los contratos.

Listo cuando: la app completa está en frontend/src, pasaría tsc --noEmit estricto y vite build, y no tocaste archivos fuera de tu parte.
Respuesta: 3 a 6 líneas en español: qué construiste, estructura de archivos y cualquier cambio que necesites en archivos que no son tuyos.
