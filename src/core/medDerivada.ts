/* ===========================================================================
   core/medDerivada — la línea que sale de la cantidad de otra partida.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §7.2, «las mediciones derivadas»)

   «8 m de cable por luminaria»: una línea de medición que vale k veces la
   cantidad de otra partida. Guarda de qué partida sale y el factor
   (`OrigenDerivada`), y sus casillas llevan los dos números, como cualquier
   línea: lo que cuenta sigue siendo el número de cada casilla, así que el
   parcial, el .bc3, la certificación y la impresión no se enteran.

     partida fuente (12 ud) ──► línea derivada   Uds 12 · Longitud 8  = 96 m
                  cambia a 15 ──► `sincronizarDerivadas`  Uds 15      = 120 m

   Quien las mantiene al día es el store (`store/derivadas`): tras cada cambio
   de las partidas vuelve a escribir la cantidad en las líneas derivadas. Aquí
   está la regla, sin tocar el store:

     · las casillas: en una partida de una sola columna (Unidades), la cantidad
       y el factor van multiplicados en `uds` («12×2»); en las demás, uno en
       `uds` y otro en `largo` (la cantidad en `uds` si la fuente se cuenta);
     · en cadena (A sale de B, que sale de C) se calcula primero lo de abajo;
     · una línea que cierra un ciclo, o cuya partida ya no está, se queda con
       sus números: no se puede calcular, y se dice (`estadoDerivada`).
   =========================================================================== */
import { evalEsExpr } from './expresion';
import { MED_SLOTS, medFormaDe, medFormaDef } from './medForma';
import { partidaCantidad } from './medicion';
import { cifra } from './planoGeom';
import type { MedDim, MedLine, Partida, PartidasMap } from './types';

/** De qué partida sale una línea derivada, y cuánto por cada unidad suya. */
export interface OrigenDerivada {
  tipo: 'derivada';
  /** El id de la partida de la que sale. */
  partida: string;
  /** Cuánto de esta partida por cada unidad de aquella. Nunca 0. */
  factor: number;
  /** La casilla que lleva la cantidad de la otra partida. */
  slot: MedDim;
  /** La casilla que lleva el factor. Sin ella, van multiplicados en `slot`. */
  slotFactor?: MedDim;
}

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const esSlot = (x: unknown): x is MedDim => MED_SLOTS.includes(x as MedDim);

/** ¿Se entiende este `origen` de línea derivada? */
export function origenDerivadaLegible(x: unknown): x is OrigenDerivada {
  if (!esObj(x) || x.tipo !== 'derivada') return false;
  if (typeof x.partida !== 'string' || !x.partida) return false;
  if (typeof x.factor !== 'number' || !Number.isFinite(x.factor) || x.factor === 0) return false;
  if (!esSlot(x.slot)) return false;
  return x.slotFactor === undefined || (esSlot(x.slotFactor) && x.slotFactor !== x.slot);
}

/** Línea derivada nueva, antes de que el store le dé id. */
export type NewDerivadaLine = Omit<MedLine, 'id'> & { origen: OrigenDerivada };

/** Lo que tienen que llevar las casillas de una línea derivada, con la cantidad `q` de su fuente. */
function casillas(
  o: OrigenDerivada,
  q: number,
): { valores: Partial<Record<MedDim, number>>; expr?: string } {
  if (o.slotFactor) return { valores: { [o.slot]: q, [o.slotFactor]: o.factor } };
  const expr = `${cifra(q)}×${cifra(o.factor)}`;
  return { valores: { [o.slot]: evalEsExpr(expr) ?? q * o.factor }, expr };
}

/** La línea con sus casillas al día, o la misma si ya lo estaba. */
function alDia(l: MedLine, o: OrigenDerivada, q: number): MedLine {
  const { valores, expr } = casillas(o, q);
  const slots = Object.keys(valores) as MedDim[];
  const igual =
    slots.every((s) => l[s] === valores[s]) && (expr === undefined || l.expr?.[o.slot] === expr);
  if (igual) return l;
  const out: MedLine = { ...l, ...valores };
  if (expr !== undefined) out.expr = { ...l.expr, [o.slot]: expr };
  return out;
}

