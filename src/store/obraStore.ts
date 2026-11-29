/* ===========================================================================
   store/obraStore — estado global de la obra (Zustand + Immer).
   ---------------------------------------------------------------------------
   Reúne el estado de DOMINIO (capítulos, partidas, banco, certs, tasas, obra),
   sembrado desde `core/seed`, con el estado de UI (vista activa, capítulo
   seleccionado, capítulos desplegados, certificación en curso). Las tasas son
   estado del store, NUNCA globals mutados (§8 del plan; era un hack del
   prototipo `window.IVA_RATE`).

   F-04 (auditoría): este fichero ya no es el «god store» monolítico. Ensambla
   el estado + las acciones de UI/ciclo de vida, y COMPONE tres slices (patrón
   slice de Zustand) sin cambiar la API pública:
     · `./schema`               — SCHEMA_VERSION, migraciones, to/fromSerializable,
                                   seed/blank (lo que consume `persist/`).
     · `./slices/certSlice`     — certificación (cantidades, contradictorios, ajustes).
     · `./slices/copySlice`     — copia de partidas de Referencia (+ tipos de copia).
     · `./slices/estructuraSlice`— CRUD estructural + edición in-situ + copy-on-write.
   Los símbolos públicos de esos módulos se RE-EXPORTAN aquí para que `./obraStore`
   (y el barrel `./index`) mantengan la superficie de exports byte a byte.
   =========================================================================== */
import { create, type StateCreator } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import type { Agente, Cert, Escala, MedForma, MedLine, Partida, PlanoMeta, Rates, Recurso, ResourceType } from '../core/types';
import type { FuentePrecio } from '../core/precioFuente';
import { CAMPOS_EDIFICIO, numeroEdificio, type Edificio } from '../core/edificio';
import { composeCertFirmantes, firmaCertDefinitiva } from '../core/listado';
import { ancestorIds, findNode } from '../core/tree';
import { rawUuid } from '../core/id';
import type { ImportedObra } from '../core/bc3import';
import { REF_SOURCES, type RefCopyItem, type RefDrag, type Resolution } from '../core/refdata';
import type { View } from '../layout/types';
import { useToastStore } from './toastStore';
import { ALL, nextAgenteId } from './base';
import { DOMAIN_KEYS, SCHEMA_VERSION, blankObraData, seedObraData, type DomainKey, type ObraData } from './schema';
import { createCertSlice } from './slices/certSlice';
import { createCopySlice, type PendingCopy } from './slices/copySlice';
import { createEstructuraSlice } from './slices/estructuraSlice';
import type { PartidaGestionRcd } from '../core/rcd/capitulo';
import { createRcdSlice, type RefPartidaRcd } from './slices/rcdSlice';
import type { EstudioRcdDatos, ResiduoPartida } from '../core/rcd/tipos';
import { createPccSlice, type RefPartidaPcc } from './slices/pccSlice';
import type { ControlPartida, PlanCalidadDatos, PrecioCopiado } from '../core/pcc/tipos';
import type { PartidaControlPropuesta } from '../core/pcc/capitulo';
import type { Oferta } from '../core/ofertas';
import type { ComprobacionFila, FilaPlan } from '../core/planMedicion';
import type { Zona } from '../core/zonas';
import { createZonasSlice } from './slices/zonasSlice';
import { createOfertasSlice } from './slices/ofertasSlice';
import { createPlanMedicionSlice } from './slices/planMedicionSlice';
import { createEssSlice } from './slices/essSlice';
import type { EstudioSsDatos } from '../core/ess/tipos';
import {
  createPlanosSlice,
  type DestinoPlano,
  type ExpectDoc,
  type ExpectMedida,
  type ExpectLinea,
  type ExpectRecalculo,
  type ExpectRemedir,
} from './slices/planosSlice';
import type { NewCadLine } from '../core/cadLineas';
import type { NewPlanoLine } from '../core/planoMedida';
// Historial de Deshacer/Rehacer (undo/redo global): `loadObra`/`reset` envuelven
// su `set` en `pauseHistory` para NO registrar la carga y vaciar el historial (un
// undo no cruza obras, análogo D-08). Import de un solo sentido: `temporal` solo
// importa el TIPO de este módulo (se borra en compilación) → sin ciclo runtime.
import { historyCheckpoint, pauseHistory, reconcileUi } from './temporal';
import { reusar } from '../core/reusar';
// Pestaña de solo lectura (T-19): el `set` rechaza los cambios de la obra.
import { guardaSoloLectura } from './soloLectura';
// Las líneas derivadas siguen a la cantidad de su partida en cada cambio.
import { siguenDerivadas } from './derivadas';

// --- superficie pública de `./obraStore` (invariante F-04: no cambia nada) ---
export { ALL };
export { DOMAIN_KEYS, SCHEMA_VERSION, blankObraData, seedObraData };
export { toSerializable, fromSerializable } from './schema';
export type { DomainKey } from './schema';
export { copyTargetOf } from './slices/copySlice';
export type { ObraData };
export type { CopyTarget, PendingCopy } from './slices/copySlice';
export type { DestinoPlano, ExpectDoc, ExpectLinea, ExpectMedida, ExpectRecalculo, ExpectRemedir } from './slices/planosSlice';

/** Modo de edición de una certificación: importe a origen vs. de esta cert. */
export type CertMode = 'origen' | 'esta';

/**
 * Datos de una línea de medición nueva para altas POR LOTE (`addMedLines`, F-A3):
 * el asistente dicta varias líneas de golpe. Dimensión ausente = factor 1 (regla
 * de `core/medicion`); un 0 explícito anula la línea.
 */
export interface NewMedLine {
  comment?: string;
  uds?: number | '';
  largo?: number | '';
  ancho?: number | '';
  alto?: number | '';
}

/**
 * Resultado de las acciones de líneas de medición por id: los ids afectados
 * (los NUEVOS al pegar/duplicar) y, si no se hizo nada, por qué. Un no-op sale
 * antes de tocar el estado: sin entrada de Deshacer, sin autosave y sin quitar
 * el chip BASE.
 */
export interface MedResult {
  ids: string[];
  /** Los de siempre y, con los planos (§4.3): `no-plano`, `sin-calibrar`,
   *  `no-encaja`, `certificada`, `falta-dimension` y `has-lines`. Los textos,
   *  con problema, causa y arreglo, en `store/motivos`. */
  reason?:
    | 'no-partida'
    | 'no-lines'
    | 'noop'
    | 'stale'
    | 'no-plano'
    | 'sin-calibrar'
    | 'no-encaja'
    | 'certificada'
    | 'falta-dimension'
    | 'has-lines';
  /** Lo que el texto del motivo necesita: qué cambió (`stale`), cuántas líneas
   *  (`has-lines`), qué línea y en qué certificaciones (`certificada`). */
  detalle?: {
    cambio?: 'obra' | 'plano' | 'escala' | 'forma' | 'linea' | 'lineas';
    n?: number;
    linea?: number;
    certNums?: number[];
    partidaId?: string;
  };
}

/** Salida del copy-on-write: forkar copia privada vs. editar el compartido en todas. */
export type CowChoice = 'copy' | 'all';

/** Qué ocupa el hueco lateral: Referencia, el asistente de IA, el visor de
 *  planos o nada. UN solo campo: que abrir uno cierre el otro sale de la forma,
 *  no de mantener a mano booleanos excluyentes (regla única del hueco lateral,
 *  diseño D4). */
export type Lateral = 'ref' | 'asistente' | 'planos' | null;

