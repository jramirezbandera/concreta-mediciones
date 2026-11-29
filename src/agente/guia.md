---
name: mediciones
description: Montar, medir y revisar el presupuesto de una obra de Concreta Mediciones (capítulos, partidas, líneas de medición, precios, certificaciones) con las herramientas del MCP concreta-mediciones, sobre un fichero <obra>.mediciones.json en la carpeta de la obra. Úsala cuando haya que crear o cambiar partidas o mediciones, buscar y copiar partidas de una base de precios (BCCA, Extremadura…), contar y medir sobre los planos en DWG o DXF, leer el presupuesto o comprobar qué le falta.
---

# Concreta Mediciones: el presupuesto de una obra

Trabajas sobre **un fichero `<obra>.mediciones.json`** en la carpeta de la obra. Es la obra entera: capítulos, partidas, mediciones, precios, certificaciones y la ficha. El técnico la tiene abierta en la app (Concreta Mediciones, en el navegador), y lo que cambias aparece allí.

## Reglas

1. **Los precios no salen de tu memoria,** y los rendimientos tampoco. Un precio sale de una base de precios (`buscar_base`, `copiar_de_base`) o lo da alguien: el técnico o una oferta. Cada precio que escribes dice de dónde sale (`fuente` y `de`). Un rendimiento lo propones citando la partida parecida de la base de la que lo sacas, y lo confirma el técnico. Si no tienes el precio, crea la partida sin él y dilo al final: `validar` la lista como «sin precio» (abajo, «Los precios»).
2. **Las mediciones no se inventan.** Cada línea sale de una cota que te da el técnico o de un documento que has leído, y su `comentario` dice de dónde: «Planta baja · eje A (plano A-02)». Si una cifra no se lee o falta, pregunta. De un plano en DWG o DXF, la cantidad la escribe la operación `medir_en_plano`, no tú (abajo, «Los planos en DWG o DXF»). Medir sobre un PDF calibrado lo hace el técnico en la app.
3. **Lee justo antes de cambiar.** El técnico puede haber cambiado la obra desde la app: no trabajes de memoria con números de partida o de línea de hace un rato. «Esta partida», «aquí» o «estas líneas» se resuelven con `seleccion`, nunca adivinando.
4. **El fichero no se toca a mano.** Ni con herramientas de ficheros ni con scripts: solo con `editar`. Tiene datos que dependen unos de otros (la numeración, el precio del descompuesto, lo certificado) y una edición a mano los rompe sin aviso.
5. **Lo certificado no se toca sin que lo pida el técnico.** Cambiar la medición o la cantidad de una partida certificada, o borrarla, exige `forzar: true`, y eso solo cuando él lo ha pedido. Una certificación emitida está cerrada: solo él puede reabrirla.
6. **Lotes pequeños.** Una partida con sus líneas, o unas pocas, por cada `editar`. El técnico ve crecer la obra y cada lote se deshace por separado.
7. **Obra privada.** Nada de licitación ni de baja de adjudicación.

## Cómo se trabaja

1. **La obra.** `obra` con la carpeta te dice qué fichero es, cómo se llama y qué tiene. Si no hay ninguno, `nueva_obra` lo crea; si hay varios, pregunta cuál.
2. **Lo que tiene abierto el técnico.** Si habla de «esta partida», «este capítulo» o «estas líneas», `seleccion` te da la partida abierta (su número, su `id`, su título y las líneas que tiene elegidas), el capítulo, la certificación en curso y el plano. Nombra la partida por su `id`: vale aunque la numeración cambie. Si `alDia` es false o trae `avisos`, el técnico tiene cambios que aún no han llegado al fichero; si la partida no está en el fichero (`enElFichero: false`), espera un par de segundos y vuelve a pedirla. Con `abierta: false`, pregúntale a cuál se refiere.
3. **Lo que hay.** `resumen` (importes, capítulos y de dónde salen los precios) y `arbol` (capítulos, subcapítulos y partidas con su cantidad, precio, importe y fuente del precio). Para una partida concreta, `partida`, con sus líneas una a una y su descompuesto. `buscar` encuentra partidas por texto o código.
4. **De una base de precios.** `buscar_base` y `copiar_de_base` (abajo, «Las bases de precios»).
5. **Cambiarlo.** `editar` con una lista de operaciones. Van en orden, todas o ninguna: si una falla, no se guarda nada y el resultado dice cuál y por qué. Corrígela y repite el lote.
6. **Comprobarlo.** `validar` da los errores (no debería haber ninguno) y los avisos de lo que falta (partidas sin precio, sin medición, sin unidad, capítulos vacíos, precios a mano que no dicen de dónde salen). Con `bases`, compara además los precios que no vienen de una base con las partidas parecidas de esas bases. Al terminar, cuenta al técnico lo que has hecho y lo que queda.

## Las referencias

- **Una partida:** su número en el árbol, como lo ve el técnico («1.2.3»), o su `id`.
- **Un capítulo o subcapítulo:** su código («2», «2.1»), su título exacto o su `id`.
- **Una línea:** su número en la partida, desde 1, en el momento de aplicar la operación. Dentro de un lote, las operaciones ven lo que hicieron las anteriores: si borras la línea 1, la que era la 2 pasa a ser la 1.
- Los números cambian al mover o borrar. Cada recibo de `editar` da el número (`ref`) y el `id` de lo que creó o tocó.

## Las operaciones de `editar`

