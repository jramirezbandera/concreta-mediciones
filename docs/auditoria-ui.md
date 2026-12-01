# Auditoría de UI — hallazgos, propuestas y fases

Fecha: 2026-11-29. Hecha sobre la obra de ejemplo (`core/seed`, «Reforma vivienda C/ Mayor 14») en 390, 600, 820, 1024 y 1440 px de ancho, tema oscuro y claro, más un barrido del CSS (55 hojas, 13.669 líneas). Capturas en `docs/auditoria-ui/`.

**Lo que no se miró con datos en esta primera pasada** (el visor de planos con un plano cargado, Ofertas con ofertas, Referencia con una base y los anejos con su estudio empezado) se revisó en la fase 6: sus hallazgos están en el apartado 10.

Cada fase de abajo está pensada para una sesión y deja la app coherente al acabar (un push a main despliega).

---

## 1. Resumen

La base es buena: hay tokens, una escala tipográfica, contraste revisado y un `DESIGN.md`. Lo que falla es lo que se ha construido encima:

1. **El modo compacto es una sola receta para todo.** Por debajo de 780 px de ancho útil la tabla pasa a tarjetas, tanto en un móvil de 390 como en un escritorio de 1440 con el panel de Planos abierto. Las tarjetas están pensadas para 390 y a 500–750 px quedan vacías y altas.
2. **No hay primitivas de menú, botón ni pestañas.** 15 ficheros montan su propio menú y 19 hojas pintan su propio panel flotante. Por eso cada menú se ve distinto.
3. **La tipografía tiene tres vicios:** negrita sintética en todas las cifras, mayúsculas espaciadas de 9–10 px por todas partes y monoespaciada usada para texto corrido.
4. **Hay un repertorio de recursos de plantilla** que se repite sin que aporte: estado vacío de icono en cuadro + título + párrafo centrado + botón azul, tarjeta dentro de tarjeta, bloques con borde discontinuo para «añadir», píldoras, iconos en cuadro redondeado.
5. **Hay cuatro fallos de maquetación** que son errores, no gusto (apartado 2).

---

## 2. Fallos de maquetación (errores)

| # | Qué pasa | Dónde | Evidencia |
|---|---|---|---|
| E1 | A 1024–1100 px la marca se queda en 5 px de ancho y el selector de obra se monta encima de la pestaña «Importar» | `layout/TopBar.tsx`, `TopBar.module.css` | `03-ancho-1024-barra-y-tarjetas.png`. Medido: `.brand` de x=14 a x=19, `.tabs` empieza en x=27 |
| E2 | Certificaciones entre 780 y 880 px de ancho útil: la tabla mide 880 de mínimo pero no pasa a tarjetas hasta 780. La columna «A origen» (el importe) queda fuera de pantalla | `certificaciones/CertificacionesView.tsx` (`COMPACT_WIDTH = 780`), `Certificaciones.module.css:305` (`min-width: 880px`) | `05-certificaciones-tablet-cortada.png`. Pasa en tablet vertical y en escritorio de ~1070–1170 px con la barra lateral |
| E3 | En la tabla de certificaciones las filas de subcapítulo («1.1 EXCAVACIONES») arrancan pegadas al borde, sin la sangría de las demás filas | `certificaciones/CertTable.tsx` | Visible en todas las capturas de certificaciones en tabla |
| E4 | Todas las cifras en «negrita» son negrita sintética. `Geist Mono` solo se sirve en 400 y 500 (`public/fonts`), y el CSS pide 600 en 214 reglas y 700 en 10. El navegador la engorda y las cifras salen emborronadas | `styles/tokens.css` (`@font-face`), todas las hojas | Medido: entre 27 y 43 elementos por pantalla con monoespaciada a peso ≥ 600 |

Menores, del mismo tipo:

- El aviso «Guardado» sale encima de la barra de estado, tapando el PEC.
- El buscador dice «(Ctrl K)» en el móvil, y el asistente «(Ctrl+Enter = enviar)».
- Al abrir un modal, el foco va al botón de cerrar y este queda con el anillo azul, como si fuera el botón destacado (`10-modal-datos-obra.png`).
- El nombre de la obra se corta a 1440 px («Reforma vivienda C/ M…») mientras la etiqueta «MEDICIONES» ocupa sitio a su lado.
- Por verificar con ratón real: abriendo los menús por script, un desplegable abierto se queda visible debajo de un modal y no se cierra con Escape si el foco no está dentro.

---

## 3. Partidas en ancho reducido (móvil, tablet y pantalla partida)

### 3.1 La tarjeta de partida

`presupuesto/PartidaCard.tsx`. Captura `01-tarjetas-movil.png`.

**Qué está mal**

- Mide ~107 px para cinco datos. En un móvil caben tres partidas y media; un capítulo de 30 partidas son nueve pantallas.
- Tres filas, cada una con su relleno, y dos controles en esquinas opuestas (el desplegable arriba a la izquierda, el menú arriba a la derecha).
- La fila de cálculo es `124,65 m³ ˅ ×• 18,42 € ········ 2.296,05`. El «×•» junta el signo de multiplicar con el punto que avisa de que el precio está fijado a mano: no se lee. La línea de puntos hasta el importe es un recurso de índice de libro.
- El importe pesa más que el título, y es justo lo que el usuario no edita.
- Cada tarjeta lleva borde, radio y fondo propios; la activa añade borde azul y resplandor.
- Entre 480 y 780 px (tablet con barra lateral, o escritorio con Planos, Asistente o Referencia abiertos) la tarjeta se estira: el título a la izquierda, el importe a 600 px a la derecha, y la misma altura. `03-…` y `04-pantalla-partida-con-planos.png`.

**Propuesta**

Tres disposiciones según el ancho útil del contenedor (ya se mide con `useElementWidth`), no dos:

| Ancho útil | Disposición |
|---|---|
| ≥ 780 | Tabla actual |
| 520–779 | **Tabla compacta**: mismas filas, menos columnas. El código pasa debajo del número (ya lo está), la unidad se une a la cantidad («124,65 m³»), se quita la barra de peso. Cabe con holgura: la tabla completa ya entra a 820 |
| < 520 | **Fila de dos líneas**, sin caja por partida |

La fila de dos líneas:

```
1.1.1  Excavación en zanjas a máquina          2.296,05
       E02EM030 · 124,65 m³ × 18,42 €                 ⋮
```

- Separador de 1 px entre filas, sin borde ni radio por elemento. Altura objetivo 56–64 px (el doble de partidas por pantalla).
- Tocar la fila la despliega; el menú «⋮» es el único control aparte.
- Cantidad y precio siguen siendo editables al tocarlos.
- El aviso de «precio fijado a mano» pasa a ser un subrayado de puntos en el precio (ya existe) y nada más.

### 3.2 «Añadir partida a 1.1»

En compacto es un bloque de borde discontinuo a todo el ancho, de la altura de media tarjeta, repetido bajo cada subcapítulo. Un capítulo con seis subcapítulos tiene seis.

**Propuesta:** un botón «+» en la cabecera del subcapítulo (a la derecha, junto al importe) y, al final de la lista, una fila de texto como la de la tabla de escritorio. Sin borde discontinuo.

### 3.3 La partida desplegada

Captura `02-tarjeta-desplegada-movil.png` (móvil) y la tabla de escritorio.

- Cuatro niveles de caja anidados: fila → panel → caja de pestañas → tabla con su borde.
- «MEDIR POR Volumen ˅» es un desplegable con etiqueta en mayúsculas pegada dentro.
- En móvil cada línea de medición son dos filas: casilla + comentario + parcial + ✕, y debajo cuatro campos. La cabecera «UDS LONGITUD ANCHURA ALTURA» va a 9 px y casi no se ve.

**Propuesta:** quitar la caja de la tabla interior y la de las pestañas (pestañas de subrayado, apartado 6.3). En móvil, cabecera de columnas legible (11 px, sin mayúsculas) y fija una sola vez, no por línea.

### 3.4 La tarjeta de certificación

`certificaciones/CertCard.tsx`. Captura `06-certificaciones-tarjeta-movil.png`.

- ~170 px por partida. Lleva dentro una mini tabla con borde (UD. / OFERTADA / PRECIO €) y debajo campo + barra + % + una casilla sin etiqueta.
- Lo único que se hace aquí en móvil es escribir lo ejecutado. Eso es lo que debe mandar; lo ofertado y el precio son contexto.

**Propuesta**

```
1.1.1  Excavación en zanjas a máquina          1.102,07
       [ 59,83 ] de 124,65 m³  ▬▬▬▬░░  48 %   ☐ 100 %
```

Misma fila de dos líneas que el presupuesto. El precio unitario sale al desplegar. La casilla lleva su etiqueta.

---

## 4. Menús

Capturas `07-menu-mas-movil.png`, `08-menu-partida-movil.png`, `09-dos-menus-dos-estilos.png`.

**Qué está mal**

- **Cada menú es de su padre.** El de obras va en redonda de 13 px con iconos; el de unidades, en monoespaciada con el código en negrita; el de capítulo, más pequeño; el de partida, con las acciones corrientes en azul; el «Más» del móvil, con filas de 16 px.
- **El azul no significa nada.** En el menú de partida son azules «Bajar», «Copiar partida» y «Duplicar con medición». En el de obras, «Nueva obra» y «Trabajar con Claude…». En «Más», nada.
- **En móvil son desplegables de escritorio.** El de partida trae dentro el árbol entero de capítulos bajo «MOVER A», con desplazamiento dentro del desplegable.
- **El «Más» del móvil mezcla cuatro cosas sin separar:** vistas (Ofertas, Anejos), paneles (Referencia, Planos), acciones (Importar partidas, Descargar copia) y ajustes (Modo claro, Ayuda). Arriba, deshacer y rehacer como dos iconos sueltos.
- 21 valores distintos de `z-index`, del 1 al 600, sin escala.

**Propuesta**

Una primitiva `Menu` (y `Sheet` para compacto) en `components/`, con estas reglas:

- Una tipografía: redonda, 13 px. Monoespaciada solo para un código en columna inicial (unidades).
- Altura de fila fija: 32 px con ratón, 44 px con dedo.
- Color: todo neutro. Azul solo para la marca del elemento seleccionado. Rojo solo para lo destructivo, al final y tras un separador.
- Rótulos de grupo y separadores con criterio (navegar / hacer / ajustar).
- En compacto, hoja inferior en vez de desplegable anclado. «Mover a…» abre un segundo nivel dentro de la hoja.
- Cierre con Escape y con clic fuera, y uno solo abierto a la vez, resuelto en la primitiva.
- Tokens de capa: `--z-sticky`, `--z-popover`, `--z-drawer`, `--z-modal`, `--z-toast`.

