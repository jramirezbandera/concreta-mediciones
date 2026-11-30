/* ===========================================================================
   ayudaContent — contenido del Centro de Ayuda como DATOS (no JSX disperso), para
   mantenerlo editable y testeable y evitar duplicar copy. El centro ENLAZA las
   acciones (no re-explica el paso 1 con texto propio); los `go`/`done` los resuelve
   `AyudaCenter`.
   =========================================================================== */
import type { IconName } from '../components';
import { planosActivos } from '../features/planos/flag';

export type HelpTab = 'inicio' | 'funcionalidades' | 'atajos';
export type GoView = 'import' | 'presupuesto' | 'certificaciones' | 'resumen';

/** Paso de los "Primeros pasos". `done` = clave de progreso (se marca hecha según
 *  el estado real de la obra); `go` = vista a la que lleva el botón. */
export interface OnboardingStep {
  title: string;
  desc: string;
  done?: 'obra' | 'partidas' | 'medicion' | 'plano' | 'coefK' | 'cert';
  go?: GoView;
  goLabel?: string;
  /** Abre un panel en vez de ir a una vista («Planos»). */
  abre?: 'planos';
}

export const STEPS: OnboardingStep[] = [
  {
    title: 'Crea o importa una obra',
    desc: 'Importa un presupuesto .bc3 (Presto, Arquímedes, CYPE…) o crea la estructura de capítulos en blanco.',
    done: 'obra',
    go: 'import',
    goLabel: 'Importar',
  },
  {
    title: 'Añade capítulos y partidas',
    desc: 'Organiza la obra en capítulos y subcapítulos. Añade partidas de cero o cópialas desde Referencia.',
    done: 'partidas',
    go: 'presupuesto',
    goLabel: 'Ir al presupuesto',
  },
  {
    title: 'Mide cada partida',
    desc: 'Abre una partida y añade líneas de medición (uds × largo × ancho × alto). Encadena celdas con Tab y baja con Enter.',
    done: 'medicion',
  },
  // Medir sobre planos PDF: detrás de su interruptor (§5.9).
  ...(planosActivos()
    ? [
        {
          title: 'Mide sobre los planos',
          desc: 'Con el botón Planos, adjunta el PDF del proyecto, calibra cada página con una cota y mide con clic… Enter, Enter: cada medida entra como línea de la partida abierta, con su origen en el plano.',
          done: 'plano',
          abre: 'planos',
          goLabel: 'Abrir Planos',
        } satisfies OnboardingStep,
      ]
    : []),
  {
    title: 'Ajusta el presupuesto',
    desc: 'Cuadra el PEM a tu cifra objetivo con el coeficiente K (para ajustar los precios a la cifra pactada con el constructor).',
    done: 'coefK',
  },
  {
    title: 'Certifica por periodos',
    desc: 'Crea certificaciones y marca lo ejecutado a origen, por líneas, con precios contradictorios.',
    done: 'cert',
    go: 'certificaciones',
    goLabel: 'Ir a certificaciones',
  },
  {
    title: 'Exporta',
    desc: 'Genera .bc3 (FIEBDC-3), PDF, Excel o Word desde el botón Exportar de la barra superior.',
  },
];

export interface Feature {
  icon: IconName;
  title: string;
  desc: string;
}

/** «Medir sobre planos» (§10 de la especificación): el resumen; el detalle va
 *  en `AYUDA_PLANOS`, por secciones. */
const MEDIR_SOBRE_PLANOS: Feature = {
  icon: 'plano',
  title: 'Medir sobre planos',
  desc: 'Botón «Planos»: adjunta el PDF del proyecto, calibra cada página con una cota conocida y mide con clic… Enter, Enter. Cada medida entra como línea de la partida abierta, con su «P1 · Salón» y de dónde sale, y su número lleva de vuelta al plano. El botón de descarga de la barra del visor exporta la página con todo lo medido (PNG): cada partida de un color y, debajo, la leyenda con lo que suma cada una en esa página. Más abajo, paso a paso.',
};

