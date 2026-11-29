/* ===========================================================================
   core/types — modelo de dominio (portado de data.js/refdata.js).
   Tipos canónicos, agnósticos de React. Los precios van en EUROS (float de 2
   decimales, como el banco de precios); la aritmética de IMPORTES se hace en
   céntimos enteros en `core/money` (acumulación exacta, §0 decisión 2).
   =========================================================================== */

import type { ControlPartida } from './pcc/tipos';
import type { ResiduoPartida } from './rcd/tipos';

export type ResourceType = 'MO' | 'MQ' | 'MAT' | '%CI';

/** Casillas de una línea de medición, en el orden del ~M de FIEBDC. */
export type MedDim = 'uds' | 'largo' | 'ancho' | 'alto';

/** Línea de medición: uds × largo × ancho × alto. Dimensión vacía = factor 1;
 *  las CUATRO vacías = línea de comentario, parcial 0 (ver `lineParcial`). */
/** Lo que era una línea de medición al certificarla (`Cert.lineSnap`, v12). */
export interface LineaCertificada {
  comment: string;
  /** uds · largo · ancho · alto, como en la línea ('' = vacía). */
  dims: (number | '')[];
}

export interface MedLine {
  /**
   * Id estable de la línea (F4): la certificación por líneas guarda un SNAPSHOT
   * de cantidad por `id` (`Cert.lineQty`), así que el id debe sobrevivir a editar
   * otras líneas. Lo asigna `addMedLine` (store) y el normalizador del seed.
   */
  id: string;
  comment: string;
  uds: number | '';
  largo: number | '';
  ancho: number | '';
  alto: number | '';
  /**
   * Operación tecleada en una casilla ("5,57+3"), por casilla. Lo que cuenta es
   * el NÚMERO de la casilla (su resultado): esto solo deja ver y retocar de
   * dónde sale. Escribir un número suelto en la casilla la borra
   * (`editMedLine`), así que nunca contradice al valor.
   */
  expr?: Partial<Record<MedDim, string>>;
  /**
   * De qué plano, página y geometría sale la línea (medir sobre planos PDF,
   * schema v6). Opcional: una línea sin `origen` es una línea de siempre. Lo que
   * cuenta sigue siendo el número de cada casilla; `origen.valores` guarda lo
   * que escribió el plano, así una casilla retocada a mano se ve.
   *
   * Una línea medida por el agente sobre un DWG o un DXF lleva un `OrigenCad`
   * (`tipo: 'cad'`): la consulta con la que se midió, para repetirla. Una app
   * que no lo conozca lo trata como ilegible: lo conserva y no toca los números.
   *
   * [v16] Una línea derivada lleva un `OrigenDerivada` (`tipo: 'derivada'`): la
   * partida de la que sale y el factor (`core/medDerivada`). El store la pone
   * al día cuando cambia la cantidad de esa partida.
   */
  origen?: OrigenPlano | OrigenCad | import('./medDerivada').OrigenDerivada;
}

/**
 * Forma de medir de una partida: qué columnas enseña su tabla de medición y
 * cómo se llaman (ver `core/medForma`). Es solo PRESENTACIÓN: el dato vive
 * siempre en las cuatro casillas de `MedLine`.
 */
export type MedForma = 'ud' | 'lin' | 'sup' | 'area' | 'vol' | 'areaEsp' | 'peso';

/**
 * Línea de justificación de precio dentro de una partida. En runtime sólo
 * `code/type/cantidad` son propios de la partida; `desc/ud/precio` viven en el
 * banco (por `code`) y aquí sólo aparecen en datos semilla para sembrarlo.
 * `%CI` es especial: no es un recurso, es un % sobre el coste directo.
 */
export interface Item {
  code: string;
  type: ResourceType;
  cantidad: number; // rendimiento, propio de la partida
  desc?: string;
  ud?: string;
  precio?: number; // euros — sólo en semilla; en runtime se lee del banco
}

