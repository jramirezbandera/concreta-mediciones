# Plan · Medir sobre planos, para el técnico y para el agente

> **Fecha:** 2026-11-27. **Estado:** propuesta para discutir. Nada decidido ni hecho.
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

## 1. Lo que hay hoy

- **Visor de PDF** (Etapa A de `docs/plan-medir-planos-pdf.md`, en producción):
  - calibrar por página (la escala del plano o una cota, con otra cota de comprobación);
  - cuatro herramientas: longitud, superficie, rectángulo y recuento, con dimensiones
    fijas y restar;
  - cada medida entra como una línea con su `origen` (plano, página, puntos y
    calibración); desde la línea se vuelve con «Ver en plano»;
  - recalcular al recalibrar, revisiones del plano, borradores y «Añadir también a…».
- **Etapa B pendiente:**
  - imán a la geometría vectorial (el adaptador ya da los `trazados`);
  - capa de toda la obra con leyenda;
  - editar vértices;
  - PNG/JPG como plano.
- **El agente (MCP `concreta-mediciones`, `src/agente`):**
  - herramientas `obra`, `resumen`, `arbol`, `partida`, `buscar`, `buscar_base`,
    `validar`, `editar`, `seleccion` y `abrir_app`;
  - la guía (`src/agente/guia.md`) dice hoy: «Medir sobre el plano calibrado lo hace el
    técnico en la app»;
  - `editar` no puede tocar el descompuesto de una partida: solo `set_precio`, que fija
    el precio y se salta el descompuesto.
- **El análisis de IA sobre planos** de `TODOS.md` (2026-10-20). Sigue valiendo: la IA
  señala y el código mide. Nunca capturas y clics por píxeles.
- **Concreta FEM** lee DXF (`src/dxf/lector.ts`) y DWG de R14 a 2018 (`src/dwg/`,
  portado de ACadSharp, MIT), sin dependencias. `aplanarDxf` deshace los `INSERT` en
  líneas para dibujarlos. Para contar eso pierde lo que hace falta: el nombre del
  bloque, su punto y sus atributos. Además se salta los sombreados (`HATCH`).

## 2. Principios

1. **El número lo da el motor, nunca se teclea.** Ni el agente ni el asistente escriben
   una cantidad medida. Piden una medida (una consulta o unos vértices) y es el código
   el que mide y escribe la línea. Es la misma regla que FEM («No produces ningún número
   de cálculo»).
2. **Cada línea dice de dónde sale:** plano, entidades o vértices, y la consulta.
   Marcarla en el plano es pintar ese origen.
3. **Lo que hace el técnico y lo que hace el agente es lo mismo.** Las mismas
   herramientas, las mismas líneas y el mismo origen. El técnico revisa lo del agente
   pinchando la línea, igual que lo suyo.
4. **Primero se elige la partida, luego se mide.** La unidad de la partida de base dice
   qué se mide (ud → recuento, m → longitud, m² → área), y su descripción suele traer el
   criterio de medición.
5. **Lo que pide el técnico se reduce a decidir.** La escala, las capas, las zonas y las
   partidas se le proponen. Él dice «sí» o corrige.

## 3. El modo plano en la app (lo primero)

Es lo que más pidió el usuario y sirve con o sin agente.

### 3.1 La escala, sin lío

Hoy el técnico tiene que entender estos conceptos:
- la escala del plano;
- la cota de calibración y la cota de comprobación;
- la desviación en %;
- «ajustada» y «no cuadra»;
- una calibración por página y «Copiar escala» a otras páginas;
- recalcular al recalibrar.

La propuesta es que **la escala se proponga sola y se compruebe a la vista:**

1. **Detectarla.** Se lee el cajetín («E 1:100», «ESCALA 1/50», con `core/planoTexto`)
   y se mira el tamaño del papel. Si sale, el visor abre la página ya con «Escala 1:100
   (del cajetín)» y un botón de Cambiar. Sin pedir nada.
