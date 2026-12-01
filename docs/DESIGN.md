# DESIGN.md — Sistema de diseño Concreta · Mediciones

Fuente de verdad visual. Portado verbatim de `design_handoff_concreta_mediciones/concreta/tokens.css` + README del handoff. Todo el trabajo de UI calibra contra esto. Las 7 capturas en `design_handoff_concreta_mediciones/screenshots/` son la referencia hi-fi.

## Identidad
Marca **Concreta** (mismo sistema que "Concreta FEM3D"). Tema **oscuro por defecto** + claro. Tipografía **Geist Sans** (400/500/600) para UI, **Geist Mono** (400/500/600) para números/códigos, siempre con `font-variant-numeric: tabular-nums`. Acento sky-blue. Estética de herramienta profesional densa pero legible, no SaaS genérico.

## Tokens — DARK (defecto)
`--bg-primary #0b1220` · `--bg-surface #111a2d` · `--bg-elevated #1a2540` · `--border-main #22304d` · `--border-sub #1a2540` · `--text-primary #f8fafc` · `--text-secondary #94a3b8` · `--text-disabled #475569` · `--accent #38bdf8` · `--accent-hover #0ea5e9` · `--on-accent #04121f` · `--state-ok #22c55e` · `--state-warn #f59e0b` (retención, P.C.) · `--state-danger #ef4444` (error/destructivo: fallo de guardado, error de import, confirmaciones de borrado) · `--state-mat #2dd4bf` (MAT) · `--state-mq #a78bfa` (MQ, BC3, BASE) · `--state-neutral #64748b` · `--dot #22304d`.

## Tokens — LIGHT
`--bg-primary #f8fafc` · `--bg-surface #ffffff` · `--bg-elevated #f1f5f9` · `--border-main #cbd5e1` · `--border-sub #e2e8f0` · `--text-primary #0f172a` · `--text-secondary #475569` · `--text-disabled #94a3b8` · `--accent #0369a1` · `--accent-hover #075985` · `--on-accent #ffffff` · `--state-ok #16a34a` · `--state-warn #d97706` · `--state-danger #dc2626` · `--state-mat #0d9488` · `--state-mq #7c3aed`.

> **Acento claro** (2026-09-24): era `#0284c7` (sky-600), que da 4,1:1 con blanco y sobre blanco y suspende AA en botones rellenos, enlaces y cifras en azul. Pasa a sky-700 `#0369a1` (5,9:1). El tema oscuro no cambia.

> **Ramo de estados** = escala Tailwind 500/600 (dark/light): ok=green, warn=amber, danger=red. `warn` (ámbar) es informativo/atención (retención, P.C.); `danger` (rojo) es error/destructivo. No mezclar.

## Tokens — compuestos (un solo origen)
`--scrim rgba(3,8,20,.5)` (velo de modal/drawer) · `--ring-accent 0 0 0 2px color-mix(accent 28%)` (anillo de foco de edición inline) · `--accent-soft` = accent 8–10%. Utilidad `.tap-target`: en `pointer: coarse` expande el área táctil a 44px con un `::before` invisible, sin agrandar el control (checkbox de certificar, kebab ⋮).

- `--accent-soft` = accent al 8–10% (fondos de selección/hover).
- Badges de recurso: fondo `color-mix(tipo 13%, transparent)` + color del tipo + punto 5px. MO=warn, MQ=mq, MAT=mat, %CI=neutral.
- Tema vía `data-theme="dark|light"` en `<html>`. Acento configurable vía `--accent`.

