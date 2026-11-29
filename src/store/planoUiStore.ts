/* ===========================================================================
   store/planoUiStore — estado de interfaz del visor de planos (no es dominio:
   no se guarda ni entra en Deshacer). Especificación · Etapa A, §3.3 y §5.

   · Qué se ve: plano y página abiertos, pantalla completa, ancho del panel.
   · Cómo se mide: Restar, dimensiones fijas POR PARTIDA (la Altura de Pintura
     no aparece al abrir Alicatado), la decisión de Superficie en L×A y el
     punto de inserción de las líneas nuevas.
   · Lo que el marcador de origen necesita sin cargar el visor: si los bytes de
     cada huella están en este navegador, y las peticiones «Ver en plano» y
     «Volver a medir».
   · [A1] El borrador (§5.8): una forma a medio medir que sobrevivió a un
     cambio de partida, página, plano u ocupante. Uno a la vez.
   Se vacía al cambiar de obra (`docToken`) y se reconcilia con `planos` tras
   Deshacer (`reconciliar`), que dice si descartó el borrador y por qué.
   =========================================================================== */
import { create } from 'zustand';
import type { FormaEnCurso } from '../core/planoCiclo';
import { escalaDe, planoLegible } from '../core/planoDatos';
import type { MedDim, PlanoMeta } from '../core/types';

export interface Destacar {
  planoId: string;
  pagina: number;
  formaId: string;
  lineId: string;
  nonce: number;
}

/** Lo que la cabecera o «Qué medir» le piden al visor, que es quien conoce el
 *  documento: copiar la escala a otras páginas, dejar lista la partida que se
 *  acaba de elegir (su herramienta y, en un dibujo, sus capas) o soltar la
 *  herramienta, para mirar (la revisión). */
export type PedidoVisor = 'copiarEscala' | 'medir' | 'mirar';

/** [A1] Una forma a medio medir guardada (§5.8), ligada a su obra, plano,
 *  página, partida y a la revisión de la calibración de su página. */
export interface Borrador {
  docToken: string;
  planoId: string;
  pagina: number;
  /** La partida para la que se dibujaba («Borrador para …», [Volver]). */
  partidaId: string;
  /** `rev` de la escala de la página al empezarla (`null`: sin calibrar, Recuento). */
  calRev: string | null;
  restar: boolean;
  forma: FormaEnCurso;
  /** `partida`: la herramienta no encaja en la partida abierta; vuelve sola al
   *  volver a su partida. `vista`: cambió la página, el plano, el ocupante o
   *  el ancho; al volver se ofrece [Seguir]. */
  espera: 'partida' | 'vista';
}

/** Por qué `reconciliar` descartó el borrador. */
export type DescarteBorrador = 'obra' | 'plano' | 'escala';

export interface PlanoUiState {
  /** Obra a la que pertenece este estado. */
  docToken: string | null;
  /** Plano abierto; `null` = la lista de planos. */
  planoId: string | null;
  pagina: number;
  /** Ancho del panel en split (px); `null` = el 55 % del área principal. */
  ancho: number | null;
  pantallaCompleta: boolean;
  restar: boolean;
  /** Texto tecleado en cada dimensión fija, por partida. */
  fijas: Record<string, Partial<Record<MedDim, string>>>;
  /** La h de «(tramos)×h», por partida. */
  factor: Record<string, string>;
  /** Superficie en una partida L×A con líneas (§3.2): true = pasar a Superficie
   *  directa, false = usar Rectángulo; ausente = aún no se ha preguntado. */
  supDirecta: Record<string, boolean>;
  /** Partidas usadas hace poco en cada plano (las 5 últimas). */
  recientes: Record<string, string[]>;
  /** Punto de inserción (§5.3): detrás de qué línea entran las medidas. */
  insercion: { partidaId: string; afterId: string | null } | null;
  /** ¿Están los bytes de cada huella en este navegador? (ausente = sin mirar). */
  disponibles: Record<string, boolean>;
  /** [C1] El título de cada hoja de un dibujo CAD, por plano: lo pone el visor
   *  al abrirlo (no va en la obra) y lo enseña el selector de páginas. */
  titulos: Record<string, string[]>;
  destacar: Destacar | null;
  /** «Volver a medir» pedido desde el marcador de una línea. */
  remedir: { lineId: string; nonce: number } | null;
  /** [A1] Algo que pide la cabecera (chip de escala, menú ⋯) y abre el visor,
   *  que es quien conoce el PDF (su `userUnit`, las páginas iguales). */
  pedido: { que: PedidoVisor; nonce: number } | null;
  borrador: Borrador | null;
  /** [C2] El panel «Qué medir», a un lado del plano. */
  queMedir: boolean;
  /** [C2] El modo de revisión: la línea propuesta que se está mirando. `null`
   *  = no se está revisando. */
  revision: { actual: string | null } | null;
  /** [C2] Las hojas en que está lo que midió una línea del agente, si son varias
   *  (una línea por circuito coge las de todas las plantas). Lo pone el visor,
   *  que conoce el dibujo; la revisión las enseña para pasar de una a otra. */
  enHojas: { lineId: string; hojas: { pagina: number; n: number }[] } | null;