2. **Comprobarla sola, siempre que se pueda.** En un PDF vectorial de CAD las cotas
   son un texto («3,20») junto a una línea con flechas. Se buscan dos o tres y se
   comparan con la escala:
   - si cuadran, se ve «✓ comprobada con 3 cotas del plano»;
   - si no, se ve un aviso con una sola pregunta (abajo).
   El técnico no marca cotas salvo que quiera.
3. **Una regla en el plano en vez de porcentajes.** Una barra de 1 m y de 5 m dibujada
   a la escala activa, que se puede arrastrar junto a una puerta o un pasillo. Se ve al
   momento si la escala está bien. Sustituye a la «cota de comprobación» como concepto.
4. **Una sola escala por plano** por defecto, para todas las páginas iguales en tamaño
   y escala del cajetín. Una página distinta solo se pregunta cuando de verdad lo es.
5. **Una sola pregunta cuando no cuadra:** «El cajetín dice 1:100, pero las cotas dan
   1:105. Probablemente el PDF se imprimió ajustado a la página. ¿Uso 1:105?».
   Sin porcentajes en pantalla; el detalle, en «Más».
6. **Sin escala, se mide igual.** Si no hay cajetín ni cotas, el primer clic con una
   herramienta pide en el sitio: «Marca una medida que conozcas (una puerta, una cota)».
   Las medidas de una página sin escala no quedan bloqueadas. Se guardan en unidades
   de página y cuentan cuando haya escala; el modelo ya recalcula al recalibrar.
7. **En un DWG/DXF no hay escala.** Las unidades son reales (`$INSUNITS`). Solo se
   comprueba que no estén en mm o en cm cuando deberían ser m, con la anchura de una
   puerta o de un bloque de puerta.

### 3.2 Herramientas

Por orden de lo que ahorran:

1. **Imán a la geometría** (Etapa B, 1): a vértices, a puntos medios, a la arista más
   cercana y a intersecciones. En DWG, a las entidades. Es lo que hace que medir sea
   exacto sin zoom.
2. **Recinto con un clic.** Se pincha dentro de una habitación y salen su área y su
   perímetro, usando la región cerrada que la rodea (el contorno de los muros, o una
   polilínea cerrada o un sombreado en DWG). Es lo que más trabajo ahorra en solados,
   falsos techos, pinturas y rodapiés. Si el plano trae un texto de superficie
   («SALÓN 24,30 m²»), se compara y se avisa si no cuadra.
3. **Contar iguales.** Se pincha un símbolo y salen todas sus copias:
   - en un DWG, el mismo bloque (en esa capa o en todas);
   - en un PDF vectorial, el mismo trazado repetido.
   Se puede limitar a una zona y excluir la leyenda y el cajetín.
4. **Longitud por selección** (DWG): todas las líneas de una capa, o las de una zona.
   Para tabiquería, rodapié, canalizaciones o cerramiento. Con «× altura» para pasar a
   m² (la forma `longitudPorFactor` ya existe).
5. **Editar vértices** (Etapa B, 3), mover un punto después de medir. Imprescindible
   para corregir lo que propone el agente.
6. **Ortogonal con Mayús, y teclear una longitud** mientras se dibuja.

### 3.3 Flujo

Hoy hay que abrir una partida antes de medir («Abre una partida para medir»), con lo
que medir obliga a ir y volver entre el presupuesto y el plano.

1. **El panel «Qué medir»** a un lado del visor: las filas del plan de medición (§6).
   Al pinchar una fila pasa todo esto:
   - se activa su partida;
   - se elige su herramienta (por la unidad);
   - se enciende su capa (en DWG);
   - se ven en el plano solo sus medidas.
   Cada fila lleva su estado: pendiente, medida o comprobada. Es la lista del vídeo,
   para el técnico y para el agente.
