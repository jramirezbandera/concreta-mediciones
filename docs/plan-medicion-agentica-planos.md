# Plan · Medir sobre planos, para el técnico y para el agente

> **Fecha:** 2026-11-27. **Estado:** propuesta para discutir. Nada decidido ni hecho.
> Repasada contra el código el mismo día: lo que cambió está en §13.
>
> **Origen:** un vídeo sobre medir con Claude y zzTakeoff por MCP, y la conversación del
> 2026-11-27. Lo que dijo el usuario:
> - el MCP debería trabajar sobre el DWG o el DXF, con el lector de Concreta FEM;
> - el agente necesita buenas prácticas de medición;
> - cada medición acaba en una partida, normalmente de una base de precios, y lo difícil
>   es el precio unitario cuando no viene de una base;
> - **sobre todo hay que mejorar las herramientas y el flujo, porque lo de la escala es
>   muy lioso.**

## 0. Lo que enseña el vídeo

1. **Los datos vectoriales son la clave.** La IA lee coordenadas, no píxeles. Un DWG da
   más todavía: bloques con nombre, capas y unidades reales.
2. **Lo medido se marca en el plano,** para revisarlo de un vistazo, como el trabajo de
   otro técnico.
3. **El trabajo se trocea.** Primero una lista cerrada de qué medir (plan), luego una
   tarea pequeña por cosa (un subagente por cada una) y una verificación por cada una.
   Con la lista cerrada, el agente tiene una condición de fin y no se para a medias.
4. **Los recuentos grandes se reparten por zonas.** Cuatro luminarias las cuenta bien;
   doscientas, no.
5. **Al final, una revisión independiente:** un modelo que solo ve los planos y el
   resultado, con una instrucción mínima. Y una comprobación de sensatez (ratios, el
   80/20 de lo que más pesa).
6. **Plantillas de la oficina:** la misma estructura en todas las obras, con sus
   descompuestos.

## 1. Lo que hay hoy (comprobado en el código)

### El visor de PDF

Etapa A de `docs/plan-medir-planos-pdf.md`, en producción.

- **Calibrar, por página.** La escala del cajetín ya se lee (`core/planoTexto`,
  `escalaDeclarada`) y se ofrece con un clic: «El plano dice 1:100 (A3): úsala…». Si
  no la hay, se teclea o se marca una cota. Otra cota la comprueba.
- **Cuatro herramientas:** longitud, superficie, rectángulo y recuento, con dimensiones
  fijas y restar. Recuento ya funciona sin escala.
- **Cada medida es una línea con su `origen`** (plano, página, puntos y calibración).
  Desde la línea se vuelve con «Ver en plano».
- Recalcular al recalibrar, revisiones del plano, borradores y «Añadir también a…».
- **Hay que abrir una partida antes de medir** («Abre una partida para medir»).

### Lo que dicen los planos reales

`planosReales.node.test.ts` mide sobre los PDF de `ejemplos pdf/` (fuera de git):

- **Ya empareja cada texto de cota («3,45») con su línea de cota.** Calibra con la más
  larga, comprueba con otra y mide las demás dentro de 2 cm + 0,5 %. Pasa en cinco
  páginas de un proyecto básico real. Ese código está en la prueba, no en la app.
- **En esos planos el cajetín está dibujado, sin texto:** no se lee ninguna escala.
  Leer el cajetín no basta.
- **Un mismo PDF lleva páginas a escalas distintas** (1:100 y 1:150), y una página
  puede traer detalles a otra escala.
- **Hay cotas cuyo texto no cuadra con su línea** (escritas a mano). Hasta un 5 %.
- **Hay páginas muy pesadas** (1,3 millones de operaciones) y páginas ráster.

### Pendiente de la Etapa B

- El imán a la geometría vectorial. El adaptador declara `trazados?()`
  (`pdfTipos.ts`), **pero no lo implementa**: los tramos del PDF solo se sacan dentro de
  la prueba de arriba.
- La capa de toda la obra con leyenda, editar vértices y PNG/JPG como plano.

### El agente

MCP `concreta-mediciones`, en `src/agente`.

- Herramientas: `obra`, `resumen`, `arbol`, `partida`, `buscar`, `buscar_base`,
  `validar`, `editar`, `seleccion` y `abrir_app`.
- **Trabaja sobre la obra en una carpeta,** y ahí los planos están en
  `planos/<huella>.pdf`. El MCP puede leerlos. Una obra que solo está en el navegador
  no la ve.
- `docs/plan-agente-carpeta.md` (§6) ya diseñó una herramienta `planos` (planos,
  páginas, escala y ruta del PDF). No se hizo.
- `seleccion` ya da el plano y la página que el técnico tiene abiertos.
- La guía dice hoy: «Medir sobre el plano calibrado lo hace el técnico en la app».
- `editar` no toca el descompuesto: solo `set_precio`, que fija el precio y se lo
  salta.
- `buscar_base` indexa partidas, no recursos sueltos.

### El asistente de dentro de la app

`src/ai`, con Gemini `flash-lite` y salida estructurada. El análisis de `TODOS.md`
(2026-10-20) dice que para medir sobre planos hace falta un modelo de gama alta, y que
la IA señala y el código mide (nunca capturas y clics por píxeles). Sigue valiendo.

### El lector de Concreta FEM

`src/dxf` y `src/dwg` (R14 a 2018, portado de ACadSharp, MIT), sin dependencias.

- **Da los handles:** el código 5 en DXF y `Dwg.handles` en DWG, para las entidades
  del espacio modelo.
- **`aplanarDxf` deshace los `INSERT` en líneas** para dibujarlos. Para contar eso
  pierde el nombre del bloque, su punto y sus atributos.
- **Los sombreados (`HATCH`) no se leen.** En DXF están los pares en crudo. En DWG
  solo se cuenta el tipo: su geometría habría que portarla de ACadSharp.
- **Los datos extendidos (EED) se saltan.** Sin ellos, un bloque dinámico es un
  `*U12` sin nombre.
- **El espacio papel no se lee.** Para medir basta el espacio modelo, pero ahí no hay
  cajetín ni escala, y todas las plantas van juntas en el mismo dibujo.
- **Las unidades ya se proponen por el tamaño del dibujo** (`proponerUnidades` e
  `insunitsDistintas`, en `editor/dibujo/plantilla.ts`), porque `$INSUNITS` falta o
  miente a menudo.

## 2. Principios

1. **El número lo da el motor, nunca se teclea.** El agente no escribe una cantidad
   medida. Pide una medida (una consulta o unos vértices) y es el código el que mide y
   escribe la línea. Es la misma regla que FEM («No produces ningún número de cálculo»).
2. **Cada línea dice de dónde sale:** plano, entidades o vértices, y la consulta.
   Marcarla en el plano es pintar ese origen.
3. **Lo que hace el técnico y lo que hace el agente es lo mismo.** Las mismas
   herramientas, las mismas líneas y el mismo origen. El técnico revisa lo del agente
   pinchando la línea, igual que lo suyo.
4. **Primero se elige la partida, luego se mide.** La unidad de la partida de base dice
   qué se mide (ud → recuento, m → longitud, m² → área), y su descripción suele traer el
   criterio de medición.
5. **Al técnico se le pide decidir, no teclear.** La escala, las capas, las zonas y las
   partidas se le proponen. Él dice «sí» o corrige.
6. **Lo dudoso falla con un aviso, no con un número.** Un recinto que no cierra o una
   escala que no cuadra se dicen. Nunca se da un área o una longitud «aproximada».

## 3. El modo plano en la app

Es lo que más pidió el usuario y sirve con o sin agente.

### 3.1 La base: los tramos del PDF

La escala automática, el imán, el recinto con un clic y contar iguales salen todos de
lo mismo: **los tramos vectoriales de la página.** Hoy solo se sacan en una prueba.

- Se implementa `trazados()` en el adaptador, con el código de la prueba.
- En el worker, con un índice espacial: hay páginas de 1,3 millones de operaciones.
- Una página ráster no tiene tramos: se dice («Esta página es una imagen: se mide a
  mano») y todo lo demás sigue como hoy.

### 3.2 La escala, sin lío

Hoy el técnico ve una franja con mucho texto y tiene que entender: escala del plano,
cota de calibración, cota de comprobación, precisión y desviación en %, «no cuadran»,
«ajustada», «Copiar escala» a otras páginas, y la etiqueta de la página en el mismo
sitio.

> **Corregido por E0 (§10):** en los PDF de la oficina las cotas son trazos, no texto,
> y esto no funciona. El orden bueno es: el cajetín (leyendo también «1.100») y el
> tamaño del marco; las cotas, solo si hay texto y con filtro; y si no, elegir entre
> las escalas normales con la regla. Los puntos de abajo están por reescribir.

La propuesta era que **la escala saliera sola de las cotas del plano:**

1. **Calibrar con las cotas, sin pedir nada.** Al abrir una página se emparejan sus
   cotas con sus líneas (lo que ya hace la prueba con planos reales) y se toma la escala
   del grupo dominante. El técnico ve «Escala 1:100 · comprobada con 14 cotas» y un
   botón de Cambiar. No marca nada.
2. **El cajetín pasa a confirmar.** Si además el cajetín dice 1:100, mejor. Si dice
   otra cosa, sale la única pregunta (punto 5).
3. **Una regla en el plano en vez de porcentajes.** Una barra de 1 m y de 5 m dibujada
   a la escala activa, que se arrastra junto a una puerta o un pasillo. Se ve al
   momento si la escala está bien.
4. **Cada página, la suya, sin que se note.** Las páginas de un PDF van a escalas
   distintas, así que no vale una por plano. Pero como cada una se calibra sola,
   «Copiar escala» deja de hacer falta. Si la página trae detalles a otra escala, se
   avisa al medir dentro de uno.
5. **Una sola pregunta cuando no cuadra:** «El cajetín dice 1:100, pero las cotas dan
   1:105. Probablemente el PDF se imprimió ajustado a la página. ¿Uso 1:105?».
   Sin porcentajes; el detalle, en «Más».
6. **Sin cotas ni cajetín** (un escaneado, un croquis), se pide una sola cosa, como hoy
   pero en una línea: «Marca una medida que conozcas» o teclear la escala.
7. **La etiqueta de la página sale de la franja de calibrar.** Es otro asunto.
8. **En un DWG/DXF no hay escala.** Solo se proponen las unidades (m, cm o mm) por el
   tamaño del dibujo, con el código de FEM, y se enseña la misma regla para verlo.

**No se propone medir sin escala.** El `origen` de una longitud lleva la escala
congelada (`OrigenConEscala`), así que una línea «pendiente de escala» sería un estado
nuevo en el esquema y una cantidad a medias en el presupuesto. Con la escala
automática casi nunca haría falta.