export interface ObraState extends ObraData {
  /* ---- estado de UI ---- */
  /** Vista activa (tabs). */
  view: View;
  /** Capítulo/subcapítulo seleccionado, o `__ALL__` para toda la obra. */
  active: string;
  /** Contenedores desplegados en el sidebar (id de capítulo O sub → abierto). */
  expanded: Record<string, boolean>;
  /** Índice de la certificación en curso dentro de `certs`. */
  curCert: number;
  /** Panel del hueco lateral abierto: Referencia (F5), el asistente de IA
   *  (F-A2) o ninguno. Ver `Lateral`. */
  lateral: Lateral;
  /** Fuente de referencia seleccionada (id de `REF_SOURCES`). */
  refSourceId: string;
  /** Ancho del panel en modo split (px, clamp 320–640). */
  refWidth: number;
  /** Panel de Referencia maximizado a pantalla completa (tapa sidebar + presupuesto).
   *  Solo con `lateral === 'ref'`: cerrarlo o abrir otro panel lo restaura. */
  refMaximized: boolean;
  /** Arrastre en curso desde el panel Referencia (F5.2); null = nada arrastrándose. */
  refDrag: RefDrag | null;
  /** Copia con colisiones pendiente de resolver (T-1, D2); null = sin conflicto. */
  pendingCopy: PendingCopy | null;
  /**
   * Partida desplegada Y seleccionada en el presupuesto (modelo unificado: la
   * fila abierta ES la seleccionada, una a la vez). `null` = ninguna. Es estado
   * de UI por-obra: `loadObra`/`reset` lo resetean (vía `seedUi`), y cambiar de
   * vista/capítulo o borrar/mover la partida lo limpian (no dejar selección
   * fantasma sobre una fila invisible).
   */
  openPartidaId: string | null;
  /**
   * Contador que dispara el scroll + pulso "ir a la partida" del buscador del
   * presupuesto (`revealPartida`). Lo incrementa cada salto (también al re-revelar
   * la ya abierta) y lo escucha `PresupuestoView`; atarse a él (y no a
   * `openPartidaId`) evita hacer scroll en cada apertura manual.
   */
  revealNonce: number;
  /** Contador que pide foco al buscador del presupuesto (atajo Ctrl/⌘+K). */
  searchFocusNonce: number;
  /**
   * Copy-on-write (estilo Arquímedes/CYPE): elección recordada "no volver a
   * preguntar en esta partida" del `CowDialog`, por id de partida. TRANSITORIO
   * (no entra en `toSerializable`): se limpia al cambiar de partida/vista. Solo
   * tiene sentido para la dimensión de RECURSO COMPARTIDO (la de partida base se
   * resuelve en la primera edición, que ya quita `fromBase`). `'copy'` = forkar
   * copia privada; `'all'` = editar el concepto compartido en todas.
   */
  cowChoice: Record<string, CowChoice>;
  /**
   * Identidad EN MEMORIA del documento abierto: nueva en cada carga, cambio de
   * obra o reset (vía `seedUi`). Un cortado de líneas solo se MUEVE si se pega
   * en el mismo documento; en otro se pega como copia. No se usa
   * `sessionStore.activeId`, que es null en la demo hasta el primer guardado.
   */
  docToken: string;

  /* ---- acciones (F1) ---- */
  setView: (v: View) => void;
  setActive: (id: string) => void;
  /**
   * Navega a una partida concreta y la deja lista para editar (buscador del
   * presupuesto, T-20): marca su subcapítulo —o capítulo si es directa— en el
   * sidebar, aísla su subárbol, expande la cadena de ancestros, despliega su
   * detalle y dispara el scroll/pulso. ATÓMICA: no delega en
   * `setActive`/`setView`/`togglePartida` (que resetean/alternan `openPartidaId`),
   * y fija `openPartidaId` el ÚLTIMO. `chapterId`/`subId` vienen del hit del
   * índice (O(1), sin re-escaneo); un `subId` huérfano cae al capítulo.
   */
  revealPartida: (partidaId: string, chapterId: string, subId: string | null) => void;
  /**
   * Despliega/selecciona una partida (o la colapsa/deselecciona si ya lo estaba).
   * Single-open: abrir una cierra la anterior. Es el gesto de "click en zona
   * vacía de la fila" del presupuesto.
   */
  togglePartida: (id: string) => void;
  /**
   * Despliega/colapsa un contenedor (capítulo o sub) en el árbol del sidebar
   * (estado de UI). `force` fija el estado (true = desplegar) en vez de
   * alternar; lo usa "añadir subcapítulo" para abrir la cadena de ancestros.
   */
  toggleExpanded: (chId: string, force?: boolean) => void;
  /** Edita una o varias tasas (iva/gg/bi/coefK) sin tocar globals. */
  setRates: (patch: Partial<Rates>) => void;
  /** Selecciona la certificación en curso por índice. */
  setCurCert: (index: number) => void;
  /**
   * Edita la cantidad ejecutada de una partida en la cert en curso.
   * En modo `origen` guarda el valor como cantidad A ORIGEN; en modo `esta`
   * convierte el valor tecleado (cantidad de ESTA cert) a origen con
   * `core/certificacion.estaCertToOrigen` = round2(max(0, anterior + v)).
   */
  onCertEdit: (partidaId: string, value: number, mode: CertMode) => void;
  /**
   * Marca/desmarca una línea de medición como ejecutada en la cert en curso
   * (dogfood #3). `qty` = cantidad A ORIGEN de la línea (su parcial si entera;
   * menos si se certifica una parte; negativa en una línea de Restar, E12);
   * `null`/0 la desmarca. Resincroniza
   * `data[partidaId] = Σ lineQty[partidaId]` (a-origen, regla §1). La marca es
   * SIEMPRE a-origen, independiente del modo A origen/Esta cert (regla §2).
   */
  setCertLine: (partidaId: string, lineId: string, qty: number | null) => void;
  /**
   * Marca una partida como COMPLETADA (100% a origen) en la cert en curso, SIN
   * reducir: `data = max(actual, ofertada, prev)`. Respeta el suelo D-06 y
   * conserva un sobre-tecleo del periodo; `ofertada<=0` → no-op. Si tiene
   * medición, marca TODAS sus líneas al parcial (el desplegable queda sincronizado
   * con el 100%), en vez de soltar la certificación por líneas.
   */
  completePartida: (partidaId: string) => void;
  /** Desmarca «Completada»: vuelve al a-origen de la cert anterior (0 esta cert),
   *  nunca a 0 a origen. prev==0 borra la entrada. Limpia también `lineQty`. */
  uncompletePartida: (partidaId: string) => void;
  /**
   * Completa en LOTE (100% a origen) exactamente las partidas cuyos ids se pasan
   * —la UI pasa las VISIBLES (obra / capítulo / lo visible), nunca filas ocultas
   * (eng review Issue 5)—. UN solo `set` (no dispara N autosaves).
   */
  completePartidas: (partidaIds: string[]) => void;
  /**
   * Crea una certificación nueva al final y la deja en curso. Hereda de la
   * ÚLTIMA cronológica (no de la actual): `data` y `lineQty` a-origen (la
   * ejecución es acumulativa), la `retencion` y el periodo en blanco. Así "esta
   * certificación" arranca en 0 sobre lo ya certificado (eng-review F4 / Codex #6/#7).
   */
  addCert: () => void;
  /**
   * Emite la cert nº `index` (T-2): congela los precios que aún leía en vivo y
   * la firma, y desde entonces no cambia. En orden: antes tienen que estar
   * emitidas las anteriores. UN paso de Deshacer. Devuelve si la emitió.
   */
  emitirCert: (index: number) => boolean;
  /** Reabre la cert nº `index` si es la ÚLTIMA emitida, dejando rastro en su
   *  historial. Devuelve si la reabrió. */
  reabrirCert: (index: number) => boolean;
  /** Edita el periodo (texto) o la retención (0..1, se clampa) de la cert en curso. */
  setCertField: (field: 'period' | 'retencion', value: string | number) => void;
  /**
   * Añade un precio contradictorio (F4.4) al capítulo dado, DENTRO de la cert en
   * curso (no toca `partidas` ni el PEM base). `pos` = "C{n}" según los que ya
   * cuelgan del capítulo; campos a 0/'' para editar in-situ.
   */
  addContradictorio: (chapterId: string) => void;
  /** Edita un campo de un contradictorio de la cert en curso (cantidad/precio ≥ 0). */
  editContradictorio: (
    extraId: string,
    field: 'title' | 'ud' | 'cantidad' | 'precio',
    value: string | number,
  ) => void;
  /** Elimina un contradictorio de la cert en curso. */
  deleteContradictorio: (extraId: string) => void;
  /**
   * Cierra / reabre una partida en la cert en curso (`Cert.cerradas`): lo que le
   * falta por ejecutar no se hará y sale del presupuesto vigente (base de la
   * ejecución global). Sin nada ejecutado = «No se ejecuta»; con algo = se
   * cierra con lo hecho. Cerrada, su cantidad no se edita (ni completar ni
   * marcar líneas) hasta reabrirla. No toca cantidades ni dinero.
   */
  toggleCerrada: (partidaId: string) => void;