2. **Medir primero y asignar después,** como alternativa: las medidas van a una
   bandeja «sin partida» y se asignan después, con `SelectorPartida`, que ya existe.
3. **Zonas.** Se marcan una vez (plantas, recintos, «Nave norte») o se toman de los
   textos de recinto del plano. Cada medida lleva su zona en el comentario
   («P1 · Salón»), sin teclear nada. Esto también sirve para certificar por zonas y
   para que el agente reparta los recuentos grandes.
4. **Capa de toda la obra con leyenda** (Etapa B, 2): un color por partida, encender y
   apagar por partida, y «solo esta partida». Es el marcado del vídeo.
5. **Revisar lo propuesto.** Las líneas que mete el agente llevan «propuesta, sin
   revisar». Un modo de revisión las recorre una a una en el plano: Aceptar, Corregir
   (editar vértices) o Quitar. Un Deshacer por lote.

## 4. DWG y DXF como plano

- **El lector.** Se copian `src/dwg` y `src/dxf` de Concreta FEM, como hizo FEM con
  ACadSharp: son puros y sin dependencias. Con su `NOTICE`.
- **Un inventario aparte de `aplanar`.** Sale del `Dxf` leído, sin tocar `aplanar`,
  que tiene sus oráculos. Da:
  - los **bloques**: el nombre, las inserciones (handle, punto, giro, escala y capa),
    los atributos y los anidados;
  - por **capa**: la longitud de líneas y arcos, y las polilíneas cerradas con su área
    y su perímetro;
  - los **sombreados** (`HATCH`) con su contorno y su área;
  - los **textos** con su posición y su altura;
  - las **cotas**, con su valor.
- **En el visor**, el plano CAD se dibuja con sus capas (encender y apagar) y con el
  imán a las entidades. Va en el almacén de planos por huella, como un PDF. El
  esquema añade `tipo: 'cad'` a `PlanoMeta`.
- **El PDF vectorial sigue,** porque es lo que llega en la mayoría de obras. Recinto
  con un clic y contar iguales se hacen sobre sus trazados; solo es más difícil que en
  el DWG.

## 5. La línea guarda la consulta

Una medición de CAD (y, cuando se pueda, de PDF) guarda en su `origen`:
- la **consulta**: «bloques `LUM-*` · capa E-ALUMBRADO · dentro de la zona Nave
  Norte · fuera de la leyenda»;
- y el **resultado**: los handles que encontró y la cantidad.

Con eso:
- **marcar** es resaltar esos handles;
- **una revisión del plano** (Rev. B) vuelve a lanzar la consulta y dice qué cambió,
  con lo que se hace «Comparar revisiones», que estaba aplazado;
- **el agente no escribe cifras.** Una operación `medir_en_plano` de `editar` recibe
  la consulta, y el motor mide y escribe las líneas, repartidas por zona.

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
- `validar` avisa de las filas pendientes y de las líneas medidas sin origen.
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
- **`buscar_base` para recursos sueltos** (oficial 1.ª, placa de yeso), no solo
  partidas. No está comprobado si ya lo hace.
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

| Herramienta | Qué da |
|---|---|
| `planos` | Los planos de la obra (PDF y CAD), sus páginas, la escala y las zonas |
| `plano_inventario` | Bloques, capas, sombreados, textos y cotas de un plano CAD; en PDF, textos y recintos |
| `plano_recintos` | Regiones cerradas con su área, su perímetro y el texto de dentro |
| `plano_textos` | Buscar textos con su posición (recintos, etiquetas, cuadros) |
| `medir` | Lanza una consulta y da la cantidad, los handles y el reparto por zona, sin escribir nada |
| `editar` → `medir_en_plano` | Lo mismo, pero escribe las líneas con su origen, marcadas «propuesta» |
| `plan_medicion` | Leer y cambiar el plan (filas y estados) |
| `plano_vista` | Una imagen del plano con solo lo marcado de una partida o de una fila, para verificar (D3) |
| `seleccion` | Además, lo que el técnico tiene elegido en el plano |