## Escala y forma
- Tipografía: H1 23–25/600 (−0.02em) · `.sec-head` 10/600 caps (ls .11em) · cuerpo 12.5–13 · tabla 12–13 · badges 9.5–11 · barra estado 11 mono. `.caps` = uppercase + ls .09em.
- Radios, alturas de control y capas: por token, ver «Tokens de forma y capa» más abajo.
- Sombras: `--shadow-panel` (sutil) · `--shadow-float` (popovers/modales/drawer).
- Margen lateral en compacto (móvil / tarjetas): `--gutter-compact` = 16px, único para cabeceras, bandas, listas de tarjetas, franjas y hojas. El TopBar móvil usa 14px a la izquierda porque el dibujo del ☰ (con su aire) ya cae en la línea de 16.
- Alturas fijas del marco: TopBar 48 · StatusBar 24 · BottomTabBar 54 · Sidebar 286 · panel Referencia 320–640. Las de los controles van por token (abajo). Quedan escritas a mano solo alturas que no son de un control: barras y franjas del marco, filas, los círculos numerados, la tecla de un atajo, el chip de origen de una línea y el selector de fuente de Referencia (38 px: lleva dos líneas). Lista en `docs/auditoria-ui.md`, apartado 11.
- Transiciones: `.t150` 150ms ease-in-out · `.tcol` 150ms. Entrada `cubic-bezier(.22,1,.36,1)`.
- `.dot-grid`: `radial-gradient(circle, var(--dot) 1px, transparent 1px)` size 24px. Firma visual de Concreta.

## Tokens de forma y capa (auditoría de UI, fase 1)

Viven en `src/styles/tokens.css`. Todo valor nuevo de radio, altura de control o `z-index` sale de aquí; un número suelto en una hoja es un fallo de revisión.

### Radios

| Token | Valor | Para qué |
|---|---|---|
| `--radius-sm` | 4 px | Distintivos, etiquetas, casillas, el segmento elegido de un `Segmented` |
| `--radius-md` | 6 px | Controles: botones, campos, filas de menú, botones de icono |
| `--radius-lg` | 10 px | Contenedores: desplegables, paneles, tarjetas, avisos, zonas de soltar |
| `--radius-dialog` | 14 px | Diálogos, y las esquinas de arriba de una hoja inferior (`Sheet` y `Modal` en móvil) |
| `--radius-pill` | 999 px | Solo estados y filtros (y barras de progreso). Una acción nunca es una píldora |

Quedan escritos a mano, porque son la forma de una marca y no de una caja: el subrayado de una pestaña (2 px arriba), la barrita de la fila activa de la barra lateral, el cuadradito de color del resumen de certificaciones, el pulgar de la barra de desplazamiento y los distintivos del papel impreso (`print.css`).

### Alturas de control

| Token | Valor | Para qué |
|---|---|---|
| `--control-xs` | 24 px | Herramienta dentro de una fila: asa de arrastrar, «⋮» de la partida, papelera de una línea, copiar de Referencia, «+» de la barra lateral. Con dedo amplía su área táctil (`.tap-target`) |
| `--control-sm` | 28 px | Denso: dentro de tablas y barras de herramientas, campos de los anejos |
| `--control-md` | 32 px | Por defecto: botones, campos, filas de menú con ratón |
| `--control-touch` | 44 px | Mínimo con dedo (`pointer: coarse`) y filas de la hoja inferior |

Un control que no puede crecer con dedo (un botón `sm` en una fila densa, una casilla) amplía solo su área táctil a 44 px (`.tap-target`), no su tamaño.

### Capas (`z-index`)

Cada nivel tapa a los anteriores. Dentro de un nivel manda el orden del DOM: no se suman unidades para ganar a un vecino.

| Token | Valor | Para qué |
|---|---|---|
| `--z-raised` | 1 | Un elemento sobre sus vecinos dentro de su bloque (fila arrastrada, barra pegada dentro de un panel) |
| `--z-sticky` | 20 | Cabeceras y barras pegadas al desplazar |
| `--z-drawer` | 60 | Cajón lateral y su velo |
| `--z-panel` | 80 | Paneles que cubren la vista: Referencia superpuesta o a pantalla completa, el visor de planos a pantalla completa |
| `--z-popover` | 400 | Desplegables, menús, listas de opciones |
| `--z-sheet` | 450 | Hoja inferior y su velo |
| `--z-modal` | 500 | Diálogos |
| `--z-toast` | 600 | Avisos: siempre encima, también de un diálogo (`Toast`, el chip de guardado de `PersistUI`, el aviso de versión nueva) |

Los desplegables y la hoja van en un portal a `<body>` (`Menu`, `Sheet`): así el token vale en toda la página y no solo dentro del contexto de apilamiento de quien los abre.

