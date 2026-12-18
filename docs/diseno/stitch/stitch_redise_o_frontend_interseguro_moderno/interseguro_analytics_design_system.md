---
name: "Interseguro Analytics"
description: "Sistema de diseño corporativo modernizado para Interseguro, orientado a herramientas analíticas y cálculo matricial con accesibilidad WCAG AA."
---

## Overview

**Interseguro Analytics** combina la solidez, confianza y familiaridad visual de la plataforma **Zona Segura** de Interseguro con una arquitectura de interfaz moderna, clara y de alta legibilidad para cálculo científico y analítico. Se abandona el fondo oscuro de alto deslumbramiento en favor de superficies luminosas y estructuradas que reducen la fatiga visual, priorizan la jerarquía numérica y garantizan accesibilidad WCAG AA en cada interacción.

El lenguaje visual adopta un estilo **Corporativo Moderno**: tarjetas blancas elevadas sobre un lienzo gris azulado suave, acentos en azul institucional y cian Interseguro para guiar el flujo de trabajo, y micro-interacciones precisas que comunican cada estado de cálculo en tiempo real.

## Colors

La paleta parte de los colores institucionales de Interseguro —Azul Corporativo (`#0855C4`), Cian Interseguro (`#00A9E0`) y Magenta Acento (`#E3006E`)— ajustados a curvas tonales accesibles para garantizar un contraste mínimo de 4.5:1 en texto y controles interactivos.

- **Primary & Primary Container:** Azul institucional profundo para acciones principales, encabezados activos y foco de teclado.
- **Secondary & Secondary Container:** Cian Interseguro para pestañas activas, indicadores de rotación y resaltado de pivotes.
- **Tertiary:** Magenta corporativo reservado exclusivamente para insignias de novedad, alertas de atención o puntos clave de referencia.
- **Semantic States:** Verde esmeralda (`success`) para verificación de reconstrucción/ortogonalidad y elementos anulados a cero; ámbar (`warning`) para filas objetivo en rotaciones de Givens; rojo (`error`) para errores de validación o sesión expirada.

```yaml
colors:
  primary: "#003F97"
  on-primary: "#FFFFFF"
  primary-container: "#0855C4"
  on-primary-container: "#FFFFFF"
  secondary: "#006688"
  on-secondary: "#FFFFFF"
  secondary-container: "#C2E8FF"
  on-secondary-container: "#003549"
  tertiary: "#890040"
  on-tertiary: "#FFFFFF"
  tertiary-container: "#FFD9E0"
  on-tertiary-container: "#66002D"
  error: "#BA1A1A"
  on-error: "#FFFFFF"
  error-container: "#FFDAD6"
  on-error-container: "#93000A"
  success: "#006A61"
  on-success: "#FFFFFF"
  success-container: "#B3FFF3"
  on-success-container: "#003732"
  warning: "#904D00"
  on-warning: "#FFFFFF"
  warning-container: "#FFDCC3"
  on-warning-container: "#4D2600"
  background: "#F5F7FC"
  on-background: "#191B22"
  surface: "#F5F7FC"
  surface-dim: "#D9D9E3"
  surface-bright: "#FFFFFF"
  surface-container-lowest: "#FFFFFF"
  surface-container-low: "#EFF2FA"
  surface-container: "#E7ECF7"
  surface-container-high: "#DFE5F2"
  surface-container-highest: "#D6DDEC"
  on-surface: "#191B22"
  surface-variant: "#DFE2F2"
  on-surface-variant: "#424653"
  outline: "#737785"
  outline-variant: "#C3C6D5"
  inverse-surface: "#2E3038"
  inverse-on-surface: "#F0F0FA"
  inverse-primary: "#B0C6FF"
```

## Typography

Se emplea una tríada tipográfica pensada para claridad institucional y precisión matemática: **Alata** aporta carácter geométrico y amigable en títulos (cercano a la identidad de Interseguro), **Instrument Sans** optimiza la lectura en formularios, botones y etiquetas de interfaz, y **Source Code Pro** asegura alineación tabular exacta en matrices, coeficientes trigonométricos y JSON.

Todas las cifras numéricas, métricas de error y temporizadores de sesión deben usar `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Alata"
    fontSize: 36px
    fontWeight: 400
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Alata"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alata"
    fontSize: 26px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Alata"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

El sistema utiliza una **cuadrícula fluida centrada** con un ancho máximo de `1280px` para escritorio y márgenes laterales de `24px`, basada en una escala estricta de `4px` y `8px`. Los bloques principales se separan mediante espacio negativo y capas tonales antes que bordes pesados, permitiendo escanear matrices de entrada, controles de rotación y resultados sin saturación visual.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

La profundidad se construye mediante **capas tonales y sombras ambientales sutiles** tintadas con el tono azul neutro del sistema (`rgba(0, 44, 111, 0.06)`). El lienzo base (`surface`) aloja tarjetas principales en `surface-container-lowest` (`#FFFFFF`) con bordes sutiles de `1px` en `outline-variant`, mientras que sub-paneles y celdas de matriz emplean `surface-container-low` para diferenciar áreas interactivas sin recargar la vista.

## Shapes

Las esquinas redondeadas transmiten cercanía y modernidad corporativa, alineadas con los componentes de Interseguro: botones y pestañas tipo píldora o semicurva (`md` a `full`), tarjetas principales amplias (`lg`), y celdas de matriz con radio contenido (`sm` / `DEFAULT`) que mantienen la alineación en cuadrícula.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Las transiciones son ágiles, precisas y funcionales: responden al instante en controles numéricos y celdas de matriz (`100ms`), suavizan el cambio entre pestañas y pasos de Givens (`220ms`), y respetan siempre `prefers-reduced-motion`. Solo se animan `transform`, `opacity` y `color`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

El tono es **claro, profesional y cercano**, en español neutro corporativo consistente con los portales de Interseguro:

- **Capitalización:** Tipo oración en títulos, etiquetas y botones (`Factorizar QR (Givens)`, `Importar Q y R actuales`).
- **Verbos de acción:** Todos los botones describen la acción exacta y su resultado (`Obtener token y entrar`, `Calcular estadísticas`, `Copiar JSON`).
- **Retroalimentación y accesibilidad:** Cada estado de verificación (`Verificado`), advertencia o error explica qué ocurrió y cómo proceder, acompañado siempre de un icono y nunca solo por color.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