### 3.3 Herramientas

Por orden de lo que ahorran y de lo seguras que son:

1. **Imán a la geometría:** a vértices, a puntos medios, a la arista más cercana y a
   intersecciones. Es lo que hace que medir sea exacto sin zoom. Sale de §3.1.
2. **Editar vértices** después de medir (Etapa B, 3). Imprescindible para corregir lo
   que propone el agente.
3. **Ortogonal con Mayús, y teclear una longitud** mientras se dibuja.
4. **Contar iguales.** Se pincha un símbolo y salen todas sus copias. Se puede limitar
   a una zona y excluir la leyenda y el cajetín.
   - En un DWG es seguro: el mismo bloque, en esa capa o en todas.
   - En un PDF hay que probarlo antes (§10, E0): depende de cómo exporte el CAD los
     bloques.
5. **Longitud por selección** (DWG): todas las líneas de una capa, o las de una zona.
   Para tabiquería, rodapié, canalizaciones o cerramiento. Con «× altura» para pasar a
   m² (la forma `longitudPorFactor` ya existe).
6. **Recinto con un clic.** Se pincha dentro de una habitación y salen su área y su
   perímetro. Es lo que más ahorraría en solados, techos, pinturas y rodapiés, pero es
   lo más arriesgado: en una planta las puertas abren huecos en el contorno y los muros
   son líneas dobles. Hay que probarlo antes (E0). Mientras tanto:
   - en un DWG, valen las polilíneas cerradas y los sombreados de superficie, si la
     oficina los dibuja;
   - en un PDF, la herramienta Superficie con imán ya es rápida.
   Si el plano trae un texto de superficie («SALÓN 24,30 m²»), se compara con lo medido
   y se avisa si no cuadra. Eso sí es seguro y vale con cualquier herramienta.

### 3.4 Flujo

1. **El panel «Qué medir»** a un lado del visor: las filas del plan de medición (§6).
   Al pinchar una fila pasa todo esto:
   - se activa su partida;
   - se elige su herramienta (por la unidad);
   - se enciende su capa (en DWG);
   - se ven en el plano solo sus medidas.
   Cada fila lleva su estado: pendiente, medida o comprobada. Es la lista del vídeo,
   para el técnico y para el agente. Quita el ir y venir entre presupuesto y plano.
2. **Medir primero y asignar después,** como alternativa: las medidas van a una
   bandeja «sin partida» y se asignan con `SelectorPartida`, que ya existe.
3. **Zonas.** Se marcan una vez (plantas, recintos, «Nave norte») o se toman de los
   textos del plano. Cada medida lleva su zona en el comentario («P1 · Salón»), sin
   teclear. Sirven para certificar por zonas y para repartir los recuentos grandes.
   **En un DWG son obligatorias:** todas las plantas están en el mismo espacio modelo,
   y sin zonas una consulta cuenta el edificio entero y la leyenda.
4. **Capa de toda la obra con leyenda** (Etapa B, 2): un color por partida, encender y
   apagar por partida, y «solo esta partida». Es el marcado del vídeo.
5. **Revisar lo propuesto.** Las líneas que mete el agente llevan «propuesta, sin
   revisar». Un modo de revisión las recorre una a una en el plano: Aceptar, Corregir
   (editar vértices) o Quitar. Un Deshacer por lote.

## 4. DWG y DXF como plano

- **El lector.** Se copian `src/dwg` y `src/dxf` de Concreta FEM, como hizo FEM con
  ACadSharp: son puros y sin dependencias. Con su `NOTICE` y el commit de FEM del que
  salen.
- **Un inventario aparte de `aplanar`.** Sale del `Dxf` leído, sin tocar `aplanar`,
  que tiene sus oráculos. Da:
  - los **bloques**: el nombre, las inserciones (handle, punto, giro, escala y capa),
    los atributos y los anidados;
  - por **capa**: la longitud de líneas y arcos, y las polilíneas cerradas con su área
    y su perímetro;
  - los **textos** con su posición y su altura;
  - las **cotas**, con su valor.
- **Lo que hay que añadir al lector** (y devolver a FEM):
  - la geometría de los **sombreados** en DWG, portada de ACadSharp;
  - los **datos extendidos**, para dar su nombre a los bloques dinámicos. Mientras
    no esté, un `*U12` se enseña como «bloque dinámico sin nombre» y se cuenta aparte.
- **Lo que no se lee:** el espacio papel y las referencias externas sin enlazar. Se
  avisa de las dos cosas.
- **En el visor**, el plano CAD se dibuja con sus capas (encender y apagar) y con el
  imán a las entidades. Va en el almacén de planos por huella y, en la carpeta, en
  `planos/<huella>.dwg`. El esquema añade `tipo: 'cad'` a `PlanoMeta`.
- **El PDF vectorial sigue,** porque es lo que llega en la mayoría de obras.

## 5. La línea guarda la consulta

Una medición de CAD guarda en su `origen`:
- la **consulta**: «bloques `LUM-*` · capa E-ALUMBRADO · dentro de la zona Nave
  Norte · fuera de la leyenda»;
- y el **resultado**: los handles que encontró y la cantidad.

Con eso:
- **marcar** es resaltar esos handles;
- **una revisión del plano** (Rev. B) vuelve a lanzar la consulta y dice qué cambió,
  con lo que se hace «Comparar revisiones», que estaba aplazado;
- **el agente no escribe cifras.** Una operación `medir_en_plano` de `editar` recibe
  la consulta, y el motor mide y escribe las líneas, repartidas por zona.

En un PDF no hay handles ni capas. Ahí la línea guarda lo de hoy (los vértices) y, si
salió de «contar iguales» o de un recinto, el símbolo o el punto de partida, para
poder repetirlo.

## 6. El plan de medición

Es una lista guardada en la obra (decisión D1), que el técnico aprueba antes de medir.
Cada fila tiene:

| Campo | Ejemplo |
|---|---|
| Lo del plano | bloque `LUM-PANEL-60`, capa E-ALUMBRADO |
| Cantidad aproximada | ~140 ud (del inventario) |
| Partida | BCCA IEL… Panel LED 60×60, o propuesta |
| Precio y su fuente | 98,40 €/ud · BCCA 2023 |
| Alternativas | 2 variantes con su precio |
| Zonas | Nave norte, Nave sur, Oficinas |
| Criterio | descontar huecos > 1 m², etc. |
| Estado | pendiente → medida → comprobada / no cuadra |

- El agente lo propone con el inventario, el técnico lo corrige y lo aprueba, y luego
  se mide fila a fila.
- **«Comprobada» no la escribe el agente.** La pone el motor cuando una segunda medida
  por otro método cuadra con la primera dentro de una tolerancia. Si no cuadra, queda
  «no cuadra» con las dos cifras. Así el agente no puede darse por bueno a sí mismo.
- `validar` avisa de las filas pendientes, de las que no cuadran y de las líneas
  medidas sin origen.
- **El diccionario de la oficina.** «Bloque `LUM-PANEL*` → BCCA IEL…, variante tal»,
  «capa `TABIQUE-PYL` → …». Se guarda fuera de la obra y la obra siguiente llega con el
  plan propuesto. Es lo que más ahorra con el tiempo, porque los estándares de CAD de
  cada oficina se repiten.

## 7. Partidas y precios

### 7.1 De dónde sale el precio, en este orden

1. **Una base de precios:**
   - la de la empresa, si la hay (pregunta abierta D5);
   - si no, una oficial (BCCA, Extremadura…).
   Con `copiar_de_base`, que ya existe.
2. **Una obra anterior.** Ya se puede usar como base.
3. **Una partida de base adaptada:** se copia la más parecida y se cambia el material o
   el rendimiento. Queda «adaptada de BCCA X».
4. **Un descompuesto propio con recursos de la base:**
   - mano de obra y maquinaria a precio de base;
   - el material, con el precio que dé el técnico o una oferta;
   - los rendimientos, propuestos por el agente citando de qué partida parecida salen,
     y confirmados por el técnico.
5. **A mano** (oferta de subcontrata o de proveedor), con la fuente escrita.
6. **Sin precio.** `validar` ya lo lista.

El agente nunca inventa un precio ni un rendimiento: lo propone y cita de dónde sale.

### 7.2 Lo que falta

- **Operaciones de descompuesto en `editar`:**
  - añadir un recurso de una base con su rendimiento;
  - cambiar un rendimiento o un precio de recurso;
  - quitar un recurso.
  Las necesitan los puntos 3 y 4.
- **`buscar_base` para recursos sueltos** (oficial 1.ª, placa de yeso). Hoy solo
  indexa partidas.
- **La fuente del precio, guardada en cada partida:** base, adaptada, descompuesto
  propio, oferta o a mano. Se enseña con un distintivo, como BASE hoy.
- **`validar`:**
  - un precio a mano sin fuente;
  - un precio a mano o adaptado fuera del intervalo de las partidas parecidas de las
    bases del técnico.
- **En el resumen, cuánto del PEM sale de cada fuente,** para revisar con cuidado lo
  que pesa mucho y no viene de una base.
- **Más adelante, las mediciones derivadas:** «8 m de cable por luminaria», una línea
  que vale k veces la cantidad de otra partida. Son las «assemblies» del vídeo.

## 8. Herramientas del MCP

**Requisito:** la obra tiene que estar en una carpeta. Ahí están el
`.mediciones.json` y los planos (`planos/<huella>.pdf` o `.dwg`), que es lo que lee el
MCP. La guía ya explica cómo pasar una obra a una carpeta.

| Herramienta | Qué da |
|---|---|
| `planos` | Los planos de la obra (PDF y CAD), sus páginas, la escala, las zonas y su ruta. Ya estaba diseñada en `plan-agente-carpeta.md` |
| `plano_inventario` | Bloques, capas, textos y cotas de un plano CAD. En PDF, los textos y, cuando existan, los símbolos repetidos |
| `plano_textos` | Buscar textos con su posición (recintos, etiquetas, cuadros de superficies) |
| `medir` | Lanza una consulta y da la cantidad, los handles y el reparto por zona, sin escribir nada |
| `editar` → `medir_en_plano` | Lo mismo, pero escribe las líneas con su origen, marcadas «propuesta» |
| `comprobar` | Mide una fila por otro método y lo compara; el estado de la fila lo pone el motor |
| `plan_medicion` | Leer y cambiar el plan (las filas; el estado «comprobada», no) |
| `plano_vista` | Una imagen del plano con solo lo marcado de una fila, para verificar a la vista (D3) |
| `seleccion` | Además del plano y la página, que ya da, lo que el técnico tiene elegido en el plano |