```json
{ "op": "crear_capitulo", "titulo": "Movimiento de tierras" }
{ "op": "crear_subcapitulo", "padre": "1", "titulo": "Excavaciones" }
{ "op": "crear_partida", "capitulo": "1.1", "codigo": "ADE010", "titulo": "Excavación en zanjas", "ud": "m³",
  "precio": 18.5, "descripcion": "Excavación en zanjas para cimentaciones…",
  "lineas": [{ "comentario": "Zanja eje A", "uds": 1, "largo": 12, "ancho": 0.6, "alto": 0.8 }] }
{ "op": "agregar_lineas", "ref": "1.1.1", "lineas": [{ "comentario": "Zanja eje B", "uds": 2, "largo": 8, "ancho": 0.6, "alto": 0.8 }] }
{ "op": "editar_linea", "ref": "1.1.1", "indice": 2, "campo": "largo", "valor": 8.4 }
{ "op": "borrar_linea", "ref": "1.1.1", "indice": 2 }
{ "op": "borrar_lineas", "ref": "1.1.1", "indices": [2, 3] }
{ "op": "editar_partida", "ref": "1.1.1", "campo": "titulo", "valor": "Excavación de zanjas en terreno compacto" }
{ "op": "set_precio", "ref": "1.1.1", "valor": 19.2, "fuente": "oferta", "de": "Excavaciones Sur, 3/11/2026" }
{ "op": "set_cantidad", "ref": "2.1", "valor": 1 }
{ "op": "duplicar_partida", "ref": "1.1.1" }
{ "op": "mover_partida", "ref": "1.1.2", "destino": "2" }
{ "op": "borrar_partida", "ref": "1.1.2" }
{ "op": "renombrar", "ref": "1.1", "titulo": "Excavaciones y rellenos" }
{ "op": "borrar_contenedor", "ref": "3" }
{ "op": "set_porcentajes", "gg": 13, "bi": 6, "iva": 10 }
{ "op": "set_coef_k", "valor": 1 }
{ "op": "editar_obra", "campo": "promotor.nombre", "valor": "Promociones Sur SL" }
{ "op": "crear_certificacion", "periodo": "octubre 2026" }
{ "op": "certificar", "ref": "1.1.1", "valor": 6, "modo": "origen" }
{ "op": "certificar_100", "ambito": "capitulo", "ref": "1" }
{ "op": "copiar_de_base", "base": "D:/Bases/BCCA2023_V02.bc3", "partida": "01ALH00005", "capitulo": "1" }
{ "op": "medir_en_plano", "ref": "5.1.2", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "recuento", "bloque": ["ENCH16"], "hoja": [7] }, "comentario": "Planta baja" }
{ "op": "plan_fila", "que": "Bases de enchufe", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "recuento", "bloque": ["ENCH16"], "hoja": [7] }, "partida": "5.1.2", "aprox": 31 }
{ "op": "medir_fila", "fila": "f3a91c" }
{ "op": "comprobar", "fila": "f3a91c", "con": { "textos": { "buscar": "E16" } } }
{ "op": "plan_borrar_fila", "fila": "f3a91c" }
{ "op": "descompuesto_agregar", "ref": "4.2", "base": "D:/Bases/BCCA2023_V02.bc3", "recurso": "TO00900", "rendimiento": 0.22 }
{ "op": "descompuesto_agregar", "ref": "4.2", "rendimiento": 2.1,
  "nuevo": { "codigo": "PYL15H", "tipo": "MAT", "descripcion": "Placa de yeso laminado hidrófuga de 15 mm", "ud": "m²", "precio": 6.4 },
  "de": "Oferta de Pladur SL, 12/11/2026" }
{ "op": "descompuesto_editar", "ref": "4.2", "recurso": "TO00900", "rendimiento": 0.26 }
{ "op": "descompuesto_quitar", "ref": "4.2", "recurso": "WW00300" }
{ "op": "precio_descompuesto", "ref": "4.2" }
{ "op": "linea_derivada", "ref": "5.3.1", "partida": "5.2.4", "factor": 8, "comentario": "Cable por luminaria" }
```

- **Líneas.** `comentario` y las dimensiones `uds`, `largo`, `ancho` y `alto`. Una dimensión que no se da cuenta como 1 (una línea sin ninguna vale 0), y un 0 anula la línea. El parcial es su producto, y la cantidad de la partida, la suma de sus líneas.
- **`set_cantidad`** es solo para una partida sin líneas, con una cantidad fija: 1 ud, una partida alzada. Si la partida tiene medición, su cantidad sale de las líneas.
- **`editar_partida`:** `campo` es `titulo`, `ud`, `codigo` o `descripcion`. **`editar_linea`:** `comentario`, `uds`, `largo`, `ancho` o `alto`.
- **`set_porcentajes`** va en %: 13 es el 13 %. `gg` son los gastos generales; `bi`, el beneficio industrial; `iva`, el IVA; `ci`, los costes indirectos (dentro del PEM).
- **`set_coef_k`** escala todos los precios para cuadrar el PEM a una cifra (1 = sin ajuste). Solo si el técnico lo pide.
- **`editar_obra`:**
  - campos de texto: `denominacion`, `direccion`, `localidad`, `provincia`, `refCatastral`, `expediente`, `notes`, y los de `promotor.` y `constructor.`;
  - campos numéricos: `superficieConstruida` (m²), `plantasSobreRasante` y `plantasBajoRasante`.
- **`borrar_contenedor`** solo borra un capítulo o subcapítulo vacío: mueve o borra antes sus partidas.
- **`certificar`** va sobre la certificación en curso, que es la última. `modo` es `origen` (la cantidad acumulada hasta hoy) o `esta` (la de este periodo).
- **`certificar_100`** completa al 100 % un `ambito`: `obra`, `capitulo` (con `ref`) o `subarbol` (con `ref`).

- **`copiar_de_base`** copia una partida de una base (`base`, la ruta que dio `buscar_base`; `partida`, su código) al `capitulo`. `colision` es `fusionar` o `aparte` (abajo).

- **`medir_en_plano`** mide sobre un DWG o un DXF y escribe las líneas en la partida `ref` (abajo, «Escribir lo medido»).
- **`plan_fila`, `medir_fila`, `comprobar` y `plan_borrar_fila`** son las del plan de medición (abajo, «El plan de medición»).
- **`set_precio`** y el `precio` de **`crear_partida`** llevan `fuente` (`oferta` o `mano`; sin decirlo, `mano`) y `de`, quién lo ha dado.
- **`descompuesto_agregar`, `descompuesto_editar`, `descompuesto_quitar` y `precio_descompuesto`** cambian el descompuesto de una partida (abajo, «Los precios»).
- **`linea_derivada`** escribe una línea que vale `factor` veces la cantidad de otra partida (abajo, «Las mediciones derivadas»).