  /* ---- ajustes configurables del resumen (pago adelantado, correcciones…) ---- */
  /**
   * Añade un ajuste al resumen de la cert en curso. Sin argumento: en blanco
   * (descuento fijo, puntual). `'retencion'`: retención de garantía predefinida
   * (% recurrente que resta, `preset:'retencion'`), reusando el último % de
   * retención de la obra o el 5% estándar si es la primera.
   */
  addAjuste: (preset?: 'retencion') => void;
  /**
   * Edita un campo de un ajuste de la cert en curso. Al cambiar `tipo` RESETEA
   * `valor` a 0 (una fracción y unos euros no son intercambiables). `valor` se
   * clampa según el tipo: `fijo` ≥0 a 2 dec (euros); `pct` ∈ [0,1] (fracción).
   */
  editAjuste: (
    id: string,
    field: 'concepto' | 'tipo' | 'valor' | 'signo' | 'recurrente',
    value: string | number | boolean,
  ) => void;
  /** Elimina un ajuste de la cert en curso. */
  deleteAjuste: (id: string) => void;

  /* ---- acciones F5 (panel Referencia) ---- */
  /** Pone en el hueco lateral ese panel, o ninguno (`null`). */
  setLateral: (lateral: Lateral) => void;
  /** Abre/cierra el panel de Referencia; sin argumento alterna. Abrirlo pliega el
   *  asistente (comparten el hueco lateral, diseño D4). */
  setRefOpen: (open?: boolean) => void;
  /** Abre/cierra el panel del asistente de IA; sin argumento alterna. Abrirlo
   *  pliega Referencia (regla única del hueco lateral, diseño D4). */
  setAsistenteOpen: (open?: boolean) => void;
  /** Abre/cierra el visor de planos; sin argumento alterna. Abrirlo cierra
   *  Referencia y el asistente (mismo hueco lateral). */
  setPlanosOpen: (open?: boolean) => void;
  /** Selecciona la fuente de referencia activa (id de `REF_SOURCES`). */
  setRefSource: (id: string) => void;
  /** Fija el ancho del panel en split (se clampa a 320–640). */
  setRefWidth: (w: number) => void;
  /** Maximiza/restaura el panel a pantalla completa; sin argumento alterna. */
  setRefMax: (max?: boolean) => void;
  /** Fija/limpia el payload de arrastre (drag&drop, F5.2). */
  setRefDrag: (drag: RefDrag | null) => void;
  /**
   * Reemplaza TODA la obra por una importada (F5.3, .bc3). Estampa la versión de
   * esquema, resetea la UI y deja la vista en el presupuesto, con el primer
   * capítulo activo. Igual que `reset` pero con datos importados en vez de seed.
   */
  loadObra: (data: ImportedObra) => void;
  /**
   * La MISMA obra, cambiada fuera de la app (el fichero de su carpeta, que cambió
   * un agente; docs/plan-agente-carpeta.md D3). A diferencia de `loadObra`:
   *   · es UN paso de Deshacer (no vacía el historial): Ctrl+Z quita lo de fuera;
   *   · no mueve la UI (vista, capítulo, partida abierta, cert en curso), salvo
   *     las referencias que queden colgando (`reconcileUi`);
   *   · reaprovecha lo que no cambió (`core/reusar`): solo se repinta lo tocado.
   * En solo lectura no hace nada (lo para `guardaSoloLectura`).
   */
  aplicarExterno: (data: ObraData) => void;
  /**
   * Copia partidas de una fuente de referencia al presupuesto (F5). Integra los
   * recursos de su descomposición en el banco SIN pisar los homónimos (coherencia);
   * crea cada partida con `med:[]`, items por código y marca `fromBase` (chip BASE)
   * o `contradictorio` (chip P.C.) según `contra`. `target` = capítulo/sub destino;
   * `null` = el capítulo/sub activo (`copyTargetOf`). Despliega el capítulo destino.
   */
  copyRefPartidas: (
    items: RefCopyItem[],
    target: { chId: string; subId: string | null } | null,
    contra: boolean,
    resolution?: Resolution,
    provenance?: 'base' | 'clip',
  ) => void;
  /**
   * Punto de entrada de copia con PREFLIGHT de colisión (T-1, D2). Detecta
   * códigos de recurso entrantes que chocan con el banco a precio/desc distinto.
   * Sin colisiones → copia directa. Con colisiones → deja `pendingCopy` para que
   * la UI pregunte (fusionar/bifurcar) y luego llame a `resolveCopyRefPartidas`.
   * Lo usan TODAS las vías de copia (botón, selección, capítulo y drag&drop).
   */
  requestCopyRefPartidas: (
    items: RefCopyItem[],
    target: { chId: string; subId: string | null } | null,
    contra: boolean,
    provenance?: 'base' | 'clip',
  ) => void;
  /** Ejecuta la copia pendiente con la resolución elegida y limpia `pendingCopy`. */
  resolveCopyRefPartidas: (resolution: Resolution) => void;
  /** Cancela la copia pendiente (cierra el diálogo de colisión sin copiar). */
  cancelCopyRefPartidas: () => void;

  /* ---- acciones F2 (edición in-situ de partidas) ---- */
  /** Edita un campo de texto de la partida (title/ud/code/desc) y quita el chip BASE. */
  editPartidaField: (
    chapterId: string,
    partidaId: string,
    field: 'title' | 'ud' | 'code' | 'desc',
    value: string,
  ) => void;
  /**
   * Fija el precio unitario A MANO: lo marca como override (`precioManual`) para
   * que el sync de recursos (F2.3) no lo colapse al descompuesto, y quita el chip
   * BASE. Ignora valores no finitos o negativos (frontera de invariantes).
   */
  setPrecio: (chapterId: string, partidaId: string, value: number, fuente?: FuentePrecio) => void;
  /** [v15] Dice de dónde sale el precio de la partida (una oferta, quién lo dio). `null` lo quita. */
  setPrecioFuente: (chapterId: string, partidaId: string, fuente: FuentePrecio | null) => void;
  /**
   * [v15] El precio vuelve a salir del descompuesto: quita el override y lo
   * recalcula. Sin descompuesto no hace nada.
   */
  seguirDescompuesto: (chapterId: string, partidaId: string) => void;
  /**
   * Fija la cantidad A MANO (cantidad fija sin medición). Solo tiene efecto
   * mientras la partida NO tenga líneas de medición: `partidaCantidad` usa la
   * Σ de la medición si la hay y esta cantidad si no. Ignora no finitos/negativos.
   */
  setCantidad: (chapterId: string, partidaId: string, value: number) => void;
  /** Añade una línea de medición vacía. Mientras no se escriba ninguna dimensión
   *  su parcial es 0: añadirla no mueve la cantidad de la partida. */
  addMedLine: (chapterId: string, partidaId: string) => void;
  /** Edita un campo de una línea de medición (comentario o dimensión). En una
   *  dimensión, `expr` es la operación de la que sale `value` ("5,57+3"); sin
   *  ella se borra la que hubiera, así que la fórmula nunca contradice al valor. */
  editMedLine: <K extends keyof MedLine>(
    chapterId: string,
    partidaId: string,
    index: number,
    field: K,
    value: MedLine[K],
    expr?: string,
  ) => void;
  /** Elimina una línea de medición (por índice; lo usa el asistente de IA). */
  deleteMedLine: (chapterId: string, partidaId: string, index: number) => void;