**El agente sobre un PDF** llega más tarde y da menos que sobre un DWG. Puede leer
cuadros y textos desde el principio, pero para medir necesita los tramos (§3.1) y, para
contar, «contar iguales». Sobre un DWG puede hacer el flujo entero.

## 9. Las buenas prácticas (una skill nueva, «medir-planos»)

1. **Inventario → plan → aprobación → medir → comprobar → revisión final.** No se mide
   sin el plan aprobado.
2. **La cantidad la da `medir`.** Cada línea lleva su origen.
3. **Los criterios los decide el técnico:**
   - si se descuentan huecos y a partir de qué tamaño;
   - cómo se miden los encuentros y si se mide a cinta corrida;
   - si una partida va por ud o por m.
   Se preguntan todos en una ronda, con una propuesta, como en la guía de FEM.
4. **Las trampas del CAD,** que se comprueban siempre:
   - el símbolo de la **leyenda** o del **cajetín** (se excluyen);
   - entidades **duplicadas** una encima de otra;
   - **bloques anidados o dinámicos** (`*U12`);
   - **referencias externas** sin enlazar;
   - **capas mal usadas** (una luminaria en la capa 0);
   - lo que está **fuera de la planta**.
5. **Repartir por planta y recinto.** Ningún recuento de más de unas decenas en una sola
   línea.
6. **Comprobar cada fila con otro método,** con `comprobar`:
   - los bloques frente a las etiquetas de texto o frente al cuadro (de luminarias, de
     carpinterías o de superficies);
   - un área medida frente al texto de superficie del recinto.
7. **Un subagente por fila, si el cliente lo permite** (Claude Code sí). Si no, fila a
   fila en la misma conversación: el plan guarda el estado y se puede retomar.
8. **Sensatez:** ratios (luminarias/m², ml de tabique/m² de planta, rodapié frente a
   perímetro de solado) y el 80/20 de lo que más pesa en el PEM.
9. **Revisión final** con una instrucción mínima: los planos y el presupuesto, nada más.
10. **Al acabar, el informe para el técnico:** qué se ha medido y de dónde, qué se ha
    supuesto, qué no cuadra y qué queda.

La regla 2 de `src/agente/guia.md` cambia: el agente también mide, pero solo con
`medir`.

## 10. Etapas

Antes de nada, una prueba barata. Después, dos caminos que no dependen uno del otro y
se juntan al final.

### E0 · Probar con planos reales (sin tocar la app)

Unos guiones sobre los PDF de `ejemplos pdf/` y sobre **dos o tres DWG de obras del
usuario** (hacen falta: hoy no hay ninguno). Contestan a lo que decide el resto:

- ¿En cuántas páginas sale la escala sola de las cotas?
- ¿Los DWG de la oficina tienen bloques y capas que sirvan para contar? ¿Cuántos
  bloques dinámicos, referencias externas y sombreados traen?
- ¿Los recintos cierran, en PDF y en DWG? ¿Dibuja la oficina polilíneas de superficie?
- ¿Los símbolos repetidos se reconocen en el PDF?

Si los DWG no sirven para contar, el camino B cambia antes de gastar nada en él.

**Hecha el 2026-11-27:** `docs/spike/04-e0-dwg-reales.md`. Lo que salió:

- **Los DWG sirven.** Once DWG de tres obras se leen sin fallos. Las superficies por
  polilínea de estancia cuadran con la medición real (137,13 m² frente a 137,07 m² de
  solado). Los recuentos cuadran solo en parte.
- **Los PDF de la oficina no tienen casi texto ni capas.** Las cotas y los nombres de
  las estancias son trazos. La escala por cotas (§3.2, punto 1) no sale en ninguna de
  76 páginas, y en tres da una escala falsa.
- **La escala del PDF está en el cajetín, escrita «1.100»,** que la app hoy no lee. El
  marco mide lo mismo en todas las páginas y sirve para saber que el PDF está a su
  tamaño.
- **Contar iguales en PDF no sale** y el recinto con un clic no está comprobado.

Lo que cambia:

- **§3.2 se reordena:** primero el cajetín (leyendo también «1.100») y el tamaño del
  marco; las cotas, solo si hay texto y con un filtro de escalas normales; y si no hay
  nada, elegir la escala entre las normales con la regla.
- **El DWG en el visor (C1) sube de prioridad:** en el DWG no hay escala, que era la
  queja, y hay capas, bloques y textos.
- **A B1 se le añade:** referencias externas, bloques pegados sin nombre, situar cada
  bloque por su geometría y las hojas por la capa `formato`.
- **El agente sobre PDF sale del plan** mientras los PDF sean así.

### Camino A · El visor (para el técnico)

1. **A1 · Los tramos y la escala:** `trazados()` en el adaptador, la escala automática
   por las cotas, la regla, la franja en una línea y sin «Copiar escala».
2. **A2 · Herramientas:** el imán, editar vértices, ortogonal y teclear longitud.
3. **A3 · Zonas y la capa de toda la obra** con leyenda.
4. **A4 · Lo que E0 diga que funciona:** contar iguales y recinto con un clic en PDF.

### Camino B · El agente (sobre DWG)

1. **B1 · El lector y el inventario. Hecho el 2026-11-27** (abajo, «B1 hecho»).
2. **B2 · Escribir. Hecho el 2026-11-27** (abajo, «B2 hecho»).
3. **B3 · El plan de medición. Hecho el 2026-11-27** (abajo, «B3 hecho»): en la obra,
   con `plan_medicion`, `comprobar` y la skill «medir-planos».
4. **B4 · Los precios. Hecho el 2026-11-28** (abajo, «B4 hecho»): la fuente del
   precio, las operaciones de descompuesto y `buscar_base` para recursos.

### Contar grupos, hecho (2026-11-28)

Lo que más faltaba en la prueba de punta a punta: una base doble o triple son dos o
tres bases dibujadas juntas. Sin cambiar el esquema.

- **En la consulta, `agrupar` (metros) y `grupo` (cuántos):** cuenta solo los grupos
  de exactamente ese tamaño, cada uno como 1. `grupo: 1` son las sueltas. Van juntos y
  solo en un recuento (`core/cadConsulta.problemaGrupo`); `agrupar` solo sigue siendo
  de la orden `medir`, que da el reparto por tamaños.
- **Cada grupo es un elemento,** en el centro de sus bloques, con los ids de todos
  (`ItemMedido.miembros`). Así todo lo demás sirve sin tocarlo: el desglose por zona,
  por hoja o por elemento, las líneas, el plan, `comprobar`, `remedir`, el marcado del
  visor y `plano_vista`, que pone un anillo en cada base y cuenta grupos.
- **Se lee:** «Recuento · bloque ENCH16 · en grupos de 2 (a menos de 0,3 m)».
- **El diccionario de la oficina** se queda con cómo agrupa, que es suyo.
- **Una consulta antigua** no lleva estos campos y mide igual; una app sin ellos
  conserva la línea como «procedencia ilegible», sin tocar los números.

En la obra del cambio de uso, a 0,3 m (y igual hasta 0,6 m):

| | 1A | 1B | El presupuesto real |
|---|---|---|---|
| Sueltas | 5 | 6 | 3 · 3 |
| Dobles | 3 | 4 | 4 · 5 |
| Triples | 1 | 1 | 1 · 1 |

Las 31 bases salen una vez cada una. Las triples cuadran; el técnico presupuestó como
dobles cuatro de las que en el plano están solas, que es criterio suyo.

Lo que queda: los puntos conmutados no se agrupan por cercanía (son dos conmutadores
en puertas distintas), y en el visor no hay todavía «contar grupos» en Iguales.

### La prueba de punta a punta (2026-11-28)

La obra del cambio de uso de `ej mediciones/` (un DWG con 14 hojas y dos viviendas, y
su medición real en RTF), medida entera con el MCP empaquetado y la skill
«medir-planos», como lo haría Claude. La aprobación y la revisión, en la app (obra en
carpeta, el DWG adjunto en el visor).

1. Esqueleto: las 25 partidas del presupuesto real que salen de los planos, sin medir.
2. Inventario, zonas «Vivienda 1A» y «Vivienda 1B» en cinco hojas, plan de 11 filas.
3. El técnico las aprueba en «Qué medir».
4. Se miden; 3 se comprueban por la superficie escrita.
5. El técnico revisa las 26 líneas con «N por revisar» y las da por buenas.

| Partida | El plano | La medición real |
|---|---|---|
| Solado de gres | 137,13 m² (1A 61,56 · 1B 75,57) | 137,07 m² (61,55 · 75,52) |
| Solado del patio | 14,30 m² | 14,30 m² |
| Solado de la terraza | 2,90 m² | 2,90 m² |
| Falso techo continuo | 9,83 m² (8,30 · 1,53) | 9,83 m² (8,30 · 1,53) |
| Falso techo registrable | 4,39 m² | 9,04 m²: el baño de 1A solo está sombreado |
| Cuadros de vivienda | 2 (1 · 1) | 2 |
| Bases 2×20 A | 2 (1 · 1) | 2 |
| Puntos de luz simples | 10 (4 · 6) | 10 (4 · 6) |
| Unidades interiores de split | 7 (3 · 4) | 7 (3 · 4) |

Lo medido suma 5.432,28 € frente a 5.487,67 € de esas partidas en el presupuesto real;
la diferencia es el baño sombreado. Las bases de 16 A no se midieron: son 31 sueltas
(11 solas, 7 parejas y 2 tríos, con `agrupar`) y el técnico presupuesta 6 simples, 9
dobles y 2 triples.

Lo que salió y se corrigió:

- **El nombre de una zona era único en el dibujo,** pero la misma vivienda está en la
  hoja de cada oficio. Ahora es único en cada hoja (`core/zonas.buscarZona`): una
  consulta con `hoja` toma la de esa hoja, y sin ella, si está en varias, se pide.
- **El aviso de zonas que se pisan** salía una vez por cada hoja con zonas, aunque la
  fila midiera en una. Ahora, solo las de las hojas medidas y una vez.
- **«Qué medir» no enseñaba el criterio** de la fila (solo al pasar el ratón), que es
  lo que el técnico aprueba, ni el desglose. Y el panel crecía con el texto más largo
  hasta comerse el visor (le faltaba `min-width: 0`): ahora mide de 240 a 380 px y el
  nombre de la fila ocupa dos líneas si hace falta.
- **`hoja` como número suelto** (`"hoja": 12`) se rechazaba: ahora vale por `[12]`.
- **La CLI leía `--ref 3.10` como el número 3,1,** que es otra partida: las
  referencias son siempre texto.