/* ---- el grafo: quién sale de quién ----------------------------------------- */

interface Sitio {
  chId: string;
  i: number;
  p: Partida;
}

function indice(partidas: PartidasMap): Map<string, Sitio> {
  const m = new Map<string, Sitio>();
  for (const [chId, ps] of Object.entries(partidas))
    (ps ?? []).forEach((p, i) => {
      if (!m.has(p.id)) m.set(p.id, { chId, i, p });
    });
  return m;
}

const fuentesDe = (p: Partida): string[] =>
  p.med.flatMap((l) => (origenDerivadaLegible(l.origen) ? [l.origen.partida] : []));

/** ¿Se llega de `desde` a `hasta` siguiendo de qué partida sale cada una? */
function llega(porId: Map<string, Sitio>, desde: string, hasta: string): boolean {
  const vistos = new Set<string>();
  const pila = [desde];
  while (pila.length) {
    const id = pila.pop()!;
    if (id === hasta) return true;
    if (vistos.has(id)) continue;
    vistos.add(id);
    const s = porId.get(id);
    if (s) pila.push(...fuentesDe(s.p));
  }
  return false;
}

export type EstadoDerivada = 'al-dia' | 'sin-partida' | 'ciclo' | 'desfasada';

/**
 * Cómo está una línea derivada de la partida `partidaId`: al día, sin su
 * partida (se borró), en un ciclo (su fuente sale, a su vez, de esta) o
 * desfasada (sus casillas no son las que tocan: no debería pasar con la obra
 * abierta en la app, que la pone al día sola).
 */
export function estadoDerivada(
  partidas: PartidasMap,
  partidaId: string,
  l: MedLine & { origen: OrigenDerivada },
): EstadoDerivada {
  const porId = indice(partidas);
  const fuente = porId.get(l.origen.partida);
  if (!fuente) return 'sin-partida';
  if (llega(porId, l.origen.partida, partidaId)) return 'ciclo';
  return alDia(l, l.origen, partidaCantidad(fuente.p)) === l ? 'al-dia' : 'desfasada';
}

/**
 * Pone al día todas las líneas derivadas de la obra. Devuelve el MISMO mapa si
 * no había nada que cambiar; si lo había, uno nuevo que comparte todo lo que
 * no cambió (capítulos, partidas y líneas).
 */
export function sincronizarDerivadas(partidas: PartidasMap): PartidasMap {
  let hay = false;
  buscar: for (const ps of Object.values(partidas))
    for (const p of ps ?? [])
      for (const l of p.med ?? [])
        if ((l.origen as { tipo?: unknown } | undefined)?.tipo === 'derivada') {
          hay = true;
          break buscar;
        }
  if (!hay) return partidas;

  const porId = indice(partidas);
  const hechas = new Map<string, Partida>();
  /** La partida con sus derivadas al día (primero, las de las que sale). */
  const resolver = (id: string): Partida | undefined => {
    const ya = hechas.get(id);
    if (ya) return ya;
    const sitio = porId.get(id);
    if (!sitio) return undefined;
    const p = sitio.p;
    let med: MedLine[] | undefined;
    p.med.forEach((l, i) => {
      const o = l.origen;
      if (!origenDerivadaLegible(o)) return;
      // Sin su partida o en un ciclo: se queda como está.
      if (!porId.has(o.partida) || llega(porId, o.partida, id)) return;
      const fuente = resolver(o.partida);
      if (!fuente) return;
      const nueva = alDia(l, o, partidaCantidad(fuente));
      if (nueva !== l) (med ??= [...p.med])[i] = nueva;
    });
    const out = med ? { ...p, med } : p;
    hechas.set(id, out);
    return out;
  };

  let out: PartidasMap | undefined;
  for (const [chId, ps] of Object.entries(partidas)) {
    let lista: Partida[] | undefined;
    (ps ?? []).forEach((p, i) => {
      // Un id repetido (no debería): solo se resuelve el primero.
      if (porId.get(p.id)?.p !== p) return;
      const q = resolver(p.id);
      if (q && q !== p) (lista ??= [...ps])[i] = q;
    });
    if (lista) (out ??= { ...partidas })[chId] = lista;
  }
  return out ?? partidas;
}