  /* ---- líneas de medición por ID (reordenar, copiar, duplicar, borrar) ----
     Todas son UN paso de Deshacer exacto (cortan la ráfaga del historial antes
     y después) y buscan la partida por id aunque haya cambiado de capítulo. */
  /** Reordena UNA línea: la coloca delante de `beforeId` (`null` = al final).
   *  CONSERVA su id (la certificación por líneas la sigue reconociendo). */
  moveMedLine: (
    chapterId: string,
    partidaId: string,
    lineId: string,
    beforeId: string | null,
  ) => MedResult;
  /** Sube (-1) o baja (+1) cada línea indicada una posición (ids conservados).
   *  Si alguna toca el borde en esa dirección, no se mueve ninguna. */
  moveMedLinesBy: (chapterId: string, partidaId: string, lineIds: string[], delta: -1 | 1) => MedResult;
  /** Inserta COPIAS (ids nuevos, `expr` copiado, kg/m del perfil del destino)
   *  detrás de `afterId` (`null` o desconocido = al final). Devuelve los ids nuevos. */
  insertMedLines: (
    chapterId: string,
    partidaId: string,
    lines: MedLine[],
    afterId: string | null,
  ) => MedResult;
  /** Duplica las líneas indicadas (en su orden de lista) justo detrás de la
   *  última de ellas. Devuelve los ids nuevos. */
  duplicateMedLines: (chapterId: string, partidaId: string, lineIds: string[]) => MedResult;
  /** Borra varias líneas de golpe. La guarda de certificadas vive en la UI. */
  deleteMedLines: (chapterId: string, partidaId: string, lineIds: string[]) => MedResult;
  /**
   * MUEVE líneas (pegar un cortado) en UN solo `set` = un paso de Deshacer:
   * inserta el contenido ACTUAL de `lineIds` en el destino, detrás de `afterId`,
   * y las quita del origen. Misma partida → conserva los ids (el ancla se
   * traduce al orden original); otra → ids nuevos y kg/m del destino. Las
   * partidas se buscan por id en todo el mapa. `expect` (opcional) son los ids
   * que la UI preparó: si ya no son los vivos, `reason: 'stale'` y no toca nada.
   */
  moveMedLinesTo: (
    srcChapterId: string,
    srcPartidaId: string,
    lineIds: string[],
    dstChapterId: string,
    dstPartidaId: string,
    afterId: string | null,
    expect?: string[],
  ) => MedResult;
  /** Fija la forma de medir (columnas de la tabla de medición); undefined la
   *  devuelve a la de la unidad. Solo presentación: no toca líneas ni cantidad. */
  setMedForma: (chapterId: string, partidaId: string, forma: MedForma | undefined) => void;

  /* ---- acciones F2.3 (justificación del precio / banco compartido, T9) ---- */
  /**
   * Edita un concepto del banco POR CÓDIGO (desc/ud/precio): afecta a TODAS las
   * partidas que lo usan. Al cambiar el `precio`, resincroniza `precio =
   * descompUnit` en las partidas SIN override (`precioManual` falso) → la cadena
   * recurso→importe→PEM (T9). `desc`/`ud` no alteran el descompuesto.
   */
  editRecurso: (code: string, field: 'desc' | 'ud' | 'precio', value: string | number) => void;
  /** Edita el rendimiento (cantidad propia de la partida) de un concepto y resincroniza el precio. */
  editItemCantidad: (
    chapterId: string,
    partidaId: string,
    itemIndex: number,
    value: number,
  ) => void;
  /** Añade un concepto MAT vacío (con su entrada nueva en el banco) y resincroniza. */
  addItem: (chapterId: string, partidaId: string) => void;
  /**
   * [v15] Añade al descompuesto un recurso con su rendimiento, delante de los
   * porcentajes del final. Con `recurso` (de una base, o nuevo): si su código no
   * está en el banco, lo crea; si ya está, se usa el del banco, o con `aparte` se
   * mete con otro código (`code~2`). Sin `recurso`, el código tiene que estar en
   * el banco. Sin código, uno nuevo. Devuelve el código puesto ('' si no hizo nada).
   */
  agregarItem: (
    chapterId: string,
    partidaId: string,
    a: { code: string; cantidad: number; recurso?: Recurso; aparte?: boolean },
  ) => string;
  /** Elimina un concepto de la justificación y resincroniza el precio. */
  deleteItem: (chapterId: string, partidaId: string, itemIndex: number) => void;

  /* ---- acciones copy-on-write (estilo Arquímedes/CYPE) ---- */
  /**
   * Re-apunta el CÓDIGO de una línea del descompuesto (estilo Presto/Arquímedes):
   * si `newCode` ya existe en el banco, la línea ADOPTA ese concepto (su tipo lo
   * pasa a dar el banco); si no existe, se CREA clonando los valores actuales.
   * Cambio LOCAL (no muta el concepto al que apuntaba) → no pisa otras partidas.
   * Quita el chip BASE y resincroniza el precio. `%CI`, code vacío o igual = no-op.
   */
  editItemCode: (chapterId: string, partidaId: string, itemIndex: number, newCode: string) => void;
  /**
   * Edita el TIPO de una línea (MO/MQ/MAT; `%CI` excluido). Escribe en el BANCO
   * (`recursos[code].type`, fuente de verdad que leen el render y el export) y
   * espeja el vestigio `Item.type` de ESTA línea. Si el concepto es compartido y
   * el usuario eligió "editar en todas", afecta a todas (banco). Quita BASE.
   */
  editItemType: (
    chapterId: string,
    partidaId: string,
    itemIndex: number,
    newType: ResourceType,
  ) => void;
  /**
   * Forka una COPIA PRIVADA del recurso de una línea: clona `recursos[code]` bajo
   * un código nuevo y re-apunta SOLO esta línea; las demás partidas que usaban el
   * código quedan intactas. Es la rama "copiar" del copy-on-write de recurso
   * compartido. Devuelve el código nuevo (para aplicar la edición sobre él). Quita
   * BASE. `%CI` o línea inexistente = no-op (devuelve el código actual/vacío).
   */
  forkResource: (chapterId: string, partidaId: string, itemIndex: number) => string;
  /** Recuerda la elección del `CowDialog` para una partida ("no volver a preguntar"). */
  setCowChoice: (partidaId: string, choice: CowChoice) => void;