/** Concepto del banco de recursos compartido (indexado por `code`). */
export interface Recurso {
  type: ResourceType;
  desc: string;
  ud: string;
  precio: number; // euros
}

export interface Partida {
  id: string;
  /** Id del contenedor INMEDIATO (sub a cualquier profundidad del capítulo);
   *  `undefined` = partida directa del capítulo. */
  sub?: string;
  pos: string;
  code: string;
  title: string;
  ud: string;
  /**
   * Precio unitario EFECTIVO en EUROS (lo usa `partidaImporte`). §0 decisión 6:
   * por defecto = `descompUnit(items)` (suma de la justificación); el store lo
   * recalcula al editar recursos mientras `precioManual` sea falsy. Si el usuario
   * lo escribe a mano → `precioManual=true` y queda fijo (override señalizado).
   */
  precio: number;
  /** Override manual del precio: si true, `precio` no se recalcula del descompuesto. */
  precioManual?: boolean;
  cantidad?: number; // cantidad fija si no hay medición
  desc: string;
  med: MedLine[];
  /** Forma de medir elegida a mano. undefined = la que toca por la unidad
   *  (`formaDeUd`): cambiar la ud de m a m² cambia también las columnas. */
  medForma?: MedForma;
  items: Item[];
  mainType?: ResourceType; // badge de tipo dominante
  fromBase?: boolean; // chip "BASE" hasta que se edita
  contradictorio?: boolean; // chip "P.C."
  baseSource?: string;
  /**
   * [v15] De dónde sale el precio, cuando no se deduce del dato: de una base,
   * adaptada de una base, de una oferta o a mano (`core/precioFuente`). Lo pone
   * el store al copiar de una base, al escribir un precio y al cambiar el
   * descompuesto. undefined = se deduce (`fuenteDePrecio`).
   */
  precioFuente?: import('./precioFuente').FuentePrecio;
  /** % de costes indirectos de la fuente (.bc3 CYPE), para mostrarlo como badge.
   *  El CI NO se pliega en `precio` (CYPE lo muestra aparte); aquí queda VISIBLE.
   *  undefined = la partida no procede de una base con CI declarado. */
  ciPct?: number;
  /**
   * Residuo que da la partida para el estudio de gestión de residuos (schema
   * v7, `core/rcd`): códigos LER y cómo pasar su medición a t y m³. No es
   * parte de la definición de precio: asignarlo no pasa por el copy-on-write.
   * undefined = sin asignar.
   */
  rcd?: ResiduoPartida;
  /**
   * Control de calidad que dispara la partida (plan de control, `core/pcc`):
   * familia, hormigón y acero (schema v8). Como `rcd`, no pasa por el
   * copy-on-write. undefined = sin asignar.
   */
  pcc?: ControlPartida;
}

/**
 * Subcapítulo, RECURSIVO (N niveles): un sub puede contener subs. La estructura
 * (árbol de contenedores) vive aquí; el contenido (partidas) sigue PLANO por
 * capítulo en `PartidasMap`, etiquetado por su contenedor INMEDIATO vía
 * `Partida.sub` (id de un contenedor a CUALQUIER profundidad del capítulo).
 *
 *   Chapter ─ children ─► SubChapter ─ children ─► SubChapter … (árbol)
 *   partidas[ch.id] = Partida[]   con  p.sub = id del contenedor inmediato
 *                                      (undefined = directa del capítulo)
 */
export interface SubChapter {
  id: string;
  code: string;
  title: string;
  children?: SubChapter[];
}

export interface Chapter {
  id: string;
  code: string;
  title: string;
  children?: SubChapter[];
}

/**
 * Línea de precio contradictorio (F4.4): trabajo extra acordado en obra que NO
 * está en el presupuesto. Vive DENTRO de la certificación (no toca `partidas`
 * ni el PEM base — eng-review F4 §4). `precio` es el precio EFECTIVO acordado:
 * NO se escala por el coeficiente K (a diferencia de las partidas, el K es la
 * baja de adjudicación y el contradictorio ya se pacta a precio final).
 */