  abrirPlano: (planoId: string | null, pagina?: number) => void;
  setPagina: (pagina: number) => void;
  setAncho: (px: number | null) => void;
  setPantallaCompleta: (v: boolean) => void;
  setRestar: (v: boolean) => void;
  setFija: (partidaId: string, slot: MedDim, texto: string) => void;
  setFactor: (partidaId: string, texto: string) => void;
  setSupDirecta: (partidaId: string, v: boolean) => void;
  usarPartida: (planoId: string, partidaId: string) => void;
  setInsercion: (i: { partidaId: string; afterId: string | null } | null) => void;
  setDisponible: (huella: string, v: boolean) => void;
  setTitulos: (planoId: string, titulos: string[]) => void;
  pedirDestacar: (d: Omit<Destacar, 'nonce'>) => void;
  pedirRemedir: (lineId: string) => void;
  limpiarRemedir: () => void;
  pedirAlVisor: (que: PedidoVisor) => void;
  limpiarPedido: () => void;
  setQueMedir: (v: boolean) => void;
  setRevision: (r: { actual: string | null } | null) => void;
  setEnHojas: (enHojas: PlanoUiState['enHojas']) => void;
  guardarBorrador: (b: Borrador) => void;
  quitarBorrador: () => void;
  /** Tras Deshacer o cambiar de obra: el plano que se ve sigue existiendo y el
   *  borrador sigue valiendo (misma obra, su plano y la misma escala). */
  reconciliar: (planos: readonly unknown[], docToken: string) => DescarteBorrador | null;
  reset: () => void;
}

const INICIAL = {
  docToken: null,
  planoId: null,
  pagina: 1,
  ancho: null,
  pantallaCompleta: false,
  restar: false,
  fijas: {},
  factor: {},
  supDirecta: {},
  recientes: {},
  insercion: null,
  disponibles: {},
  titulos: {},
  destacar: null,
  remedir: null,
  pedido: null,
  borrador: null,
  queMedir: false,
  revision: null,
  enHojas: null,
} satisfies Partial<PlanoUiState>;

/** ¿Sigue valiendo el borrador? Si no, por qué. */
export function descarteDe(b: Borrador, planos: readonly unknown[], docToken: string): DescarteBorrador | null {
  if (b.docToken !== docToken) return 'obra';
  const p = planos.find((x): x is PlanoMeta => planoLegible(x) && x.id === b.planoId);
  if (!p || p.quitado || b.pagina > p.paginas) return 'plano';
  if ((escalaDe(p, b.pagina)?.rev ?? null) !== b.calRev) return 'escala';
  return null;
}

let nonce = 0;

export const usePlanoUiStore = create<PlanoUiState>((set, get) => ({
  ...INICIAL,
  abrirPlano: (planoId, pagina = 1) => set({ planoId, pagina: Math.max(1, pagina) }),
  setPagina: (pagina) => set({ pagina: Math.max(1, pagina) }),
  setAncho: (ancho) => set({ ancho }),
  setPantallaCompleta: (pantallaCompleta) => set({ pantallaCompleta }),
  setRestar: (restar) => set({ restar }),
  setFija: (partidaId, slot, texto) =>
    set((s) => ({ fijas: { ...s.fijas, [partidaId]: { ...s.fijas[partidaId], [slot]: texto } } })),
  setFactor: (partidaId, texto) => set((s) => ({ factor: { ...s.factor, [partidaId]: texto } })),
  setSupDirecta: (partidaId, v) => set((s) => ({ supDirecta: { ...s.supDirecta, [partidaId]: v } })),
  usarPartida: (planoId, partidaId) =>
    set((s) => {
      const antes = s.recientes[planoId] ?? [];
      if (antes[0] === partidaId) return s;
      return { recientes: { ...s.recientes, [planoId]: [partidaId, ...antes.filter((x) => x !== partidaId)].slice(0, 5) } };
    }),
  setInsercion: (insercion) => set({ insercion }),
  setDisponible: (huella, v) =>
    set((s) => (s.disponibles[huella] === v ? s : { disponibles: { ...s.disponibles, [huella]: v } })),
  setTitulos: (planoId, titulos) => set((s) => ({ titulos: { ...s.titulos, [planoId]: titulos } })),
  pedirDestacar: (d) => set({ destacar: { ...d, nonce: ++nonce }, planoId: d.planoId, pagina: d.pagina }),
  pedirRemedir: (lineId) => set({ remedir: { lineId, nonce: ++nonce } }),
  limpiarRemedir: () => set({ remedir: null }),
  pedirAlVisor: (que) => set({ pedido: { que, nonce: ++nonce } }),
  limpiarPedido: () => set({ pedido: null }),
  setQueMedir: (queMedir) => set({ queMedir }),
  setRevision: (revision) => set({ revision }),
  setEnHojas: (enHojas) =>
    set((s) => (JSON.stringify(s.enHojas) === JSON.stringify(enHojas) ? s : { enHojas })),
  guardarBorrador: (borrador) => set({ borrador }),
  quitarBorrador: () => set({ borrador: null }),
  reconciliar: (planos, docToken) => {
    const s = get();
    if (s.docToken === null) set({ docToken }); // la primera vez solo se adopta
    else if (s.docToken !== docToken) {
      // Otra obra: nada del visor anterior vale (salvo el ancho y la disponibilidad).
      set({ ...INICIAL, ancho: s.ancho, disponibles: s.disponibles, queMedir: s.queMedir, docToken });
      return s.borrador ? 'obra' : null;
    }
    const descarte = s.borrador ? descarteDe(s.borrador, planos, docToken) : null;
    if (descarte) set({ borrador: null });
    if (!s.planoId) return descarte;
    const p = planos.find((x): x is PlanoMeta => planoLegible(x) && x.id === s.planoId);
    if (!p || p.quitado) set({ planoId: null, pagina: 1 });
    else if (s.pagina > p.paginas) set({ pagina: 1 });
    return descarte;
  },
  reset: () => set({ ...INICIAL }),
}));