  /* ---- acciones F2.4 (CRUD estructural + renumeración) ---- */
  /** Añade un capítulo (código = max+1) y lo deja activo en la vista Presupuesto. */
  addChapter: (title: string) => void;
  /**
   * Añade un subcapítulo bajo CUALQUIER contenedor (capítulo o sub a cualquier
   * profundidad, T-17): código `<padre>.<n>` (siguiente índice libre) y
   * despliega el capítulo dueño. Un `parentId` inexistente es no-op.
   */
  addSubchapter: (parentId: string, title: string) => void;
  /**
   * Renombra un contenedor (capítulo o sub a cualquier profundidad). El título
   * vacío se ignora: un contenedor siempre conserva nombre. Id inexistente = no-op.
   */
  editChapterTitle: (id: string, title: string) => void;
  /** Elimina un capítulo y sus partidas; si estaba activo, salta a "Toda la obra". */
  deleteChapter: (chapterId: string) => void;
  /**
   * Elimina un contenedor a CUALQUIER profundidad (T-17). Sus hijos se
   * PROMUEVEN al final de los hermanos (recodificados con índices libres) y
   * sus partidas directas suben al contenedor padre — borrar nunca destruye
   * ramas ni partidas. Si estaba activo, el activo salta al padre.
   */
  deleteSubchapter: (chapterId: string, subId: string) => void;
  /**
   * Mueve un SUBÁRBOL (contenedor + sub-contenedores + sus partidas) bajo otro
   * contenedor, incluso de otro capítulo (T-17): las partidas del subárbol
   * cambian de bucket en `PartidasMap` (la clave sigue siendo el capítulo) y la
   * rama se recodifica bajo el código del nuevo padre. Los ids no cambian (las
   * certs, indexadas por id de partida, no se enteran). Rechaza (no-op) mover
   * un capítulo, un destino inexistente o un destino DENTRO del propio subárbol.
   */
  moveSubtree: (nodeId: string, toParentId: string) => void;
  /** Añade una partida vacía al capítulo/subcapítulo, con su `pos` correlativa. */
  addPartida: (chapterId: string, subId: string | null) => void;
  /**
   * Como `addPartida` pero DEVUELVE el id de la partida creada (F-A3): el executor
   * del asistente lo usa para setear campos y añadir mediciones sin inferir el id
   * por diferencia. Devuelve '' si el destino no existe (capítulo/sub inválido).
   */
  createPartida: (chapterId: string, subId: string | null) => string;
  /**
   * Duplica una partida CON su medición justo detrás de ella, en su mismo
   * contenedor: mismo código y definición, ids nuevos (partida y líneas) y
   * formas de plano nuevas. Nada de certificación viaja (va por id). UN paso de
   * Deshacer. Devuelve el id de la copia ('' si la partida no existe).
   */
  duplicarPartida: (chapterId: string, partidaId: string) => string;
  /**
   * Añade VARIAS líneas de medición con valores en una sola acción (dictado del
   * asistente, F-A3). Reúne lo que la UI hace con `addMedLine`+`editMedLine`
   * repetidos en un único `set`; partida inexistente o lista vacía = no-op.
   */
  addMedLines: (chapterId: string, partidaId: string, lines: NewMedLine[]) => void;
  /**
   * Añade las líneas de una medida sobre un plano CAD (el agente, B2), con su
   * `origen`. Con `medForma`, la partida pasa antes a Superficie directa. Como
   * `addMedLines`: un solo `set`; partida inexistente o lista vacía = no-op.
   */
  addCadLines: (
    chapterId: string,
    partidaId: string,
    lines: NewCadLine[],
    medForma?: 'area',
  ) => void;
  /**
   * [v16] Añade una línea que vale `factor` veces la cantidad de otra partida
   * (`core/medDerivada`). Desde entonces el store la pone al día cuando cambia
   * esa cantidad. Si no se puede (un círculo, la misma partida), dice por qué.
   * UN paso de Deshacer.
   */
  addDerivadaLine: (
    chapterId: string,
    partidaId: string,
    a: { partida: string; factor: number; comentario?: string },
  ) => { ok: true; id: string } | { ok: false; mensaje: string };
  /** Elimina una partida y renumera su capítulo. */
  deletePartida: (chapterId: string, partidaId: string) => void;
  /**
   * Reinserta una partida (identidad intacta) en su posición para DESHACER un
   * borrado (toast «deshacer»). Renumera el capítulo tras insertar.
   */
  restorePartida: (chapterId: string, partida: Partida, index: number) => void;
  /** Pide foco al buscador (atajo Ctrl/⌘+K). Incrementa `searchFocusNonce`. */
  focusSearch: () => void;
  /** Mueve una partida a otro capítulo/subcapítulo y renumera origen y destino. */
  movePartida: (fromChapterId: string, partidaId: string, toChapterId: string, toSubId: string | null) => void;

  /* ---- reordenación fina (arrastre + «Subir/Bajar» de los menús ⋮) ---- */
  /**
   * Coloca una partida justo ANTES de `beforeId` dentro de SU capítulo, o al
   * final de su grupo si `beforeId` es nulo, y renumera las `pos`. `toSubId`
   * (opcional) la cambia de contenedor a la vez —soltarla sobre otro grupo del
   * mismo capítulo—; ausente conserva el suyo. Un sub inexistente en el
   * capítulo o un `beforeId` fantasma son no-op (nada se mueve a medias).
   */
  reorderPartida: (
    chapterId: string,
    partidaId: string,
    beforeId: string | null,
    toSubId?: string | null,
  ) => void;
  /** Sube (-1) o baja (+1) una partida UNA posición dentro de su grupo. En los
   *  bordes del grupo, no-op (cambiar de contenedor es `movePartida`). */
  movePartidaBy: (chapterId: string, partidaId: string, delta: -1 | 1) => void;
  /**
   * Reordena un contenedor entre SUS HERMANOS: un capítulo entre capítulos, un
   * sub entre los hijos de su mismo padre. Lo coloca antes de `beforeId` (nulo
   * = al final) y renumera: los capítulos pasan a 1..N —reordenar SÍ cierra los
   * huecos que deja borrar— y la rama de subs se recodifica bajo su padre, con
   * las `pos` de las partidas afectadas. Reparentar NO es esto: es `moveSubtree`.
   */
  reorderContainer: (nodeId: string, beforeId: string | null) => void;
  /** Sube (-1) o baja (+1) un capítulo o subcapítulo una posición entre sus
   *  hermanos. En los bordes, no-op. */
  moveContainerBy: (nodeId: string, delta: -1 | 1) => void;

  /* ---- acciones F6.2 (datos de obra) ---- */
  /**
   * Edita un campo de los datos de obra por RUTA anidada (`'promotor.nif'`,
   * `'denominacion'`). Crea los objetos intermedios que falten (la obra semilla
   * solo trae los campos planos; promotor/constructor/redactor nacen al editarse).
   * Solo escribe strings (los campos del modal son inputs de texto).
   */
  setObraPath: (path: string, value: string) => void;
  /** Superficie construida y plantas de la obra, las que leen residuos y calidad
   *  (TD2). `null` borra el dato. */
  setEdificio: (patch: Partial<Edificio>) => void;

  /* ---- dirección facultativa (pies de firma por rol) ---- */
  /** Añade un agente en blanco (rol «Director de obra») a la dirección facultativa. */
  addAgenteDF: () => void;
  /** Edita un campo (string) de un agente de la dirección facultativa por id. */
  editAgenteDF: (id: string, field: 'rol' | 'nombre' | 'colegiado', value: string) => void;
  /** Elimina un agente de la dirección facultativa por id. */
  deleteAgenteDF: (id: string) => void;
  /**
   * Congela los firmantes de la cert `index` (pie de firma reproducible, OV1):
   * sella la DF+Constructora vivas y la fecha `firmadoAt` mientras el snapshot no
   * sea DEFINITIVO (ver `firmaCertDefinitiva`: aún sin DF). Exportar/previsualizar
   * antes de rellenar la DF sella un pie PROVISIONAL que se refresca al reexportar;
   * en cuanto incluye a la DF queda fijado (idempotente). Se llama al exportar.
   */
  freezeCertFirmantes: (index: number, nowIso?: string) => void;