export interface CertExtra {
  id: string;
  chapterId: string; // capítulo al que cuelga (agrupación y subtotales)
  pos: string; // "C1", "C2"… posición dentro del capítulo
  title: string;
  ud: string;
  cantidad: number; // ejecutada A ORIGEN (como `Cert.data`)
  precio: number; // euros, precio efectivo (sin K)
}

/**
 * Ajuste económico configurable del resumen de una certificación: descuento por
 * pago adelantado, retención extra, corrección puntual de una cert anterior,
 * o cualquier concepto libre. Suma o resta a la base imponible, ANTES de IVA.
 * Vive DENTRO de la cert (como los snapshots) para que el documento siga siendo
 * reproducible: editar un ajuste no reescribe certs ya firmadas.
 */
export interface Ajuste {
  id: string;
  concepto: string; // texto libre, p.ej. "Descuento pago adelantado"
  /** 'pct' → % sobre el importe de ESTA cert (pecEsta); 'fijo' → importe fijo en euros. */
  tipo: 'pct' | 'fijo';
  /** pct → fracción 0..1 (como `Cert.retencion`); fijo → euros (float 2 dec). */
  valor: number;
  /** -1 resta (descuento/retención), +1 suma (devolución/corrección). */
  signo: -1 | 1;
  /** true → `addCert()` lo hereda a la cert siguiente (como la retención). */
  recurrente: boolean;
  /** Marca semántica. `'retencion'` = retención de garantía: cuenta en el retenido
   *  acumulado y recibe trato especial en la UI (opción predefinida al añadir,
   *  guarda de doble retención). `undefined` = ajuste normal. Campo opcional y
   *  retrocompatible: no necesita migración de esquema (undefined = lo de antes). */
  preset?: 'retencion';
}