---

## 5. Navegación y marco

### 5.1 Barra superior

- En escritorio hay entre 9 y 13 botones de solo icono a la derecha. Varios no se entienden: «+» es «importar partidas desde .bc3», la bandeja con punto naranja es «descargar copia», el edificio es «datos de la obra», el mapa es «planos», las columnas son «referencia».
- La distribución va por umbrales fijos (`ROOMY_W = 1500`), y por eso se rompe entre medias (E1).

**Propuesta:** izquierda, logo + selector de obra con ancho mínimo garantizado. Centro, vistas. Derecha: deshacer/rehacer, los tres paneles (Planos, Referencia, Asistente) como grupo con texto desde 1280 px, un menú «⋯» con lo demás (datos de la obra, copia, tema, ayuda, importar partidas) y «Exportar». Lo que no quepa cae al menú midiendo el ancho real, no por umbral.

### 5.2 Vistas en móvil

- La barra inferior enseña 4 de las 6 vistas. «Importar», que se usa una vez por obra y la sustituye, ocupa el primer hueco. Ofertas y Anejos están en el menú «Más» de arriba.
- En Anejos u Ofertas no hay ninguna pestaña activa abajo.
- Etiquetas abreviadas: «Presup.», «Certif.».

**Propuesta:** Presupuesto · Certificaciones · Resumen · Más. «Más» abre una hoja con Ofertas, Anejos y el resto. «Importar» deja de ser una vista de primer nivel: va al selector de obra («Nueva obra desde .bc3») y al estado vacío. En escritorio, lo mismo: sale de las pestañas.

### 5.3 Barra lateral

- Los totales están tres veces: tarjeta «Resumen» de la barra lateral, barra de estado (PEM y PEC) y la vista Resumen. En el cajón del móvil, dos: la tarjeta y la franja PEM/Total de debajo (`13-cajon-movil.png`).
- La tarjeta ocupa ~240 px. A 768 px de alto quedan siete capítulos visibles.
- La barra lateral de capítulos se queda puesta en Ofertas, Anejos e Importar, donde no hace nada.
- Los importes van abreviados («26,3k», «6,6k», y «0,0k» en la obra vacía).

**Propuesta:** la tarjeta pasa a un pie de dos líneas (PEM y Total) que se despliega al pulsar; K e IVA dentro. Fuera del cajón del móvil. La barra lateral se oculta en las vistas que no van por capítulos. Importes completos o, si no caben, sin decimales («26.292»), nunca «k».

---

## 6. Tipografía y formato de textos

### 6.1 Pesos y familias

- **Negrita sintética** (E4). O se añade `GeistMono-SemiBold.woff2` o las cifras se quedan en 500. Recomendación: añadir el fichero y dejar 600 solo para totales; importes de fila a 500.
- 10 usos de peso 700, que no existe en ninguna de las dos familias.
- **Monoespaciada para prosa:** la barra de estado entera («8 capítulos · 9 partidas · 19 líneas de medición»), «5 partidas · 25,2% del PEM», los nombres de unidad («metro lineal», «partida alzada»), «59,6% ejec.». Regla: monoespaciada para cifras y códigos; las palabras, en redonda.

### 6.2 Mayúsculas espaciadas

Es la marca más clara de plantilla. 17 reglas con `text-transform: uppercase` más `.caps` y `.sec-head`, a 9–10 px y con 14 espaciados distintos entre letras.

Dónde: cabeceras de columna, rótulos de sección, **todas las etiquetas de campo de los modales** («DENOMINACIÓN», «REF. CATASTRAL», «NIF / CIF»), «IMPORTE», «LÍQUIDO A ABONAR», «MEDIR POR», «CANTIDAD TOTAL», «OBRA COMPLETA», «MEDICIONES», «RESUMEN», «CAPÍTULOS», «MOVER A», «TOTAL C/ IVA». Y **los títulos de subcapítulo**, que son texto del usuario y salen forzados a mayúsculas («EXCAVACIONES»).

**Propuesta:** mayúsculas solo en cabeceras de columna de tabla y en un único estilo de rótulo de sección. Etiquetas de campo en minúscula, 12 px, color secundario. Nunca sobre texto del usuario. Un solo espaciado.

### 6.3 Tamaños

- La escala tiene ocho pasos, pero hay 38 elementos a 9 px en una pantalla de certificaciones en móvil, y reglas a 8 y 8,5 px.
- Quedan medios píxeles (8,5 · 9,5 · 10,5 · 11,5 · 12,5) en unas 30 reglas y estilos en línea.

**Propuesta:** suelo de 11 px para cualquier texto que se lea; 10 px solo en distintivos. Sin medios píxeles.

### 6.4 Formato de cifras

- «€»: lo llevan los totales de cabecera, no los importes de fila, y las filas de capítulo unas veces sí y otras no.
- Porcentajes: «25,2%», «48,0 %» y «(19,0%)» conviven.
- Abreviaturas: «PEC s/ IVA», «TOTAL C/ IVA», «ejec.», «Presup.», «Certif.», «26,3k».
- El punto medio «·» se usa de separador universal: en la barra de estado, en títulos («Adjunta el PDF · Calibra con una cota · Mide»), en cabeceras («Nº · CÓDIGO»), en nombres de panel («Referencia · copiar partidas»).

**Propuesta,** en `presupuesto/format.ts` como única puerta: importes siempre con dos decimales; «€» solo en totales; porcentaje con espacio fino y un decimal; sin «k». El punto medio, solo entre datos de una misma línea de metadatos.

### 6.5 Textos

- La ayuda habla de «rebaja o alza de adjudicación»: la app es de obra privada.
- «Emitir» parece una píldora desactivada, no un botón.
- Títulos que son instrucciones encadenadas («Adjunta el PDF · Calibra con una cota · Mide»).

---

## 7. Consistencia de componentes

| Qué | Hoy | Propuesta |
|---|---|---|
| Radios | Nueve valores entre 4 y 12 px (6: 94 usos, 8: 44, 9: 38, 7: 35, 5: 31, 4: 27, 12: 15, 10: 13, 11: 9) | Tres tokens: 4 (distintivos), 6 (controles), 10 (contenedores), más píldora |
| Altura de controles | 22, 24, 26, 28, 30, 32, 34, 36, 40 | Tres: 28, 32 y 44 (táctil) |
| Botones | Relleno azul, borde fino, texto azul, píldora, chips de formato. Solo existe `GhostBtn` | Un `Button` con tres variantes (principal, secundario, texto) y dos tamaños |
| Pestañas | Cinco estilos: subrayado (barra superior), píldora segmentada (A origen / Esta certificación), píldora con icono (Anejos), píldora con contador (Medición 2), relleno azul (Ayuda) | Dos: subrayado para cambiar de vista o de sección; segmentado para alternar un modo |
| Colores sueltos | `#fff` ×13, `#f59e0b` ×4, `#30a46c` ×3, `#2563eb` ×2, `#0284c7` (el acento antiguo), y `#2c3d63` en la barra de desplazamiento, que es oscuro también en tema claro | Todo por token |
| Estilos en línea | 187 `style={{…}}` en componentes | Solo valores calculados (anchos, posiciones) |
| `!important` | 15 en `tokens.css`, en reglas de hover atadas a clases globales heredadas del prototipo (`.add-partida`, `.ref-row`, `.part-menu-btn`…) | Llevarlas a su módulo |

---

## 8. Recursos de plantilla

Lo que hace que la app parezca generada, con qué hacer en cada caso:

1. **Estado vacío clónico.** Icono en cuadro redondeado + título en negrita + párrafo centrado de cuatro líneas + botón azul, sobre la rejilla de puntos. Idéntico en Presupuesto vacío, Ofertas, Residuos, Referencia y Planos (`11-estado-vacio.png`). Importar repite el icono de subir dos veces.
   → Dos variantes: **primera vez** (una sola, la de la obra vacía, con su ilustración propia si se quiere) y **en línea** (una frase y un botón, alineados a la izquierda donde irá el contenido, sin icono ni caja).
2. **Icono en cuadro redondeado** como adorno: estados vacíos, cabecera de cada modal, cada fila de Exportar, «Toda la obra», selector de fuente de Referencia.
   → Quitarlo donde no distingue nada. En Exportar las filas se distinguen por el título.
3. **Antetítulo en mayúsculas azules + título grande** («RESUMEN DE PRESUPUESTO / Reforma vivienda…», `12-resumen.png`).
   → Solo el título.
4. **Tarjeta dentro de tarjeta** con borde de 1 px y radio 9–12: la hoja del Resumen dentro de la página, la tabla de medición dentro del panel dentro de la fila, la mini tabla dentro de la tarjeta de certificación.
   → Un nivel de caja como máximo; lo demás, separadores y espacio.
5. **Bloques de borde discontinuo** para «añadir» (apartado 3.2).
6. **Píldoras para todo:** «Emitir», «Ajusta», K, las sugerencias del asistente, los distintivos.
   → Píldora solo para estados y filtros. Las acciones son botones.
7. **Cuadraditos de color** delante de PEM, GG+BI, IVA en el Resumen, como leyenda de un gráfico que no está en esa hoja. Y siete «?» de ayuda, uno por fila.
   → Quitar los cuadraditos de la hoja; dejarlos en la barra lateral, donde sí hay barra apilada. Un solo «?» por bloque.
8. **Línea de puntos** entre concepto e importe (Resumen, tarjetas).
   → Fuera; alinear a la derecha basta.
9. **Resplandor y borde azul lateral** en el elemento activo.
   → Solo el fondo de selección.
10. **Lista de pasos con círculos numerados y vistos** en la ayuda. Es el menos grave; se puede dejar.

La rejilla de puntos es firma de Concreta según `DESIGN.md`: se mantiene, pero solo como fondo de la obra vacía, no de cada estado vacío.

---

## 9. Fases

Orden recomendado: 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7. Las ocho están hechas (2026-11-30); las cifras de antes y después y lo que queda, en el apartado 11. Las fases 2 a 6 dependen de la 1. La 2 es la que más se nota y la que pidió el usuario primero.

Verificación común a todas: capturas a 390, 600, 820, 1024, 1100 y 1440 px, en oscuro y claro, comparadas con las de `docs/auditoria-ui/`; `npm test` y `npm run lint` en verde.

### Fase 0 — Fallos de maquetación

Sin rediseño. Corta.