La cabecera de una tabla pegada (`thead`) va en `--z-raised`, no en `--z-sticky`: así queda bajo la cabecera de la vista, que también se pega arriba. Las únicas capas con número son las internas del lienzo de planos (4–7: hoja, medidas, selección, lupa), que viven en su propio contexto de apilamiento (`isolation: isolate`) y no compiten con la página.

## Primitivas

En `src/components/`, con su muestra en el Sandbox (`#sandbox`). Antes de pintar un botón, un menú o unas pestañas en una hoja propia, se usa la primitiva; si no llega, se amplía la primitiva.

| Primitiva | Qué es | Variantes |
|---|---|---|
| `Button` | El botón de la app | `primary` (la acción del bloque, una sola), `secondary` (por defecto), `text` (poco peso, en línea) · tamaños `md` 32 y `sm` 28 · `danger` · solo icono (con `aria-label`; el botón de icono de barras, cabeceras y diálogos es `text` `md`, 32 px) · `iconSize` si el icono no es el del tamaño |
| `Menu` | Desplegable anclado con ratón; hoja inferior en móvil (< 760 px) y en tablet con dedo | `kind="menu"` (acciones) o `"listbox"` (elegir un valor) · grupos, separadores, segundo nivel, segunda línea, conmutadores |
| `Popover` | Panel flotante de contenido libre (un texto y sus botones, una lista con buscador), con el marco y el cierre de `Menu` | `open` para abrirlo desde fuera · `cerrarFuera={false}` · `data-autofocus` en el campo que recibe el foco |
| `EmptyState` | Estado vacío, sin icono ni caja | `first` (primera vez: solo la obra vacía) · `inline` (en línea: todo lo demás) |
| `MenuList` | La lista de un menú sin el marco flotante, para un panel que ya tiene el suyo | — |
| `Sheet` | Hoja inferior de contenido libre | con título o con `ariaLabel`, con pie |
| `Tabs` | Pestañas de subrayado: cambian de vista o de sección | `md`, `sm` · contador (`countTone="warn"`: ámbar, para lo pendiente antes de entregar), icono |
| `Segmented` | Control segmentado: alterna un modo entre dos o tres opciones | `md`, `sm` |

No hay más estilos de pestaña que esos dos. Las píldoras con icono, con contador o con relleno azul que quedan se migran a uno u otro.

### Lo que resuelve `Menu` (y ningún menú vuelve a resolver por su cuenta)

- **Cierre:** Escape (antes que el diálogo que lo contenga, que se queda abierto), clic fuera, desplazar o redimensionar la página, Tab, y abrir otro menú: solo hay uno abierto.
- **Foco:** al abrir va a la opción elegida o a la primera; al cerrar con teclado o al elegir vuelve al botón. Con clic fuera se queda donde se ha hecho clic.
- **Teclado:** ↑/↓ con vuelta, Inicio/Fin, → entra en el segundo nivel y ← vuelve, una letra salta a la fila que empieza por ella.
- **Aspecto:** redonda de 13 px; filas de 32 px con ratón y 44 con dedo (y siempre en la hoja); rótulos de grupo en minúscula a 11 px. Una entrada puede llevar segunda línea (`detail`), código en columna inicial (`code`), marca propia (`lead`), sangría (`indent`) y dato a la derecha (`hint`).
- **Sitio:** portal bajo `<body>` con posición fija; si no cabe debajo sale encima, y se recoloca si cambia de tamaño (al entrar en un segundo nivel). Abierto desde un diálogo va en la capa del diálogo, por encima de él.
- **Hoja inferior:** por debajo de 760 px de ventana siempre; entre 760 y 1023 solo con dedo (`pointer: coarse` sin hover). Una ventana de escritorio estrechada, con ratón, conserva el desplegable.
- **Marca:** `selected` (una opción entre varias: la obra activa, la vista, la unidad) y `checked` (un conmutador: un panel abierto) llevan el visto azul. Nada más es azul.
- **Lo largo va en un segundo nivel:** un árbol de destinos («Mover a…») o una lista de cosas que borrar («Borrar una obra…») no se meten en el menú; son una entrada `submenu`. Lo irreversible pide además confirmación en un diálogo.
- **Orden de las entradas:** navegar, hacer, ajustar; lo destructivo al final, tras un separador.
- **Abrir desde fuera y por qué se cerró:** `open` abre o cierra el menú o el panel cuando algo de fuera lo pide (las zonas al acabar de pinchar una, «Midiendo en» al medir sin partida); `onOpenChange(open, motivo)` avisa de vuelta, con `motivo` `escape` o `fuera` si no lo cerró la propia lista (Escape cancela lo empezado; un clic fuera, no). `cerrarFuera={false}` deja abierto un panel que pide un dato mientras se sigue trabajando al lado.