/** Secciones de la ayuda de planos: el «?» de cada mensaje del visor lleva a la suya. */
export type AnclaAyuda =
  | 'planos-herramientas'
  | 'planos-medir'
  | 'planos-calibrar'
  | 'planos-cad'
  | 'planos-zonas'
  | 'planos-que-medir'
  | 'planos-escala'
  | 'planos-retocadas'
  | 'planos-revisiones'
  | 'planos-copia';

export interface SeccionAyuda {
  id: AnclaAyuda;
  titulo: string;
  puntos: string[];
}

/** «Medir sobre planos», paso a paso (§10): en lenguaje de obra. */
export const AYUDA_PLANOS: SeccionAyuda[] = [
  {
    id: 'planos-herramientas',
    titulo: 'Qué herramienta para cada partida',
    puntos: [
      'Por unidades (puertas, enchufes, luminarias): Recuento.',
      'Por longitud (rodapié, bajantes, cornisas): Longitud, o el perímetro de una Superficie o un Rectángulo.',
      'Por longitud × anchura: Rectángulo, que da el largo y el ancho, o Longitud con la anchura fija (la altura del paramento). Una Superficie propone pasar la partida a superficie directa.',
      'Por superficie directa (solados, falsos techos): Superficie o Rectángulo. Para paramentos (pintura, alicatado), Longitud × la altura.',
      'Por volumen: Rectángulo con la altura fija, o Longitud con la anchura y la altura fijas.',
      'Por superficie × espesor: Superficie o Rectángulo con el espesor fijo, o Longitud × la altura con el espesor.',
      'Por peso (acero): Longitud con el kg/m fijo o con el perfil en el comentario («Vigas IPE 300»).',
      'Recuento sirve en todas: cuenta las unidades y pide fijas las demás casillas. Si eliges una herramienta que no encaja, el visor dice cuál usar y la arma.',
    ],
  },
  {
    id: 'planos-medir',
    titulo: 'Medir: clic… Enter, Enter',
    puntos: [
      'Abre la partida, elige la herramienta y haz clic en cada punto. Enter (o doble clic) cierra la forma; escribe el comentario y Enter crea la línea, con «P1 · …» delante y de dónde sale. Retroceso quita el último punto, Esc descarta y Mayús fuerza 0/45/90°.',
      'Restar (D) mide huecos que descuentan. En Superficie y Rectángulo, el comentario propone el nombre de la estancia que lee dentro de la forma: escribe encima para cambiarlo.',
      '«Añadir también a…» lleva la misma forma a otras partidas: el suelo de una estancia como su área en Solado, su perímetro en Rodapié o su perímetro × la altura en Pintura.',
      'Una forma a medio dibujar no se pierde al cambiar de página, de plano o de partida, ni al cerrar el visor: al volver, «Seguir» la retoma. Si su herramienta no sirve para la partida abierta, queda como «Borrador para …» y «Volver» abre la suya.',
      'Sin ratón: las flechas mueven un cursor (con Mayús, de 10 en 10), Intro pone un punto donde está y Mayús+Intro cierra la forma.',
    ],
  },
  {
    id: 'planos-calibrar',
    titulo: 'Calibrar',
    puntos: [
      'Si sabes la escala del plano, escríbela en «Escala del plano: 1:[100]» (se rellena sola si el texto del plano la trae) y pulsa «Usar 1:100»: la página queda a esa escala sobre el papel del PDF (p. ej. «A3 · 420 × 297 mm»). No hace falta cota.',
      'Si no la sabes, marca una cota conocida: clic en sus dos extremos y su distancia real en metros. Cuanto más larga en pantalla, más precisa: acerca el zoom si hace falta. Si una escala habitual (1:50, 1:100…) cae dentro de su precisión, se ajusta a ella exacta.',
      'Con escala y cota, la cota la confirma: si cuadran, la página queda a la escala exacta («1:50 ajustada»). Si no cuadran, eliges con cuál seguir: la cota (el PDF se exportó a otro tamaño de papel, p. ej. un A1 a A3) o la escala del plano (la cota está mal marcada).',
      'Si la página no tiene escala pero su texto la trae («E 1:50»), el aviso de arriba ofrece «Usar 1:50» sin pasar por calibrar.',
      'Al calibrar una página, si hay otras sin escala del mismo tamaño, el aviso ofrece «Usar 1:50 en otras páginas…»: salen marcadas las que dicen la misma escala; las que no dicen ninguna, márcalas tú si van a la misma. También está en el menú ⋯.',
      'Recuento funciona sin escala.',
    ],
  },
  {
    id: 'planos-cad',
    titulo: 'El dibujo en DWG o DXF',
    puntos: [
      'También puedes adjuntar el dibujo del proyecto en DWG o en DXF, igual que un PDF. Cada hoja (cada marco) del dibujo es una página, con su título en el selector de páginas.',
      'Llega con su escala: no hay que calibrar. Sale del tamaño del marco y de las unidades del dibujo. Si el dibujo no tiene marcos y no se sabe en qué unidades está, llega sin escala y lo dice: calíbralo con una medida conocida, como un PDF.',
      'Se mide con las mismas herramientas (Longitud, Superficie, Rectángulo y Recuento), y las líneas entran igual.',
      'El botón de capas de la barra enciende y apaga las capas del dibujo; tiene un buscador, «Todas» y «Ninguna». Lo de una capa apagada no se ve, no engancha y no se pincha.',
      'Imán (I): al medir, el punto cae en el dibujo. Una marca dice dónde engancha: un cuadrado en un extremo o un vértice, un aspa en un cruce, un triángulo en un punto medio, un círculo en un centro y un reloj de arena sobre un trazo. Se apaga con su botón o con la I.',
      'Iguales (G): se mide sin dibujar. Pincha un símbolo y los cuenta todos; pincha una línea y mide todas las de su capa; pincha un recinto cerrado, o por dentro de un sombreado, y mide su superficie o su contorno, con una línea por recinto y su nombre. Si en la capa hay sombreados, «Con los sombreados» suma también lo que solo está sombreado (el falso techo de un baño), sin contar dos veces el sombreado de un recinto. Pinchado un sombreado, se cogen los de su patrón: en una misma capa cada solado puede tener el suyo. Lo que se va a medir sale marcado antes de añadirlo.',
      'En Iguales eliges dónde se busca: en la hoja que ves, en todo el dibujo (una línea por hoja) o en una zona, que se marca con dos clics en sus esquinas. La zona sirve para dejar fuera la leyenda. Un símbolo se puede limitar a su capa.',
      'Si la partida necesita un dato más (la altura que multiplica una longitud, o el largo de cada unidad), se pide ahí mismo. Intro añade las líneas y Esc da un paso atrás.',
      'Una línea de Iguales guarda con qué se midió (el bloque o la capa, la hoja y la zona), como las de Claude: se ve en su marcador y Claude la puede repetir sobre una revisión del dibujo.',
      'Las líneas que midió Claude sobre ese dibujo salen marcadas en su hoja, con el número de la línea y una «?» mientras sean propuestas. En el presupuesto, el número de la línea ofrece «Ver en plano».',
      'Lo que todavía no se ve: los sombreados, las imágenes insertadas y las referencias externas (otros DWG enlazados). Si falta una referencia, se avisa al adjuntar.',
    ],
  },
  {
    id: 'planos-zonas',
    titulo: 'Zonas con nombre',
    puntos: [
      'Una zona es un rectángulo de la página con nombre: «Vivienda A», «Nave norte», «Planta baja». Sirve en un PDF y en un dibujo DWG o DXF.',
      'Se marca con el botón de zonas de la barra: «Marcar una zona», dos clics en sus esquinas y su nombre. Esc deja de marcar. En la misma lista se cambia el nombre y se quita.',
      '«Copiar a otra hoja…» marca las zonas de la página en las otras que elijas, con el mismo nombre. En un dibujo las pone donde está la planta en cada hoja, aunque no esté en el mismo sitio; si una hoja no trae el mismo dibujo, o lo trae dos veces, te lo dice para que las mires. En un PDF van en el mismo sitio de la página. Es un solo paso de Deshacer.',
      'Se ven en la página con su contorno a trazos y su nombre. Lo que mides dentro de una lleva su nombre en el comentario, delante del que propone la página («Vivienda A · Salón»).',
      'Claude también las marca en el dibujo, y las usa para medir solo dentro de una zona o para repartir una medida en una línea por zona. Las tuyas y las suyas son las mismas.',
      'Quitar o cambiar una zona no mueve lo que ya se midió con ella: cada línea guarda su rectángulo.',
      'El plano exportado las pinta, con su nombre.',
    ],
  },
  {
    id: 'planos-que-medir',
    titulo: 'Qué medir y revisar lo propuesto',
    puntos: [
      '«Qué medir» (el botón de la lista, en la cabecera de Planos) pone a un lado del plano las partidas de la obra, por capítulos, cada una con su estado: pendiente, medida o por revisar. Sirve para medir sin ir y venir al presupuesto, sobre todo a pantalla completa.',
      'Al pinchar una partida se abre, y el plano enseña solo sus medidas. Si está pendiente, queda armada su herramienta: Recuento, Longitud o Superficie según cómo se mide (en un dibujo, Iguales para las que se cuentan). En un dibujo se encienden además las capas con las que se midió.',
      'Se puede ver solo lo pendiente o solo lo que está por revisar, y buscar una partida por su código o su título. «Medida a mano» quiere decir que ninguna de sus líneas sale de un plano.',
      'Las líneas que escribe Claude entran como propuestas: cuentan en el presupuesto, pero van marcadas con «?» hasta que las das por buenas. «N por revisar», en la cabecera, abre la revisión.',
      'La revisión las recorre una a una: abre su partida, va a su hoja y destaca en el dibujo lo que midió. Cada una se da por buena o se quita; con las flechas se pasa a otra sin decidir. También se dan por buenas de una vez todas las de la partida o todas las que quedan: es un solo paso de Deshacer.',
      'Si el dibujo con el que se midió una propuesta no está adjunto, la revisión lo dice y se puede decidir igual, con sus números a la vista.',
      'El plan de medición: cuando Claude mide una obra entera, antes propone qué va a medir. Cada fila del plan dice lo del plano que mide (un bloque, una capa, en qué hoja), cuánto espera encontrar y a qué partida va. Sale en «Qué medir», bajo su partida.',
      'Las filas del plan las apruebas tú: cada una tiene su botón «Aprobar», y arriba hay uno para todas. Claude no puede medir una fila sin aprobar ni aprobarla él. Si no te convence, la quitas con la ×; si Claude cambia lo que mide, la tienes que aprobar otra vez.',
      'Una fila pasa de «pendiente» a «medida» cuando Claude la mide. «Comprobada» quiere decir que la midió otra vez por otro método (las etiquetas, la superficie escrita en cada estancia) y dio lo mismo; «no cuadra», que dio otra cosa: al pasar el ratón salen las dos cifras. Esos dos estados los pone la aplicación, no Claude.',
    ],
  },
  {
    id: 'planos-escala',
    titulo: 'Una escala por página',
    puntos: [
      'Cada página tiene UNA escala. Si recalibras una página con líneas, Concreta pregunta si la anterior estaba mal y recalcula sus líneas en un paso de Deshacer; las retocadas a mano y las certificadas conservan la suya.',
      'Para un detalle a otra escala dentro de la misma hoja, adjunta el PDF otra vez y calibra esa copia a la escala del detalle.',
    ],
  },
  {
    id: 'planos-retocadas',
    titulo: 'Líneas retocadas',
    puntos: [
      'Si cambias a mano un número que vino del plano, la línea queda retocada: «✎» en su marcador y en el plano, y ya no se recalcula.',
      'Su marcador ofrece «Aceptar valores actuales» (mandan tus números: al recalibrar no se recalcula, y «Volver a medir» devuelve el mando al plano) o «Desvincular del plano» (conserva los números y deja de ser una medida del plano: sale de la capa).',
      'El número de la izquierda de cada línea medida es «Ver en plano»: abre el plano en su página y la destaca.',
    ],
  },
  {
    id: 'planos-revisiones',
    titulo: 'Revisiones y otro PDF',
    puntos: [
      'Si llega una versión nueva del plano, «Adjuntar revisión…» (menú ⋯) la añade como plano nuevo («Rev. B»): la anterior conserva sus escalas y sus líneas y avisa de que hay una más nueva.',
      'Al volver a adjuntar un PDF que no está y elegir otro fichero: si tiene las mismas páginas, puedes «Usar este PDF para este plano» (conserva escalas y líneas); si no, entra como revisión nueva.',
    ],
  },
  {
    id: 'planos-copia',
    titulo: 'Copia .zip frente a .json',
    puntos: [
      'El PDF se queda en este navegador, no en la obra. «Datos de la obra» → «Copia completa con planos (.zip)» guarda la obra con sus PDF, y «Importar copia» la restaura.',
      'La copia .json solo lleva el presupuesto, pero tus líneas sobreviven aunque se pierda el PDF: al volver a adjuntar el mismo PDF vuelven su escala y su capa.',
      'Si el navegador se queda sin espacio, «Liberar espacio» (en la lista de planos) borra, tras confirmar, los PDF que no usa ninguna obra; nunca los adjuntados en las últimas 24 h.',
    ],
  },
];