/* ---- crear una ------------------------------------------------------------- */

export type DerivadaPreparada =
  | { ok: true; linea: NewDerivadaLine; cantidad: number }
  | { ok: false; mensaje: string };

const ref = (p: Pick<Partida, 'pos' | 'title'>) => `${p.pos} ${p.title || '(sin título)'}`.trim();

/** «8 m por ud de «Luminaria LED»». */
export function comentarioDerivada(
  destino: Pick<Partida, 'ud'>,
  fuente: Pick<Partida, 'ud' | 'title'>,
  factor: number,
): string {
  const k = cifra(Math.abs(factor));
  const de = fuente.title.trim() ? ` de «${fuente.title.trim()}»` : '';
  return `${k} ${destino.ud || 'ud'} por ${fuente.ud || 'ud'}${de}`;
}

/**
 * Prepara una línea de la partida `destinoId` que vale `factor` veces la
 * cantidad de la partida `fuenteId`. Si no se puede, el motivo, dicho para
 * quien tiene que arreglarlo.
 */
export function prepararDerivada(a: {
  partidas: PartidasMap;
  destinoId: string;
  fuenteId: string;
  factor: number;
  comentario?: string;
}): DerivadaPreparada {
  const mal = (mensaje: string): DerivadaPreparada => ({ ok: false, mensaje });
  const porId = indice(a.partidas);
  const destino = porId.get(a.destinoId)?.p;
  const fuente = porId.get(a.fuenteId)?.p;
  if (!destino) return mal('la partida ya no está');
  if (!fuente) return mal('la partida de la que sale ya no está');
  if (!Number.isFinite(a.factor) || a.factor === 0)
    return mal('el factor tiene que ser un número distinto de cero');
  if (fuente.id === destino.id) return mal(`la partida ${destino.pos} no puede salir de sí misma`);
  if (llega(porId, fuente.id, destino.id))
    return mal(
      `la partida ${ref(fuente)} ya sale de la ${destino.pos}: sería un círculo, y ninguna de las dos tendría cantidad`,
    );

  const unaColumna = medFormaDef(medFormaDe(destino)).cols.length === 1;
  const seCuenta = medFormaDe(fuente) === 'ud';
  const origen: OrigenDerivada = {
    tipo: 'derivada',
    partida: fuente.id,
    factor: a.factor,
    slot: unaColumna || seCuenta ? 'uds' : 'largo',
    ...(unaColumna ? {} : { slotFactor: seCuenta ? ('largo' as const) : ('uds' as const) }),
  };
  const cantidad = partidaCantidad(fuente);
  const base: MedLine = {
    id: '',
    comment: a.comentario?.trim() || comentarioDerivada(destino, fuente, a.factor),
    uds: '',
    largo: '',
    ancho: '',
    alto: '',
  };
  const { id: _id, ...linea } = alDia(base, origen, cantidad);
  void _id;
  return { ok: true, linea: { ...linea, origen }, cantidad };
}

/**
 * Lo que le pasa a una línea derivada cuando se escribe en una de sus casillas
 * (el borrador de Immer del store, o una copia): escribir el factor lo cambia;
 * escribir la cantidad, que es de la otra partida, la desvincula (conserva sus
 * números). Las demás casillas son suyas. Se llama DESPUÉS de escribir el valor.
 */
export function trasEditarCasilla(l: MedLine, slot: MedDim): void {
  const o = l.origen;
  if (!origenDerivadaLegible(o)) return;
  const v = l[slot];
  if (slot === o.slotFactor && typeof v === 'number' && Number.isFinite(v) && v !== 0) {
    o.factor = v;
    return;
  }
  if (slot === o.slot || slot === o.slotFactor) delete l.origen;
}