## 9. Las buenas prácticas (una skill nueva, «medir-planos»)

1. **Inventario → plan → aprobación → medir → verificar → revisión final.** No se mide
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
6. **Verificar cada fila con otro método:**
   - los bloques frente a las etiquetas de texto o frente al cuadro (de luminarias, de
     carpinterías o de superficies);
   - un subagente nuevo, con solo esa fila y su vista, si el cliente lo permite.
7. **Sensatez:** ratios (luminarias/m², ml de tabique/m² de planta, rodapié frente a
   perímetro de solado) y el 80/20 de lo que más pesa en el PEM.
8. **Revisión final** con una instrucción mínima: los planos y el presupuesto, nada más.
9. **Al acabar, el informe para el técnico:** qué se ha medido y de dónde, qué se ha
   supuesto, qué no cuadra y qué queda.

La regla 2 de `src/agente/guia.md` cambia: el agente también mide, pero solo con
`medir`.

## 10. Etapas

1. **E1 · La escala y el flujo** (sin agente, el usuario lo nota ya):
   - la escala detectada y comprobada sola, la regla y una escala por plano;
   - medir sin escala;
   - el imán;
   - editar vértices.
2. **E2 · Recinto con un clic y contar iguales en el PDF vectorial,** y las zonas.
3. **E3 · DWG/DXF como plano:** el lector copiado, el inventario, el visor con capas,
   el imán a entidades y la longitud por selección.
4. **E4 · Origen-consulta y marcado:**
   - la capa de toda la obra con leyenda;
   - «propuesta, sin revisar» y el modo de revisión;
   - volver a lanzar la consulta con una revisión del plano.
5. **E5 · El plan de medición:** el panel «Qué medir», la fuente del precio y las
   operaciones de descompuesto.
6. **E6 · El MCP y la skill:** las herramientas de §8, `medir_en_plano` y la guía de
   §9.
7. **E7 · Después:**
   - `plano_vista` con imagen;
   - el diccionario de la oficina;
   - las mediciones derivadas;
   - exportar el plano marcado para la DF.

## 11. Decisiones abiertas

- **D1 · Dónde va el plan de medición:** en el `.mediciones.json` (sube el esquema) o
  en `.mediciones/` de la carpeta. Propuesta: en la obra, para que viaje con ella y la
  app lo enseñe.
- **D2 · El código de DWG:** copiado de FEM o un paquete compartido. Propuesta:
  copiarlo ahora y apuntar el commit de FEM de donde sale.
- **D3 · Las imágenes para el agente:** generar PNG en Node (con un rasterizador como
  resvg-wasm), o dejar la verificación visual al técnico en la app. Propuesta:
  generarlas, porque es la mitad de la gracia de las verificaciones.
- **D4 · Medir sin escala:** dejar medir y guardar en unidades de página hasta que la
  haya, o seguir pidiéndola antes. Propuesta: dejar medir.
- **D5 · La base de la empresa:** si existe, es la primera del orden de §7.1.
- **D6 · El alcance de la Etapa A:** dejaba fuera «DWG/DXF» y «medición automática con
  IA». Este plan lo amplía de forma explícita.

## 12. Riesgos

- **PDF exportados de cualquier manera:** muros sin cerrar, sombreados como imagen o
  textos partidos por letras. El recinto con un clic tiene que fallar con un aviso, no
  con un área mala.
- **Los DWG de otros programas** (BricsCAD, ZWCAD, exportados desde Revit). Es el mismo
  riesgo que en FEM.
- **Un agente que se cree el inventario:** si la oficina no usa bien las capas, la
  consulta cuenta lo que no es. Por eso está la verificación por otro método y el
  modo de revisión.
- **El coste en tokens** de los subagentes y las verificaciones. Como dice el vídeo,
  es menor que una medición mal hecha, pero hay que decírselo al técnico.