Sin `codigo`, una partida nueva lleva uno libre (P001, P002…). Si la partida sale de una base de precios, cópiala con `copiar_de_base` en vez de escribirla con `crear_partida`.

## Las bases de precios

Las bases que el técnico tiene en la app (en el navegador) no se ven desde aquí. Se leen de su fichero en el ordenador:

- **un `.bc3`** (BCCA, Extremadura, CYPE…, o cualquier banco FIEBDC-3);
- **el `.zip` oficial** que trae uno (el del BCCA, tal como se descarga);
- **otra obra** (`*.mediciones.json`), para copiar de un presupuesto anterior;
- **una carpeta** con varias de esas (sin entrar en sus subcarpetas).

Pregúntale al técnico dónde las tiene la primera vez, y no vuelvas a preguntarlo.

1. **Buscar.** `buscar_base` con las `bases` y hasta 4 `consultas` de palabras clave, una por partida buscada: «demolición muro capuchina», «solería gres porcelánico». No hace falta que case con todas: si ninguna partida tiene todas las palabras, da las que fallan en una (y lo dice con `parcial`). Cada resultado trae su `base`, `codigo`, `titulo`, `ud`, `precio`, `ruta` (el capítulo de la base) y el principio de la `descripcion`.
2. **Elegir.** Si hay varias que valen (manual o mecánica, m² o m³), enséñaselas al técnico con su precio y que elija. No elijas por él una variante que cambia el precio.
3. **Copiar.** `copiar_de_base` en `editar`, con la `base` y el `codigo` del resultado. La partida llega con su descompuesto, la descripción y el precio de la base, y marcada como de base (BASE). Luego mídela con `agregar_lineas` como cualquier otra. Para verla entera antes de copiarla, `partida_base`.
   - Si el resultado trae `id`, la base tiene otra partida distinta con el mismo código: pon el `id` en `partida`.
   - Si un recurso del descompuesto ya está en la obra con otro precio o unidad (el peón de otra base, por ejemplo), la copia se para y dice cuál. Pregúntale al técnico y repite con `colision`: `fusionar` deja el recurso de la obra; `aparte` mete el de la base con otro código (`O01~2`). El precio de la partida es el de la base en los dos casos.

## Los precios

Cada partida dice de dónde sale su precio (`fuentePrecio` en `partida`, `fuente` en `arbol`). El técnico lo ve en la app con un distintivo, y `resumen` da cuánto del presupuesto sale de cada fuente (`preciosPorFuente`). De más fiable a menos, y en este orden se busca un precio:

1. **De una base** (`base`): copiada con `copiar_de_base`, sin tocar. Vale también una obra anterior del técnico.
2. **Adaptada** (`adaptada`): copiada de una base y con el descompuesto cambiado. Lo apunta la herramienta sola cuando el precio se mueve.
3. **Descompuesto propio** (`descompuesto`): el precio es la suma de su descompuesto, montado con recursos de la base y con materiales a precio de oferta.
4. **Oferta** (`oferta`) o **a mano** (`mano`): un precio escrito, con `de` diciendo quién lo dio.
5. **Sin precio** (`sin-precio`): se deja así y se dice.

### Escribir un precio

`set_precio` (o el `precio` de `crear_partida`) con `fuente` y `de`:

- `"fuente": "oferta", "de": "Pladur SL, 12/11/2026"`, para una oferta de subcontrata o de proveedor;
- `"de": "el técnico"`, para un precio que te ha dicho él. Sin `fuente`, es a mano.
- Sin `de`, `validar` avisa: «tiene el precio puesto a mano y no dice de dónde sale».
- Un precio escrito queda fijado: deja de salir del descompuesto, aunque lo tenga.

### Adaptar una partida de la base

Cuando la base no tiene la partida exacta, copia la más parecida con `copiar_de_base` y cambia lo que difiere:

- **`descompuesto_editar`** cambia un recurso del descompuesto, por su código (`recurso`):
  - `rendimiento`, su cantidad en esta partida;
  - `precio`, el precio del recurso, con `de` (quién lo ha dado). El precio es del recurso, no de la partida: si el recurso está en más partidas, la operación se para y lo dice. Pregunta al técnico y repite con `alcance`: `todas` (cambia en todas, y lo dice el recibo) o `aparte` (una copia del recurso solo para esta partida).
  - En una línea de porcentaje (costes indirectos, medios auxiliares), `rendimiento` es el tanto por ciento.
- **`descompuesto_quitar`** quita un recurso.
- **`descompuesto_agregar`** añade uno (abajo).
- Cambia también el título y la descripción (`editar_partida`) para que digan lo que es ahora.
- El recibo dice cómo queda el precio de la partida. Si dice que **el precio está fijado** y no sale del descompuesto (pasa con las bases que traen el precio aparte, como CYPE, y con un precio escrito a mano), el cambio no ha llegado al presupuesto: `precio_descompuesto` hace que el precio vuelva a ser la suma del descompuesto. Enséñale antes al técnico las dos cifras.

### Montar un descompuesto propio

Para una partida que no está en ninguna base:

1. **Una partida parecida.** `buscar_base`, y `partida_base` con su `base` y su código: da su descompuesto entero, con el rendimiento de cada recurso. De ahí salen los rendimientos.
2. **Los recursos.** `buscar_base` con `que: "recursos"` busca recursos sueltos («oficial 1ª montador», «placa yeso laminado»), con su precio y en cuántas partidas de la base están. `tipo` los acota: `MO` (mano de obra), `MQ` (maquinaria) o `MAT` (materiales). Búscalos como los escribe la base: «oficial 1ª», no «oficial primera».
3. **Proponerlo.** Enséñale al técnico la lista: cada recurso con su rendimiento y de qué partida de la base lo sacas («0,22 h de oficial montador, como en 06DPC80400»), y los materiales que no están en la base, con el precio que te haya dado o el de una oferta. Móntalo cuando lo confirme.
4. **Montarlo.** `crear_partida` sin precio y un `descompuesto_agregar` por recurso, con su `rendimiento`:
   - `recurso` y `base`: un recurso de la base, con su precio;
   - `recurso` solo: uno que ya está en la obra;
   - `nuevo` y `de`: uno que no está en ninguna base. `nuevo` lleva `tipo` (`MO`, `MQ` o `MAT`), `descripcion`, `ud`, `precio` y `codigo` (corto y legible; sin él sale uno largo); `de` dice quién ha dado el precio.
   - Si el recurso ya está en la obra con otro precio o unidad, se para y lo dice: `colision`, como en `copiar_de_base`.
   - El recurso entra delante de los porcentajes del final, que se aplican también sobre él.
5. El precio de la partida es la suma, y cambia solo cuando cambia un recurso.

Lo que no hay: no se añaden líneas de porcentaje, ni se cambia la descripción o la unidad de un recurso. Eso lo hace el técnico en la app (Justificación del precio).

### Comprobar los precios

- **`resumen`** da `preciosPorFuente`. Lo que pesa mucho y no viene de una base se mira antes.
- **`validar` con `bases`** compara cada precio a mano, de oferta o adaptado con las partidas parecidas de esas bases (las que da `buscar_base` con su título y tienen su misma unidad), y avisa de los que quedan más de un 10 % fuera de lo que valen. No es un error: una oferta puede ser mejor que cualquier base. Enséñaselo al técnico con las dos cifras.
  - `precios` dice cuántas ha comparado y cuántas no tienen parecidas bastantes (`sinParecidas`): de esas no se puede decir nada.

## Los planos en DWG o DXF

Si el técnico tiene los planos en DWG o en DXF, las cantidades se sacan de ellos: `medir` las enseña y `medir_en_plano` las escribe. De un PDF no se puede medir desde aquí.

1. **Qué planos hay.** `planos` con la carpeta. Si solo hay PDF, pídele el DWG.
2. **Qué tiene cada uno.** `plano_inventario` da sus unidades, sus hojas (cada marco con su título), sus capas y sus bloques. En un plano grande, pide una `hoja`.
3. **Qué es cada cosa.** El nombre de una capa o de un bloque no siempre lo dice. Lee la leyenda y los rótulos con `plano_textos`: por `hoja`, o `cerca` del `ejemplo` de un bloque. Si no queda claro, pregunta.
4. **Qué se va a medir.** Antes de medir, enséñale al técnico la lista: cada partida con su consulta (capa o bloque, y hoja) y su criterio. Mide cuando la apruebe. En una obra entera esa lista es el plan de medición (abajo), que él aprueba en la app.
5. **Mirar la medida.** `medir` con `que`: `recuento` (bloques), `longitud`, `area` o `perimetro`. Se acota con `capa`, `bloque`, `hoja`, `dentro` y `fuera`. No escribe nada: sirve para ajustar la consulta hasta que da lo que tiene que dar.
6. **Escribirla.** `medir_en_plano` en `editar`, con la misma consulta (abajo). La cantidad la pone la herramienta.
7. **Repetirla.** `remedir` vuelve a lanzar las consultas guardadas y dice qué cambió. Con `plano`, sobre una revisión del dibujo.

Si la oficina ya ha medido otras obras con esta herramienta, antes del paso 3 mira su diccionario (abajo, «El diccionario de la oficina»): te dice qué es cada bloque y cada capa que ya conoce.

Lo que hay que saber:

- **La cantidad la da el plano.** No la calcules, no la leas de un texto del dibujo y no la copies a mano de `medir` con `agregar_lineas`: escríbela con `medir_en_plano`, que guarda de dónde sale. Un texto sirve para comprobar, no para medir.
- **Siempre con `hoja`, `zona` o `dentro`.** Un DWG trae todas las plantas y todos los oficios, y la misma planta suele estar copiada en varias hojas. Sin acotar, se cuentan todas las copias. Si una hoja tiene dos viviendas, o la obra se certifica por zonas, marca las zonas (abajo, «Las zonas»).
- **Las unidades.** Si `unidades.seguro` es false, son una suposición: confírmalas con el técnico antes de dar ninguna cantidad.
- **La leyenda cuenta de más.** Trae un símbolo de cada tipo y una muestra de cada superficie. Quítala con `fuera`, o descarta los recintos sin nombre.
- **`enBloques` no está contado.** Es lo que casa con la consulta pero está dentro de otro bloque: la leyenda, o una planta pegada como bloque. Mira cuál es. Si es de la obra, repite con `contenedores`.
- **Bloques sin nombre** (`sinNombre`: «A$C…», «*U…»). Salen al copiar y pegar entre dibujos. Averigua qué son con la leyenda o pregunta: no los cuentes por parecido.
- **Lo que el presupuesto agrupa.** Una base doble son dos bloques juntos, y una triple, tres. `medir` con `agrupar` (en metros) dice cuántos grupos hay de 1, de 2 y de 3. Con `grupo` además, la consulta cuenta solo los grupos de ese tamaño, cada uno como 1: `{ "que": "recuento", "bloque": ["ENCH16"], "hoja": [12], "agrupar": 0.3, "grupo": 2 }` son las bases dobles. Vale en `medir_en_plano` y `plan_fila`, con cualquier desglose. Una fila por tamaño (`grupo` 1, 2 y 3), cada una a su partida. La distancia la decide el técnico: pregúntala en la ronda de criterios, con lo que da `agrupar` a 0,3 m.
- **Lo que no está junto no se agrupa:** un punto conmutado son dos conmutadores en puertas distintas, lejos uno de otro. Eso no sale de agrupar: díselo al técnico con lo que cuenta cada bloque.
- **Por circuito:** muchos técnicos miden las bases de enchufe por circuito, y el plano escribe el circuito junto a cada símbolo («C5»). `"rotulo": ["C?", "C??"]` en la consulta le pone a cada elemento el rótulo más cercano que casa (a menos de 0,6 m); `medir` da el reparto (`porRotulo`) y `desglose: "rotulo"` escribe una línea por circuito. Mira los que salen «Sin rótulo»: son símbolos sin etiqueta o con la etiqueta lejos.
- **Lo que el plano solo nombra con su rótulo** (la carpintería: «P2» junto a cada puerta de ese tipo, «V3» en cada ventana) se cuenta por el rótulo: `"que": "recuento", "texto": ["P2", "P3"]`, con el texto entero (no casa con «P2 y P3»). Acota a una hoja: la memoria de carpintería suele repetir la planta en varias. Compara con el cuadro de carpintería («5 uds.»).
- **Los tabiques por tipo.** En planta cada tabique son dos líneas, una por cara: la longitud de la capa las suma las dos, y en la misma capa suelen ir tabicón, medio pie y trasdosados, que son partidas distintas. Con `"eje": true` (una longitud) se emparejan las dos caras paralelas de cada tabique (entre 3 y 40 cm) y cuenta una vez, por su eje, hasta el eje del tabique con el que se encuentra. `medir` da el reparto por espesor (`porEspesor`: «10 cm», «15 cm»); `"espesor": 0.1` (± 5 mm) o `[0.09, 0.11]` coge los de uno: una consulta, y una partida, por espesor. Pregúntale al técnico qué tipo es cada espesor: el plano puede dibujar dos tipos con el mismo (el medio pie a 10 cm, como el tabicón), y entonces el espesor no los separa: dilo. Los espesores raros con pocos metros (un 35 cm de 0,3 m) son remates de puertas y pilares, no tabiques. `"cintaCorrida": true` no descuenta los huecos de paso: dos tramos del mismo tabique en línea a menos de 1,5 m cuentan seguidos. Lo que no tiene pareja (un muro de una línea, la otra cara en otra capa) no cuenta, y se avisa.
- **Las superficies** salen de las polilíneas cerradas de una capa de superficies, una por estancia. Cada una trae el `nombre` y la superficie escritos dentro (`escrito`), y `noCuadra` si difieren más de un 2 %. Si el plano no tiene esas polilíneas, dilo: no se pueden sacar.
- **Los sombreados** (HATCH) también tienen superficie, pero no cuentan si no los pides: `"sombreados": "solo"` mide solo ellos y `"tambien"` ellos y los recintos (el sombreado que rellena un recinto que ya cuenta no se cuenta dos veces, y se avisa). Sirven para lo que solo está sombreado: el falso techo de un baño, un solado marcado con una trama. `plano_inventario` da, por capa, cuántos sombreados hay y su superficie (`sombreados`, `areaSombreada`), y por patrón (`patrones`): si una capa de superficies los tiene, mídela con `"tambien"` y compara con lo que da sin ellos. **Cada solado puede ser un patrón** en la misma capa (espiga para el gres, «ASPHALT» para el hormigón impreso): `"patron": ["AR-HBONE"]` coge solo esos. Pregúntale al técnico qué es cada patrón si la leyenda no lo dice. Una trama de muros o de vidrio no es una superficie de la medición: no la cojas sin que el técnico lo diga.
- **Lo que no se lee:** los sombreados, el espacio papel y las referencias externas que no estén en la carpeta del plano. `avisos` lo dice.
- **Comprueba con otro método** cuando lo haya: el cuadro de superficies, o el de carpintería («5 uds.»). Si no cuadra, enséñale las dos cifras al técnico.
- **Mira lo que has cogido** con `plano_vista` (abajo): hay errores que solo se ven.

### Escribir lo medido: `medir_en_plano`

```json
{ "op": "medir_en_plano", "ref": "3.2", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "area", "capa": ["SUTIL"], "hoja": [4], "fuera": [[120.5, 30, 131, 42]] },
  "desglose": "elemento" }
{ "op": "medir_en_plano", "ref": "4.1", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "longitud", "capa": ["TABIQUE-PYL"], "hoja": [4] },
  "fijas": { "ancho": 2.7 }, "comentario": "Planta baja" }
{ "op": "medir_en_plano", "ref": "5.6", "plano": "D:/Obras/Vivienda/albanileria.dwg",
  "consulta": { "que": "longitud", "capa": ["TABIQUERIA"], "hoja": [2, 3], "eje": true, "espesor": 0.1, "cintaCorrida": true },
  "desglose": "hoja", "alturas": { "2": 2.7, "3": 3.35 } }
```

- **`consulta`** es la de `medir`: `que`, `capa`, `bloque`, `hoja`, `dentro` o `zona`, `fuera`, `contenedores`, `areaMin`, `areaMax`, `sombreados`, `patron`, `texto`, `rotulo`, `eje`, `espesor` y `cintaCorrida`. Pruébala antes con `medir`.
- **`desglose`** dice cuántas líneas salen:
  - `total`, una sola;
  - `hoja`, una por hoja, con su título (lo normal si la consulta coge varias plantas);
  - `elemento`, una por elemento, con su nombre (una por estancia en las superficies);
  - `zona`, una por zona del dibujo, con su nombre, y otra con lo que no cae en ninguna (abajo, «Las zonas»);
  - `rotulo`, una por el rótulo que lleva cada elemento al lado (el circuito de cada base: «C2», «C5»), con `rotulo` en la consulta, y otra «Sin rótulo» con los que no llevan ninguno a menos de 0,6 m.
  - Sin decirlo: por hoja si la consulta coge más de una, y si no el total.