- E1: barra superior a 1024–1100 (ancho mínimo de la marca y del selector de obra).
- E2: zona muerta 780–880 de certificaciones (un solo umbral para tabla y tarjetas, o bajar el mínimo de la tabla).
- E3: sangría de las filas de subcapítulo en `CertTable`.
- E4: añadir `GeistMono-SemiBold.woff2` y su `@font-face`; quitar los pesos 700.
- Menores del apartado 2 (aviso «Guardado», textos de atajo en táctil, foco inicial del modal, nombre de obra cortado).
- Verificar con ratón real el cierre de desplegables bajo un modal.

Ficheros: `layout/TopBar.*`, `certificaciones/CertificacionesView.tsx`, `CertTable.tsx`, `Certificaciones.module.css`, `styles/tokens.css`, `public/fonts/`, `layout/Toast.module.css`, `components/Modal.tsx`.

Hecho cuando: ningún solape ni columna cortada en los seis anchos; ningún elemento con peso que la fuente no tenga.

**Hecha (2026-11-29).** Comparativas antes/después en `docs/auditoria-ui/fase-0/`. Lo que conviene saber para las fases siguientes:

- E1: la barra superior tiene ahora cinco umbrales en `TopBar.tsx` (`SNUG_W` 1180, `TIGHT_W` 1300, `WORDMARK_W` 1380, `ROOMY_W` 1600, `KICKER_W` 1700), medidos sobre el caso peor. Sigue siendo reparto por umbral: la fase 4 lo sustituye por medir el ancho real. Entre 1024 y 1179 las pestañas van con etiqueta corta («Presup.», «Certif.») y por debajo de 1300 «Exportar» va solo con icono.
- E2: un solo umbral, 880 px, para tabla y tarjetas de certificaciones. Las tarjetas salen ahora también entre 780 y 880 (fase 2).
- E4: `GeistMono-SemiBold.woff2` es del paquete npm `geist` 1.7.0, la misma versión que el resto de `public/fonts`. No queda ningún 700; `<b>`, `<strong>`, `<th>` y los `<h*>` se quedan en 600 desde `tokens.css`.
- Textos de atajo en táctil: el buscador y el asistente ya los quitaban con `isTouchOnly()` (puntero grueso sin hover). La auditoría los vio porque se hizo estrechando una ventana de escritorio, que sí tiene teclado. Sin cambio.
- Desplegables, verificado con clics reales: el selector de obra, el menú de capítulo y el IVA no cerraban con Escape, y «?» abría la Ayuda encima de cualquier desplegable abierto. Arreglado con `hooks/useEscapeClose.ts` en los siete menús que solo cerraban con clic fuera. La primitiva `Menu` de la fase 1 debería absorberlo.
- El foco inicial del `Modal` va al panel, no al botón de cerrar.

### Fase 1 — Tokens y primitivas

Sin cambio visible grande; prepara el resto.

- Tokens nuevos en `tokens.css`: radios (3 + píldora), alturas de control (3), capas (`--z-*`).
- Primitivas en `components/`: `Button`, `Menu` + `Sheet`, `Tabs` (subrayado) y `Segmented`. Con sus pruebas y su entrada en el Sandbox (`#sandbox`).
- Reglas escritas en `docs/DESIGN.md`: política de mayúsculas, suelo de tamaño, cuándo monoespaciada, formato de cifras, uso del azul en menús, niveles de caja.
- Sustitución mecánica de radios y alturas por tokens (sin tocar diseño).

Hecho cuando: las primitivas están en el Sandbox en ambos temas y `DESIGN.md` recoge las reglas.

**Hecha (2026-11-29).** Capturas de las primitivas en `docs/auditoria-ui/fase-1/`. Lo que conviene saber para las fases siguientes:

- **Tokens** (`tokens.css`, tabla en `DESIGN.md`): `--radius-sm/md/lg/pill` (4, 6, 10, 999), `--control-sm/md/touch` (28, 32, 44) y `--z-raised/sticky/drawer/popover/sheet/modal/toast` (1, 20, 60, 400, 450, 500, 600).
- **Sustitución mecánica** en 47 hojas: 265 radios, 33 alturas y 18 capas. Presupuesto y Certificaciones comparadas píxel a píxel con la versión anterior a 390, 820 y 1440 en los dos temas: mismas medidas, y menos del 0,5 % de píxeles distintos, todos en esquinas (los radios de 5, 7, 9 y 11 pasaron a 4 o 6, 6, 10 y 10).
- **Radios que quedan sueltos:** 8 px (44 usos: está a medio camino entre control y contenedor y hay que decidirlo caso a caso, al migrar cada pieza a su primitiva), 12, 14 y 16 px (19 usos: diálogos y tarjetas grandes, donde bajar a 10 se nota; van con las fases 2 y 6), los compuestos de una sola esquina, 2–3 px (barras y marcas) y 50 %.
- **Alturas que quedan sueltas:** 30 y 34 px (45 usos) y 22, 24, 26, 36 y 40 (43). Pasarlas a 28 o 32 mueve la maquetación 2 px por control: se hace al sustituir cada botón por `Button` (fases 2–4), no a ciegas. Tampoco se han tocado las alturas de 28/32 que no son de un control (cajas de icono, filas).
- **Capas que quedan sueltas** (26): los desplegables a 20, 40 y 60 (subirlos a `--z-popover` los pondría por encima del cajón y del aviso, que hoy los tapan; desaparecen al migrar cada menú, fase 3), las cabeceras pegadas a 10, 25 y 30 (su orden relativo importa), los paneles a pantalla completa de Planos y Referencia (80–95), las capas internas del lienzo de Planos (4–7), el aviso de `Toast.module.css` a 60 (hoy queda bajo los diálogos), `PersistUI` (500) y `UpdatePrompt` (520).
- **Primitivas** en `components/`: `Button`, `Menu` (+ `MenuList`), `Sheet`, `Tabs` y `Segmented`, con sus pruebas y su sección en `#sandbox` (`features/sandbox/Primitivas.tsx`).
- `Menu` va en un portal a `<body>` con posición fija; en móvil (< 760 px de ventana) sale como `Sheet`. Absorbe lo de la fase 0: Escape (con `useEscapeClose(…, { encima: true })`, que lo atiende antes que el diálogo que lo contenga), clic fuera, uno solo abierto. Un menú que necesite un campo propio (el «Otra unidad…» de `UdSelect`) lo pasa por `footer`.
- El foco y el Tab de `Modal` se han sacado a `hooks/useDialogFocus.ts`, que comparte con `Sheet`. `Modal` no cambia de comportamiento.
- **Menú migrado como prueba:** `IvaSelect`. Es el único cambio visible de la fase: su desplegable sigue ya las reglas nuevas (filas de 32 px, la opción elegida con visto azul y texto neutro, sin fondo azul) y en móvil sale como hoja. Los otros 14 siguen como estaban.
- Sin tocar: los `borderRadius` en línea de ocho componentes (`CiChip`, `ContraChip`, `Bar`…), que son de la fase 7.

### Fase 2 — Partidas en ancho reducido

La queja principal. Si se hace larga, partir en 2a (presupuesto) y 2b (certificaciones).

- Tres disposiciones por ancho útil (apartado 3.1): tabla, tabla compacta (520–779), fila de dos líneas (< 520).
- Nueva fila de partida y de certificación (3.1 y 3.4).
- «Añadir partida» (3.2).
- Partida desplegada en compacto: líneas de medición y justificación de precio (3.3).

Ficheros: `presupuesto/PresupuestoView.tsx`, `Partidas.tsx`, `PartidaCard.tsx`, `PartidasCards.tsx`, `MedCards.tsx`, `PriceJustifCards.tsx`, `Presupuesto.module.css`; `certificaciones/CertCard.tsx`, `CertChapterCards.tsx`, `CertificacionesView.tsx`, `Certificaciones.module.css`.

Hecho cuando: en móvil caben al menos seis partidas por pantalla; con Planos abierto a 1440 se ve tabla compacta, no tarjetas; se sigue pudiendo editar cantidad, precio y ejecutado en los tres modos.

**Hecha (2026-11-29).** Capturas de antes y después en `docs/auditoria-ui/fase-2/` (390, 600, 820, 1024 y 1440, y 1440 con Planos abierto, en oscuro y claro). Lo que conviene saber para las fases siguientes:

- **Cortes** (`hooks/disposicion.ts`, tabla en `DESIGN.md`): Presupuesto 780 / 480 y Certificaciones 880 / 480. El corte inferior es **480 y no los 520 del apartado 3.1**: con Planos abierto a 1440 el área útil mide 514 px, y con 520 habrían salido las filas del móvil en un escritorio. A 1440 con el Asistente o Referencia quedan 748 px: tabla compacta también.
- **Medidas** (obra de ejemplo, móvil de 390 × 844): la partida de Presupuesto pasa de 107 px más 10 de separación a 63 px; la de Certificaciones, de ~170 a 62–80 (80 si el título o el código ocupan dos líneas). En los ~630 px de lista caben unas diez partidas de presupuesto donde cabían cinco, y unas ocho de certificación donde cabían tres y media. Tabla compacta: 54 px por fila a 600–750 px y 54–75 a 514 (título en dos líneas).
- **Tabla compacta:** en Presupuesto, seis columnas (Nº, descripción, cantidad con su unidad, precio, importe, menú); en Certificaciones, cinco (Nº, descripción, ejecutada con «de 124,65 m³» debajo, % de avance, importe). El número de partida es el botón de desplegar (no hay sitio para el chevron) y no hay barra de peso. Conserva lo que no hay en filas: arrastrar para reordenar, flechas entre celdas y Tab/Enter.
- **Filas:** el título se corta a dos líneas plegado y se edita con la partida desplegada (plegada, tocarlo la abre). Cantidad, unidad y precio se editan en el sitio sin desplegar. En Certificaciones el precio unitario sale al desplegar (también en la tabla compacta) y la casilla de completar lleva su etiqueta «100 %».
- **Partida desplegada:** las pestañas son la primitiva `Tabs` (subrayado) en las tres disposiciones. Por debajo de 640 px útiles la medición y la justificación van en lista sin caja (filetes), con la cabecera de columnas una vez, a 11 px y sin mayúsculas. Desde 640 se conserva la tabla de medición con su borde: es el único nivel de caja dentro del panel.
- **«Añadir partida»** en filas: «+» en la cabecera del subcapítulo y una sola fila de texto al final de la lista. «Añadir precio contradictorio» y «Añadir concepto» son también filas de texto. No queda ningún borde discontinuo en estas dos vistas.
- **Sin tocar, a propósito:** los títulos de subcapítulo siguen en mayúsculas en las dos tablas (fase 5; en filas ya salen como se escribieron), la raya azul lateral de la fila seleccionada de la tabla (apartado 8.9), el menú de partida, que en móvil sigue siendo un desplegable (fase 3), y el botón «cerrar con lo ejecutado» de la fila, que en la tabla compacta de certificaciones solo está en el desplegable.
- No comprobado con dedo real: las alturas con `pointer: coarse` (los campos de la fila crecen a ~30 px y los botones pequeños amplían su área con `.tap-target`) solo se han revisado en el CSS.