/** Certificación: `data[partidaId]` = cantidad ejecutada A ORIGEN. */
export interface Cert {
  id: string;
  num: number;
  period: string;
  retencion: number; // 0..1
  data: Record<string, number>;
  /**
   * Certificación por líneas (F4.3): cantidad ejecutada por línea de medición,
   * CONGELADA al marcar (snapshot). `lineQty[partidaId][lineId]` = cantidad de
   * esa línea hecha en ESTA cert (= su parcial si entera, o menos si parcial).
   * `data[partidaId]` = max(Σ lineQty, a-origen de la cert ANTERIOR) cuando la
   * partida se certifica por líneas — el SUELO (auditoría D-06) impide que
   * marcar/desmarcar líneas deshaga en silencio lo certificado a mano en una
   * cert previa (cert negativa sin querer); bajar del anterior exige TECLEAR
   * la cantidad. Teclear a mano borra `lineQty[partidaId]` (override). Estable
   * frente a editar la medición después (la cert no cambia sola).
   */
  lineQty?: Record<string, Record<string, number>>;
  /**
   * Qué era cada línea certificada (v12), CONGELADO al marcarla como `lineQty`:
   * `lineSnap[partidaId][lineId]`. Si después se borra o se cambia la línea, la
   * cert sigue diciendo qué se certificó (es un documento de cobro, T-2). Va y
   * viene con `lineQty`; las certs anteriores a v12 lo traen de la migración
   * solo para las líneas que aún existían.
   */
  lineSnap?: Record<string, Record<string, LineaCertificada>>;
  /** Precios contradictorios de ESTA cert (F4.4). Ver `CertExtra`. */
  extras?: CertExtra[];
  /**
   * Partidas CERRADAS en esta cert (la contraparte de los contradictorios): lo
   * que falta por ejecutar (ofertada − ejecutada a origen) no se va a hacer y
   * sale del presupuesto VIGENTE, que es la base de la ejecución global. Sin
   * nada ejecutado = «No se ejecuta»; con algo = «se cierra con lo hecho». La
   * cantidad queda bloqueada mientras esté cerrada. No mueve dinero (lo que no
   * se ejecuta ya no se certificaba); `addCert` la hereda, y marcarla en la
   * cert N no reescribe el % de las anteriores. undefined = ninguna.
   */
  cerradas?: Record<string, true>;
  /** Ajustes económicos extra del resumen de ESTA cert. Ver `Ajuste`. undefined = ninguno. */
  ajustes?: Ajuste[];
  /**
   * Snapshot de precios (F7.0, cierra el residuo de precio de T-2): precio
   * unitario en EUROS (SIN K) por partida, CONGELADO al certificarla (espeja
   * `lineQty`, que congela cantidades al marcar). `certCalc` valora la partida
   * con este precio × `coefK` congelado si existe; en vivo si no (certs
   * legadas anteriores a F7.0). `addCert` hereda los precios de la última cert
   * (su "anterior" reproduce lo ya certificado) y congela al precio vivo los
   * que falten. Editar el presupuesto (recurso/precio/K) ya no reescribe
   * certificaciones → el documento exportado (F7.1) es reproducible.
   */
  priceSnapshot?: Record<string, number>;
  /** Coeficiente K congelado junto al snapshot (valora las partidas congeladas). */
  coefK?: number;
  /** Fecha ISO del último precio congelado (trazabilidad del doc, design review F7.1). */
  snapshotAt?: string;
  /**
   * Pies de firma por rol (eng-review OV1): firmantes CONGELADOS en la primera
   * exportación con firma DEFINITIVA (con Dirección Facultativa). Reexportar una
   * cert vieja reproduce QUIÉN la firmó, aunque después cambie la DF o la
   * constructora. Espeja `priceSnapshot`/`lineQty`; si falta o es PROVISIONAL
   * (vacío o solo constructora, sellado antes de rellenar la DF) se compone en
   * vivo hasta que haya sello definitivo (`firmaCertDefinitiva`).
   */
  firmantesSnapshot?: Firmante[];
  /** Fecha ISO de firma, congelada junto a `firmantesSnapshot` (línea «En X, a Y»). */
  firmadoAt?: string;
  /**
   * Emitida (v13, T-2): fecha ISO. Mientras lo esté, nada de la cert cambia
   * (cantidades, líneas, contradictorios, cerradas, ajustes, periodo,
   * retención): el store lo rechaza. Se emite en orden y solo se reabre la
   * última emitida, dejando rastro en `historial`. Ausente = borrador.
   */
  emitidaAt?: string;
  /** Rastro de emisiones y reaperturas (v13), en orden. */
  historial?: { accion: 'emitida' | 'reabierta'; fecha: string }[];
}

/**
 * Agente de la dirección facultativa: un técnico que firma los documentos
 * (director de obra ×1-2, de ejecución ×0-1, coordinador de S+S…). Lista
 * flexible en `Obra.direccionFacultativa`; el orden es el orden de firma.
 */
export interface Agente {
  id: string;
  /** Rol libre: «Director de obra», «Director de ejecución de obra», «Coordinador de S+S»… */
  rol: string;
  nombre: string;
  /** Nº de colegiado (solo técnicos). '' o ausente → no se pinta. */
  colegiado?: string;
}

/**
 * Firmante RESUELTO de un pie de firma (rol + nombre + línea secundaria).
 * Lo componen `firmaFor`/los agentes; lo congela `Cert.firmantesSnapshot`.
 */
export interface Firmante {
  rol: string;
  nombre: string;
  /** Línea bajo el nombre: «Col. 1234» (técnico) o «Por la constructora: X». */
  sub?: string;
}