export const FEATURES: Feature[] = [
  {
    icon: 'ruler',
    title: 'Medición por líneas',
    desc: 'Líneas uds × largo × ancho × alto con parciales; el total alimenta la cantidad de la partida en vivo. «Medir por» cambia las columnas de cada partida (superficie directa, superficie × espesor, peso…). Las celdas admiten operaciones (5,57+3, 2×4,5, (12−0,3)/2) y perfiles, que valen su kg/m (IPE 300, HEB 200, UPN 120, Ø12; también IPE300*1,05): se ve el resultado y se guarda lo escrito. Midiendo por Peso, basta con nombrar el perfil en el comentario («Vigas IPE300») y el kg/m se rellena solo. Marca líneas con su casilla para copiarlas o cortarlas a otra partida, duplicarlas, subirlas o bajarlas y borrarlas en bloque; «Pegar N líneas», en el pie, las deja en la partida abierta. Lo copiado se pega también en Excel o Google Sheets, y un bloque copiado de una hoja de cálculo (comentario y casillas) se pega como líneas nuevas.',
  },
  {
    icon: 'split',
    title: 'Referencia',
    desc: 'Abre una base de precios u otra obra en paralelo y copia partidas (o capítulos enteros) a la tuya.',
  },
  {
    icon: 'layers',
    title: 'De dónde sale cada precio',
    desc: 'Cada partida lleva un distintivo con la fuente de su precio: BASE (copiada de una base o de otra obra, sin tocar), ADAPTADA (de una base, con el descompuesto cambiado), OFERTA o A MANO. Un precio que sale de su propio descompuesto no lleva distintivo: se ve en el color de la cifra. En «Justificación del precio», al pie, se escribe de dónde sale un precio a mano o de una oferta (la empresa y la fecha, o quién lo dio), y «Sacar el precio del descompuesto» lo liga otra vez a su justificación. La hoja Resumen dice cuánto del presupuesto sale de cada fuente, para revisar antes lo que pesa mucho y no viene de una base.',
  },
  {
    icon: 'split',
    title: 'Líneas que salen de otra partida',
    desc: 'Hay partidas que no se miden: salen de otra. 8 m de cable por luminaria, una caja por mecanismo, dos manos de pintura por m² de tabique. En la medición, «Línea de otra partida» pide la partida y cuánto por cada unidad suya, y añade una línea que vale esa cantidad por el factor. Desde entonces la línea cambia sola cuando cambia la otra partida. Su marcador (el número con una ×) dice de dónde sale, lleva a esa partida y deja desvincularla. Para otro factor, escríbelo en su casilla; si escribes encima de la cantidad que viene de la otra partida, la línea se desvincula y conserva sus números.',
  },
  {
    icon: 'grip',
    title: 'Ordenar a mano',
    desc: 'Arrastra una partida por su asa (o un capítulo/subcapítulo del árbol) para cambiar el orden; en el menú ⋮ tienes Subir y Bajar. La numeración se rehace sola. Las líneas de medición se ordenan igual: por su asa, con Alt+↑/↓ o con Subir y Bajar de la barra de selección.',
  },
  {
    icon: 'clipboardCheck',
    title: 'Certificaciones',
    desc: 'Certifica por periodos y por líneas, con retención y precios contradictorios; documento reproducible.',
  },
  {
    icon: 'download',
    title: 'Exportar',
    desc: '.bc3 FIEBDC-3 para Presto/Arquímedes, además de PDF, Excel y Word.',
  },
  // Medir sobre planos PDF: detrás de su interruptor hasta la puerta cronometrada.
  ...(planosActivos() ? [MEDIR_SOBRE_PLANOS] : []),
];