### Fase 3 — Menús

- Migrar a `Menu`/`Sheet` los 15 menús: `ObraSwitcher`, `TopBar` («Más»), `PartidaMenu`, `sidebar/ChapterMenu` y `SubMenu`, `UdSelect`, `IvaSelect`, `TypeSelect`, `MedFormaSelect`, `MedOrigen`, `MedSelectionBar`, `DetailPanel`, `BuscarPartidas`, `CertSummary`, y los de planos (`CapasCad`, `PlanosPanel`, `ZonasPlano`).
- Regla de color y de grupos (apartado 4).
- Hoja inferior en compacto; «Mover a…» en segundo nivel.
- Reordenar el «Más» del móvil.
- Pasar los `z-index` a tokens.

Hecho cuando: no queda ningún panel flotante con estilos propios; todos cierran con Escape y con clic fuera.

**Hecha (2026-11-30).** Capturas en `docs/auditoria-ui/fase-3/` (390, 820 y 1440, en oscuro y claro). Lo que conviene saber para las fases siguientes:

- **Migrados a `Menu`:** `ObraSwitcher`, el «Más» de `TopBar`, `PartidaMenu`, `sidebar/ChapterMenu` y `SubMenu`, `UdSelect`, `TypeSelect`, `MedFormaSelect`, el «Más» de `MedSelectionBar`, «Añadir ajuste» de `CertSummary`, `CertSelector` y `referencia/SourceSelect` (`IvaSelect` lo estaba desde la fase 1). **A `Popover`** (nuevo: panel de contenido libre con el mismo marco): las fichas «de dónde sale» de `MedOrigen`, `MedOrigenCad` y `MedDerivada`. `DetailPanel` no tenía menú propio: los suyos eran estos.
- **No migrados, y por qué:** `BuscarPartidas` es un combobox (el foco se queda en el campo y la opción activa va por `aria-activedescendant`); se le ha igualado el aspecto (marco, capa, filas neutras), no el comportamiento. Los menús del visor de planos (`PlanosPanel`, `CapasCad`, `ZonasPlano`) los tenía abiertos otra sesión: quedan para cuando esa acabe, junto con sus `z-index` (4–95). Los `<select>` nativos de los anejos y de `FuentePrecio` son controles del sistema, no menús propios. `InfoTip` es un aviso al pasar el ratón, no un menú (su `z-index: 40` sigue suelto).
- **Añadido a la primitiva:** segunda línea (`detail`, y `warn` para ponerla en ámbar), marca propia (`lead`), sangría (`indent`), `title`, conmutador (`checked`, `menuitemcheckbox`), segundo nivel destructivo, pie que puede cerrar el menú, recolocación al cambiar de tamaño y capa del diálogo cuando se abre desde uno. El rol de cada fila es ya por fila (`menuitem`, `menuitemradio`, `menuitemcheckbox`), no por menú.
- **Capa:** no queda ningún desplegable a 20, 40 o 60. Un menú abierto desde un diálogo salía por debajo (400 frente a 500): ahora va en `--z-modal`, después del diálogo en el DOM. Probado con la muestra «Menú · dentro de un diálogo» de `#sandbox`; en la app, hoy, ningún diálogo lleva un menú dentro.
- **Hoja inferior:** siempre por debajo de 760 px; entre 760 y 1023 solo con dedo. El apartado 4 decía «en compacto»: una ventana de escritorio estrechada, con ratón, conserva el desplegable.
- **Cambios de uso:** en el menú de partida y en el de subcapítulo, «Mover a…» es un segundo nivel con el árbol sangrado. En el selector de obra, borrar ya no es una papelera en cada fila con «Borrar / No» dentro del menú: es «Borrar una obra…» al final, en rojo, con las obras en un segundo nivel y un diálogo de confirmación. En Referencia, quitar una base es «Quitar una referencia…», también en segundo nivel.
- **«Más» (móvil y tablet):** cuatro grupos con rótulo, «Ir a» (Ofertas, Anejos; solo móvil), «Paneles» (Referencia, Planos, con visto si están abiertos), «Obra» (Deshacer y Rehacer en móvil, como filas que no cierran el menú; Importar partidas; Descargar copia; Datos de la obra) y «Ajustes» (tema; Ayuda en móvil). `TopBar` ya no recibe botones para incrustar: las acciones de fuera llegan como entradas por `moreActions`, y `App` mantiene montado el selector de ficheros (`useImportPartidas`) y da la copia con `useCopiaAccion`.
- **Sin tocar, a propósito:** los botones de los diálogos de `ObraSwitcher` («Nueva obra») siguen con su estilo propio (fase 6), la barra superior y la inferior como tales (fase 4).
- No comprobado: dedo real y `pointer: coarse` (la hoja en tablet solo por test); las fichas «de dónde sale» y el selector de Referencia con bases cargadas, en navegador (hacen falta un plano medido y una base; cubiertos por test); una hoja abierta desde un diálogo en móvil.

### Fase 4 — Navegación y marco

- Barra superior reorganizada, con desbordamiento por medida (5.1).
- Barra inferior: Presupuesto · Certificaciones · Resumen · Más (5.2).
- «Importar» sale de las vistas de primer nivel.
- Barra lateral: pie de totales compacto, fuera del cajón móvil, oculta en vistas sin capítulos, importes sin «k» (5.3).
- Barra de estado: en redonda, sin repetir lo que ya está en la barra lateral.

Ficheros: `layout/TopBar.*`, `BottomTabBar.*`, `Sidebar.*`, `sidebar/ResumenCard.tsx`, `StatusBar.*`, `MobileSummaryBar.*`, `Drawer.*`, `App.tsx`.

Hecho cuando: ningún botón de la barra es ambiguo sin pasar el ratón; en móvil siempre hay una pestaña activa; los totales salen una vez por pantalla.

**Hecha (2026-11-30).** Capturas en `docs/auditoria-ui/fase-4/` (390, 820, 1024, 1100, 1280 y 1440, en oscuro y claro; el menú «⋯», el pie desplegado, la hoja «Más», la hoja «Totales» y el cajón). Lo que conviene saber para las fases siguientes:

- **Barra superior** (`layout/TopBar.tsx`): logo, selector de obra, cinco vistas, deshacer/rehacer, grupo de paneles con su nombre (Planos, Referencia, Asistente), «⋯» y «Exportar». En «⋯» (`layout/menuMas.ts`, el mismo constructor que el «Más» del móvil): importar partidas (solo en Presupuesto), descargar copia, datos de la obra, tema y ayuda. Los botones sueltos de solo icono de importar, copia, obra y tema han desaparecido; `CopiaRecordatorio` e `ImportPartidaButton` ya no se usan en la barra (siguen exportados y con sus pruebas: limpiarlos es de la fase 7).
- **Desbordamiento medido** (`layout/useNivelBarra.ts`): seis escalones (marca → pestañas justas → «Exportar» en icono → Planos y Referencia al menú → deshacer/rehacer al menú → pestañas abreviadas), elegidos tras cada pintado mientras el nombre de la obra se corte por debajo de 190 px o algo desborde. Se reinicia al cambiar el ancho, la vista, la obra, la presencia del ☰ y **al cargar la letra** (la primera medida se hacía con la de reserva y dejaba la obra cortada a 1280). Fuera los umbrales `SNUG_W`, `TIGHT_W`, `WORDMARK_W`, `ROOMY_W` y `KICKER_W`, y el rótulo «Mediciones». Medido con la obra de ejemplo: 1440 todo; 1280 sin «Concreta»; 1024–1100 Planos y Referencia en el menú; 900 además deshacer/rehacer; 760–820 pestañas abreviadas («Presup.», «Certif.»). El nombre de la obra se ve entero (177 px) en todos.
- **Móvil:** barra inferior Presupuesto · Certificaciones · Resumen · Más, con los nombres enteros. «Más» es la hoja con el resto (y lleva el punto de la copia) y es la pestaña activa en Ofertas y Anejos; en Importar obra se marca Presupuesto. Arriba ya no hay «⋯» ni el nombre «Concreta»: la obra se lee entera a 390.
- **Importar** sale de las pestañas: «Importar obra (.bc3)…» en el selector de obra (con «Sustituye la obra abierta») y el botón del presupuesto vacío. La vista sigue existiendo (`view === 'import'`).
- **Barra lateral:** oculta en Ofertas, Anejos e Importar (también el ☰; `--sidebar-w` pasa a 0 para que el panel en superposición y los avisos no le dejen hueco). Importes enteros («26.292», `importeCorto` en `sidebar/shared.ts`). El pie de totales son dos líneas, PEM y Total, que se despliegan con el K y «Ajusta», costes directos e indirectos (si hay), GG + BI, PEC e IVA; plegado, un K distinto de 1 se ve junto al PEM. Sin barra de composición ni cuadraditos de color. No va en el cajón del móvil (la franja PEM/Total abre ahora la hoja «Totales», con el mismo pie desplegado) ni en la vista Resumen.
- **Barra de estado:** en redonda, cifras con `tabular-nums`. PEM y PEC solo cuando no están a la vista: en escritorio, en Ofertas y Anejos; en tablet, siempre (su barra lateral es un cajón). En Resumen, nunca.
- **Sin tocar, a propósito:** las mayúsculas y la monoespaciada de la franja PEM/Total del móvil (fase 5), los estados vacíos (fase 6) y el estilo propio de `.icon-btn` en `tokens.css` (fase 7).
- No comprobado: dedo real y `pointer: coarse` en tablet (los botones de 44 px los absorbe la medida, pero no se ha visto); el panel en superposición en Ofertas con la barra lateral oculta, solo por CSS; tablet con el cajón abierto enseña los totales dos veces (pie del cajón y barra de estado).

### Fase 5 — Tipografía y textos

Barrido por las 55 hojas.

- Purga de mayúsculas espaciadas (6.2); etiquetas de campo en minúscula.
- Monoespaciada solo en cifras y códigos (6.1).
- Suelo de 11 px y fin de los medios píxeles (6.3).
- Formato único de importes, «€» y porcentajes en `format.ts` (6.4).
- Correcciones de texto (6.5).

