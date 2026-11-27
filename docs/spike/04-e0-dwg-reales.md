# E0 · Los DWG y los PDF de la oficina

> **Fecha:** 2026-11-27. La prueba E0 de `docs/plan-medicion-agentica-planos.md` (§10):
> primero los DWG y después los PDF de las mismas obras.
>
> Los ficheros son de obras reales y están en `ej mediciones/`, fuera de git. Aquí no
> van nombres ni direcciones.

## Los DWG

### Qué se probó

Once DWG de tres proyectos, con sus mediciones reales al lado:

| Proyecto | DWG | Medición real |
|---|---|---|
| Cambio de uso (reforma, 2 viviendas) | 1 fichero con todo: 13 hojas | RTF, texto |
| Vivienda unifamiliar | 10 ficheros por oficio, con una referencia externa común | Dentro de la memoria, PDF |
| Dos naves industriales | 1 fichero de estructura | Dentro de la memoria, PDF |

Se usó `leerDwg` de Concreta FEM tal cual, con guiones aparte (no están en el repo).

### El lector lee todo

- **Los once ficheros se leen sin un solo objeto fallido.** Versiones 2004 y 2013. El
  mayor (9,3 MB) tarda 0,3 s; el de 7,9 MB, 0,8 s.
- **El del cambio de uso está hecho con ZWCAD** (bloques `zw$…`) y se lee igual.
- **`$INSUNITS` no vale:** es 0 o dice milímetros, y todos los dibujos están en metros.
- **Todos están en coordenadas UTM** (x ≈ 400 000, y ≈ 4 070 000). No están centrados
  y no hace falta.

### Las superficies salen exactas

En el cambio de uso, la capa `SUTIL` tiene una polilínea cerrada por estancia.

| | DWG | Medición real |
|---|---|---|
| Solado de gres (13 estancias) | 137,13 m² | 137,07 m² |
| Solado del patio | 14,30 m² | 14,30 m² |
| Solado de la terraza | 2,90 m² | 2,90 m² |
| Falso techo continuo | 8,30 + 1,53 m² | 8,30 + 1,53 m² |
| Falso techo registrable (un baño) | 4,39 m² | 4,39 m² |

- Estancia a estancia, 14 de 15 cuadran con el texto de superficie del plano a menos
  del 1 %. La que no, es un salón-comedor-cocina partido en dos polilíneas.
- **El nombre de la estancia sale del texto de dentro** («DORMITORIO», «BAÑO»).
- **La trampa de la leyenda es real:** las capas de falso techo traen además dos
  recintos de 1,30 m² que son las muestras de la leyenda.
- Falta un recinto de falso techo (el otro baño, 4,65 m²): ahí solo hay sombreado.

### Los recuentos salen en parte

En el cambio de uso, hoja de electricidad:

| Bloque del DWG | Nº | Partida real | Nº |
|---|---|---|---|
| `Interruptor` | 10 | Punto de luz simple | 10 |
| `CGDISTR` | 2 | Cuadro general | 2 |
| `ENCH20` | 2 | Base 2×20 A | 2 |
| `ENCH16` | 31 | Bases de 16 A: 6 de 1, 9 de 2 y 2 de 3 = 30 bases | 30 |
| `CONMUTADOR` | 20 | 7 conmutados y 2 cruzamientos | — |

- Lo que es «un bloque = una unidad» cuadra.
- **Lo que el técnico agrupa no sale directo.** Presupuesta «base doble» y «base
  triple»; el plano tiene bases sueltas juntas. Y un «punto de luz conmutado» son dos
  conmutadores. Hace falta una regla de agrupar por cercanía o que lo decida el técnico.

En la vivienda, la electricidad **no cuadra** con su medición: 57 bloques `ENCH16`
frente a 73 bases, 31 `PUNTO_LUZ` frente a 37 puntos. No se ha averiguado por qué.
Puede ser otra revisión del plano, o los bloques sin nombre de abajo.

### Lo que hay que resolver

1. **Bloques pegados sin nombre (`A$C…`).** Son muchos: en el cambio de uso, 188 de 324
   inserciones; en climatización, 70 de 71. Salen al copiar y pegar entre dibujos. No
   se pueden contar por nombre.
   - En parte los nombra la leyenda: emparejando cada símbolo con el texto que tiene al
     lado salieron «Bote sifónico», «Termoacumulador eléctrico 80L», «Abertura de
     paso» o «Campana con filtro». No salió en la hoja de electricidad.
2. **Referencias externas.** Los cinco DWG de instalaciones de la vivienda cuelgan de
   `00-BASES.dwg`, que tiene las plantas y los marcos. El lector dice «Falta el
   bloque». El fichero está en la misma carpeta y su inserción es un desplazamiento
   simple: hay que cargarlo.
3. **La posición de un bloque no es su punto de inserción.** Hay bloques con el punto
   base a kilómetros de su dibujo (`CONMUTADOR`). Con el punto de inserción, 105 de 601
   bloques caían fuera de todas las hojas. Con el centro de su geometría, ninguno.
4. **Bloques en espejo** (escala X negativa o extrusión hacia abajo): hay que
   transformarlos bien.
5. **La leyenda es ella misma un bloque** con un símbolo de cada tipo dentro. Al
   expandir los bloques anidados aparece una unidad de más de cada símbolo.
6. **Mucho anidamiento:** 712 definiciones de bloque que insertan otros en
   arquitectura. Contar exige expandir.
7. **Bloques dinámicos:** pocos. 27 inserciones en arquitectura (versión 2004) y 4 en
   la versión 2013. No es urgente.