export interface ShortcutRow {
  keys: string[];
  label: string;
}
export interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

/** Grupos de atajos. `mod` = "Ctrl" o "⌘" según la plataforma. */
export function shortcutGroups(mod: string): ShortcutGroup[] {
  return [
    {
      title: 'General',
      rows: [
        { keys: [mod, 'K'], label: 'Buscar partida en la obra' },
        { keys: ['Supr'], label: 'Eliminar la partida seleccionada (con deshacer)' },
        { keys: ['Esc'], label: 'Cerrar referencia / deseleccionar partida' },
        { keys: [mod, 'C'], label: 'Copiar la partida seleccionada' },
        { keys: [mod, 'V'], label: 'Pegar en el capítulo/subcapítulo activo' },
        { keys: ['?'], label: 'Abrir esta ayuda' },
      ],
    },
    ...(planosActivos()
      ? [
          {
            title: 'Visor de planos',
            rows: [
              { keys: ['M'], label: 'Mano: mover y seleccionar' },
              { keys: ['L'], label: 'Longitud' },
              { keys: ['S'], label: 'Superficie' },
              { keys: ['R'], label: 'Rectángulo (tres clics)' },
              { keys: ['N'], label: 'Recuento' },
              { keys: ['D'], label: 'Restar (descontar), conmutador' },
              { keys: ['C'], label: 'Calibrar la página' },
              { keys: ['Re Pág', 'Av Pág'], label: 'Página anterior y siguiente' },
              { keys: ['F'], label: 'Ajustar a la ventana' },
              { keys: ['+', '−'], label: 'Acercar y alejar (también Ctrl + rueda, al cursor)' },
              { keys: ['Espacio'], label: 'Mantener y arrastrar para desplazar (también botón central)' },
              { keys: ['Enter'], label: 'Cerrar la forma; en el comentario, crear la línea' },
              { keys: ['Retroceso'], label: 'Quitar el último punto (no toca el historial)' },
              { keys: ['Mayús'], label: 'Forzar 0/45/90°' },
              { keys: ['← → ↑ ↓'], label: 'Cursor de teclado: moverlo 1 px (con Mayús, 10)' },
              { keys: ['Enter'], label: 'Con el cursor de teclado, poner un punto donde está' },
              { keys: ['Mayús', 'Enter'], label: 'Con el cursor de teclado, cerrar la forma' },
              { keys: ['Supr'], label: 'Con Mano, borrar la línea de la forma seleccionada' },
              { keys: ['Esc'], label: 'Descartar la forma; en reposo, cerrar el visor' },
            ],
          },
        ]
      : []),
    {
      title: 'Líneas de medición',
      rows: [
        { keys: ['Tab'], label: 'Ir a la celda siguiente y editarla' },
        { keys: ['Shift', 'Tab'], label: 'Ir a la celda anterior' },
        { keys: ['Enter'], label: 'Bajar en la misma columna' },
        { keys: [mod, 'Enter'], label: 'Añadir línea nueva' },
        { keys: ['Esc'], label: 'Cancelar la edición de la celda; después, quitar la selección o el corte' },
        { keys: ['Shift', 'Espacio'], label: 'Seleccionar o quitar la línea' },
        { keys: ['Shift', '↑ ↓'], label: 'Ampliar la selección' },
        { keys: ['Alt', '↑ ↓'], label: 'Subir o bajar la línea (o la selección)' },
        { keys: [mod, 'C'], label: 'Copiar la línea (o la selección), también para Excel' },
        { keys: [mod, 'X'], label: 'Cortar la línea (o la selección) para moverla al pegar' },
        { keys: [mod, 'V'], label: 'Pegar detrás de la línea (líneas de Concreta o filas de Excel)' },
        { keys: [mod, 'D'], label: 'Duplicar la línea (no rellena hacia abajo)' },
      ],
    },
  ];
}