/** Tasas económicas. Estado del store, NUNCA globals mutados (§8 riesgos). */
export interface Rates {
  iva: number; // p.ej. 0.10 | 0.21
  gg: number; // gastos generales, p.ej. 0.13
  bi: number; // beneficio industrial, p.ej. 0.06
  /**
   * Costes indirectos de la OBRA (RGLCAP art. 130): fracción sobre los costes
   * directos que entra DENTRO del PEM (PEM = CD + CI), antes de GG/BI. 0 = los
   * precios ya los llevan plegados (lo normal si el banco los mete en cada
   * descompuesto); los bancos que los declaran aparte —CYPE— dejan su % en el
   * chip `Partida.ciPct`, y la hoja Resumen lo propone. Ver `core/totales`.
   */
  ci: number;
  /**
   * Coeficiente K global de obra (FIEBDC `~K`): escala los precios unitarios
   * para cuadrar el PEM a una cifra objetivo (alza o baja). 1 = sin ajuste.
   * Requisito de dominio del spike §0.5 / `TODOS.md` T-8.
   */
  coefK: number;
}

export interface Obra {
  denominacion: string;
  direccion: string;
  localidad: string;
  /** Observaciones y notas de la hoja Resumen (F7.1, design review D1). */
  notes?: string;
  /**
   * Dirección facultativa (pies de firma por rol): técnicos que firman las
   * certificaciones. Lista editable en «Datos de la obra»; el orden es el orden
   * de firma. Sustituye al antiguo `redactor`/`lugar`/`fecha` (migración v3→v4).
   */
  direccionFacultativa?: Agente[];
  /** De qué base oficial sale esta obra de referencia (`core/basesOficiales`).
   *  Viaja con los datos: sobrevive a la copia `.json` y a rehacer el índice. */
  fuenteOficial?: FuenteOficial;
  /** Obra de SOLO referencia (para copiar partidas, no para editar). Duplica el
   *  `kind` de la meta dentro de los datos: si el índice se pierde, `reconcile`
   *  la recupera como referencia y no como obra de trabajo. */
  soloReferencia?: true;
  /** Del edificio, tecleados una vez en la ficha: los leen el estudio de
   *  residuos y el plan de calidad (TD2, schema v9). Ver `core/edificio`. */
  superficieConstruida?: number | null;
  plantasSobreRasante?: number | null;
  plantasBajoRasante?: number | null;
  [k: string]: unknown; // promotor/constructor… se completan en F6
}

/** Origen de una referencia descargada de una base oficial: lo que se cita
 *  (organismo, edición, fecha de actualización) y cuándo se bajó. Fechas ISO
 *  `aaaa-mm-dd`; `actualizada` es `null` si el organismo no la publica. */
export interface FuenteOficial {
  baseId: string;
  organismo: string;
  edicion: string;
  actualizada: string | null;
  pagina: string;
  descargadaEl: string;
}

/**
 * Rastro de una partida BORRADA con importe certificado (tombstone, schema v3):
 * lo mínimo para que las certs la muestren CON NOMBRE en «Eliminado del
 * presupuesto» — la valoración sale del `priceSnapshot` de cada cert, no de
 * aquí. Se apunta al borrar (deletePartida/deleteChapter, solo si alguna cert
 * la tiene certificada) y se retira si el undo la restaura.
 */
export interface PartidaBaja {
  code: string;
  title: string;
  ud: string;
}

/** Banco de recursos indexado por código. */
export type Banco = Record<string, Recurso>;

/** Partidas agrupadas por id de capítulo. */
export type PartidasMap = Record<string, Partida[]>;

/* ---- Planos (medir sobre planos PDF, schema v6) -----------------------------
   Contrato de la «Especificación · Etapa A» (docs/plan-medir-planos-pdf.md,
   §1.2). Los PDF no viven en la obra: su huella apunta al almacén
   `concreta-planos` (persist/planos). v6 trae desde el principio los campos de
   A1 y B, así las subetapas siguientes no suben la versión. */

/** sha256 de los bytes del fichero, en hexadecimal minúsculo (64 caracteres). */
export type Huella = string;