- **`comentario`** va delante en cada línea: «Planta baja · SALÓN». No hace falta que diga el plano ni la capa: eso lo guarda la línea.
- **`restar: true`** escribe la medida en negativo (los huecos que se descuentan).
- **Las casillas las decide la forma de medir de la partida** (`formaDeMedir` en `partida`). El plano da una y las demás son datos del proyecto que das tú en **`fijas`**, si te los ha dado el técnico o están en la memoria:
  - un recuento va en `uds`; en una partida de metros hace falta `fijas.largo` (la longitud de cada uno);
  - una longitud va en `largo`; en una partida de m² por largo × ancho hace falta `fijas.ancho`, que es la altura del paramento; en una de m³, `fijas.ancho` y `fijas.alto`;
  - una longitud en una partida de «Superficie directa» lleva **`factor`**, la altura que la multiplica («12,5×2,7»);
  - **la altura de cada planta** va en **`alturas`**, con `desglose: "hoja"` (o `"zona"`): `{ "2": 2.7, "3": 3.35 }` por número de hoja, o por el nombre de la zona. Cada línea lleva la de su planta, en su casilla (el `factor`, o `fijas.ancho` en largo × ancho). La que no nombres toma `factor` o `fijas`; si no hay, no se escribe nada y se dice cuál falta. Las alturas son del proyecto: pregúntalas en la ronda de criterios;
  - una superficie va en una sola casilla. Si la partida mide por largo × ancho y está vacía, pasa sola a «Superficie directa»; si ya tiene líneas, repite con `superficieDirecta: true`;
  - si la medida no encaja en la partida (una longitud en una de unidades), el recibo dice por qué y no se escribe nada.
- **`unidades`** (`m`, `cm` o `mm`) solo cuando el dibujo no las da seguras y el técnico te las ha dicho. Sin ellas, una longitud o una superficie de un dibujo así no se escribe.
- **Las líneas quedan como propuestas.** Cuentan en el presupuesto, pero el técnico las ve marcadas y las da por buenas en la app, una a una o todas las de la partida. Tú no puedes darlas por buenas. `validar` dice cuántas quedan.
- **Cómo las revisa el técnico:** en Planos, «N por revisar» las recorre una a una, cada una en su hoja y con lo que midió destacado; y «Qué medir» le enseña qué partidas siguen pendientes. Al terminar de medir, dile cuántas propuestas le dejas y que las revise ahí.
- **El recibo** trae lo medido, cómo queda la partida y los avisos del plano (lo que no se contó por estar dentro de un bloque, un recinto que no cuadra con lo escrito). Léelos y cuéntaselos al técnico.
- **Para corregir una medida,** borra sus líneas con `borrar_lineas` y vuelve a medir con la consulta buena. No retoques la cantidad con `editar_linea`: la línea quedaría marcada como retocada a mano.
- **Un recinto «(sin nombre)»** no tiene rótulo dentro. Suele ser la muestra de la leyenda o un recinto partido en dos: míralo antes de dejarlo en la medición.
- **`remedir`** repite las medidas guardadas, de toda la obra o de una partida (`ref`). Da, línea a línea, lo que dio el plano y lo que da ahora, y las hojas o recintos nuevos que no tienen línea. Con `plano`, sobre otro dibujo: la revisión que ha mandado el arquitecto.
- **Para que el técnico lo vea en el plano,** que adjunte ese mismo DWG o DXF en la app (botón «Planos»). Lo que midió cada línea sale marcado en su hoja, y él la da por buena viéndola. Díselo al terminar de medir.
- **El técnico también mide así en la app:** con la herramienta Iguales pincha un símbolo o una línea del dibujo y entran las líneas con su consulta, igual que las tuyas pero ya dadas por buenas. `remedir` las repite: si la obra está en carpeta, encuentra el dibujo en `planos/` por su huella; si no, dale la ruta en `plano`.
- **El dibujo, mejor en la carpeta de la obra** o en una de dentro. La línea guarda su ruta desde ahí. Si está en otro disco no la guarda, y `remedir` necesita que le des `plano`.

### Las zonas

Una zona es un rectángulo del dibujo con nombre, guardado en la obra: «Vivienda A», «Nave norte», «Planta baja». Se marca una vez y se nombra en las consultas en vez de escribir el rectángulo cada vez.

```json
{ "op": "zona", "nombre": "Vivienda A", "plano": "D:/Obras/Reforma/planos/proyecto.dwg", "caja": [120.5, 30, 160, 58] }
{ "op": "zona", "nombre": "Planta alta", "plano": "D:/Obras/Reforma/planos/proyecto.dwg", "hoja": 5 }
{ "op": "zona", "zona": "Vivienda A", "nombre": "Vivienda 1A", "plano": "D:/Obras/Reforma/planos/proyecto.dwg", "caja": [120.5, 30, 161, 58] }
{ "op": "zona_borrar", "zona": "Vivienda 1A" }
{ "op": "zonas_copiar", "plano": "D:/Obras/Reforma/planos/proyecto.dwg", "de": 8, "a": [9, 10, 11, 12] }
{ "op": "zonas_copiar", "plano": "D:/Obras/Reforma/planos/proyecto.dwg", "de": 8, "a": 11, "desplazamiento": [132.5, 0], "sufijo": " · saneamiento" }
```

- **`zona`** marca una zona en un dibujo: `nombre`, `plano` y `caja` (un rectángulo en coordenadas del dibujo, las de `plano_inventario` y `medir`) o `hoja` sola (la hoja entera). La hoja, si no la dices, es la que contiene la zona. Con `zona` (su id o su nombre, y `hoja` si el nombre está en varias) la cambia.
- **El nombre no se repite en la misma hoja.** Sí en otras: un DWG suele copiar la misma planta en la hoja de cada oficio (distribución, electricidad, fontanería), y «Vivienda 1A» se marca en cada una (con `zonas_copiar`, abajo). Una consulta con `hoja` toma la zona de esa hoja; sin `hoja`, si el nombre está en varias, se pide. Una revisión del dibujo con el mismo nombre de fichero conserva sus zonas.
- **`zonas_copiar`** marca las zonas de una hoja (`de`) en otras (`a`, una hoja o varias), con el mismo nombre: se marcan una vez, en la hoja de distribución, y se copian a la de cada oficio. Con `zonas` (nombres o ids), solo esas. Las mueve lo que la planta se mueve de una hoja a otra, y lo saca solo: de los marcos de las hojas y de buscar en la otra hoja lo que hay dentro de las zonas (muros, carpinterías). El recibo dice, hoja a hoja, el desplazamiento y cómo salió:
  - «comprobado con el dibujo»: la planta está ahí.
  - «SIN COMPROBAR»: en esa hoja no está lo que hay en las zonas (es otra planta, un alzado, la leyenda). Van en el mismo sitio de la hoja: míralas con `plano_vista`, y si no valen, quítalas.
  - «la planta está también a […]»: la hoja trae la planta más de una vez (fontanería y saneamiento, una al lado de otra). Las zonas van en la que está en el mismo sitio que en la de origen; las de la otra se marcan con otro `zonas_copiar`, con ese `desplazamiento` ([dx, dy], en unidades del dibujo, desde las zonas de `de`) y un `sufijo` para el nombre, que en una hoja no se repite.
  - La zona que ya tiene su nombre en la hoja de destino no se copia otra vez.