## Reglas de uso

### El azul de acento

El acento dice «esto está elegido» o «esta es la acción principal». Si no dice ninguna de las dos cosas, no se usa.

Se usa en:

- La acción principal de una pantalla o de un diálogo: un `Button` `primary` por bloque.
- La marca de lo elegido: el visto de la opción en un menú, el subrayado de la pestaña activa, la casilla marcada.
- El foco de teclado (anillo) y el campo en edición (`--ring-accent`).
- Los enlaces dentro de un texto.
- El fondo de selección de una fila (`--accent-soft`), y nada más: sin borde lateral ni resplandor.

No se usa en:

- Las entradas de un menú. Todas son neutras; «Copiar partida» no es más importante que «Subir». La elegida lleva el visto azul, no el texto azul.
- Iconos de adorno, antetítulos, rótulos de sección.
- Cifras, salvo la que el usuario está editando.
- Dos acciones del mismo bloque a la vez: si hay dos azules, ninguna es la principal.

El rojo (`--state-danger`) es solo para lo destructivo y para errores. En un menú va al final, tras un separador.

### Mayúsculas

- Solo en dos sitios: las cabeceras de columna de una tabla (`.ctable th` y las de las tablas de medición y de precio descompuesto) y el rótulo de sección (`.sec-head`). Las dos a 11 px y 600, con un único espaciado entre letras: `--caps-tracking` (0,06 em). La clase `.caps` queda para los impresos.
- Nunca sobre texto del usuario: un título de capítulo o de subcapítulo se muestra como se escribió.
- Las etiquetas de campo van en minúscula, 12 px, color secundario.
- Los rótulos de grupo de un menú, las pestañas y los botones, en minúscula con mayúscula inicial.

### Monoespaciada

- Geist Mono es para cifras (cantidades, precios, importes, porcentajes) y códigos (el número de partida, el código BC3, la unidad en la columna inicial de un menú). Siempre con `tabular-nums`.
- Las palabras van en redonda, también las que acompañan a una cifra: «8 capítulos», «48 % ejecutado», «metro lineal».
- En un menú, lo único monoespaciado es el código en columna inicial (`code`).
- Pesos: 400, 500 y 600. No existe el 700. Los importes de fila a 500; el 600, para totales.

### Tamaños de texto

- Suelo de 11 px (`--fs-caption`) para cualquier texto que se lea. 10 px (`--fs-badge`) solo en distintivos. El token de 9 px (`--fs-micro`) ya no existe.
- Sin medios píxeles: los tamaños salen de la escala `--fs-*`.

### Formato de cifras

- Importes con dos decimales, formato español (miles con punto, decimales con coma). Nunca abreviados («26,3k»). Donde no caben los decimales (la fila de un capítulo en la barra lateral), euros enteros: «26.292».
- «€» solo en totales, no en los importes de fila.
- Porcentajes con un decimal y espacio fino irrompible antes del signo: «48,0 %». Siempre con `fmtPct` (`core/money.ts`), nunca `fmtNum(x) + '%'`.
- Sin abreviaturas en la interfaz: «sin IVA», «con IVA», «ejecutado», «costes indirectos». Las únicas que quedan son las etiquetas cortas de las pestañas, último escalón de la barra superior.
- El punto medio «·» separa datos de una misma línea de metadatos. No une instrucciones ni hace de título.

### Estados vacíos (auditoría de UI, fase 6)