/** Punto en coordenadas de página: espacio de usuario del PDF, con la y hacia
 *  arriba, SIN rotar (independiente del zoom y de /Rotate), redondeado a 0,01. */
export type Punto = [number, number];

/** Un plano adjunto a la obra (sus bytes van aparte, por `huella`). */
export interface PlanoMeta {
  id: string;
  /** 'imagen' llega en la Etapa B. 'cad' es un dibujo DWG o DXF: cada hoja
   *  (marco) del dibujo es una página, con su escala puesta al adjuntarlo. */
  tipo: 'pdf' | 'imagen' | 'cad';
  /** Nombre editable («Planta primera»). */
  nombre: string;
  /** Nombre original del fichero. */
  archivo: string;
  /** Bytes del fichero. */
  tamano: number;
  /** Clave de sus bytes en el almacén. */
  huella: Huella;
  /** [A1] huellas anteriores («Usar este PDF para este plano»), de más antigua a más nueva. */
  huellasAnteriores?: Huella[];
  /** ≥ 1. */
  paginas: number;
  /** Rótulo corto por página («P1»): prefijo del comentario. */
  etiquetas?: Record<number, string>;
  /** UNA calibración activa por página calibrada. */
  escalas: Record<number, Escala>;
  /** [A1] «Rev. B». */
  revision?: string;
  /** [A1] id del plano de la revisión anterior. */
  sustituye?: string;
  /** ISO: fuera de las listas, se conserva por la procedencia de sus líneas. */
  quitado?: string;
}

/** Calibración de una página. */
export interface Escala {
  /** Id nuevo en CADA calibración; `origen.calRev` lo copia. */
  rev: string;
  /** Metros por unidad de página; finito y > 0. */
  mPorUnidad: number;
  /** N de «1:N», con 1 decimal. Solo para enseñar. */
  n: number;
  /** La cota de calibración; falta si la página se puso a la escala del plano sin cota. */
  ref?: { a: Punto; b: Punto; metros: number };
  /** Una cota de control o la escala del plano con que cuadró la cota. Opcional:
   *  no hace falta para medir. */
  comprobacion?: Comprobacion;
  /** [A1] la N de «1:N» leída del cajetín. */
  escalaDeclarada?: number;
  /** [A1] `mPorUnidad` llevada a la declarada exacta (< 1 %). */
  ajustada?: boolean;
  at: string;
}

/** `desviacion` es una fracción: 0,003 = 0,3 %. */
export type Comprobacion =
  | { fuente: 'cota'; a: Punto; b: Punto; metros: number; medidos: number; desviacion: number }
  | { fuente: 'cajetin'; escalaDeclarada: number; desviacion: number };

export type Herramienta = 'longitud' | 'superficie' | 'rectangulo' | 'recuento';
export type Magnitud = 'recuento' | 'longitud' | 'perimetro' | 'area' | 'lados' | 'longitudPorFactor';

export interface OrigenComun {
  planoId: string;
  /** La del PDF con el que se midió: manda en «Ver en plano». */
  huella: Huella;
  /** Desde 1. */
  pagina: number;
  /** Identidad de UNA geometría inmutable: misma `formaId` ⇒ mismos puntos. */
  formaId: string;
  magnitud: Magnitud;
  /** Casillas que salen del plano, fijadas al medir. */
  slots: MedDim[];
  /** Lo escrito en cada casilla de `slots` al medir. */
  valores: Partial<Record<MedDim, number>>;
  /** Dimensiones fijas escritas en casillas. */
  fijas?: Partial<Record<MedDim, number>>;
  /** Solo el multiplicador dentro de `expr` (la h de «(tramos)×h»). */
  factor?: number;
  /** [A1] «Aceptar valores actuales». */
  aceptada?: boolean;
  at: string;
}
export interface OrigenConEscala extends OrigenComun {
  /** `Escala.rev` con la que se midió. */
  calRev: string;
  /** Escala congelada al medir. */
  mPorUnidad: number;
  /** Su «1:N», para enseñar. */
  n: number;
  /** [A1] la escala estaba ajustada al cajetín. */
  escalaAjustada?: boolean;
}
export type OrigenPlano =
  | (OrigenConEscala & { herramienta: 'longitud'; puntos: Punto[] })
  | (OrigenConEscala & { herramienta: 'superficie'; puntos: Punto[] })
  | (OrigenConEscala & { herramienta: 'rectangulo'; puntos: [Punto, Punto, Punto, Punto] })
  | (OrigenComun & { herramienta: 'recuento'; puntos: Punto[]; mPorUnidad: 1 });