- **Míralas antes de medir con ellas:** `plano_vista` con `obra` y la hoja. Las hojas de un oficio no siempre repiten la planta en el mismo sitio, y algunas llevan dos plantas (saneamiento y fontanería, una al lado de otra).
- **Una vivienda que no es un rectángulo** (en L, o con un entrante de la otra) se marca con dos rectángulos que se pisan: lo que cae en los dos va a la zona marcada antes. Marca primero la que entra en la otra.
- **De dónde sacar el rectángulo:** el marco de una hoja (`plano_inventario`), un recinto que la contiene (`medir` con `area`), o los rótulos de la planta (`plano_textos`). Si no está claro dónde acaba una vivienda, pregúntale al técnico: también las puede marcar él en el visor, con dos clics.
- **Medir en una zona:** `"zona": "Vivienda A"` en la consulta (de `medir`, con `obra`; de `medir_en_plano`, `plan_fila` y `plano_vista`). La línea guarda el rectángulo y el nombre: si la zona cambia después, la medida no se mueve.
- **Repartir por zonas:** `"desglose": "zona"` escribe una línea por zona del dibujo y otra con lo que no cae en ninguna («Fuera de las zonas»). Ese resto suele ser la leyenda o una copia de la planta: míralo. Si dos zonas se pisan, lo que cae en las dos va a la primera, y se avisa.
- **`zonas`** las lista (con `plano`, las de ese dibujo) y dice si alguna se pisa. **`medir`** con `obra` da también el reparto por zona (`porZona`), y **`plano_vista`** con `obra` las pinta.
- **`zona_borrar`** la quita. Las medidas hechas con ella no cambian.
- Las zonas que marca el técnico en un PDF son suyas: tú no mides sobre un PDF.

### Ver lo medido: `plano_vista`

`plano_vista` da una imagen del plano con lo que coge una consulta marcado en color: un anillo en cada símbolo contado, los trazos medidos en grueso y los recintos rellenos. Arriba dice lo que mide y cuánto da.

- **La consulta va como en `medir`** (`que`, `capa`, `bloque`, `hoja`, `dentro`, `fuera`…). O con `obra` y `fila`, la de esa fila del plan de medición. Sin consulta, el dibujo solo: sirve para orientarse.
- **El encuadre:** `verHoja` (una hoja), `verZona` (un rectángulo, para acercarse a un detalle) o, si no dices nada, donde cae lo marcado. Si lo marcado está en varias hojas las coge todas y se ve pequeño: pide una.
- **Para qué sirve:** para ver lo que los números no dicen. El símbolo de la leyenda contado como uno más. Un recinto que es el contorno de toda la planta. Dos polilíneas una dentro de otra, que suman la superficie dos veces. Lo de otra hoja. Mírala antes de escribir una medida que no puedas comprobar por otro método, y cuando una comprobación no cuadre.
- **Ningún número se lee de la imagen.** Las cantidades las da `medir`; la imagen dice dónde están.
- **Lo que no pinta:** los rótulos girados, los sombreados y las capas apagadas del dibujo.
- **`guardar`** deja además el PNG en esa ruta (un `.png`), por si el técnico lo quiere. Si tu cliente no enseña imágenes, guárdala y ábrela.

### El diccionario de la oficina

Los estándares de CAD de una oficina se repiten: el bloque `ENCH16` es una base de enchufe en todas sus obras. El diccionario guarda eso fuera de las obras, en un fichero `.json` del técnico. Lo natural es tenerlo junto a las bases de precios. Pregúntale dónde lo tiene la primera vez; si no tiene, propónle una ruta y se crea al aprender.

- **`diccionario` con `plano`** mide cada entrada sobre ese dibujo y da las que encuentran algo:
  - `propuestas`: cada una con lo que es, su cantidad aproximada, su partida (código, título, unidad y la base de la que salió) y su `plan_fila` ya escrita. Con `obra`, si el presupuesto ya tiene una partida con ese código lleva su número (`enObra`) y la fila ya la nombra.
  - `sinEntrada`: los bloques y las capas del plano que ninguna entrada conoce. Es lo que queda por averiguar a mano, con la leyenda.
- **Es una propuesta, no una medición.** Enséñasela al técnico con el resto del plan. Las filas las aprueba él en la app, como todas. Una entrada dice lo que ese bloque fue en otra obra: en esta puede ser otra cosa, y el plano manda.
- **La partida que no está en la obra** se trae antes: con `copiar_de_base` si la entrada dice su `base` y el técnico la tiene, o se le pregunta. El precio sale de la base, no del diccionario.
- **`diccionario_aprender`** apunta lo que enseña el plan de una obra: una entrada por cada fila aprobada que tiene partida. Guarda los bloques y las capas, no las hojas ni las zonas. Hazlo al acabar una obra, cuando el técnico haya revisado las mediciones, y dile lo que has apuntado y lo que no ha entrado (`saltadas`).
- **`diccionario_olvidar`** quita las entradas que el técnico diga que ya no valen.
- **`diccionario` sin `plano`** las lista.