8. **Sombreados:** entre 34 y 852 por fichero, sin leer. Hacen falta donde no hay
   polilínea (el baño de arriba).

### Las hojas

- **Los marcos están en la capa `formato`** en los tres proyectos: un rectángulo cerrado
  por hoja, con una tira al lado para el cajetín. En el fichero único salen las 13
  hojas solas, con su título («ESTADO ACTUAL», «ESTADO REFORMADO»…).
- **No siempre:** en arquitectura de la vivienda solo salen 5 de 7, y en las naves 1 de
  4. Los demás marcos no son polilíneas cerradas o están en la referencia externa.
- **La hoja no basta como zona.** En el fichero único, la misma planta está copiada en
  ocho hojas (una por oficio), y cada hoja tiene dos viviendas (1A y 1B), que la
  medición real separa.
- **La hoja de carpintería trae los recuentos escritos** («5 uds.», «24,65 m»): sirven
  de segundo método para comprobar.

## Los PDF

Cuatro PDF de planos de dos de las obras: 76 páginas en A3 y A2. Se leyeron con
pdf.js, igual que en la app.

### Cómo son

- **Las 76 páginas son vectoriales.** Leer una lleva entre 15 y 600 ms.
- **Están impresos a PostScript y pasados por Distiller.** No tienen capas.
- **Casi no tienen texto.** Las cotas, los nombres de las estancias y las superficies
  están dibujados con trazos (fuentes de CAD), no escritos. Solo es texto lo que va en
  fuente normal, que es el cajetín:
  - en la vivienda, el título del plano y la escala;
  - en las naves, nada: 0 textos en 29 páginas.

### La escala

- **Por las cotas no sale:** 0 de 76 páginas. No hay textos de cota que emparejar.
- **Peor: en tres páginas da una escala falsa** (1:8,8). Empareja los números de una
  tabla con líneas que no son cotas. La escala por cotas necesita un filtro: que salga
  una escala normal y que no contradiga al cajetín.
- **El cajetín la trae, escrita «1.100»** (con punto). La app no la lee, porque espera
  «1:100» o «1/100». Leyéndola, sale en 25 de 25 páginas de la vivienda, con 1.50,
  1.100 y 1.150 según la hoja.
- **El marco mide 384,3 mm en todas las páginas.** Es el marco de la capa `formato`
  del DWG (38,5 m a 1:100 y 19,2 m a 1:50). Sirve para saber que el PDF está impreso a
  su tamaño y no ajustado a la página.
- **El título del plano también sale del cajetín:** «PLANTA BAJA / INSTALACIÓN DE
  SANEAMIENTO». Vale de nombre de la página.

### Contar símbolos iguales

No sale directo. Cada símbolo llega deshecho en trazos sueltos de 1 a 4 mm, mezclados
con los trazos de las letras. Agrupando trazados iguales no aparecen los recuentos del
DWG (17 y 39 enchufes en dos hojas). Haría falta buscar el conjunto de trazos de un
símbolo que señale el técnico. Es un algoritmo aparte y no está probado.

### Recintos

Se pintaron todos los trazos de la planta baja de albañilería en una rejilla de 1 cm y
se sacaron las regiones cerradas.

- **Salen 30 regiones cerradas** de entre 1,5 y 120 m², sin cerrar huecos a mano. Las
  puertas no dejan escapar la región.
- **Dos cuadran con la medición real** a menos del 1 % (10,21 m² frente a 10,22 m², y
  4,93 m² frente a 4,98 m²).
- **Las demás no se han podido comprobar.** Los nombres de las estancias son trazos, y
  el DWG de arquitectura de esta obra no tiene polilíneas de superficie con las que
  comparar. No es concluyente.

### Lo que dice de la oficina

- **Las polilíneas por estancia no están en todas las obras.** El cambio de uso las
  tiene (capa `SUTIL`); la vivienda, no.
- **Con estos PDF, la IA no puede leer nada del plano:** ni cotas, ni estancias, ni
  cuadros. Solo el cajetín.

## Qué cambia en el plan

- **El camino B es viable con estos DWG.** Lo más sólido son las superficies por
  polilínea de estancia, más que los recuentos.
- **El DWG pasa por delante del PDF, también para el técnico.** En el DWG no hay
  escala que calibrar, hay capas, bloques y textos. En el PDF de esta oficina no hay
  nada de eso.
- **La escala del PDF sale del cajetín, no de las cotas:** leer «1.100», comprobar el
  tamaño del marco y, si no hay texto, elegir entre las escalas normales con la regla.
- **El agente sobre PDF queda fuera** mientras los PDF sean así.
- **Contar iguales y recinto con un clic en PDF** no se prometen: el primero no sale y
  el segundo no está comprobado.
- **Entran en B1:** cargar las referencias externas, expandir los bloques anidados,
  situar cada bloque por el centro de su geometría y detectar las hojas por la capa
  `formato`.
- **Los bloques sin nombre** necesitan una respuesta: nombrarlos por la leyenda,
  agruparlos por geometría igual, o que el técnico diga qué es cada uno una vez.
- **Agrupar por cercanía** (bases dobles y triples) es una regla que la partida tiene
  que poder pedir.
- **La leyenda hay que excluirla dos veces:** como zona y como bloque.

## Sin hacer

- Averiguar por qué no cuadra la electricidad de la vivienda.
- Las naves: solo se leyeron el DWG y el PDF; no se compararon con su medición.
- Comprobar los recintos del PDF con una obra que tenga polilíneas de superficie y su
  PDF aparte.
- Probar un PDF sacado con el trazador de PDF del propio CAD, por si conserva las capas
  y el texto.