  /* ---- planos PDF (medir sobre planos, §4 de la especificación) ----
     Un `set` dentro de `structural()` = UN paso de Deshacer; `expect` con lo
     que el usuario revisó (si ya no cuadra: `stale` sin tocar nada). */
  /** Publica un plano (tras guardar sus bytes). Si hay uno QUITADO con la misma
   *  huella, lo revive con sus escalas y líneas (salvo `nuevo`: «Adjuntar otra
   *  vez (para otra escala)», otro plano con los mismos bytes). */
  attachPlano: (a: { meta: PlanoMeta; expect: ExpectDoc; nuevo?: boolean }) => MedResult;
  /** Pone `quitado`: sale de las listas; sus líneas conservan números y `origen`. */
  removePlano: (a: { planoId: string; expect: ExpectDoc }) => MedResult;
  /** Nombre y, [A1] si se pasa, la revisión («Rev. B»; vacía la quita). */
  renamePlano: (a: { planoId: string; nombre: string; revision?: string; expect: ExpectDoc }) => MedResult;
  /** [A1] «Adjuntar revisión»: plano NUEVO con `sustituye` y `revision` (la
   *  siguiente si no viene); el anterior no se toca (§9.3). Tras guardar los bytes. */
  attachPlanoRevision: (a: { meta: PlanoMeta; sustituye: string; expect: ExpectDoc }) => MedResult;
  /** [A1] «Usar este PDF para este plano»: huella nueva (la anterior a
   *  `huellasAnteriores`), mismas escalas y líneas (§9.3). Tras guardar los bytes. */
  relinkPlano: (a: {
    planoId: string;
    huella: string;
    tamano: number;
    archivo: string;
    paginas: number;
    expect: ExpectDoc & { huella: string };
  }) => MedResult;
  /** Un dibujo CAD que se lee ahora con otras hojas (ha llegado, o falta, una
   *  referencia externa): sus páginas y sus escalas pasan a ser las de ahora, y sus
   *  zonas, a la hoja donde caen. `has-lines` si tiene líneas medidas a mano. */
  releerPlanoCad: (a: {
    planoId: string;
    paginas: number;
    escalas: Record<number, Escala>;
    hojasDeZonas: Record<string, number>;
    expect: ExpectDoc & { huella: string };
  }) => MedResult;
  /** Rótulo corto de una página («P1»); vacío lo quita. */
  setPlanoPageLabel: (a: { planoId: string; pagina: number; etiqueta: string; expect: ExpectDoc }) => MedResult;
  /** Calibración nueva de una página. `has-lines` si ya tiene líneas medidas con escala. */
  setPlanoPageScale: (a: { planoId: string; pagina: number; escala: Escala; expect: ExpectDoc }) => MedResult;
  /** Alta de líneas medidas (y, si toca, del cambio a Superficie directa), todo o nada. */
  addPlanoLines: (a: { destinos: DestinoPlano[]; expect: ExpectMedida }) => MedResult;
  /** «Volver a medir»: sustituye valores, `expr` y `origen` (formaId nueva) de una línea. */
  remeasureLine: (a: { lineId: string; preparada: NewPlanoLine; expect: ExpectRemedir }) => MedResult;
  /** [A1] Escala nueva de una página CON líneas y recálculo de `lineIds` (las
   *  candidatas de `planRecalculo`, en varias partidas), en UN paso (§4.4). */
  rescalePlanoPage: (a: {
    planoId: string;
    pagina: number;
    escala: Escala;
    lineIds: string[];
    expect: ExpectRecalculo;
  }) => MedResult;
  /** [A1] «Aceptar valores actuales» de una línea retocada: `aceptada`, sale de
   *  los recálculos automáticos; solo «Volver a medir» la devuelve al plano. */
  acceptLineValues: (a: { lineId: string; expect: ExpectLinea }) => MedResult;
  /** [A1] «Desvincular del plano»: quita `origen` y conserva los números. */
  unlinkLineOrigen: (a: { lineId: string; expect: ExpectLinea }) => MedResult;
  /** [B2] «Dar por buena»: quita la marca «propuesta» de las líneas que el
   *  agente midió sobre un DWG. UN paso de Deshacer. */
  acceptCadPropuestas: (a: { lineIds: string[]; expect: ExpectDoc }) => MedResult;
  /** [A1] «Usar esta calibración en otras páginas»: copia la escala de `desde`
   *  a `paginas` (sin escala), con `rev` nueva. UN paso de Deshacer. */
  copyPlanoPageScale: (a: {
    planoId: string;
    desde: number;
    paginas: number[];
    expect: ExpectDoc & { calRev: string };
  }) => MedResult;

  /* ---- estudio de gestión de residuos (v7, `slices/rcdSlice`) ---- */
  /** Empieza el estudio: datos vacíos, capítulo de gestión propuesto por el
   *  título y propuestas de las reglas en las partidas sin asignar. Devuelve
   *  cuántas propuestas puso. UN paso de Deshacer. No-op si ya hay estudio. */
  iniciarEstudioRcd: () => number;
  /** Cambia datos del estudio (merge superficial). */
  setEstudioRcd: (patch: Partial<EstudioRcdDatos>) => void;
  /** Quita el estudio de la obra (las asignaciones de las partidas se quedan). */
  quitarEstudioRcd: () => void;
  /** Pone (o quita, con `null`) el residuo de una partida. */
  setResiduoPartida: (chapterId: string, partidaId: string, rcd: ResiduoPartida | null) => void;
  /** Confirma propuestas (sin componentes → «no genera») con la huella de la partida,
   *  y vuelve a confirmar, tal como están, las que cambiaron desde entonces (TD1).
   *  Devuelve cuántas. */
  confirmarResiduos: (refs: RefPartidaRcd[]) => number;
  /** Propone residuo en las partidas sin asignar. Devuelve cuántas. */
  proponerResiduos: () => number;
  /** Pone las propuestas de «Sugerir con IA» (E6) en las partidas que SIGUEN sin
   *  residuo (lo asignado mientras tanto no se pisa). UN paso de Deshacer.
   *  Devuelve cuántas. */
  aplicarSugerenciasIa: (propuestas: Record<string, ResiduoPartida>) => number;
  /** Copia el residuo de una partida a las de su mismo código. Devuelve cuántas. */
  aplicarResiduoAHomonimos: (chapterId: string, partidaId: string) => number;
  /** Crea el capítulo «Gestión de residuos» con las partidas propuestas desde la
   *  estimación (`partidasGestion`: contenedores por fracción y entrega por
   *  código) y lo enlaza como 7.º. CAMBIA EL PEM: un paso de Deshacer. Devuelve
   *  cuántas partidas creó. */
  crearCapituloGestionRcd: (partidas: PartidaGestionRcd[]) => number;

  /* ---- plan de control de calidad (v8, `slices/pccSlice`) ---- */
  /** Empieza el plan: datos vacíos, capítulo de control propuesto por el título
   *  y propuestas de las reglas en las partidas sin asignar. Devuelve cuántas
   *  propuestas puso. UN paso de Deshacer. No-op si ya hay plan. */
  iniciarPlanCalidad: () => number;
  /** Cambia datos del plan (merge superficial). */
  setPlanCalidad: (patch: Partial<PlanCalidadDatos>) => void;
  /** Quita el plan de la obra (las asignaciones de las partidas se quedan). */
  quitarPlanCalidad: () => void;
  /** Pone (o quita, con `null`) el control de una partida. */
  setControlPartida: (chapterId: string, partidaId: string, pcc: ControlPartida | null) => void;
  /** Confirma propuestas (sin familia → «sin control») con su huella, y vuelve a
   *  confirmar las que han cambiado desde entonces (O6). Devuelve cuántas. */
  confirmarControles: (refs: RefPartidaPcc[]) => number;
  /** Propone control en las partidas sin asignar. Devuelve cuántas. */
  proponerControles: () => number;
  /** Copia el control de una partida a las de su mismo código. Devuelve cuántas. */
  aplicarControlAHomonimos: (chapterId: string, partidaId: string) => number;
  /** Guarda en el plan los precios copiados de un banco (A1): no se leen en vivo. */
  tomarPreciosPlan: (precios: Record<string, PrecioCopiado>) => void;
  /** Crea el capítulo «Control de calidad» con una partida propia por fila de la
   *  valoración (`partidasControl`, A2), marcada con su ensayo, y lo enlaza.
   *  CAMBIA EL PEM: un paso de Deshacer. Devuelve cuántas partidas creó. */
  crearCapituloControl: (partidas: PartidaControlPropuesta[]) => number;