- **«En una zona»** describía un rectángulo `dentro`, que ahora se confunde con las
  zonas con nombre: dice «dentro de un rectángulo».

Lo que no sale del plano, y queda para después:

- **Contar grupos:** una base doble o triple son símbolos juntos. **Hecho** (arriba,
  «Contar grupos»).
- **Los símbolos sin nombre y sin leyenda:** la leyenda de electricidad no trae sus
  textos, así que las tomas de TV, RJ45 y USB (bloques `A$C…`) no se pueden nombrar
  sin el técnico.
- **Las superficies solo sombreadas** (el falso techo de un baño). **Hecho** (abajo,
  «Los sombreados»).
- **La carpintería solo como rótulos** («P2» ×6, «P2A» ×2): no hay bloques que contar,
  y contar etiquetas no es una medida, solo una comprobación.
- **Los tabiques:** no hay capa de tabiques nuevos.
- **Un recinto partido en dos** (el salón-cocina de 1A) impide comprobar la vivienda
  por la superficie escrita.
- **Marcar las mismas zonas en cinco hojas** es repetirlas a mano con otro
  desplazamiento. **Hecho** (abajo, «Copiar las zonas a otra hoja»). Y la hoja de
  fontanería lleva dos plantas, una al lado de otra.
- **Una vivienda que no es un rectángulo** se resolvió con dos zonas que se pisan (la
  primera gana). Vale, pero no es evidente.
- **Una vez el panel de Planos se cerró** al llegar un cambio de Claude. No se ha
  podido repetir.

### Las zonas con nombre, hechas (2026-11-28)

§3.4, punto 3: el «para después» que más etapas pedían (B1, B2, B3, C1 y C2).
**Sube el esquema a la versión 17.**

- **El dato** (`core/zonas`): `ObraData.zonas`, cada una con su nombre, su plano
  (nombre del fichero y huella, como las líneas medidas), su tipo (CAD o PDF), su
  hoja o página y su rectángulo (del dibujo en un CAD, de la página en un PDF). El
  nombre es único en cada hoja de su plano (la misma vivienda puede estar en la hoja
  de cada oficio). Una revisión con el mismo nombre de fichero conserva las zonas.
- **En la consulta:** `zona: "Vivienda A"` en vez de `dentro`. Quien mide pone el
  rectángulo (y su hoja) en la consulta, que guarda las dos cosas: la línea se repite
  igual aunque la zona cambie después, y se lee por su nombre (`describirConsulta`).
- **El desglose por zona** (`desglose: "zona"`): una línea por zona del dibujo y otra
  con lo que no cae en ninguna. La parte de la línea es `{ por: 'zona', zona: id }`,
  y `remedir` la repite con las zonas de ahora. Si dos zonas se pisan, lo de las dos
  va a la primera, y se avisa.
- **El agente:** las operaciones `zona` (un rectángulo, o una hoja entera) y
  `zona_borrar`; la orden `zonas`; `zona` en `medir` (con `obra`, que da además el
  reparto `porZona`), `medir_en_plano`, `plan_fila` y `plano_vista` (que las pinta).
  Una zona marcada en un lote ya se nombra en las operaciones de detrás.
- **En la app:** un botón de zonas en la barra del visor con su lista (renombrar y
  quitar) y «Marcar una zona» con dos clics. Se ven en la página con su nombre, lo
  medido dentro lleva el nombre en el comentario y el plano exportado las pinta.

Lo que queda para después:

- **Iguales con una zona con nombre:** hoy su ámbito «zona» se sigue marcando a mano.
- **Zonas que no son rectángulos** (un polígono, un recinto del dibujo).
- **Tomar las zonas de los textos del plano** solas («PLANTA BAJA», el nombre de
  cada vivienda): hoy las propone el agente o las marca el técnico.
- **Certificar por zonas:** las líneas llevan su zona, pero la certificación no
  las agrupa.

### Por circuito (2026-11-29)

Lo que pedía la prueba con Camelias: el técnico mide las bases de enchufe por circuito
(C2 16, C4 13, C5 17, C6 13…), y el plano escribe el circuito junto a cada símbolo.
**Sube el esquema a la versión 18** (que recoge también `sombreados`, `patron` y
`texto` de la consulta, que habían entrado sin subirla).

- **En la consulta, `rotulo`:** patrones del texto entero («C?», «C??»). A cada
  elemento contado le toca el rótulo que casa más cercano en su hoja, a menos de
  0,6 m (`RADIO_ROTULO`); si no hay ninguno, «Sin rótulo».
- **`medir`** da el reparto (`porRotulo`), y cada elemento lleva su rótulo.
- **El desglose `rotulo`:** una línea por rótulo, en orden («C2» antes que «C10»), y
  otra «Sin rótulo», con un aviso. La parte de la línea es `{ por: 'rotulo',
  rotulo }`, y `remedir` la repite. También en las filas del plan.
- **En Camelias:** las bases de 16 A salen C2 17, C4 15, C5 17 y C6 14 (la medición
  real: 16, 13, 17 y 13, y 14 más que no están en el plano); las estancas, C11 5,
  como la real.

### La segunda prueba de punta a punta: Camelias (2026-11-29)

Una vivienda unifamiliar de obra nueva (`ej mediciones/`), con la medición del proyecto
en la memoria (apartado 7.1: 141 partidas, PEM 285.259,66 €). A diferencia de la
primera, los planos vienen en **ocho DWG** (albañilería, estructura y uno por
instalación) que cuelgan de una referencia externa con la planta.

1. Inventario: se leen los ocho, en metros, con sus hojas y la referencia cargada.
2. Esqueleto: 10 partidas que salen de los planos, con el precio del proyecto.
3. Plan de 10 filas, aprobado por el store (como la app) y medido con `medir_fila`.

| Partida | El plano | La medición real |
|---|---|---|
| Arqueta sifónica | 10 | 8 (y 2 de PP en otra partida: 10) |
| Solado de gres rústico | 266,72 m² (sombreado en espiga) | 269,70 m² |
| Hormigón impreso | 31,19 m² (sombreado ASPHALT) | 31,25 m² |
| Puertas de paso P2 y P3 | 8 (por su rótulo) | 8 |
| Puerta vidriera P4 | 1 | 1 |
| Bases de 16 A | 63 | 73 |
| Bases de 20 A | 2 | 4 |
| Bases de 25 A | 2 | 1 |
| Bases estancas | 5 | 5 |
| Apliques | 18 | 16 |

Lo medido suma 13.332,82 € frente a 13.408,25 € de esas partidas (−0,6 %). Las
diferencias de las bases y los apliques son del plano frente al presupuesto: el
técnico mide las bases por circuito (C2 16, C4 13, C5 17, C6 13…), y el plano,
repartido por la etiqueta de circuito que lleva cada símbolo al lado, da C2 17,
C4 15, C5 17 y C6 14.

Lo que salió y se corrigió:

- **Los solados exteriores son sombreados de una misma capa, uno por patrón.** La
  consulta no podía separarlos. Ahora `patron` (con `sombreados`) coge los de unos
  patrones; el inventario da los sombreados de cada capa por patrón, y en Iguales,
  pinchado un sombreado, se cogen los de su patrón.
- **La carpintería solo está como rótulos** («P2» ×5, «P3» ×3, «P4» ×1 en cada hoja
  de la memoria de carpintería), y es justo lo que mide el técnico. En la primera
  prueba quedó como comprobación; aquí es la medida: `texto` en un recuento cuenta los
  textos que son eso. Su id es su posición, para marcarlos en el visor y en
  `plano_vista` aunque falte una referencia externa.
- **Dos sombreados de estructura traían cada isla dos veces,** y el par e impar las
  restaba dos veces: área cero. Ahora los contornos repetidos se quitan. Los que aun
  así no tienen área (islas que se pisan) se cuentan aparte, como «sin área», no como
  «sin contorno legible».

Lo que no sale del plano, y queda para después:

- **Contar por la etiqueta que lleva cada símbolo** (el circuito: «C5»), para escribir
  una línea por circuito como el técnico. **Hecho** (abajo, «Por circuito»).
- **Los puntos de luz por tipo** (sencillo, conmutado, cruce): el total cuadra (37 en
  el plano, 37 en el presupuesto), pero el tipo depende de qué interruptor enciende qué
  luz, y eso solo lo dicen las líneas del esquema.
- **Los tabiques de varios tipos en una capa** (tabicón, medio pie, trasdosados): la
  longitud de la capa no los separa. Haría falta medir cada tabique por su eje y
  agruparlos por su espesor, y la altura de cada planta. **Hecho** (abajo, «Los
  tabiques por tipo»).
- **Los pavimentos interiores:** no hay una polilínea por estancia ni sombreados por
  solado; solo el cuadro de superficies.
- **El césped artificial** (63 m²) no es el sombreado de arena (18,55 m²).
- **La aprobación y la revisión, en la app:** esta vez se aprobó por el store. Las
  marcas de lo contado por rótulo están probadas en el visor con un dibujo de prueba,
  no con esta obra abierta en la app. **Hecho** (abajo, «Camelias en la app»).

### Camelias en la app (2026-11-29)

La misma obra, ahora con la app en medio: el plan propuesto con el MCP empaquetado
(sin aprobar), la obra abierta en carpeta, los DWG adjuntos en el visor, las 10 filas
aprobadas en «Qué medir», medidas con `medir_fila` y las 16 líneas revisadas con «N por
revisar» y dadas por buenas. Mismas cantidades que por el store (13.332,82 €).

Lo que salió y se corrigió:

- **El visor no cargaba las referencias externas,** y en esta obra las plantas cuelgan
  de `00-BASES`: el DWG de electricidad salía con una sola página (el unifilar), así
  que las hojas 1 a 3 que midió el agente no existían en la app y sus líneas no se
  podían ver. Ahora una referencia es **otro plano de la obra**, adjunto como
  cualquiera, que se llama como ella (`features/planos/referencias`):
  - se busca por el nombre del fichero, como el agente en la carpeta del plano, y se
    funde igual (`abrirCadConReferencias`): mismas hojas y mismos ids de elemento;
  - si falta, el aviso dice qué fichero adjuntar;
  - si llega después, el plano se pone al día al abrirlo (sus páginas, sus escalas y
    la hoja de sus zonas), sin paso de Deshacer (`releerPlanoCad`). Con líneas medidas
    a mano sobre sus páginas no se toca: se sigue leyendo sin la referencia, como se
    midió;
  - un plano quitado sigue sirviendo de referencia mientras estén sus bytes.
  Sin cambio de esquema.
- **Una línea por circuito reparte sus enchufes entre plantas** (C4: 14 en la planta
  baja y 1 en el casetón) y la revisión solo enseñaba la primera hoja. Ahora la banda
  dice «Está en 2 hojas» con un botón por hoja y cuántos hay en cada una.