Hecho cuando: `grep` de `uppercase` solo da las cabeceras de tabla y el rótulo de sección; ningún `font-size` por debajo de 10 px; ningún texto del usuario forzado a mayúsculas.

**Hecha (2026-11-30).** Capturas en `docs/auditoria-ui/fase-5/` (Presupuesto, Certificaciones y Resumen a 1440 en oscuro; Presupuesto y Certificaciones a 390 en claro). Lo que conviene saber para las fases siguientes:

- **Mayúsculas:** `grep uppercase` en la interfaz da solo `.sec-head`, `.ctable th`, `.medTh` y `.jTh` (cabeceras de las tablas de medición y de precio descompuesto), más `.caps`, que solo usan los impresos (`features/print`, sin tocar: es otro mundo tipográfico). Todos con `--caps-tracking` (0,06 em) y a 11 px. Fuera `caps` de 22 componentes: etiquetas de campo de `ObraModal`, `DireccionFacultativaEditor`, el nombre de obra nueva, «PEM objetivo», «Líquido a abonar», «Importe», los antetítulos de las vistas (que la fase 6 quita), los rótulos de las estadísticas de importación, la franja PEM/Total del móvil, y los distintivos del asistente («solo lectura», «Tú», «Asistente», «Firmada»). Las etiquetas de campo van a 12 px, 500 y en secundario (antes 9–10 px en gris apagado).
- **Texto del usuario:** los títulos de subcapítulo de Presupuesto, Certificaciones y Referencia, las filas de subcapítulo de Ofertas y los capítulos del estudio de residuos salen como se escribieron. Los de las tablas suben a 13 px.
- **Tamaños:** sin `--fs-micro` (9 px): sus cuatro usos pasan a 11 px (`.fuente` de calidad, `.fichero` de ofertas) o a 10 px los distintivos (contador de pestaña y chip de residuos). Sin medios píxeles (quedaban 12,5 y 11,5 en línea, en `FuentePrecio`, `PriceJustif`, `CertSummary` y el Sandbox).
- **Monoespaciada:** las palabras salen de la mono en «25,2 % del PEM», «59,6 % ejecutado», «Obra completa», «% del PEM» de la banda de capítulo y la franja PEM/Total del móvil. No se han revisado uno a uno los 311 `mono` de la interfaz: solo los que daba la auditoría y los que mezclan cifra y palabra en una línea.
- **Pesos:** importes de fila a 500 (tabla de presupuesto, abono de certificación, filas del precio descompuesto y ajustes); subtotales y totales siguen a 600.
- **Porcentajes:** `fmtPct(n, dec = 1)` en `core/money.ts` («48,0 %», con espacio fino irrompible U+202F). 30 sitios pasados a él, incluido el selector de IVA («IVA 10 %»). Fuera «ejec.», «% PEM», «s/ IVA», «c/ IVA», «Costes indir.».
- **«€»:** fuera de las bandas de capítulo de «Toda la obra» (eran filas); se queda en totales.
- **Punto medio:** fuera como título o unión de instrucciones: «Adjunta el plano, calíbralo con una cota y mide» (visor de planos), «Referencia» (antes «Referencia · copiar partidas»), «Nº / código» en las cabeceras, «Mediciones: marca las líneas ejecutadas», el título de `ContraChip`. Siguen los «·» entre datos de una misma línea y en las pistas de teclado del visor.
- **Textos (6.5):** fuera «rebaja o alza de adjudicación» de la ayuda y «baja de adjudicación» del prompt del asistente. «Emitir» y «Reabrir» son la primitiva `Button` (secundario y de texto, pequeños): antes «Emitir» parecía una píldora desactivada.
- **Sin tocar, a propósito:** los impresos y las exportaciones (`features/print`, `features/exportar`: siguen con «Nº · Código» y sus mayúsculas), los «·» de las pistas del visor y las etiquetas abreviadas de las pestañas (último escalón de la barra).
- No comprobado en navegador: las pantallas de la fase 6 (anejos con su estudio empezado, Ofertas con ofertas, Referencia con base, el visor con un plano). Los cambios de texto de esas pantallas están cubiertos solo por las pruebas.

### Fase 6 — Estados vacíos, modales y pantallas sin revisar

- `EmptyState` con dos variantes y sustitución en las seis pantallas (apartado 8.1).
- Fuera los iconos en cuadro y los antetítulos (8.2, 8.3).
- Modales: `ObraModal` (formulario), `ExportModal` (matriz listado × formato en vez de 30 botones), `AyudaCenter`.
- Hoja del Resumen: un solo nivel de caja, sin cuadraditos ni línea de puntos (8.4, 8.7, 8.8).
- **Repetir esta auditoría con datos** en lo que no se ha visto: visor de planos con plano, Ofertas con ofertas, Referencia con base, y los tres anejos. Añadir los hallazgos a este documento y corregir lo que encaje con las primitivas.

Hecho cuando: no quedan dos estados vacíos iguales por plantilla y las cuatro pantallas pendientes están revisadas.

**Hecha (2026-11-30).** Capturas de antes y después en `docs/auditoria-ui/fase-6/` (sin datos de cliente: la obra de ejemplo, el plano sintético del sandbox, ofertas inventadas y la base pública BCCA 2023 de `docs/spike/samples`). Lo que conviene saber para la fase 7:

- **`EmptyState`** (`components/EmptyState.tsx`) tiene dos variantes y ninguna lleva icono ni caja. `first` («primera vez») solo la usa la obra vacía de Presupuesto: título grande, las maneras de empezar («Importar un .bc3», «Empezar en blanco», «Cómo funciona») y la rejilla de puntos, que ya no sale en ningún otro vacío. `inline` («en línea») es una frase y su acción, alineadas a la izquierda donde irá el contenido: capítulo sin partidas, Certificaciones y Resumen sin capítulos, Ofertas (sin presupuesto y sin ofertas), los tres anejos sin empezar, Referencia sin fuentes y la lista de planos vacía. `EmptyAction` ha desaparecido: las acciones son `Button`. Cada pantalla dice lo suyo; Ofertas sin ofertas ofrece además «Exportar mediciones sin precios», que abre Exportar con ese listado elegido (`ExportModal` acepta `inicial`).
- **Fuera los iconos en cuadro (8.2):** la cabecera de `Modal` ya no tiene icono (la prop `icon` no existe; se quitó de 25 diálogos), ni las filas de Exportar, ni las funcionalidades de la Ayuda, ni la vista Importar, ni el selector de fuente de Referencia.
- **Fuera los antetítulos (8.3):** Resumen lleva solo el nombre de la obra (es la hoja de esa obra, como el impreso). Ofertas y los tres anejos llevan el nombre de la pantalla («Comparativo de ofertas», «Estudio de gestión de residuos»…) en vez del de la obra, que ya está en la barra superior; su estado vacío pone ese mismo título en el mismo sitio.
- **Exportar** es una matriz listado × formato que se recorre con dos elecciones: el listado en una lista de radios agrupada (obra, certificaciones), con los formatos que admite cada uno a la derecha, y el formato en un `Segmented` en el pie junto a una sola acción, «Exportar a PDF/Word/Excel/BC3», con lo que hace ese formato al lado. Un formato que el listado no admite se desactiva (la obra completa solo va en .bc3; el .bc3 solo lleva la obra o las mediciones sin precios). El formato se recuerda al cambiar de listado. Antes eran 30 botones.
- **Datos de la obra** es un `<form>`: un `fieldset` con `legend` por bloque, rejilla de seis columnas para que NIF, teléfono o email no ocupen media fila, `type`, `autocomplete` e `inputmode` en cada campo (teléfono, email, nombre, organización, dirección, localidad, provincia; los códigos sin corrector), campos de 32 px (44 con dedo), Intro cierra como «Hecho» (botón de envío del formulario), y «Añadir agente» y la papelera de la dirección facultativa son `Button` (sin borde discontinuo). En móvil cada agente se separa con un filete, no con una tarjeta. La copia de seguridad va al final tras un filete, sin caja.
- **Ayuda:** pestañas `Tabs` (antes, un segmentado con relleno); funcionalidades como lista de definiciones con filetes, sin tarjetas ni iconos; «Medir sobre planos» en secciones con filete; los botones de los pasos son `Button`. Los círculos numerados de los pasos se quedan (8.10).
- **Resumen:** la hoja es el único nivel de caja; fuentes de precios y observaciones van sobre el fondo, con su rótulo de sección. Sin cuadraditos de color ni línea de puntos (el título del capítulo ocupa el hueco). Las siete «?» son una sola, «Qué es cada concepto», en el rótulo «De los costes directos al total»: un `Popover` con el glosario de la cadena en el orden de la hoja. La propuesta de costes indirectos ya no es una caja azul dentro de la hoja. Sin rejilla de puntos de fondo.
- **Menús del visor de planos:** el de plano, el de página y el «⋯» de la cabecera son `Menu` (el de página, `listbox` con la elegida marcada; «Quitar plano» en rojo tras un separador); capas, zonas y «Midiendo en ▾» son `Popover`. Desaparecen sus `z-index` sueltos (40 y 60) y los cierres a mano. Para ello `Menu`/`Popover` admiten ahora `open` (abrir desde fuera: las zonas se abren solas al acabar de pinchar una y «Midiendo en» al intentar medir sin partida), `cerrarFuera={false}` (mientras se nombra una zona, un clic en el plano no la tira), el motivo del cierre en `onOpenChange(open, motivo)` (Escape cancela la zona; un clic fuera no) y `data-autofocus` para que un buscador reciba el foco al abrir. La lista de planos ya no tiene bloque de borde discontinuo: toda la lista acepta el fichero soltado y se marca al pasar uno por encima; sin planos, el estado vacío; con planos, «Adjuntar otro plano».
- **Correcciones salidas de la revisión con datos** (apartado 10): pestañas de los anejos a `Tabs` (sin icono en móvil, para que quepan los tres), filtro de «Qué medir» a `Segmented`, botones de copiar y códigos de Referencia sin azul, tarjetas de bases oficiales a lista, resplandor de «la más baja» en Ofertas, y un fallo de Referencia (R9): con una fuente guardada que ya no existe, el selector y el árbol no decían lo mismo.
- **Sin tocar, a propósito:** los botones propios de `ProjectBackup`, de los anejos (`btn`, `btnPrimary`) y de `ReferenciaImportModal` (fase 7 o propia); la rejilla de resumen del .bc3 leído; el `z-index` de los paneles a pantalla completa y del lienzo de planos (80–95 y 4–7).
- No comprobado: con dedo real y `pointer: coarse`; nombrar una zona pinchando en el lienzo con el navegador sin interfaz (los clics sintéticos no llegan a la herramienta; el flujo de dos clics y nombre lo cubre `ZonasVisor.test.tsx`); «Midiendo en» abierto solo por el visor (cubierto por test); los menús del visor en móvil como hoja (el visor en móvil es solo ver y no tiene capas ni zonas).