  /* ---- ofertas de las constructoras (v10, `slices/ofertasSlice`) ---- */
  /** Guarda una oferta ya casada con las partidas. No toca el presupuesto. */
  addOferta: (oferta: Oferta) => void;
  /** Cambia el nombre de la constructora de una oferta. */
  renombrarOferta: (id: string, empresa: string) => void;
  /** Quita una oferta de la obra. */
  quitarOferta: (id: string) => void;

  /* ---- plan de medición (v14, `slices/planMedicionSlice`) ---- */
  /** Crea una fila del plan o la cambia (por su id). Si cambia lo que se mide,
   *  pierde la aprobación y la comprobación. */
  ponerFilaPlan: (fila: Omit<FilaPlan, 'aprobada' | 'comprobacion'>) => void;
  quitarFilaPlan: (id: string) => void;
  /** El técnico aprueba filas (o les quita la aprobación). Devuelve cuántas cambian. */
  aprobarFilasPlan: (a: { ids: string[]; aprobada: boolean; expect: { docToken: string } }) => number;
  /** La segunda medida de una fila: la pone el motor (`comprobar`), no el agente. */
  ponerComprobacionFila: (id: string, comprobacion: ComprobacionFila) => void;

  /* ---- zonas con nombre de los planos (v17, `slices/zonasSlice`) ---- */
  /** Crea una zona o la cambia (por su id). El nombre es único en su plano: si
   *  ya lo tiene otra, no hace nada y dice por qué. UN paso de Deshacer. */
  ponerZona: (zona: Zona) => { ok: true } | { ok: false; mensaje: string };
  /** Añade varias zonas nuevas de una vez (las copias de una hoja en otra). La
   *  que repite un nombre en su hoja se salta, y se dice. UN paso de Deshacer. */
  ponerZonas: (zonas: readonly Zona[]) => {
    puestas: number;
    saltadas: { nombre: string; mensaje: string }[];
  };
  /** Quita una zona. Las medidas hechas con ella conservan su rectángulo. */
  quitarZona: (id: string) => void;

  /* ---- estudio de seguridad y salud (v11, `slices/essSlice`) ---- */
  /** Empieza el estudio: datos vacíos, el capítulo de seguridad y salud
   *  propuesto por el título, y el redactor y la fecha del estudio de residuos
   *  si lo hay. UN paso de Deshacer. No-op si ya hay estudio. */
  iniciarEstudioSs: () => void;
  /** Cambia datos del estudio (merge superficial). */
  setEstudioSs: (patch: Partial<EstudioSsDatos>) => void;
  /** Quita el estudio de la obra. */
  quitarEstudioSs: () => void;

  /** Restaura el estado sembrado (datos + UI). Útil en tests y para "nueva obra". */
  reset: () => void;
}

/** Tipo helper de los slices del store: fija `ObraState` y la pila de middleware
 *  (subscribeWithSelector + immer) para que `set` sea el de Immer (recipe). */
export type ObraSlice<T> = StateCreator<
  ObraState,
  [['zustand/subscribeWithSelector', never], ['zustand/immer', never]],
  [],
  T
>;

/** Hueco lateral tras abrir (`open` true), cerrar (false) o alternar (sin
 *  argumento) el panel `cual`. Cerrar un panel que no está abierto no toca el otro. */
function toggleLateral(actual: Lateral, cual: Exclude<Lateral, null>, open?: boolean): Lateral {
  if (open ?? actual !== cual) return cual;
  return actual === cual ? null : actual;
}

/** Estado de UI inicial (sincronizado con el nº de certs sembradas). */
function seedUi(certs: Cert[]) {
  return {
    view: 'presupuesto' as View,
    active: '01',
    // Árbol COLAPSADO por defecto (capítulos y subs): en bancos/obras grandes
    // el árbol desplegado es inmanejable; el usuario abre lo que necesita.
    expanded: {} as Record<string, boolean>,
    curCert: Math.max(0, certs.length - 1), // la última cert queda en curso
    lateral: null as Lateral,
    refSourceId: REF_SOURCES[0]?.id ?? '',
    refWidth: 400,
    refMaximized: false,
    refDrag: null as RefDrag | null,
    pendingCopy: null as PendingCopy | null,
    openPartidaId: null as string | null,
    revealNonce: 0,
    searchFocusNonce: 0,
    cowChoice: {} as Record<string, CowChoice>,
    docToken: rawUuid(),
  };
}

/** Lo que deja `loadObra`: el dominio de `data` y la interfaz de una obra recién abierta. */
function estadoAlCargar(data: ObraData | ImportedObra) {
  const first = data.chapters[0]?.id;
  return {
    // `bajas: {}` y `planos: []` por delante: un `ImportedObra` (.bc3) no
    // trae tombstones ni planos, y sin el default arrastraría los de la
    // obra ANTERIOR (v3, v6). Lo apartado por ilegible, el estudio de
    // residuos (v7) y el plan de calidad (v8) tampoco se heredan.
    schemaVersion: SCHEMA_VERSION,
    bajas: {},
    planos: [],
    estudioRcd: undefined,
    planCalidad: undefined,
    ofertas: undefined,
    seguridadSalud: undefined,
    planMedicion: undefined,
    zonas: undefined,
    _ilegible: undefined,
    ...data,
    ...seedUi(data.certs),
    view: 'presupuesto' as View,
    active: first ?? ALL,
    expanded: {}, // árbol colapsado: una obra recién importada se explora
  };
}

/**
 * Una obra cargada en una tienda APARTE, como la dejaría `loadObra`, pero sin
 * tocar el historial ni los avisos de la app (`loadObra` vacía los dos). Para
 * repetir sobre los cambios del técnico un lote del agente sin mover nada de lo
 * que tiene abierto (docs/plan-agente-carpeta.md D4, F4).
 */
export function tiendaAparte(data: ObraData): ObraStore {
  const t = crearTiendaObra();
  t.setState(estadoAlCargar(data) as Partial<ObraState>);
  return t;
}