/* ---- medir sobre un plano CAD (el agente, B2) ---------------------------- */

/** Qué parte de una medición es una línea: toda, la de una hoja o un elemento. */
export type ParteCad =
  | { por: 'total' }
  | { por: 'hoja'; hoja: number }
  | { por: 'elemento'; id: string }
  /** [v17] Lo de una zona de la obra (su id); '' = lo que no cae en ninguna. */
  | { por: 'zona'; zona: string }
  /** [v18] Lo que lleva este rótulo al lado (el circuito: «C5»); '' = sin rótulo. */
  | { por: 'rotulo'; rotulo: string };

/** El dibujo sobre el que se midió. */
export interface PlanoCadRef {
  /** El nombre del fichero («proyecto.dwg»). */
  nombre: string;
  /** Su ruta desde la carpeta de la obra, con «/» («planos/proyecto.dwg»). Sin
   *  ella (el dibujo está en otro disco), para repetir la medida hay que darla. */
  ruta?: string;
  /** sha256 del fichero con el que se midió. */
  huella: string;
  /** sha256 de sus referencias externas, juntas, si tiene. */
  huellaRefs?: string;
}

/**
 * De dónde sale una línea medida sobre un DWG o un DXF: la CONSULTA que se
 * lanzó y lo que dio (docs/plan-medicion-agentica-planos.md §5). Las líneas de
 * una misma medición comparten `medicionId` y `consulta`, y cada una dice qué
 * parte es. Con eso la medida se repite sobre el mismo dibujo, o sobre su
 * revisión, y se ve qué cambió.
 */
export interface OrigenCad {
  tipo: 'cad';
  plano: PlanoCadRef;
  medicionId: string;
  /** [v14] La fila del plan de medición con la que se midió (`FilaPlan.id`). */
  fila?: string;
  consulta: import('./cadConsulta').Consulta;
  /** Las unidades del dibujo con las que se midió. */
  unidades: import('./cadConsulta').UnidadDibujo;
  /** Las dio el técnico (el dibujo no las decía con seguridad). */
  unidadesDadas?: boolean;
  parte: ParteCad;
  magnitud: import('./cadConsulta').QueMedir;
  /** Lo medido en esta parte: ud, m o m². Siempre positivo. */
  cantidad: number;
  /** Cuántos elementos del dibujo. */
  elementos: number;
  /** Sus identificadores en el dibujo (handles), si no son demasiados. */
  ids?: string[];
  /** Casillas que salen del plano, fijadas al medir. */
  slots: MedDim[];
  /** Lo escrito en cada casilla de `slots` al medir. */
  valores: Partial<Record<MedDim, number>>;
  /** Dimensiones fijas escritas en casillas (la altura del tabique). */
  fijas?: Partial<Record<MedDim, number>>;
  /** La altura que multiplica dentro de la casilla («12,5×2,7»). */
  factor?: number;
  /** La escribió el agente y el técnico aún no la ha dado por buena. */
  propuesta?: boolean;
  at: string;
}

/** Dato de planos que rompería el render y se aparta al cargar, con su valor
 *  crudo y su ruta (`planos/3`, `partidas/c01/p-12/med/l-4/origen`). */
export interface Ilegible {
  donde: string;
  valor: unknown;
}