### Fase 7 — Limpieza

- Estilos en línea: de 187 a solo los calculados.
- `!important` y clases globales de hover de `tokens.css` a sus módulos.
- Colores sueltos a tokens.
- Guardar el juego de capturas final como referencia para regresiones.

**Hecha (2026-11-30).** Juego de capturas de referencia en `docs/auditoria-ui/final/` (cómo se regeneran, abajo); cifras de antes y después y lo que queda, en el apartado 11. Lo que conviene saber:

- **Estilos en línea:** de 160 `style={{…}}` al empezar la fase (187 en la auditoría) a 34, más 9 `style={…}` con objeto o condición (eran 12). Todos los que quedan dependen de un valor calculado (ancho o porcentaje de una barra, sangría por profundidad, posición del desplegable o del plano, alto por prop, el color de la fuente de un precio), salvo los 8 de `AppErrorBoundary`, que va en línea a propósito (su pantalla no debe depender de nada más de la app) y los dos pases de `style` de `EditableText` e `Icon`. Lo fijo, y lo que solo alterna entre dos valores, son clases de su módulo.
- **`EditableText`** acepta `textClassName`: una clase que llevan a la vez el texto y su editor. Hacía falta para sacar de línea la tipografía de los títulos y descripciones editables (el título de capítulo a 23 px), porque `className` va solo al texto y el editor volvía a 13 px. En su módulo, lo que puede cambiar esa clase va en `:where(.input)`, sin especificidad.
- **`tokens.css`** queda con tokens, base y utilidades compartidas, sin ningún `!important` (había 22) ni regla de un componente. Las clases globales de hover que se usaban (`.add-partida`, `.med-row`, `.med-del`) son clases de `Presupuesto.module.css`; las que no usaba nadie (`.descomp-row`, `.export-item`, `.split-divider`, `.ref-row`, `.ref-chap`, `.ref-copy`, `.sb-del`, `.part-menu-btn`, `.fmt-chip`, `.listado-card`, `.lc-ic`, `.hide-lg/md/sm/xs`, `.twk-panel`) han desaparecido. `.no-print` pasa a `base.css`, con las demás reglas de impresión.
- **`!important` en el resto:** fuera los de Ofertas (4: `:where(thead th)` baja la cabecera a la especificidad de una clase), Planos (2: no hacían falta), `.medOrigenTd` y `.more` de la revisión del pegado. Quedan 9, todos en impresión (`print.css`, `base.css`) y en `prefers-reduced-motion`, donde tienen que ganar a cualquier módulo.
- **Colores:** ningún color de interfaz escrito a mano. Fuera los `var(--state-ok, #30a46c)` de Importar y del aviso de guardado, la sombra `var(--shadow-1, …)` (un token que no existe) de la tarjeta de propuesta del asistente, el `#fff` de la casilla de completar de certificaciones y el `#2c3d63` de la barra de desplazamiento, que en claro salía casi negro. Los 18 colores sueltos del visor de planos son tinta y papel sobre la hoja, que es blanca en los dos temas: ahora son seis variables con nombre en `.panel` (`--papel`, `--tinta-zona`, `--tinta-iman` y las `--capa-*` que ya había). Qué colores se quedan y por qué, en el apartado 11.
- **Botones:** A6 y R7 hechos, y todos los demás botones con texto que pintaba cada hoja: 35 en los anejos (`btn`/`btnPrimary` de `Residuos.module.css`), 54 en el visor de planos (`btn`, `btnPrimario`, `btnPeligro`), los diálogos de Importar, Añadir base de referencia, Conflicto de recursos, Revisión del pegado y Copiar o editar en todas, la copia de seguridad de Datos de la obra, los avisos de `PersistUI` y los del Sandbox. Sus reglas, borradas. `GhostBtn` (solo lo usaba el Sandbox), `ImportPartidaButton` y `CopiaRecordatorio` (sin uso desde la fase 4) se han borrado; las pruebas del recordatorio de copia van ahora contra `useCopiaAccion`.
- **Diferencias visibles, todas intencionadas:**
  - Los botones migrados toman las medidas de `Button`: los de 30 px de los anejos pasan a 28 (`sm`); los de diálogo de 34–38 px y radio 10 de Importar, Referencia y la revisión del pegado pasan a 32 con radio 6; peso 500 en vez de 600; el secundario va sin fondo (antes `--bg-surface` en planos, anejos y avisos). La copia completa (.zip) de Datos de la obra deja el borde azul: en ese diálogo la acción principal es «Hecho».
  - Los distintivos que iban a 9 y 9,5 px en línea (CI, P.C., fuente del precio, RCD, PCC) pasan a 10 px (`--fs-badge`), como dice `DESIGN.md`; la fase 5 no los vio porque estaban en línea.
  - El «Completo» de Seguridad y salud usaba `var(--state-fail)`, que no existe, y salía en el color heredado: ahora es rojo (`--state-danger`), como se quería.
  - «Línea de otra partida» (medición derivada) se aclara al pasar el ratón, como sus vecinos «Añadir línea» y «Pegar».
  - La barra de desplazamiento al pasar el ratón, en claro, es gris y no azul casi negro.
- **Cómo se ha comprobado que la app se ve igual:** las 96 capturas del juego final se sacaron también antes de empezar, con el mismo script, y se compararon píxel a píxel (apartado 11).

#### Cómo se regeneran las capturas

`scripts/capturas-ui.mjs` las saca todas con el navegador sin interfaz de gstack (`browse`), sobre el servidor de desarrollo:

```
npx vite --port 5197 --strictPort
node scripts/capturas-ui.mjs docs/auditoria-ui/final
```

- Opciones: `--solo presupuesto,menu-obra` (escenas), `--anchos 390,1440`, `--temas dark`, `--url http://localhost:5197`.
- Toma `browse` de `$B` o de `~/.claude/skills/gstack/browse/dist/browse`, con su propio `BROWSE_STATE_FILE` (no pisa el navegador de otra sesión), y lo para al acabar.
- Cada escena recarga la página y la obra de ejemplo (`reset()`), así que no depende de lo que haya guardado en el navegador. «Planos» abre el plano sintético del sandbox (`abrirEjemploPlanos`). Sin datos de cliente.
- Nombres: `<escena>-<ancho>-<tema>.png`. Escenas: `presupuesto`, `presupuesto-partida` (la 1.1.1 desplegada), `resumen`, `certificaciones`, `ofertas`, `anejos`, `importar`, `referencia`, `asistente`, `planos`, `menu-obra`, `menu-mas` (el «⋯»; en móvil, la hoja «Más»), `menu-partida`, `modal-exportar`, `modal-obra` y `modal-ayuda`. A 390, 820 y 1440 px de ancho (844, 1180 y 900 de alto), en oscuro y claro: 96 capturas, unos 10 minutos.
- Lo único que cambia entre dos pasadas sin cambios de código es el aviso «Guardado» y el punto de «copia pendiente», según la hora y el momento en que caiga la captura.
- Para comparar, sacar la pasada nueva a otra carpeta y compararla píxel a píxel con esta.

---

## 10. Pantallas revisadas con datos (fase 6)

Fecha: 2026-11-30. A 1440, 1000 y 390 px, en oscuro y claro. Datos de prueba creados en el navegador, sin datos de cliente: el plano A3 a 1:50 del sandbox («Planos (ejemplo)»), tres ofertas inventadas sobre las partidas de la obra de ejemplo (una con una cantidad distinta, otra con dos partidas que no son del presupuesto, otra con partidas sin precio), la base pública BCCA 2023 (`docs/spike/samples/BCCA2023_V02.bc3`) como referencia, y los tres estudios empezados sobre la obra de ejemplo. «Corregido» quiere decir que se arregló en esta fase; «Anotado», que queda para otra. «Hecho (pendientes)»: resuelto el 2026-12-01, al cerrar lo anotado (apartado 11).

### 10.1 Visor de planos con un plano