- Dos variantes de `EmptyState` y ninguna lleva icono en cuadro, tarjeta ni rejilla de puntos propia.
- **Primera vez** (`first`): una sola, la de la obra vacía. Título grande, las maneras de empezar y la rejilla de puntos de fondo (es el único sitio donde queda).
- **En línea** (`inline`): una frase y su acción, alineadas a la izquierda donde irá el contenido, bajo el título de la pantalla si lo tiene. Un capítulo sin partidas, una vista sin datos, un anejo sin empezar, un panel sin fuente.
- Cada pantalla dice lo suyo y ofrece su acción real (la que de verdad desbloquea esa pantalla), no un molde común. Las acciones son `Button`; la principal, `primary`.

### Títulos de pantalla

- Sin antetítulo en azul encima. El título es el nombre de la pantalla («Comparativo de ofertas», «Estudio de gestión de residuos»): la obra ya está en la barra superior. El Resumen lleva el nombre de la obra, porque es la hoja de esa obra.

### Niveles de caja

- Un nivel de caja con borde como máximo. Dentro, separadores de 1 px y espacio. Un diálogo ya es una caja: lo de dentro (bases oficiales, copia de seguridad, agentes) va en lista con filetes, no en tarjetas.
- Una lista no pone borde y radio a cada elemento: los separa con una línea.
- Sin bloques de borde discontinuo para «añadir».

> Estas reglas son el criterio para lo nuevo y para las fases 2–7 de `docs/auditoria-ui.md`. El código existente aún no las cumple en todo: quedan mayúsculas y monoespaciada en prosa hasta que pasen sus fases. Los menús ya las cumplen (fases 3 y 6, los del visor de planos incluidos).

### Estilos y colores (auditoría de UI, fase 7)

- **`tokens.css` es tokens, base y utilidades compartidas** (`.mono`, `.caps`, `.sec-head`, `.ctable`, `.badge`, `.tap-target`, `.dot-grid`, `.scroll-thin`, animaciones del cajón). La utilidad `.icon-btn` ya no existe: es `Button` de solo icono. Nada de reglas de un componente ni de `!important`: el aspecto de cada pieza vive en su módulo. Las reglas de impresión y de menos movimiento, en `base.css`.
- **Estilo en línea solo para lo calculado** en tiempo de ejecución: un ancho o un porcentaje, una posición, una sangría que depende de la profundidad, el alto que llega por prop. Lo fijo, y lo que solo alterna entre dos valores (abierto/cerrado, activo/inactivo), es una clase. Excepción a propósito: `AppErrorBoundary`, que no debe depender de nada más de la app para poder pintarse.
- **Ningún color escrito a mano en la interfaz**: todo por token. Se quedan, porque son datos y no interfaz: la tinta y el papel del visor de planos (variables con nombre en `.panel` de `Planos.module.css`: el plano es una hoja blanca en los dos temas), los colores de los `canvas` y de la exportación del plano, los del Excel y el Word exportados, el papel de los impresos (`print.css`, `base.css`) y las muestras de acento del Sandbox.
- **Sin botones propios**: todo botón con texto es `Button`, y todo botón de icono de una barra, una cabecera o un diálogo es `Button` `text` de solo icono (32 px). Quedan como controles propios, por su naturaleza: las herramientas de fila (`--control-xs`: el «⋮» de la partida, asas, papeleras de línea, copiar de Referencia, cerrar con lo ejecutado al pasar por la fila), los chevrones de desplegar, las casillas (completar de certificaciones), los selectores de dos líneas (certificación, fuente de Referencia), las herramientas del visor de planos (un `radiogroup`) y los tres controles de la barra flotante de dibujo del visor, que miden 44 px con cualquier puntero. Un enlace que descarga (`<a download>`) lleva el aspecto de `Button` secundario.

## Reglas de interacción
- Edición inline: click sobre valor → input/textarea con anillo accent. Enter confirma, Esc cancela. Números formato español (miles punto, decimales coma).
- Animaciones gated en `prefers-reduced-motion: no-preference`, con el estado final visible como base (no romper PDF/print).
- `.no-print` se oculta al imprimir.