- **Un símbolo suelto se encuadraba tan cerca** que no se sabía dónde estaba: ahora se
  ve con algo de su alrededor.

Lo que queda:

- **Las referencias de una obra en carpeta** no se traen solas de su carpeta
  `planos/`: hay que adjuntarlas, como los demás dibujos. **Hecho** (abajo, «La
  obra en carpeta trae sus dibujos»).
- **Un plano medido a mano sin su referencia** no pasa a leerse con ella. Haría falta
  llevar cada forma a su hoja nueva.
- **El panel «Qué medir» abierto deja poco sitio al plano** en un portátil; al revisar
  conviene cerrarlo.

### Los tabiques por tipo (2026-11-29)

El hueco que salía en las dos pruebas y el que más pesa en el presupuesto. En planta
cada tabique son dos líneas, una por cara: la longitud de la capa da el doble, y en la
misma capa van tabicón, medio pie y trasdosados, que son partidas distintas.

- **Por el eje** (`core/cadEjes`): cada cara se empareja con la paralela más cercana
  de su lado, entre 3 y 40 cm. El tramo que comparten es el tabique, por su eje, y su
  separación es el espesor. Una línea a menos de 3 cm (un enlucido, una repetida) tapa
  lo de detrás. El eje se alarga hasta el del tabique con el que se encuentra: en una
  esquina o una T no se pierde medio espesor. Tres paralelas son dos tabiques pegados
  (un tabique y su trasdosado). Las líneas y las polilíneas abiertas llevan ahora sus
  vértices (`recorrido`); las cerradas ya los tenían.
- **En la consulta,** con una longitud: `eje: true`; `espesor` ([mín, máx] en metros,
  o uno solo ± 5 mm) coge los de un tipo; `cintaCorrida: true` no descuenta las
  puertas (dos tramos del mismo eje y espesor a menos de 1,5 m cuentan seguidos).
  `medir` da el reparto `porEspesor`, al medio centímetro, y avisa de lo que no tiene
  pareja. Cada tabique es un elemento con sus dos caras (las que marca el visor).
- **La altura de cada planta:** `alturas` en `medir_en_plano` y `medir_fila`, con el
  desglose por hoja (`{ "2": 2.7, "3": 3.35 }`) o por zona. Cada línea lleva la de su
  planta en su casilla: el factor en superficie directa, la anchura en largo × ancho,
  el alto en m³. La pregunta el agente en la ronda de criterios, con el reparto por
  espesor para decir qué tipo es cada uno.
- `comprobar` acepta medir por el eje frente a la capa entera: son dos caminos.
- Sin cambio de esquema: los campos nuevos van en la consulta y en el origen de la
  línea, que ya admitían fijas y factor por línea.

**En Camelias** (la capa de tabiquería, las dos plantas):

| | El plano por el eje | La medición real |
|---|---|---|
| Sótano, 10 cm | 31,58 m | 31,90 m (tabicón 21,80 + medio pie 10,10) |
| Planta baja, 10 y 15 cm | 42,09 m | 45,35 m de tabicón |
| Planta baja, a cinta corrida | 46,59 m | 45,35 m |

La capa da 66,09 m y 90,01 m: el doble. El total sale bien, pero en esta obra **el
espesor no separa los tipos:** el medio pie del sótano está dibujado a 10 cm, como el
tabicón, y los tabiques de 15 cm de la planta baja son tabicón en la medición. Los
trasdosados de PYL no están en la capa. Quedan unos espesores raros con pocos metros
(35 cm, 25,5 cm: remates de puertas y pilares) que el agente tiene que descartar.

Lo que queda:

- **Dos tipos dibujados con el mismo espesor** no se separan: una zona para cada
  uno, o a mano.
- **Los tabiques curvos** (arcos) no se emparejan; se avisa.
- **El visor** marca las dos caras de cada tabique, no su eje.

### La obra en carpeta trae sus dibujos (2026-11-29)

En la prueba de Camelias en la app hubo que adjuntar a mano los cinco DWG, aunque
estaban en `planos/` de la carpeta de la obra. Ahora, al abrir la obra o al llegar un
cambio del agente, la app busca los dibujos que nombran sus líneas, su plan y sus
zonas y que no tiene adjuntos (`core/dibujosDeObra`), por su ruta y, si no, en
`planos/`, y los adjunta solos (`features/planos/deCarpeta`):

- sus referencias externas primero, de la misma carpeta, para que lleguen con sus
  hojas;
- sin abrir el visor ni dejar paso de Deshacer, con un aviso de lo traído;
- uno que el técnico quitó no se vuelve a meter, y una ruta que sale de la carpeta
  de la obra no se sigue;
- al guardar no se copian otra vez a `planos/` por su huella: se reconocen por su
  nombre y su tamaño, y en otro navegador se traen por su nombre si la huella cuadra.

Probado con Camelias en el navegador: abrir la carpeta trae los cinco DWG (la
referencia primero) y la revisión enseña cada línea en su hoja. Sin cambio de
esquema.

### Los sombreados (2026-11-29)

La única diferencia con la medición real en la prueba de punta a punta: el falso techo
registrable salía con 4,39 m² y el técnico midió 9,04, porque el baño de 1A solo está
sombreado. El DWG trae 454 sombreados y no se leía ninguno. **No cambia el esquema.**

- **El DWG** (`vendor/cad/dwg/entidades.ts`): el `HATCH` se traduce con sus contornos,
  con los pares del DXF (portado de `readHatch` de ACadSharp). Es una divergencia del
  vendor: está apuntada en `VENDOR.md` para llevarla a Concreta FEM.
- **Los contornos** (`core/cadSombreado`): de polilínea (con arcos) o de aristas
  (líneas, arcos, arcos de elipse y splines, encadenados por sus extremos). El área
  sigue el estilo del sombreado: un contorno dentro de otro es un hueco, y uno dentro
  del hueco vuelve a contar. Cada sombreado es un elemento más (`SOMBREADO`), con su
  área y el perímetro de sus contornos.
- **No cuentan si no se piden:** `sombreados: "solo" | "tambien"` en la consulta, solo
  en el área y el perímetro. Así lo medido antes, y lo que repite `remedir`, no
  cambia. Con `"tambien"`, el sombreado que rellena un recinto que ya cuenta (la misma
  caja y la misma área) no se cuenta otra vez, y se avisa.
- **El inventario** da por capa cuántos sombreados hay y su superficie, aparte de las
  polilíneas cerradas.
- **En el visor:** en Iguales se pincha por dentro de un sombreado, y si en la capa de
  lo pinchado hay sombreados, «Con los sombreados» va marcado.
- **En el DWG de la prueba:** se leen los 108 (454 contando los de los bloques), y la
  capa `FALSO TECHO 2.7` de la hoja de falsos techos da 9,04 m² con `"tambien"`, lo
  mismo que la medición real (4,39 sin ellos).

Lo que queda para después:

- **Pintarlos en el visor y en `plano_vista`:** se marcan cuando se miden, pero el
  relleno no se dibuja.
- **Llevar la lectura del DWG a Concreta FEM** y probarla con sus oráculos.

### Copiar las zonas a otra hoja (2026-11-28)

Lo que más costó en la prueba de punta a punta: las dos viviendas, marcadas a mano en
cinco hojas. Ahora se marcan en una y se copian. **No cambia el esquema:** una copia
es una zona más.

- **Cuánto se mueven** (`core/zonasCopiar`): lo que la planta se mueve de una hoja a
  la otra. Sale de los marcos (de esquina a esquina) y del dibujo: lo que hay dentro
  de las zonas se busca en la otra hoja por su forma, y cada pareja de iguales vota
  por lo que la separa. Si el de los marcos sale también del dibujo, es ese; si no, el
  más votado; si el dibujo no dice nada, el de los marcos, y se avisa.
- **En el DWG de la prueba** (14 hojas, un marco cada 40 m): de la hoja 8 a la 9 y a
  la 12, el de los marcos, comprobado. Las hojas 10, 11 y 13 traen la planta dos veces
  (la segunda, 12,5 m a la derecha): las zonas van en la primera y se dice dónde está
  la otra. La 1 (situación) no se parece: sin comprobar. La 14 (la leyenda, más
  pequeña): no se copian, caen fuera. Todo, en 0,2 s.
- **El agente:** la operación `zonas_copiar` (`plano`, `de`, `a`, y `zonas` para copiar
  solo algunas). Con `desplazamiento` y `sufijo` marca la segunda planta de una hoja
  («Vivienda 1A · saneamiento»). El recibo dice, hoja a hoja, qué desplazamiento usó
  y si lo confirma el dibujo. La que ya tiene su nombre en la hoja de destino no se
  repite.
- **En la app:** «Copiar a otra hoja…» en la lista de zonas del visor: se eligen las
  hojas y se copian en un paso de Deshacer (`ponerZonas`). En un PDF van en el mismo
  sitio de la página.

Lo que queda para después:

- **Mover o estirar una zona en el visor:** una copia que cae mal se quita y se marca
  a mano.
- **La segunda planta de una hoja, desde el visor:** hoy solo la marca el agente.

### C3 hecho (2026-11-28)

Lo que quedaba de C3, sin cambiar el esquema de la obra.

- **El diccionario de la oficina** (§6; `core/diccionarioOficina`, `agente/diccionario`).
  Un `.json` del técnico, fuera de las obras; lo natural, junto a las bases.
  - **Se aprende** (`diccionario_aprender`) del plan de una obra: una entrada por
    fila aprobada con partida. Guarda lo que es de la oficina (bloques, capas, el
    tamaño de los recintos) y no lo de aquel dibujo (hojas, zonas), la partida a
    la que fue (código, título, unidad y su base) y el criterio.
  - **Propone** (`diccionario` con `plano`): mide cada entrada sobre el dibujo
    nuevo y da las que encuentran algo, con su cantidad aproximada y su
    `plan_fila` escrita. Con `obra`, si el presupuesto ya tiene esa partida, la
    nombra. Da también los bloques y las capas que ninguna entrada conoce.
  - Lo que propone sigue siendo una fila sin aprobar: la aprueba el técnico.
  - `diccionario_olvidar` quita entradas.
