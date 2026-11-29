---
name: medir-planos
description: Medir una obra entera sobre sus planos en DWG o DXF con Concreta Mediciones, con un plan de medición que el técnico aprueba. Úsala cuando haya que sacar las mediciones de un proyecto desde sus planos (contar símbolos, medir tabiques o rodapiés, superficies por estancia), no para una partida suelta. Da el orden de trabajo (inventario, plan, aprobación, medir, comprobar, informe), las trampas del CAD y cómo comprobar cada medida por otro método.
---

# Medir una obra sobre sus planos

Esta guía es para medir **un proyecto entero** desde sus planos en DWG o DXF. Las herramientas, sus campos y las reglas del presupuesto están en la guía general (`guia`, o la skill `mediciones`): léela antes. Aquí va el orden de trabajo y lo que hay que vigilar.

## Reglas

1. **La cantidad la da el plano, nunca tú.** Las líneas las escribe `medir_fila` (o `medir_en_plano`), que guarda con qué se midió. No calcules, no copies cifras a mano y no leas la cantidad de un texto del dibujo.
2. **No se mide sin plan aprobado.** Primero se decide qué se mide y adónde va; el técnico lo aprueba en la app; luego se mide. Una fila sin aprobar no se puede medir, y tú no puedes aprobarla.
3. **Cada medida se comprueba por otro método.** «Comprobada» la pone la herramienta cuando las dos medidas cuadran. Si no cuadran, queda «no cuadra» con las dos cifras: se lo enseñas al técnico, no lo arreglas cambiando la consulta hasta que dé lo mismo.
4. **Los criterios los decide el técnico.** Tú los propones todos juntos y él contesta.
5. **Lo dudoso se dice.** Un recinto que no cierra, unas unidades que son una suposición o un bloque sin nombre no se resuelven a ojo.

## El orden

### 1. El inventario

- `planos` con la carpeta de la obra: qué dibujos hay. Si solo hay PDF, pide el DWG: de un PDF no se mide desde aquí.
- `plano_inventario` de cada dibujo: sus unidades, sus hojas con su título, sus capas y sus bloques con cuántos hay de cada uno. En un dibujo grande, hoja a hoja.
- `plano_textos` para saber qué es cada cosa: la leyenda, los rótulos, los cuadros de superficies y de carpintería. El nombre de una capa o de un bloque no siempre dice lo que es.
- `arbol` de la obra: qué partidas hay ya. Si faltan, se crean antes (con `copiar_de_base` si salen de una base de precios).
- **El diccionario de la oficina,** si lo tiene: `diccionario` con el `plano` y la `obra` da las filas que ya se saben de otras obras, con su `plan_fila` escrita, y los bloques y las capas que nadie conoce todavía. Lo conocido se propone tal cual; lo desconocido se averigua con la leyenda.

Si `unidades.seguro` es false, pregunta las unidades al técnico antes de seguir.

**Las zonas.** Si una hoja tiene varias viviendas o naves, o el técnico certifica por zonas, márcalas antes del plan con la operación `zona` (guía general, «Las zonas»): las filas nombran la zona y las líneas salen una por zona con `desglose: "zona"`. Si no sabes dónde acaba cada una, pregúntalo en la ronda de criterios.

- Márcalas en una hoja (la de distribución) y cópialas a las demás donde vayas a medir (falsos techos, electricidad…) con `zonas_copiar`: llevan el mismo nombre y van donde está la planta en cada hoja. Lee su recibo: dice en cuáles lo ha comprobado con el dibujo, en cuáles no, y qué hojas traen la planta dos veces.
- Compruébalas antes del plan: el reparto por zona de `medir` (`porZona`) tiene que dar algo razonable en cada vivienda. Que todo caiga en una, o «Fuera de las zonas», es que la zona está mal puesta en esa hoja: míralo con `plano_vista`.

### 2. Los criterios, en una sola ronda

Pregunta todo lo que no dice el plano, con tu propuesta en cada punto para que el técnico conteste «sí» o corrija:

- qué hojas son de la obra y cuáles son estado actual, detalles o copias de la misma planta;
- si los huecos se descuentan y a partir de qué tamaño;
- cómo se miden los encuentros, y si los tabiques van a cinta corrida (sin descontar las puertas: `cintaCorrida`);
- **la altura de cada planta** (suelo a techo, la de los tabiques), una por hoja, para `alturas`; y la de los alicatados. No están en la planta: búscalas en las secciones o en la memoria y propónlas;
- qué tipo de tabique es cada espesor: enséñale el reparto de `medir` con `eje` (`porEspesor`: «10 cm: 31,6 m; 15 cm: 6,6 m») y propón la partida de cada uno;
- qué va por unidades y qué por metros;
- cómo se presupuestan los símbolos que van juntos (una base doble, un conmutado) y, si se agrupan, a qué distancia (lo que da `agrupar` a 0,3 m, para que lo vea).

### 3. El plan

Una fila por cada cosa que se mide, con `plan_fila`:

```json
{ "op": "plan_fila", "que": "Bases de enchufe 16 A", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "recuento", "bloque": ["ENCH16"], "hoja": [12] },
  "partida": "5.1.2", "aprox": 31 }
{ "op": "plan_fila", "que": "Solado de gres", "plano": "D:/Obras/Reforma/planos/proyecto.dwg",
  "consulta": { "que": "area", "capa": ["SUTIL"], "hoja": [8] }, "desglose": "elemento",
  "partida": "3.2", "criterio": "Sin el patio ni la terraza, que van en otra partida" }
```

- **Prueba cada consulta con `medir` antes de proponerla.** `aprox` es lo que da: sirve para que el técnico vea si es razonable, y para avisarte si al medir sale otra cosa.
- **Siempre con `hoja` o con `dentro`.** Un DWG trae todas las plantas y todos los oficios, y la misma planta suele estar copiada en varias hojas.
- **Una fila por planta** cuando hay varias. Ningún recuento de más de unas decenas en una sola línea: con `desglose: "hoja"` o una fila por zona.
- **`criterio`** dice lo que el técnico decidió para esa fila, con sus palabras.
- **Sin partida todavía** se puede proponer: la fila queda «sin partida» y el técnico lo ve. Para medirla hay que dársela.

Al terminar, `plan_medicion` te lo enseña entero. Díselo al técnico: **«El plan tiene N filas. Revísalo en la app, en Planos → Qué medir, y apruébalas.»** Y para.

### 4. La aprobación

La hace el técnico en la app: cada fila tiene su botón, y hay uno para todas. Puede quitar filas. Si cambias lo que mide una fila ya aprobada (su consulta, su dibujo, su partida o su criterio), pierde la aprobación.

Cuando te diga que ya está, `plan_medicion`: las aprobadas están «pendiente».

### 5. Medir, fila a fila

```json
{ "op": "medir_fila", "fila": "f3a91c" }
{ "op": "medir_fila", "fila": "f77b02", "fijas": { "ancho": 2.7 } }
```

- Usa el dibujo, la consulta, el desglose y la partida de la fila. Los demás campos son los de `medir_en_plano`: `fijas`, `factor`, `restar`, `comentario`, `unidades`, `superficieDirecta`.
- **Lee el recibo.** Trae lo medido, cómo queda la partida y los avisos del plano: lo que no se contó por estar dentro de un bloque, un recinto que no cuadra con lo que lleva escrito, y si sale lejos de lo que se esperaba (`aprox`).
- **Una fila no se mide dos veces.** Si hay que repetirla, borra antes sus líneas con `borrar_lineas`.
- **Un lote por fila,** o unas pocas. El técnico ve crecer la obra y cada lote se deshace por separado.
- Si tu cliente permite subagentes, uno por fila; si no, fila a fila en la misma conversación. El plan guarda el estado: se puede dejar y retomar con `plan_medicion`.
- **Lo que sale de otra partida no se mide:** el cable por luminaria, la caja por mecanismo o la pintura por m² de tabique se escriben con `linea_derivada` (guía general, «Las mediciones derivadas»), con el factor que dé el técnico. Así siguen a su partida si el plano cambia.

### 6. Comprobar cada fila por otro método

```json
{ "op": "comprobar", "fila": "f3a91c", "con": { "textos": { "buscar": "E16" } } }
{ "op": "comprobar", "fila": "f77b02", "con": { "escrito": true } }
{ "op": "comprobar", "fila": "f1c204", "con": { "consulta": { "que": "recuento", "bloque": ["PUERTA-*"], "hoja": [8] } } }
```

`con` dice el otro método, uno solo:

- **`textos`**: un recuento, frente a los textos que contienen eso (las etiquetas de cada elemento, «E16», «P1»). Se buscan en la misma hoja o zona que la fila.
- **`escrito`**: una superficie, frente a la que lleva escrita cada recinto. Hace falta que todos la lleven.
- **`consulta`**: otra consulta que tenga que dar lo mismo por otro camino: otros bloques, otras capas u otra magnitud. Los mismos bloques (o las mismas capas) con otra zona o con un filtro más no valen: darían siempre lo mismo.

Cuadra si un recuento es igual y si una medida difiere menos de un 2 % (`tolerancia` lo cambia, hasta un 10 %, si el técnico lo pide). El resultado es «comprobada» o «no cuadra», con las dos cifras guardadas en la fila.

**Si no hay otro método** (ni etiquetas, ni cuadro, ni superficie escrita), no lo fuerces: la fila queda «medida» y se lo dices al técnico, que la revisa en el plano.

**Si no cuadra,** busca por qué antes de decírselo: la leyenda, un duplicado, una etiqueta que falta, un bloque en otra capa. No cambies la consulta para que cuadre sin entender la diferencia.

**Míralo.** `plano_vista` con `obra` y `fila` da la hoja con lo que esa fila ha cogido marcado. Úsala cuando no cuadre y en las filas que no tienen otro método: un recinto contado dos veces o el símbolo de la leyenda se ven enseguida.

### 7. Sensatez

Antes de dar nada por terminado:

- **Ratios:** enchufes y puntos de luz por m² de vivienda, metros de tabique por m² de planta (el eje es la mitad de la longitud de la capa, más o menos: si sale mucho menos, hay caras sin pareja), rodapié frente al perímetro de los solados, alicatado frente al perímetro de los baños.
- **El 80/20:** las partidas que más pesan en el PEM (`resumen`) se miran dos veces.
- **Lo que falta:** `validar` lista las filas sin aprobar, sin medir, sin comprobar y las que no cuadran, y las partidas sin precio o sin medición.
- **Los precios:** `resumen` dice cuánto del presupuesto sale de cada fuente (`preciosPorFuente`). Lo que pesa mucho y no viene de una base se mira primero; `validar` con `bases` lo compara con las partidas parecidas.

### 8. El informe para el técnico

Al acabar, en este orden:

1. **Qué se ha medido y de dónde:** cuántas filas, de qué dibujos, cuántas comprobadas.
2. **Qué no cuadra,** con las dos cifras y lo que crees que pasa.
3. **Qué se ha supuesto** (unidades, alturas, lo que entra y lo que no).
4. **Qué queda:** filas sin partida o sin medir, partidas sin precio.
5. **Cómo revisarlo:** en la app, Planos → «N por revisar» recorre las líneas propuestas una a una, cada una en su hoja y con lo medido destacado. Si la obra está en su carpeta y los DWG en `planos/` (con sus referencias externas al lado), la app los adjunta sola al abrirla. Si no, tiene que adjuntar el mismo DWG y, si cuelga de referencias externas (la planta en otro DWG), también esos ficheros: sin ellos la app no ve sus hojas ni lo que dibujan. Dile cuáles son (`plano_inventario` las da).

Cuando el técnico dé las mediciones por buenas, ofrécele apuntar la obra en el diccionario de la oficina (`diccionario_aprender`): la siguiente empieza con el plan medio hecho.

## Las trampas del CAD

Se comprueban siempre:

- **La carpintería** suele estar solo como rótulos («P2», «V1»): se cuenta con `"texto"` en la hoja de la memoria de carpintería, una sola (las demás repiten la planta).
- **Los solados exteriores** pueden ser sombreados de una misma capa con un patrón cada uno: mídelos con `"sombreados": "solo"` y `"patron"`.
- **Las bases por circuito:** si el técnico las mide así (C2, C5…) y el plano lleva el circuito junto a cada símbolo, propón la fila con `"rotulo": ["C?", "C??"]` y `desglose: "rotulo"`: una línea por circuito.
- **Los tabiques** se miden por su eje, no por la longitud de la capa (que suma las dos caras): `"eje": true`, una fila por espesor (`"espesor"`) a su partida, con `desglose: "hoja"` y, al medir, la altura de cada planta en `alturas`. Si dos tipos están dibujados con el mismo espesor, el plano no los separa: dilo y que el técnico decida (una zona para cada uno, o a mano).
- **Los puntos de luz por tipo** (sencillo, conmutado, cruce) no salen de los símbolos: dilo en la ronda de criterios, no lo deduzcas.
- **Una superficie que solo está sombreada** (el falso techo de un baño) no tiene polilínea: no sale sin `"sombreados"`. Si una capa de superficies trae sombreados en el inventario, mide la fila con `"sombreados": "tambien"`.
- **La leyenda y el cajetín** traen un símbolo de cada tipo y una muestra de cada superficie. Se dejan fuera con `fuera` o acotando con `dentro`.
- **`enBloques`** es lo que casa con la consulta pero está dentro de otro bloque, y no está contado. Mira qué bloque es: la leyenda, o una planta pegada como bloque. Si es de la obra, repite con `contenedores`.
- **Entidades duplicadas,** una encima de otra: dos enchufes en el mismo punto. `agrupar` con una distancia pequeña los delata.
- **Bloques sin nombre** («A$C…», «*U…»): pegados de otro dibujo o dinámicos. No se cuentan por parecido: se averigua qué son.
- **Referencias externas** que no están en la carpeta del plano: lo que cuelga de ellas no se lee. `avisos` lo dice.
- **Capas mal usadas:** una luminaria en la capa 0, un tabique en la capa de carpintería. Un recuento por bloque sin `capa` las coge; una longitud por capa no.
- **Lo que está fuera de las hojas** (`hoja: 0`): borradores y copias. No es de la obra salvo que el técnico lo diga.
- **La misma planta en varias hojas** (distribución, cotas, electricidad): se mide en una.

## Lo que no se puede

- **Medir sobre un PDF.** Lo hace el técnico en la app, con sus herramientas.
- **Sombreados, espacio papel y bloques dinámicos sin nombre:** no se leen.
- **Superficies sin polilínea de estancia:** si la oficina no las dibuja, no hay de dónde sacarlas. Las mide el técnico en la app.
- **Los puntos conmutados:** son dos conmutadores en puertas distintas, lejos uno de otro, y no se agrupan por cercanía. Las bases dobles y triples sí: guía general, «Lo que el presupuesto agrupa».
- **Contar etiquetas:** si la carpintería solo está como rótulos («P2», «V1») y no como bloques, no hay qué contar. Las etiquetas sirven para comprobar (`textos`), no para medir.