/** Una tienda de obra: la de la app es `useObraStore`; `tiendaAparte` crea otras. */
function crearTiendaObra() {
  return create<ObraState>()(
  subscribeWithSelector(
  guardaSoloLectura(
  siguenDerivadas(
  immer((set, get, store) => {
    // Arranque limpio: la app parte de una obra nueva vacía (sin datos demo). En
    // primera carga `hydrate` (sin obras en IDB) conserva este estado en memoria;
    // la 1ª edición la fosiliza. `seedObraData()`/`reset()` siguen vivos como
    // semilla de tests (los specs resiembran la obra demo en su beforeEach).
    const data = blankObraData();
    return {
      ...data,
      ...seedUi(data.certs),

      setView: (v) =>
        set((s) => {
          // ENTRAR en Certificaciones abre siempre la cert completa (dogfood
          // 2026-07-04); aislar capítulo/sub se hace después desde el árbol.
          // Solo al entrar: navegar el árbol ya dentro no pasa por aquí.
          if (v === 'certificaciones' && s.view !== 'certificaciones') s.active = ALL;
          s.view = v;
          s.openPartidaId = null; // la selección es contextual a lo que se mira
          s.cowChoice = {}; // memoria COW: viva solo mientras editas la partida
        }),

      setActive: (id) =>
        set((s) => {
          s.active = id;
          s.openPartidaId = null; // cambiar de capítulo deselecciona la partida
          s.cowChoice = {};
        }),

      togglePartida: (id) =>
        set((s) => {
          s.openPartidaId = s.openPartidaId === id ? null : id;
          s.cowChoice = {}; // abrir/cerrar partida reinicia su memoria COW
        }),

      revealPartida: (partidaId, chapterId, subId) =>
        set((s) => {
          const ch = s.chapters.find((c) => c.id === chapterId);
          if (!ch) return; // no-op seguro: capítulo inexistente
          // `subId` válido sólo si existe en ESTE capítulo; si no (huérfano o
          // cruzado), se trata como partida directa del capítulo (sin esto,
          // `active` apuntaría a un id desconocido → la vista caería a chapters[0]).
          const validSub =
            subId && findNode(s.chapters, subId)?.chapter.id === chapterId ? subId : null;
          s.active = validSub ?? chapterId;
          // Expandir la cadena de ancestros para dejar el contenedor a la vista.
          for (const id of ancestorIds(s.chapters, validSub ?? chapterId)) s.expanded[id] = true;
          s.view = 'presupuesto';
          s.openPartidaId = partidaId; // ÚLTIMO: ningún reset previo lo borra
          s.cowChoice = {}; // saltar a otra partida reinicia la memoria COW
          s.revealNonce += 1; // dispara scroll/pulso (también al re-revelar la abierta)
        }),

      focusSearch: () =>
        set((s) => {
          s.searchFocusNonce += 1;
        }),

      toggleExpanded: (chId, force) =>
        set((s) => {
          s.expanded[chId] = force ?? !s.expanded[chId];
        }),

      setRates: (patch) =>
        set((s) => {
          // El store es la frontera de invariantes: ignora valores no finitos y
          // fuera de rango (un NaN o IVA negativo envenenaría TODOS los totales).
          // coefK debe ser > 0 (un 0 anularía el PEM); el resto, ≥ 0.
          (Object.keys(patch) as (keyof Rates)[]).forEach((k) => {
            const v = patch[k];
            if (typeof v !== 'number' || !Number.isFinite(v)) return;
            if (k === 'coefK' ? v <= 0 : v < 0) return;
            s.rates[k] = v;
          });
        }),

      setCurCert: (index) =>
        set((s) => {
          // Clampa al rango válido de certs (evita una selección fuera de rango).
          s.curCert = Math.max(0, Math.min(index, s.certs.length - 1));
        }),

      setLateral: (lateral) =>
        set((s) => {
          s.lateral = lateral;
          // Fuera de Referencia no hay pantalla completa: reabrirla no debe
          // sorprender maximizada.
          if (lateral !== 'ref') s.refMaximized = false;
        }),

      setRefOpen: (open) => get().setLateral(toggleLateral(get().lateral, 'ref', open)),

      setAsistenteOpen: (open) => get().setLateral(toggleLateral(get().lateral, 'asistente', open)),

      setPlanosOpen: (open) => get().setLateral(toggleLateral(get().lateral, 'planos', open)),

      setRefSource: (id) =>
        set((s) => {
          s.refSourceId = id;
        }),

      setRefWidth: (w) =>
        set((s) => {
          s.refWidth = Math.max(320, Math.min(640, Math.round(w)));
        }),

      setRefMax: (max) =>
        set((s) => {
          s.refMaximized = max ?? !s.refMaximized;
        }),

      setRefDrag: (drag) =>
        set((s) => {
          s.refDrag = drag;
        }),

      loadObra: (data) => {
        // D-08: un toast «Deshacer» pendiente capturó (capítulo, partida) de la
        // obra SALIENTE; ejecutarlo tras cargar otra inyectaría datos ajenos.
        useToastStore.getState().clear();
        // pauseHistory: no registrar la carga y vaciar el historial (un Ctrl+Z tras
        // importar/restaurar/conmutar no debe resucitar la obra anterior — D-08).
        pauseHistory(() =>
          set((s) => {
            Object.assign(s, estadoAlCargar(data));
          }),
        );
      },

      aplicarExterno: (data) => {
        const s0 = get();
        const parche = {} as Record<DomainKey, unknown>;
        for (const k of DOMAIN_KEYS) parche[k] = reusar(s0[k], data[k]);
        if (DOMAIN_KEYS.every((k) => parche[k] === s0[k])) return; // nada nuevo
        historyCheckpoint(); // lo de fuera nunca se funde con una edición contigua
        set(parche as Partial<ObraState>);
        const fix = reconcileUi(get());
        if (fix) set(fix);
        historyCheckpoint();
      },

      setObraPath: (path, value) =>
        set((s) => {
          if (typeof value !== 'string') return;
          const keys = path.split('.');
          let obj = s.obra as Record<string, unknown>;
          for (let i = 0; i < keys.length - 1; i++) {
            const k = keys[i]!;
            if (typeof obj[k] !== 'object' || obj[k] === null) obj[k] = {};
            obj = obj[k] as Record<string, unknown>;
          }
          obj[keys[keys.length - 1]!] = value;
        }),

      setEdificio: (patch) =>
        set((s) => {
          for (const k of CAMPOS_EDIFICIO) {
            if (!(k in patch)) continue;
            const v = numeroEdificio(patch[k]);
            if (v == null) delete s.obra[k];
            else s.obra[k] = v;
          }
        }),

      addAgenteDF: () =>
        set((s) => {
          const df = (s.obra.direccionFacultativa as Agente[] | undefined) ?? [];
          df.push({ id: nextAgenteId(), rol: 'Director de obra', nombre: '', colegiado: '' });
          s.obra.direccionFacultativa = df;
        }),

      editAgenteDF: (id, field, value) =>
        set((s) => {
          if (typeof value !== 'string') return;
          const a = (s.obra.direccionFacultativa as Agente[] | undefined)?.find((x) => x.id === id);
          if (a) a[field] = value;
        }),

      deleteAgenteDF: (id) =>
        set((s) => {
          const df = s.obra.direccionFacultativa as Agente[] | undefined;
          if (df) s.obra.direccionFacultativa = df.filter((x) => x.id !== id);
        }),

      freezeCertFirmantes: (index, nowIso) =>
        set((s) => {
          const cert = s.certs[index];
          if (!cert || cert.emitidaAt) return; // emitida: su firma ya se congeló al emitir
          // Snapshot DEFINITIVO (ya incluye la DF) → doc firmado, no se reescribe.
          // Uno PROVISIONAL (vacío o solo constructora, sellado antes de rellenar
          // la DF) sí se re-sella: exportar/previsualizar pronto no debe clavar una
          // firma incompleta (los directores añadidos después han de aparecer).
          if (firmaCertDefinitiva(cert.firmantesSnapshot)) return;
          const firmantes = composeCertFirmantes(s.obra);
          if (!firmantes.length) return;
          cert.firmantesSnapshot = firmantes;
          cert.firmadoAt = nowIso ?? new Date().toISOString();
        }),

      reset: () => {
        useToastStore.getState().clear(); // como loadObra: mata el «Deshacer» capturado (D-08)
        pauseHistory(() =>
          set((s) => {
            // Object.assign desde seedObraData(): añadir un campo a ObraData lo
            // resetea automáticamente (sin drift silencioso campo-a-campo).
            const fresh = seedObraData();
            Object.assign(s, fresh);
            Object.assign(s, seedUi(fresh.certs));
          }),
        );
      },

      // --- slices (F-04): certificación, copia de Referencia, CRUD/edición ---
      ...createCertSlice(set, get, store),
      ...createCopySlice(set, get, store),
      ...createEstructuraSlice(set, get, store),
      ...createPlanosSlice(set, get, store),
      ...createRcdSlice(set, get, store),
      ...createPccSlice(set, get, store),
      ...createOfertasSlice(set, get, store),
      ...createEssSlice(set, get, store),
      ...createPlanMedicionSlice(set, get, store),
      ...createZonasSlice(set, get, store),
    };
  }),
  ),
  ),
  ),
  );
}

export const useObraStore = crearTiendaObra();

/** Tipo del store completo (con la pila de middleware subscribeWithSelector +
 *  immer). Lo consume `store/temporal` (solo como TIPO) para tipar el store que
 *  se le inyecta en `initHistory` sin crear un ciclo de import runtime. */
export type ObraStore = typeof useObraStore;