| # | Qué pasa | Estado |
|---|---|---|
| P1 | Los menús de la cabecera (plano, página, ⋯) y los paneles de capas, zonas y «Midiendo en» eran paneles propios, con sus `z-index` (40 y 60) y su cierre a mano | Corregido: `Menu` y `Popover` |
| P2 | El filtro de «Qué medir» (Todas / Pendientes / Por revisar) eran píldoras con relleno azul | Corregido: `Segmented` |
| P3 | La lista de planos tenía un bloque de borde discontinuo para soltar el fichero, también con planos ya adjuntos | Corregido: la lista entera recibe el fichero; sin planos, estado vacío en línea; con planos, «Adjuntar otro plano» |
| P4 | Con «Qué medir» abierto y la barra lateral fija, a 1440 la barra de herramientas del visor parte en dos líneas (zoom y pantalla completa caen abajo) | Hecho (pendientes): la barra mide su ancho (`useNivelToolbar.ts`) y lleva a un «⋯» («Más herramientas»), por este orden, exportar, el zoom, restar e imán, calibrar y las herramientas de medir. Mano, capas y zonas no se van. Nunca parte en dos líneas |
| P5 | En estrecho (< 1024, solo ver) y en móvil se siguen viendo las herramientas de medir, desactivadas: una fila de iconos que no hacen nada (dos filas en móvil) | Hecho (pendientes): en solo ver (estrecho o solo lectura) no se pintan las herramientas de medir ni Mano; quedan capas, zonas, exportar y el zoom. Los atajos siguen dando el aviso |
| P6 | En móvil el nombre del plano se corta («Planta baja (ejemp…») porque comparte cabecera con página, escala, pantalla completa, ⋯ y ✕ | Hecho (pendientes): en móvil, página, escala y «por revisar» pasan al principio de la barra del visor; la cabecera se queda con el nombre, ⋯ y ✕. Sin «pantalla completa» por debajo de 1024 (no cambiaba nada) |
| P7 | El chip de escala calibrada («1:50») va en azul de acento con fondo: el azul hace de estado («calibrado»), que según `DESIGN.md` no le toca | Hecho (pendientes): neutro (texto secundario y borde). «No cuadra» sigue en ámbar |

### 10.2 Ofertas con ofertas

| # | Qué pasa | Estado |
|---|---|---|
| O1 | Antetítulo «Comparativo de ofertas» sobre el nombre de la obra; botones propios | Corregido: el título es «Comparativo de ofertas»; botones `Button` |
| O2 | La oferta más baja lleva borde verde y resplandor (8.9) | Corregido: borde tenue; lo dice el rótulo «La más baja» |
| O3 | El subcapítulo de la tabla sale como «1.1 · Excavaciones» (punto medio entre código y título) | Corregido: código en monoespaciada y título |
| O4 | Cuando una oferta trae otra cantidad, la celda de importe junta importe, ⚠ y cantidad («894,38 ⚠ 40,00») sin separación | Hecho (pendientes): segunda línea de la celda, pequeña y en gris, con la unidad; solo el ⚠ en ámbar y un texto para lectores de pantalla |
| O5 | Precio e importe de cada oferta van en verde o rojo además de la desviación: el color dice lo mismo tres veces por fila y la columna de la más baja sale entera en verde | Hecho (pendientes): color solo en «Desv.» |
| O6 | En móvil la tabla se desplaza en horizontal y la columna «Partida» no se queda fija: en la tercera oferta ya no se sabe qué partida es | Hecho (pendientes): columna «Partida» pegada a la izquierda (fondo opaco y filete), 150 px en estrecho |
| O7 | En móvil las tarjetas de resumen se apilan a ~150 px cada una antes de la tabla | Hecho (pendientes): por debajo de 760 px útiles, una línea por oferta (empresa, total, desviación) con filetes; los avisos, en una segunda línea pequeña |

### 10.3 Referencia con una base

| # | Qué pasa | Estado |
|---|---|---|
| R1 | Cada fila del árbol (capítulos y partidas) lleva un cuadrado azul con una flecha para copiar: decenas de azules en pantalla | Corregido: botón neutro (gris, se aclara al pasar) |
| R2 | Los códigos de capítulo van en azul | Corregido: color secundario |
| R3 | El selector de fuente lleva su icono en un cuadro azul (8.2) | Corregido: solo el icono |
| R4 | En «Añadir base de referencia» cada base oficial es una tarjeta dentro del diálogo | Corregido: lista con filetes |
| R5 | El resumen del .bc3 leído (capítulos, partidas, recursos, costes indirectos, PEM) es una rejilla de cajas dentro del diálogo | Hecho (pendientes): los datos en columnas, rótulo encima y cifra debajo, sin rejilla de cajas; en el diálogo, sin caja propia. El PEM ya no va en azul |
| R6 | Ese resumen enseña el programa que generó el fichero tal como viene en su cabecera, que puede ser un nombre comercial. Es dato del fichero, no texto de la app, pero choca con la regla de no nombrar programas ajenos | Decidido (usuario): se sigue mostrando tal cual. Es dato del fichero, no texto de la app |
| R7 | Los botones del diálogo («Descargar y añadir», «Cancelar», «Añadir como referencia») siguen con estilo propio | Hecho en la fase 7: `Button` |
| R8 | Los nombres de capítulo de la base salen en mayúsculas | Correcto: vienen así del fichero; la app no los fuerza |
| R9 | Si la fuente guardada en la sesión ya no está en la lista (al cambiar de obra, o tras quitar una base), el selector enseña la primera fuente pero el árbol se queda en «no hay fuentes» | Corregido (fallo, no de estilo): el panel usa la misma fuente que enseña el selector; con su prueba |

### 10.4 Anejos con el estudio empezado

| # | Qué pasa | Estado |
|---|---|---|
| A1 | Antetítulo con el nombre del estudio sobre el nombre de la obra | Corregido: el título es el del estudio |
| A2 | Tres filas de píldoras apiladas: el anejo (con icono), las partes del estudio y los filtros de la lista | Corregido: anejo y partes son `Tabs` (subrayado); los filtros siguen como píldora, que es lo suyo |
| A3 | Con `Tabs`, el contador de «Antes de entregar» pierde el ámbar que tenía | Hecho (pendientes): `Tabs` admite `countTone="warn"`; el contador de «Antes de entregar» de los tres anejos vuelve al ámbar |
| A4 | En residuos y calidad hay dos azules a la vez: «Exportar Word» (cabecera) y «Confirmar las N propuestas» (bloque de partidas) | Hecho (pendientes): «Exportar Word» es secundario mientras queden propuestas por revisar |
| A5 | En «Datos» de seguridad y salud las etiquetas de campo van a 11 px (la regla dice 12) y «falta» sale en ámbar dentro del campo vacío | Hecho (pendientes): etiquetas de campo de los tres anejos a 12 px; «falta» en gris dentro del campo (el aviso ya está en «Antes de entregar») |
| A6 | Los tres anejos usan los botones propios de `Residuos.module.css` (`btn`, `btnPrimary`) | Hecho en la fase 7: `Button` |

---

## 11. Cifras antes y después, y lo que queda

Medido sobre `src/` (las hojas CSS y los TSX sin pruebas) con el mismo script en cuatro momentos: la auditoría (2026-11-29), el comienzo de la fase 7 (con las fases 0–6 hechas), el final de la fase 7 y el cierre de lo anotado (2026-12-01, «Pendientes»). «Suelto» quiere decir un valor escrito a mano donde hay token.

| Qué | Auditoría | Inicio de la fase 7 | Final de la fase 7 | Pendientes |
|---|---|---|---|---|
| Radios | 9 valores entre 4 y 12 px | 4 tokens; sueltos: 8 px ×28, 12 ×9, 14 ×2, 5 ×1, 2–3 px ×5, 3 de una esquina; 8 `borderRadius` en línea | Igual en las hojas; 1 `borderRadius` en línea (`AppErrorBoundary`) | 5 tokens (nuevo `--radius-dialog`, 14 px); ninguno suelto en caja ni control. Quedan 7 formas de marca: subrayado de pestaña ×2, barrita de la fila activa, cuadradito de color, pulgar de la barra de desplazamiento y distintivos del impreso ×2 |
| Alturas de control | 9 valores (22–40) | 3 tokens; sueltas: 30 px ×16, 34 ×13, 22 ×10, 24 ×6, 26 ×6, 36 ×7, 38 ×2, 40 ×3 | 30 ×12, 34 ×13, 22 ×10, 24 ×6, 26 ×6, 36 ×5, 38 ×1, 40 ×3 | 4 tokens (nuevo `--control-xs`, 24 px); ninguna de control suelta. Quedan 17 que no son de un control: barras del marco (40, 30, 24), filas (36 ×3, 24), círculos y tecla (22 ×3), chip (22 ×2), muestras y cuadro de icono (26 ×2) y el selector de fuente de Referencia (38, dos líneas) |
| `z-index` | 21 valores, del 1 al 600 | 7 tokens; 14 valores sueltos en 20 reglas | Igual | 8 tokens (nuevo `--z-panel`, 80); sueltas solo las 6 capas internas del lienzo de planos (4–7), aisladas con `isolation: isolate` |
| Pesos de letra | 600 en 214 reglas, 700 en 10 (sin fichero de 600 en la mono) | 400 ×13, 500 ×101, 600 ×177; ningún 700; 10 pesos en línea | 400 ×14, 500 ×97, 600 ×175; ningún 700; 1 en línea (`AppErrorBoundary`) | 400 ×14, 500 ×89, 600 ×168; ningún 700 |
| Estilos en línea | 187 `style={{…}}` | 160 `style={{…}}` y 12 `style={…}` | 34 y 9, todos calculados salvo `AppErrorBoundary` (8) | 34 y 9 (igual) |
| `!important` | 15 en `tokens.css` | 22 en `tokens.css`, 38 en total | 0 en `tokens.css`, 9 en total (impresión y menos movimiento) | Igual |
| Colores sueltos de interfaz | `#fff` ×13, `#f59e0b` ×4, `#30a46c` ×3, `#2563eb` ×2, `#0284c7`, `#2c3d63` | 6 (`#30a46c` ×3, `#fff`, `#2c3d63`, la sombra de un token inexistente) y 18 literales sin nombre en el lienzo de planos | 0; el lienzo de planos, 6 variables con nombre | 0 (igual) |
| Menús y paneles flotantes propios | 15 menús, 19 hojas con panel propio | 1 (`BuscarPartidas`, combobox con el marco de `Menu`) | 1 | 1 (igual) |
| Botones propios con texto | Solo existía `GhostBtn` | ~120 (anejos 35, planos 57, diálogos, copia de seguridad, avisos y Sandbox ~30) | 3 (los controles de 44 px de la barra de dibujo del visor) | Los 3 de la barra de dibujo (por diseño). Pasan a `Button` los que quedaban: «Copiar a…» de Referencia, Exportar y los paneles de la barra superior, «Ajusta» del K, «Completar {alcance}» y su diálogo, «Cerrar con lo ejecutado», los `linkBtn` del asistente y de «Añadir base de referencia», y otros 10 que la fase 7 no vio (pies de «Nueva obra», «Línea de otra partida», «Ajustar a un PEM objetivo» y del conflicto de carpeta; la propuesta del asistente; «Copiar a mi presupuesto»; «Pasar a una carpeta…»; «Volver a la app» del Sandbox) |

**Colores que se quedan escritos a mano, y por qué** (todos son datos, no interfaz):

- Tinta y papel del visor de planos (`Planos.module.css`, en `.panel`): `--papel`, `--tinta-zona`, `--tinta-iman`, `--capa-accent`, `--capa-warn`, `--capa-peligro`. El plano es una hoja blanca en los dos temas; la tinta tiene que leerse sobre ella, no sobre el fondo de la app.
- Los `canvas` del visor (`PlanoLienzo.tsx`, la lupa: papel y retícula) y del CAD rasterizado (`cadDoc.ts`): un `canvas` no lee variables CSS. El fondo con que pdf.js pinta la página (`pdfAdapter.ts`).
- La exportación del plano a imagen (`exportarPlano.ts`): la paleta de diez colores por partida, el papel y la leyenda. La imagen sale siempre en claro.
- El Excel exportado (`xlsxBuilders.ts`): gris, banda, celda por rellenar, «P.C.» y la oferta mínima. Y los `'bold'` de las celdas del Excel y del Word, que son su formato.
- El papel de los impresos: `#fff` y `#000` de `print.css` y `base.css` en `@media print`.
- Las cinco muestras de acento del Sandbox (son las opciones que se pueden elegir).
- `AppErrorBoundary`: el borde de sus botones (`#8886`), con el resto de su estilo en línea a propósito.

**Comparación de capturas.** Las 96 capturas de `docs/auditoria-ui/final/` se sacaron también antes de empezar la fase, con el mismo script, y se compararon píxel a píxel: 83 son idénticas y las otras 13 solo cambian en el punto ámbar de «copia pendiente» del «⋯» o de «Más» (8 × 8 px, depende de la hora) o en el aviso «Guardado». La comparación sacó un fallo, ya corregido: una clase nueva repetía el nombre de otra del mismo módulo (`.globalPct`) y la cifra de «Ejecución global» de la cabecera de certificaciones salía en azul y negrita. Los botones migrados de los anejos, del visor y de los diálogos no salen en esas escenas: el estudio de residuos empezado se revisó aparte en navegador, y el resto lo cubren sus pruebas.

**Comparación de capturas tras cerrar lo anotado (2026-12-01).** Las 96 escenas se sacaron otra vez con `scripts/capturas-ui.mjs` y se compararon píxel a píxel con las de `docs/auditoria-ui/final/`, que no se han tocado (siguen siendo las de la fase 7). Cambian las 96, y todas por lo que se quería:

- **En todas, la barra superior:** los botones de panel (Planos, Referencia, Asistente) son `Button` `text` a 13 px (eran de 12) y «Exportar» es `Button` `primary` (peso 500); las pestañas del centro se corren unos píxeles. Deshacer, rehacer y «⋯» miden 32 en vez de 30. Es la única diferencia en Ofertas sin ofertas, en los anejos sin empezar y, en móvil, en Resumen y Presupuesto.
- **Presupuesto:** el título del capítulo pasa de 23 a 24 px; la columna del «⋮» y las asas, a 24 px (2 px menos y más, respectivamente); en la barra lateral, el «+» de capítulos a 24. En la partida desplegada, «Añadir línea de medición» y «Línea de otra partida» miden 28 en vez de 30; las líneas de medición miden lo mismo (el asa y la papelera pasan a 24 px, con 1 px menos de relleno).
- **Certificaciones:** el selector de certificación pasa de 34 a 32 px (lo de debajo sube 2 px) y «Completar obra» es `Button` (texto en color principal, sin el borde verde al pasar).
- **Referencia:** la cabecera del panel sube 6 px porque sus dos botones de icono pasan de 26 a 32; el buscador, de 34 a 32.
- **Asistente:** los botones de adjuntar, dictar y enviar y el campo de escribir, de 34 a 32 px; la ✕ y los ajustes de la cabecera, de 30 a 32.
- **Planos:** el chip de escala «1:50» va en neutro (era azul) y los botones de icono de la cabecera miden 32; en móvil, página y escala bajan a la barra del visor y desaparecen las herramientas de medir y «pantalla completa».
- **Importar:** la zona de soltar tiene radio 10 (era 14).
- **Diálogos y menús** (Exportar, Datos de la obra, Ayuda, los tres menús): la ✕ mide 32; en móvil, las esquinas de arriba de la hoja son de 14 px (eran 16 en los diálogos y 10 en los menús). En escritorio, el resto de la diferencia es lo de Presupuesto que se ve detrás del velo.
- Fuera de eso, solo el punto ámbar de «copia pendiente» y el aviso «Guardado», que dependen de la hora.

La comparación sacó dos cosas, ya corregidas: las líneas de medición crecían 2 px con las herramientas de 24 (ver arriba), y una primera pasada enseñó Certificaciones rota («Button is not defined»), pero no era el código: el servidor de desarrollo había perdido un cambio de fichero y servía una versión a medias; reiniciado, la pasada buena es la descrita.

**Lo anotado, cerrado (2026-12-01)**

Todo lo que esta lista dejaba anotado está hecho o decidido; lo que se queda tiene su motivo al lado. Los hallazgos de diseño del apartado 10 están en su tabla («Hecho (pendientes)»).

- **Fallos:**
  - El punto de «P.C.» de certificaciones (`.pcDot`) tiene su tamaño (5 px, como `.badge .dot`): ya se ve.
  - Las cabeceras numéricas de los impresos (`th.pd-num`) salen a la derecha: la regla es `.pd-table .pd-num`, que gana a `.pd-table th`.
  - `FEATURES[].icon` y el tipo `IconName` de `layout/ayudaContent.ts`, fuera.
- **Botones:**
  - `.icon-btn` ya no existe. Sus 26 usos son `Button` `text` de solo icono a 32 px (decisión del usuario), con `iconSize` donde el icono no es el de 15 px (la ✕ de los diálogos y el «⋯» a 17). En el visor de planos, los de la cabecera y las bandas (40 px de alto) no crecen a 44 con dedo: amplían solo su área táctil. Los dos «quitar» de fila del visor (Qué medir, Añadir también) y el de un ratio de residuos son herramientas de fila (24 px o `Button` `sm`).
  - Controles propios revisados uno a uno: pasan a `Button` «Copiar a…» de Referencia (`primary` a todo el ancho, 32 px en vez de 36), «Exportar» (`primary`; en icono, 32 en vez de 36) y los botones de panel de la barra superior (`text` `md`: letra de 13 en vez de 12), «Ajusta» del K (`text` `sm`, sin azul), «Completar {alcance}» y los botones de su diálogo (el de confirmar era verde: ahora `primary`), «Cerrar con lo ejecutado» (`sm`), y los enlaces de texto en azul (`linkBtn`) del asistente y de «Añadir base de referencia» (`text` `sm`; los dos del aviso, `secondary` `sm`). Se quedan como controles propios: la casilla de completar al 100 % (es una casilla, `role="checkbox"`) y el atajo de cerrar que asoma al pasar por la fila (herramienta de fila).
  - Además, botones con texto que la fase 7 no había visto: los pies de «Nueva obra», «Línea de otra partida», «Ajustar a un PEM objetivo» y del conflicto con la carpeta; «Descartar» y «Aplicar N cambios» de la propuesta del asistente; «Copiar a mi presupuesto» de Referencia; «Pasar a una carpeta…»; «Volver a la app» del Sandbox. La descarga del conector (un `<a download>`) toma el aspecto de `Button` secundario.
  - Los pies de los diálogos del visor (añadir también, copiar escala, recalcular, liberar espacio, renombrar, etiquetas de página, quitar plano) van a `md`, como los demás. Calibrar y «no disponible» no son diálogos sino bandas del visor, y siguen en `sm`.
- **Forma y capas:**
  - Radios: los de 8 px son `--radius-md` en los controles (selectores, buscadores, botones de fila) y `--radius-lg` en los contenedores (burbuja de `InfoTip`, aviso de `Toast`, chip de guardado, avisos, tarjetas). Los de 12 px de tarjetas y zonas de soltar pasan a `--radius-lg` (10). El diálogo, que era de 14, tiene token propio: `--radius-dialog` (14 px), también para las esquinas de arriba de las hojas inferiores (la de `Modal` en móvil era de 16 y la de `Sheet`, de 10). La barra de progreso de la descarga, píldora.
  - Alturas: las de campo y botón de 34–36 px pasan a 32 (`--control-md`); las de 30 de la barra de la medición, del selector «Medir por», de los campos de los anejos y del comentario del visor, a 28 (`--control-sm`); las herramientas de fila de 22–26 px (asas, «⋮» de la partida, papeleras de línea, copiar de Referencia, «+» y el desplegar de la barra lateral, quitar un ajuste de certificaciones), a un token nuevo, `--control-xs` (24 px). Lo que no es un control se queda (lista en la tabla de arriba).
  - Capas: las cabeceras pegadas de 25 y 30 (barra compacta, cabecera de certificaciones) y la barra del Sandbox van a `--z-sticky`; la cabecera de la tabla de partidas (10) y la barra de selección de la medición (4), a `--z-raised`, para quedar bajo la cabecera de «Toda la obra», que también se pega; las marcas de soltar sobre el presupuesto (5 y 6), a `--z-sticky` (el orden del DOM las deja encima de la cabecera pegada); `InfoTip` (40) a `--z-popover`. Los paneles a pantalla completa (Referencia superpuesta 80, a pantalla completa 90, planos 95) comparten un token nuevo, `--z-panel` (80): solo hay uno a la vez. Las capas internas del lienzo de planos (4–7) se quedan con su número, pero dentro de un contexto aislado (`isolation: isolate` en `.lienzoWrap`).
  - **El aviso de `Toast`** pasa de 60 a `--z-toast` (600): antes quedaba bajo el velo de un diálogo, y un aviso que sale de una acción del diálogo (copiar, guardar, error) no se veía. Comprobado en móvil con «Datos de la obra» abierto como hoja: el aviso sale sobre la hoja, encima de su pie, sin tapar «Hecho». El chip de guardado de `PersistUI` (500) y el aviso de versión nueva (520) van a la misma capa: son avisos.
  - Letra fuera de escala: el título editable del capítulo pasa de 23 a `--fs-hero` (24); el título de capítulo de «Toda la obra», de 14 a `--fs-title` (15); la descripción de la partida, de 14 a `--fs-body` (13).
- **Lo que se queda, a propósito:** la letra del texto dibujado sobre el plano (11 y 12 px en el SVG, tinta del plano) y la del papel impreso (`print.css`); las alturas que no son de un control y las formas de marca de la tabla; los tres controles de 44 px de la barra de dibujo.
- **Comprobado en navegador (2026-12-01)**, a 390, 820 y 1440 px, en oscuro y claro, lo que las capturas no cubren: Ofertas con tres ofertas inventadas (una con otra cantidad, otra con partidas que no son del presupuesto, otra con partidas sin precio), desplazando la tabla en móvil; el visor con el plano del sandbox, con «Qué medir» abierto y la barra lateral fija, estrechando la ventana de 1440 a 1024; los tres anejos con el estudio empezado; los diálogos del visor (copiar escala, liberar espacio, renombrar); «Añadir base de referencia» con la BCCA 2023 leída; y el aviso de `Toast` sobre «Datos de la obra» abierto como hoja en móvil. De paso salió un fallo previo, ya corregido: en «Renombrar plano» la etiqueta del segundo campo quedaba pegada al primero.
- No comprobado: con dedo real y `pointer: coarse`; un dibujo CAD en el visor (capas, Iguales e imán en la barra, y ‹ › de varias páginas en móvil: lo cubren las pruebas); el diálogo de recalcular del visor; los diálogos de conflicto de recursos y de revisión del pegado y los avisos de `PersistUI` (cubiertos por sus pruebas); la impresión en papel (la alineación de `th.pd-num` se ha visto solo en la regla).