### El plan de medición

Para una partida suelta basta `medir_en_plano`. Para medir **una obra entera** se trabaja con un plan: una lista de filas, guardada en la obra, que dice qué se mide en cada plano y a qué partida va. El orden completo y lo que hay que vigilar está en la guía `medir-planos` (`guia` con `tema: "medir-planos"`, o su skill).

- **`plan_medicion`** lo enseña: cada fila con su `fila` (el id), lo que mide, su partida y su `estado`.
- **`plan_fila`** propone una fila: `que` (lo que es, para el técnico), `plano`, `consulta` y, si puede ser, `partida` (su número o su id), `aprox` (lo que da `medir`), `desglose` y `criterio`. Con `fila`, cambia esa fila en vez de crear otra: se dan todos sus campos otra vez.
- **Las aprueba el técnico** en la app (Planos → Qué medir). Tú no puedes. Si cambias lo que mide una fila aprobada, pierde la aprobación.
- **`medir_fila`** mide una fila aprobada y escribe las líneas en su partida. Solo hace falta `fila`; admite `fijas`, `factor`, `alturas`, `restar`, `comentario`, `unidades`, `superficieDirecta` y `forzar`, como `medir_en_plano`, y `plano` si el dibujo no está donde la fila lo dejó. Una fila ya medida no se mide otra vez: borra antes sus líneas.
- **`comprobar`** mide la fila por otro método (`con`) y apunta si cuadra:
  - `{ "textos": { "buscar": "E16" } }`: un recuento, frente a las etiquetas que contienen eso;
  - `{ "escrito": true }`: una superficie, frente a la que lleva escrita cada recinto;
  - `{ "consulta": { … } }`: otra consulta que tenga que dar lo mismo por otro camino (otros bloques, otras capas u otra magnitud). Los mismos bloques o las mismas capas con otra zona o un filtro más no valen.
- **Los estados:** `sin-aprobar`, `pendiente` (aprobada, sin medir), `medida`, `comprobada` y `no-cuadra`. Los dos últimos los pone la herramienta con el resultado de `comprobar`, no tú. Si las líneas cambian después, la comprobación deja de valer.
- **`validar`** dice las filas sin aprobar, sin medir, sin comprobar y las que no cuadran.

## Las mediciones derivadas

Hay partidas que no se miden: salen de otra. 8 m de cable por luminaria, una caja de mecanismo por enchufe, dos manos de pintura por m² de tabique. Para eso está `linea_derivada`:

```json
{ "op": "linea_derivada", "ref": "5.3.1", "partida": "5.2.4", "factor": 8, "comentario": "Cable por luminaria" }
```

- **`ref`** es la partida donde va la línea; **`partida`**, la partida de la que sale; **`factor`**, cuánto de la primera por cada unidad de la segunda. La línea vale la cantidad de `partida` por `factor`.
- **La línea sigue a su partida.** Si después cambia la cantidad de `partida` (otra medida, una línea más, una revisión del plano), la línea cambia sola, en la app y aquí. No hay que repetirla.
- **El factor es un dato del proyecto,** como una altura: lo da el técnico o sale de la memoria. No lo pongas de memoria ni por parecido. Si no lo tienes, pregúntalo. Negativo, resta.
- **Las unidades las pones tú con el factor:** de una partida en ud a otra en m, el factor son los metros por unidad. La herramienta no comprueba que tenga sentido.
- **Una partida puede tener varias,** de partidas distintas, y también líneas normales al lado (el cable de las luminarias más el de la acometida, medido en el plano).
- **No se puede cerrar un círculo:** si la B sale de la A, la A no puede salir de la B. La operación se para y lo dice.
- **Para cambiar el factor,** `editar_linea` sobre su casilla (`partida` enseña cuál: la que lleva ese número). Si la partida solo tiene la columna de unidades, borra la línea y créala otra vez.
- **Escribir encima de la cantidad** que viene de la otra partida desvincula la línea: se queda con sus números y ya no la sigue.
- **`partida`** enseña cada línea derivada con `derivada`: de qué partida sale, su cantidad y el factor. Si lleva `estado`, no se puede calcular: `sin-partida` (se borró la partida de la que salía) o `ciclo`. `validar` avisa de las dos.

En un plan de medición, lo derivado no lleva fila: se mide la partida de la que sale, y esta se escribe con `linea_derivada` cuando la otra ya tiene partida.

## La app

La app es <https://jramirezbandera.github.io/concreta-mediciones/>, y `abrir_app` la abre. En Chrome y Edge abre la obra desde su carpeta y la vigila.

- **Si la obra está abierta en la app desde su carpeta**, cada `editar` aparece allí en uno o dos segundos, resaltado y con un aviso. El técnico lo deshace con Ctrl+Z.
- **Si la obra está en la app pero no en una carpeta**, tú no la ves. Pídele que la pase a la carpeta de la obra: en el selector de obras, «Pasar a una carpeta». Allí queda su `<obra>.mediciones.json`. Si no, crea una con `nueva_obra`.
- **Para abrir en la app una obra que has creado tú**, el técnico usa «Abrir carpeta» en el selector de obras y elige su carpeta. Por seguridad, el navegador no deja abrirla por su ruta.
- **Podéis trabajar a la vez.** Si el técnico tiene cambios que aún no están en el fichero cuando escribes, la app repite tus operaciones sobre los suyos y guarda las dos cosas: no se pierde nada ni se le pregunta. Por eso cada lote queda en el diario de la carpeta (`.mediciones/diario/`), con lo que creó con el mismo `id` en los dos lados.
- **Solo se le pregunta** si una operación tuya ya no se puede repetir, porque él acaba de borrar la partida o la línea que tocabas. Si te dice que no ve tus cambios, que mire el aviso «Revisar» junto al nombre de la obra, y vuelve a leerla antes de repetir nada.
- **Tras volver a abrir el navegador**, la app pide un clic para usar otra vez la carpeta: «Conectar», junto al nombre de la obra.