- **`plano_vista`** (§8, D3; `agente/planoVista`, `agente/lienzo`). Una imagen PNG
  de la hoja con lo que coge una consulta en color: anillos en los símbolos, trazos
  gruesos y recintos rellenos, con los rótulos del plano y una leyenda.
  - **Sin dependencias:** un lienzo de píxeles propio y el PNG con el `deflate` de
    Node. Un rasterizador de SVG en WebAssembly doblaba el tamaño del `.mjs`.
  - La consulta, como en `medir`, o `obra` y `fila`. Encuadra una hoja
    (`verHoja`), una zona (`verZona`) o donde cae lo marcado.
  - Por MCP llega como imagen, detrás del JSON; `guardar` la deja en un fichero.
  - Sobre los DWG de `ej mediciones/`: de 0,3 a 0,8 s y de 100 a 250 kB por hoja.
- **Exportar el plano marcado** (`features/planos/exportarPlano`). Un botón en la
  barra del visor: la página (PDF o dibujo CAD) con lo medido en TODAS las partidas,
  cada una de un color y con su número, y debajo la leyenda con lo que suma cada
  una en esa página. Sale un PNG de hasta 3200 px de lado.

Lo que queda para después:

- **El diccionario en la app:** hoy lo lee y lo escribe solo el agente.
- **El diccionario no aprende de lo medido en el visor** (Iguales) si no hay plan
  de medición: aprende de las filas del plan.
- **`plano_vista` no escribe los rótulos girados** ni los sombreados, y no numera
  lo marcado.
- **Exportar en PDF, o todas las páginas de una vez:** hoy, un PNG por página.
- **La capa de toda la obra en el visor** (§3.4): la exportación la pinta, la
  pantalla sigue enseñando solo la partida abierta.

### Las mediciones derivadas, hechas (2026-11-28)

La línea que vale k veces la cantidad de otra partida (§7.2, las «assemblies» del
vídeo). **Sube el esquema a la versión 16.**

- **El dato** (`core/medDerivada`): la línea lleva un `origen` de tipo `derivada`
  con la partida de la que sale (su id) y el factor. Sus casillas llevan los dos
  números, como cualquier línea, así que el parcial, el .bc3, la certificación y
  la impresión no cambian.
  - En una partida de una sola columna (Unidades), van multiplicados en `uds`, con
    su operación («12×2»). En las demás, uno en `uds` y otro en la longitud: la
    cantidad en `uds` si la partida de la que sale se cuenta, y el factor si se mide.
- **La pone al día el store** (`store/derivadas`), no cada acción: un middleware
  mira cada cambio de las partidas y deja las derivadas al día en ese mismo cambio.
  Vale para una línea, un pegado, una medida sobre un plano, Deshacer, una carga y
  el lote de un agente. En cadena (A sale de B, que sale de C), primero lo de abajo.
- **Lo que no se calcula se queda con sus números y se dice:** la partida de la que
  salía se borró, o es un círculo. Un círculo no se puede crear; puede aparecer al
  mover una línea a la partida de la que sale.
- **El agente:** `linea_derivada` (`ref`, `partida`, `factor`, `comentario`).
  `partida` enseña cada línea con `derivada` y `validar` avisa de las que no se
  calculan (`derivada/sin-partida`, `derivada/ciclo`).
- **En la app:** «Línea de otra partida», en el pie de la medición, con un diálogo
  que busca la partida y enseña lo que va a dar. El marcador de la línea (el número
  con una ×) dice de dónde sale, lleva a la partida y la desvincula.
- **Escribir en sus casillas:** en la del factor, lo cambia; en la de la cantidad,
  que es de la otra partida, la desvincula.

Lo que queda para después:

- **Derivar de varias partidas a la vez** (la suma de tres) o de una parte de una
  partida (solo las líneas de una planta): hoy, una línea por partida y la cantidad
  entera.
- **El factor en una partida de una sola columna** no se cambia en su casilla: se
  borra la línea y se crea otra.
- **Pegar una línea derivada** en otra partida la deja con sus números, sin vínculo;
  duplicar la partida o mover la línea sí lo conserva.
- **Lo derivado en el plan de medición** no lleva fila.

### B4 hecho (2026-11-28)

De dónde sale cada precio, y el descompuesto al alcance del agente. Es §7. **Sube
el esquema a la versión 15.**

- **La fuente del precio, en cada partida** (`core/precioFuente`): de base, adaptada,
  descompuesto propio, oferta, a mano o sin precio.
  - Se guarda solo lo que no se deduce (`Partida.precioFuente`: base, adaptada, oferta
    o a mano, con un texto `de` que dice de dónde). Que el precio salga de su
    descompuesto se ve en el dato y no se guarda.
  - **La apunta el store,** no quien llama: de base al copiar; a mano al escribir un
    precio; adaptada cuando el precio se mueve porque cambió el descompuesto o el
    precio de un recurso del banco.
  - **Las partidas de antes** no llevan nada guardado: si vienen de una base
    (`baseSource`) se dan por de base, aunque después se les cambiara el precio. No
    hay forma de saberlo. Desde la versión 15, sí.
- **Operaciones nuevas de `editar`:**
  - `descompuesto_agregar`: un recurso de una base (lo lee `agente/editar` y lo pega,
    como la partida de `copiar_de_base`), uno que ya está en la obra o uno nuevo con
    el precio que ha dado alguien (`de`, obligatorio). Entra delante de los
    porcentajes del final;
  - `descompuesto_editar`: el rendimiento de un recurso, o su precio (con `de`). Si
    el recurso está en más partidas no se elige en silencio: `alcance` es `todas` o
    `aparte`, que es lo que pregunta la app;
  - `descompuesto_quitar`;
  - `precio_descompuesto`: el precio fijado vuelve a salir del descompuesto. Hacía
    falta: las partidas de CYPE traen el precio aparte y, sin esto, adaptarlas no
    movía el presupuesto. El recibo de las otras tres lo avisa.
  - `set_precio` y `crear_partida` llevan `fuente` (oferta o a mano) y `de`.
- **`buscar_base` con `que: "recursos"`** busca recursos sueltos, con su precio y en
  cuántas partidas de la base están. **`partida_base`** (orden nueva) da una partida
  de una base con su descompuesto: de ahí salen los rendimientos que se proponen.
- **`validar`:**
  - `precio/sin-fuente`: un precio a mano o de oferta que no dice de dónde sale;
  - `precio/fuera-de-rango`, con `bases`: un precio a mano, de oferta o adaptado que
    queda más de un 10 % fuera de lo que valen las partidas parecidas de esas bases
    (`agente/preciosBases`). Hacen falta tres parecidas con la misma unidad; si no,
    no se dice nada de esa partida y se cuenta en `sinParecidas`.
- **`resumen`** da `preciosPorFuente`; `partida`, `fuentePrecio` y lo que suma su
  descompuesto; `arbol`, la fuente de cada partida.
- **En la app:**
  - el distintivo en la fila (BASE, ADAPTADA, OFERTA, A MANO). Un precio a mano que
    no dice de dónde no lo lleva: el presupuesto de quien teclea todos sus precios
    no se llena de etiquetas;
  - al pie de «Justificación del precio», de dónde sale, que se escribe si es a mano
    o de oferta, y «Sacar el precio del descompuesto»;
  - en la hoja Resumen, cuánto sale de cada fuente (en pantalla, no en el documento).
- **La guía** tiene una sección nueva, «Los precios», con el orden de §7.1.

Lo que queda para después:

- **La fuente de cada recurso.** El `de` de un recurso nuevo o de un precio de
  recurso cambiado va al recibo y al diario, pero no se guarda en la obra.
- **Los recursos que no están en ninguna partida de la base** no se leen del .bc3
  (el importador solo guarda los de los descompuestos).
- **La base de la empresa** (D5). Las mediciones derivadas (§7.2) ya están hechas.
- **Líneas de porcentaje** y la descripción o la unidad de un recurso: en la app.

### B3 hecho (2026-11-27)

El plan de medición, guardado en la obra. **Sube el esquema a la versión 14** (D1).

- **`core/planMedicion`:** `ObraData.planMedicion`, una lista de filas. Cada fila lleva
  lo que es («Bases de enchufe»), su dibujo, su **consulta**, su partida, lo que se
  espera encontrar (`aprox`), su criterio, su aprobación y su comprobación.
  - **Las zonas, el precio y las alternativas** de la tabla de §6 no están en la fila:
    la zona va en la consulta (`hoja`, `dentro`), y el precio es de la partida (B4).
- **Las líneas llevan su fila** (`OrigenCad.fila`). El estado de una fila no se
  escribe: sale de la obra (`resumenFila`). Sin aprobar → pendiente → medida →
  comprobada o no cuadra.
- **La aprobación es del técnico.** No hay operación del agente que la ponga; se hace
  en la app, en «Qué medir», fila a fila o todas a la vez. Cambiar lo que mide una fila
  (consulta, dibujo, partida, desglose o criterio) se la quita.
- **Operaciones nuevas de `editar`:**
  - `plan_fila` propone una fila o la cambia; `plan_borrar_fila` la quita;
  - `medir_fila` mide una fila **aprobada** con su consulta y escribe las líneas en su
    partida. Una fila ya medida no se mide otra vez: sería contar doble;
  - `comprobar` mide la fila por otro método y apunta si cuadra.
- **«Comprobada» la pone el motor.** `agente/editar` lee el dibujo y pega las dos
  medidas a la operación (como la `medida` de `medir_en_plano`); el agente no puede
  pasarlas. Los otros métodos:
  - `textos`: un recuento frente a las etiquetas que contienen un texto;
  - `escrito`: una superficie frente a la que lleva escrita cada recinto;
  - `consulta`: otra consulta que tenga que dar lo mismo por otro camino. Si cuenta
    los mismos bloques o mide las mismas capas (aunque cambie la zona o añada un
    filtro) se rechaza: no es otro método. Salió al probarlo con un DWG real.
  - Cuadra si un recuento es igual o una medida difiere menos de un 2 %.
  - La comprobación vale mientras lo medido en la obra sea lo que se comprobó. Si las
    líneas cambian, la fila vuelve a «medida».
- **`plan_medicion`** (orden nueva, solo lee) da las filas con su estado, y `validar`
  avisa de las que están sin aprobar, sin medir, sin comprobar o no cuadran, y de las
  partidas medidas a mano.
- **La skill «medir-planos»** (`src/agente/medir-planos.md`) va en el plugin junto a
  la general y sale también por `guia` con `tema: "medir-planos"`: el orden de trabajo
  (inventario, criterios en una ronda, plan, aprobación, medir, comprobar, sensatez,
  informe) y las trampas del CAD. Es §9, con las herramientas que hay.
- **En la app,** las filas del plan salen en «Qué medir» bajo su partida, con su
  estado, su botón de aprobar y el de aprobar todas. Las que no tienen partida, en un
  grupo aparte.
- **El diario** lleva la medida y el resultado de cada operación: la app repite el
  lote sin tener el dibujo y llega al mismo estado.

Lo que queda para después:

- **Medir una fila desde la app:** que el técnico pinche una fila y la mida él con su
  consulta (hoy lo hace el agente, o el técnico con Iguales, sin fila).
- **Crear y editar filas en la app.** Hoy el técnico aprueba y quita; proponer es del
  agente.
- **El diccionario de la oficina** (bloque → partida), que es de C3.
- **Las zonas con nombre,** para que una fila diga «Nave norte» y no una caja.

### B1 hecho (2026-11-27)

Solo lee: no escribe nada en la obra ni cambia el esquema.

- **El lector,** copiado de Concreta FEM a `src/vendor/cad/` (con su `VENDOR.md` y la
  licencia de ACadSharp). Sin cambios respecto al origen.
- **`src/core/cadDibujo.ts`:** de las entidades a un dibujo listo para medir.
  - Funde las referencias externas (`fundirXrefs`), con el nombre de la referencia
    delante de sus capas y sus bloques, como en AutoCAD.
  - Expande los bloques, también los anidados. Cada inserción se sitúa por el centro
    de su geometría. Entiende el giro, la escala y el espejo.
  - Longitud y área exactas de líneas, arcos, círculos y polilíneas con arcos.
  - Las hojas: los marcos de la capa `formato` o, si no hay, los rectángulos con
    proporción de papel. Con la tira del cajetín y el título.
  - Las unidades, por el tamaño de los marcos o de las cotas. Si es una suposición, lo
    dice (`seguro: false`).
- **`src/core/cadMedir.ts`:** `inventario`, `medir` y `buscarTextos`.
  - `medir` cuenta bloques o mide longitud, área o perímetro, por capa, bloque, hoja y
    zona, y da cada elemento con su posición.
  - En las áreas, el nombre y la superficie escritos dentro del recinto, y si no cuadran.
  - Lo de dentro de otros bloques (la leyenda, una planta pegada) no se cuenta: sale
    aparte y entra con `contenedores`.
  - `agrupar` dice cuántos grupos hay de 1, de 2 y de 3 (bases dobles y triples).
- **El MCP:** `planos`, `plano_inventario`, `plano_textos` y `medir`, y la sección
  «Los planos en DWG o DXF» de la guía. El plano se da por su ruta: todavía no hace
  falta que esté en la obra.
- **Pruebas:** 59 con dibujos escritos a mano, y una con los DWG reales de
  `ej mediciones/` (fuera de git; sin la carpeta se salta). Con ellos:
  - los once se leen, en metros, y las referencias externas se cargan;
  - el solado sale a 137,13 m² (la medición real dice 137,07);
  - la hoja de electricidad da los bloques contados en E0.

Lo que queda para más adelante:

- **Los bloques pegados sin nombre** se marcan (`sinNombre`), pero no se resuelven
  solos: el agente lee la leyenda con `plano_textos` o pregunta.
- **Los sombreados** siguen sin leerse, y los **bloques dinámicos** salen sin nombre.
- **Zonas dentro de una hoja** (dos viviendas en la misma planta): hoy solo con `dentro`.
- **La cantidad la escribe el agente** con `agregar_lineas`, copiándola de `medir`. Que
  la escriba el motor, con su origen, es B2.

### B2 hecho (2026-11-27)

La cantidad ya no la copia el agente: la escribe el motor, y la línea guarda de dónde
sale.

- **La operación `medir_en_plano` de `editar`.** El agente da la partida, el plano y la
  consulta. Quien aplica el lote lee el dibujo, mide y le pega la medida a la
  operación, como hace `copiar_de_base` con la partida de la base. El agente no puede
  pasar la medida: se rechaza.
- **El origen de la línea** (`OrigenCad`, `tipo: 'cad'`): el dibujo (nombre, ruta desde
  la carpeta de la obra y huella), la consulta, las unidades, qué parte de la medición
  es (el total, una hoja o un elemento), lo medido y los handles.
- **El desglose:** `total`, `hoja` o `elemento`. Una línea por estancia sale con
  `elemento`, con el nombre escrito dentro del recinto.
- **Las casillas las decide la forma de medir de la partida,** con la misma tabla que el
  visor de PDF (`TABLA_MEDIDA`). Lo que el plano no da (la altura del tabique, el
  espesor) lo da el agente en `fijas` o en `factor`; si falta, no se escribe y se dice
  cuál. Una superficie en una partida de largo × ancho la pasa a «Superficie directa».
- **Las unidades.** Si el dibujo no las da seguras, una longitud o una superficie no se
  escriben hasta que el técnico las dice (`unidades`). `medir` también las admite.
- **«Propuesta».** Las líneas cuentan en el presupuesto, pero salen marcadas («?»). El
  técnico las da por buenas en la app, una a una o todas las de la partida, y es un paso
  de deshacer. El agente no puede. `validar` dice cuántas quedan y cuáles se han
  retocado a mano.
- **En la app,** el marcador de la línea dice el dibujo, la consulta y lo medido. Se ve
  aunque el visor de planos esté apagado. No hay «Ver en plano»: eso es C1.
- **`remedir`** vuelve a lanzar las consultas guardadas y dice qué cambió, línea a
  línea, y las hojas o recintos nuevos. Con `plano`, sobre otro dibujo: es «comparar
  revisiones». Solo lee.
- **El diario** lleva la medida, así que la app repite el lote sin tener el dibujo.
- **`partida`** dice ahora la forma de medir de la partida y el origen de cada línea.

Decisiones que se tomaron al hacerlo:

- **El esquema no sube de versión.** Una app que no conozca el origen CAD lo trata como
  «procedencia ilegible»: lo conserva y no toca los números (la regla de
  `core/planoDatos`). Así el agente no tiene que pedir `subirVersion`.
- **El dibujo no entra en la obra todavía.** La línea guarda su ruta y su huella; el
  plano como `PlanoMeta` de `tipo: 'cad'` llega con el visor (C1).
- **La ruta es relativa a la carpeta de la obra.** Si el dibujo está en otro disco no se
  guarda (una ruta absoluta lleva el nombre del usuario y la obra viaja), y `remedir`
  pide el plano.
- **El lector de DWG no entra en la app:** la consulta y sus tipos van aparte
  (`core/cadConsulta`), sin el lector.

Probado con el DWG real del proyecto único, por el MCP empaquetado: 15 líneas de
solado (una por estancia, 154,33 m² con el patio y la terraza) y 31 enchufes en la hoja
de electricidad, con el aviso del de la leyenda. `remedir` da las dos medidas iguales.

Lo que queda:

- **Cambiar la forma de medir de una partida** desde el agente. Hoy, si una superficie
  no encaja en una partida de volumen, se dice y lo cambia el técnico en la app.
- **Las zonas** dentro de una hoja (dos viviendas en una planta) siguen yendo con
  `dentro`, a mano.
- **Aplicar un `remedir`** es borrar las líneas y volver a medir: no hay una operación
  que actualice las líneas que cambiaron.
- **No está probado desde Claude como cliente,** en una conversación de verdad, ni
  visto el marcador en un navegador (sí con sus pruebas de componente).

### C1 hecho, primera parte (2026-11-27)

El DWG o el DXF se adjunta como un plano más y se ve en el visor de siempre.

- **Otro motor de documento, no otro visor.** El visor consume un contrato
  (`pdfTipos`): páginas, pintar una región, textos. `features/planos/cadDoc` lo cumple
  con el lector de `vendor/cad`. Todo lo demás (zoom, herramientas, capa de medidas,
  borradores) es el mismo código.
- **Cada hoja es una página en puntos de papel** (`core/cadPagina`): una hoja de 38,5 m
  a 1:100 es una página de 385 mm. Así la precisión de los puntos y los límites de zoom
  valen igual que en un PDF.
- **La escala sale del dibujo.** La «1:N» es la del papel normal que cuadra con el
  marco y, si cuadran varias, la que diga el cajetín (lee también «1.100»). Las páginas
  llegan calibradas al adjuntar. Es lo que pedía §3.2, punto 8.
- **Si las unidades son una suposición,** el plano llega sin escala y se calibra con una
  medida conocida, como un PDF.
- **Se mide con las herramientas de siempre** y las líneas son las de siempre
  (`OrigenPlano`): no hace falta otro tipo de origen para lo que mide el técnico.
- **Las capas** se encienden y se apagan desde la barra (buscador, «Todas», «Ninguna»).
  Las apagadas o congeladas en el dibujo empiezan ocultas. No se guarda en la obra.
- **Las líneas del agente salen marcadas.** Una línea con `OrigenCad` se casa con el
  plano adjunto por su huella (o por el nombre del fichero, si es otra versión). El
  visor pinta lo que contó, con el número de la línea y la «?» de propuesta, y el
  marcador del presupuesto ofrece «Ver en plano», que va a la hoja y lo encuadra.
- **`PlanoMeta.tipo: 'cad'`,** sin subir la versión del esquema: una app que no lo
  conozca deja el plano opaco, como manda `core/planoDatos`.
- **Los bytes van con su extensión** en la carpeta de la obra y en la copia .zip
  (`planos/<huella>.dwg`), decidida por la firma del fichero (`core/planoTipo`).
- **El lector va en un chunk aparte:** se carga la primera vez que se abre un dibujo.

Probado en el navegador con los DWG reales:

- el del proyecto único se adjunta, sale a 1:100 con sus 14 hojas y sus títulos, y las
  15 estancias que midió el agente salen marcadas en la hoja de la planta;
- apagar una capa repinta el plano sin ella;
- el de 9,3 MB se abre en 0,4 s y se pinta en 9 ms, así que el worker puede esperar.

### C1 hecho, segunda parte (2026-11-27)

Medir sobre el dibujo sin dibujar, y que los puntos caigan en él.

- **El imán** (`features/planos/cadIman`). Al medir o calibrar, el punto es el del
  dibujo al que engancha el cursor: un extremo o un vértice, un cruce, el punto medio de
  una recta, el centro de un arco y, si no hay nada mejor, el trazo más cercano. Una
  marca dice cuál. Engancha a 10 px y lo de las capas ocultas no cuenta. Va también con
  el cursor de teclado y al arrastrar un vértice. Se apaga con su botón o con la I.
  - Los segmentos y los puntos de cada hoja van en una rejilla, que se monta la primera
    vez que se mide en ella: solo se miran los de alrededor del cursor.
  - El lienzo no sabe de CAD: recibe una función `iman`. El día que el PDF saque sus
    tramos (`trazados()`, §3.1), le vale el mismo código.