## Breakpoints
móvil <760 · tablet 760–1023 · desktop ≥1024 · split Referencia ≥1100. (Las clases globales `.hide-lg/md/sm/xs` ya no existen: el marco mide su ancho real, ver «El marco».)

### El marco (auditoría de UI, fase 4)

- **Barra superior.** Izquierda: logo y selector de obra, que se lleva su ancho natural antes que nada. Centro: las cinco vistas (Presupuesto, Resumen, Ofertas, Certificaciones, Anejos). Derecha: deshacer y rehacer, el grupo de paneles (Planos, Referencia, Asistente, con su nombre), el menú «⋯» y «Exportar». En «⋯» va todo lo que no tiene sitio propio: importar partidas, descargar copia (con punto ámbar si toca), datos de la obra, tema y ayuda.
- **Desbordamiento medido, no por umbrales.** `layout/useNivelBarra.ts` sube escalones mientras el nombre de la obra se corte por debajo de 190 px o algo se salga de la barra: 1) fuera el nombre «Concreta», 2) pestañas con menos relleno, 3) «Exportar» en icono, 4) Planos y Referencia al menú (el asistente queda en icono), 5) deshacer y rehacer al menú, 6) pestañas abreviadas. Se vuelve a medir al cambiar el ancho, la vista, la obra o al cargar la letra. Ningún botón de solo icono sin nombre que se entienda: los que quedan son deshacer, rehacer, el asistente (✦), «⋯» y descargar (Exportar).
- **Móvil.** Arriba: ☰, logo, obra, asistente y exportar. Abajo: Presupuesto · Certificaciones · Resumen · Más. «Más» es una hoja con el resto (Ofertas, Anejos, paneles, deshacer y rehacer, obra, ajustes) y es la pestaña activa en Ofertas y Anejos: siempre hay una marcada.
- **Importar obra** no es una vista de primer nivel: se llega desde el selector de obra («Importar obra (.bc3)…») y desde el presupuesto vacío.
- **Barra lateral** solo en las vistas que van por capítulos (Presupuesto, Resumen, Certificaciones); sin ella tampoco hay ☰. Al pie, los totales en dos líneas (PEM y Total) que se despliegan con K, GG + BI, PEC e IVA. Ese pie no va en el cajón del móvil (allí están en la franja de abajo, que abre la hoja «Totales») ni en la vista Resumen.
- **Totales, una vez por pantalla.** La barra de estado da PEM y PEC solo cuando no se ven en otro sitio (tablet, vistas sin barra lateral). Va en redonda; las cifras, con `tabular-nums`.

### Disposición de las partidas (por ancho útil, no por ventana)

Presupuesto y Certificaciones miden el ancho de su área (`useElementWidth`) y eligen una de tres disposiciones con `hooks/disposicion.ts`. Con la barra lateral fija, o con Planos, el Asistente o Referencia abiertos, el área es estrecha aunque la ventana sea ancha.

| Disposición | Presupuesto | Certificaciones | Qué es |
|---|---|---|---|
| Tabla | ≥ 780 | ≥ 880 | La tabla completa (7 y 8 columnas) |
| Tabla compacta | 480–779 | 480–879 | Las mismas filas con menos columnas (6 y 5): la unidad va con la cantidad, el código bajo el título, el número hace de botón de desplegar |
| Filas | < 480 | < 480 | Dos líneas por partida, sin caja, separadas por un filete |

- El detalle de una partida desplegada (medición, justificación) va en tabla desde 640 px útiles y en lista por debajo: sus tablas interiores no caben en menos.
- En filas no hay tarjetas: ni borde, ni radio, ni sombra por partida. La desplegada lleva solo el fondo de selección.
- «Añadir partida» es un «+» en la cabecera de cada subcapítulo y una fila de texto al final de la lista.

## Iconos
Set tipo lucide (stroke 1.7). En producción: **lucide-react**.

## Principios de estados (añadidos en revisión de diseño)
Empty/error/loading no son afterthoughts: ver `IMPLEMENTATION_PLAN.md` → "Estados de UI de M1". Todo estado nuevo usa estos tokens; nada de gris genérico fuera de la paleta.