- **Iguales** (`features/planos/igualesCad`, tecla G) es contar iguales y la longitud
  por selección en una sola herramienta. Se pincha algo del dibujo:
  - un **símbolo** (un bloque): cuántos hay, en todas las capas o solo en la suya;
  - una **línea**: lo que miden las de su capa;
  - un **recinto** (una polilínea cerrada): su superficie o su contorno, con una línea
    por recinto y el nombre que lleva escrito dentro.
- **Dónde se busca:** en la hoja, en todo el dibujo (una línea por hoja) o en una
  **zona**, que se marca con dos clics. Es la manera de dejar fuera la leyenda.
- **Lo que se va a medir sale marcado** antes de añadirlo, y la franja dice cuánto es
  («31 × ENCH16», «42,30 m · 12 tramos de TABIQUE»).
- **Es el motor del agente.** Lo pinchado se vuelve una consulta (`core/cadConsulta`),
  la mide `core/cadMedir` y las líneas las hace `core/cadLineas`, con su `OrigenCad`.
  La línea guarda con qué se midió, sale marcada como las del agente y `remedir` la
  repite. La diferencia: no es una propuesta, porque el técnico la hace viéndola.
- **Las dimensiones fijas** (la altura que multiplica, el largo de cada unidad) se piden
  en la franja con los mismos campos que las herramientas de dibujar.
- **Lo de dentro de un bloque:** pinchar la línea de un símbolo elige el símbolo. Si lo
  pinchado está dentro de una planta pegada como bloque, la consulta lleva ese bloque
  en `contenedores` y cuenta también lo de dentro.
- **Sin unidades seguras,** una longitud sale de la escala con la que se calibró la
  página, si da metros, centímetros o milímetros. Si no, se dice y no se mide.
- **`remedir` encuentra el dibujo** de estas líneas en `planos/<huella>.dwg` cuando la
  obra está en carpeta: no llevan ruta, porque en el navegador no la hay.

Lo que queda, fuera de C1:

- **Los sombreados, las imágenes y las referencias externas** no se pintan. Para las
  referencias hay que poder adjuntar varios ficheros a un plano.
- **Las zonas con nombre** dentro de una hoja (hoy la zona es de una medida).
- **Quitar un elemento suelto** de lo marcado (`fuera`), en vez de marcar una zona.
- **Las capas ocultas no se recuerdan** al cerrar el plano.
- **El imán en un PDF:** falta sacar sus tramos (§3.1).

### C2 hecho (2026-11-27)

Lo de §3.4, puntos 1 y 5, sin cambiar el esquema.

- **«Qué medir»** (`features/planos/QueMedirPanel`): un lateral dentro de Planos, a la
  izquierda del plano, con las partidas de la obra por capítulos y en el orden del
  presupuesto. Se abre con un botón de la cabecera y se acuerda de si estaba abierto.
  - **Las filas son las partidas,** no las de un plan de medición: ese plan (lo del
    plano que mide cada fila, la cantidad aproximada, «comprobada») es de B3 y sube el
    esquema. Cuando exista, enriquece estas filas; el panel no cambia de sitio.
  - **El estado sale de la obra** (`features/planos/queMedir`, puro): pendiente (sin
    cantidad), por revisar (tiene propuestas del agente) o medida. «Medida a mano» si
    ninguna línea sale de un plano, que es lo que `validar` avisará en B3.
  - **Al pinchar una fila** se abre su partida (el visor ya enseña solo sus medidas).
    Si está pendiente queda armada su herramienta, por su forma de medir; en un
    dibujo, Iguales para las que se cuentan. No se arma si la página está sin
    calibrar: pinchar una fila no debe meter al técnico en la calibración.
  - **En un dibujo se encienden las capas** con las que se midió la partida (las de la
    consulta de sus líneas).
  - Filtros (todas, pendientes, por revisar) y un buscador.
- **La revisión** (`features/planos/RevisionBanda`): una banda bajo la cabecera de
  Planos que recorre las propuestas en el orden del presupuesto.
  - Para cada una abre su partida, va a su hoja, encuadra lo que midió y lo deja
    destacado mientras se mira. Es el «Ver en plano» de C1, encadenado.
  - **Dar por buena, Quitar o pasar a otra** sin decidir. También todas las de la
    partida o todas las que quedan, que son un solo paso de Deshacer
    (`acceptCadPropuestas` con varias líneas).
  - Va fuera del visor, que se monta de nuevo al cambiar de plano: la revisión sigue
    aunque la siguiente línea sea de otro dibujo o de uno que no está adjunto (lo
    dice, y se decide con los números).
  - Si la línea se decide en otro sitio (el marcador del presupuesto, un Deshacer),
    la cola se pone al día sola.
  - **«Corregir» no es un botón:** una línea de consulta no tiene vértices que mover.
    Se corrige en el presupuesto (queda «retocada») o se quita y se mide de nuevo con
    Iguales.
- Se entra por «N por revisar», en la cabecera de Planos, o por la fila de una
  partida en «Qué medir».

Lo que queda para después:

- **La bandeja «sin partida»** (medir primero y asignar después, §3.4, punto 2).
- **Las zonas con nombre** y la capa de toda la obra con leyenda (§3.4, puntos 3 y 4).
- **Las filas del plan de medición** y el estado «comprobada» (B3).

### Donde se juntan

1. **C1 · El DWG en el visor.** **Hecho el 2026-11-27** (abajo, «C1 hecho»), en dos
   partes: el dibujo como plano, las capas y el marcado de las líneas del agente; y el
   imán a las entidades, contar iguales y la longitud por selección.
2. **C2 · El panel «Qué medir» y el modo de revisión. Hecho el 2026-11-27** (abajo,
   «C2 hecho»), con las partidas como filas: el plan de medición guardado es de B3.
3. **C3 · Después. Hecho el 2026-11-28** (abajo, «C3 hecho»), salvo el agente sobre
   PDF, que salió del plan en E0:
   - `plano_vista` con imagen;
   - el agente sobre PDF;
   - el diccionario de la oficina;
   - las mediciones derivadas. **Hechas el 2026-11-28** (abajo, «Las mediciones
     derivadas, hechas»);
   - exportar el plano marcado para la DF.

Cada etapa que cambia el esquema (zonas, `tipo: 'cad'`, el origen-consulta, el plan y
la fuente del precio) sube su versión, y el MCP y la app publicada tienen que ir a la
par (`plan-agente-carpeta.md`, D8).

## 11. Decisiones abiertas

- **D1 · Dónde va el plan de medición:** en el `.mediciones.json` (sube el esquema) o
  en `.mediciones/` de la carpeta. Propuesta: en la obra, para que viaje con ella y la
  app lo enseñe.
- **D2 · El código de DWG:** copiado de FEM o un paquete compartido. Propuesta:
  copiarlo ahora y apuntar el commit de FEM de donde sale.
- **D3 · Las imágenes para el agente:** generar PNG en Node (con un rasterizador como
  resvg-wasm), o dejar la verificación visual al técnico en la app. Propuesta:
  dejarlas para C3. Con el origen-consulta, la comprobación por otro método es
  numérica y no las necesita; la vista sirve sobre todo al técnico, que ya la tiene.
- **D4 · Medir sin escala:** propuesta, no (§3.2).
- **D5 · La base de la empresa:** si existe, es la primera del orden de §7.1.
- **D6 · El alcance de la Etapa A:** dejaba fuera «DWG/DXF» y «medición automática con
  IA». Este plan lo amplía de forma explícita.
- **D7 · Qué IA mide:** propuesta, solo el agente del MCP (Claude). El asistente de
  dentro de la app (Gemini `flash-lite`) no mide sobre planos, por lo que dice el
  análisis de `TODOS.md`.
- **D8 · Por qué camino se empieza.** Tras E0, la propuesta es empezar por el DWG: B1
  (el lector y el inventario) y, enseguida, C1 (el DWG en el visor). Del camino A,
  solo lo barato: leer «1.100» en el cajetín, la regla y el imán.

## 12. Riesgos

- **Los DWG de la oficina no sirven para contar:** todo en la capa 0, bloques
  explotados, símbolos dibujados con líneas. Es el riesgo mayor del camino B, y por
  eso E0 va primero.
- **Los bloques dinámicos** salen sin nombre hasta que el lector lea los datos
  extendidos. Son corrientes en dibujos modernos (puertas, luminarias).
- **Los DWG de otros programas** (BricsCAD, ZWCAD, exportados desde Revit). Es el mismo
  riesgo que en FEM.
- **PDF exportados de cualquier manera:** muros sin cerrar, sombreados como imagen,
  textos partidos por letras o páginas ráster. Cada herramienta nueva tiene que decir
  «aquí no puedo» en vez de dar un número malo.
- **Cotas que mienten.** Hasta un 5 % de los textos de cota no cuadran con su línea. La
  escala automática toma el grupo dominante, no una sola cota.
- **Las páginas pesadas:** sacar e indexar los tramos tiene que ir en el worker y no
  bloquear el visor.
- **Un agente que se cree el inventario.** Por eso «comprobada» la pone el motor y hay
  un modo de revisión.
- **El coste en tokens** de los subagentes y las comprobaciones. Como dice el vídeo, es
  menor que una medición mal hecha, pero hay que decírselo al técnico.

## 13. Repaso contra el código (2026-11-27)

Lo que la primera versión de este plan decía mal o no decía:

1. **«El adaptador ya da los trazados»: no.** Solo está declarado. Ahora es la base
   del camino A (§3.1).
2. **«Detectar la escala del cajetín» se daba por nuevo: ya existe.** Y en los planos
   reales de prueba el cajetín no tiene texto. La escala tiene que salir de las cotas,
   y ese emparejado ya funciona en una prueba (§3.2).
3. **«Una sola escala por plano»: no vale.** Un PDF real lleva páginas a 1:100 y a
   1:150. Se cambia por «cada página se calibra sola» (§3.2, punto 4).
4. **«Medir sin escala»: retirado.** Pedía un estado nuevo en el esquema para algo que
   la escala automática hace innecesario.
5. **Faltaba el requisito de la carpeta.** El MCP solo ve los planos de una obra en
   carpeta (§8).
6. **Faltaba lo que el lector de DWG no lee:** sombreados en DWG, datos extendidos
   (bloques dinámicos) y espacio papel (§1 y §4). Y que por eso las zonas son
   obligatorias en un DWG (§3.4).
7. **El agente podía darse por bueno a sí mismo.** Ahora «comprobada» la pone el
   motor (§6).
8. **El agente llegaba en la sexta etapa.** Ahora hay una prueba previa con planos
   reales y dos caminos independientes; el agente se puede probar sobre un DWG en B1
   (§10).
9. **Recinto con un clic y contar iguales en PDF estaban como seguros.** Pasan a
   depender de E0.
10. **No decía qué IA mide** (el agente del MCP o el asistente de la app). Es D7.
