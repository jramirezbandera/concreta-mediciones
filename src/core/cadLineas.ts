/* ===========================================================================
   core/cadLineas — de una medida sobre un plano CAD a líneas de medición.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §5, B2)

   El agente no escribe cantidades: da una consulta, y quien aplica el lote
   (`agente/editar`) lee el dibujo, mide y le pega a la operación la MEDIDA
   (`MedidaCad`). Aquí, sin tocar el disco, la medida se vuelve líneas:

     medida (partes: total, por hoja o por elemento)
       ─► TABLA_MEDIDA[fila][forma de la partida]   (la del visor de PDF)
            · no encaja       → el motivo
            · encaja          → casillas del plano y fijas obligatorias
       ─► una línea por parte, con su `OrigenCad` y marcada «propuesta»

   Las reglas de casillas son las del visor (`core/planoMedida`): toda casilla
   visible se rellena o no se mide, y restar es el signo de `uds`.
   =========================================================================== */
import {
  QUE_MEDIR,
  UNIDADES_DIBUJO,
  nombreConsulta,
  type Consulta,
  type QueMedir,
  type UnidadDibujo,
} from './cadConsulta';
import { idsDeItems, type Medida } from './cadMedir';
import { evalEsExpr } from './expresion';
import { MED_SLOTS, medFormaDe, medFormaDef } from './medForma';
import { TOPES_CAD } from './planoDatos';
import { cifra } from './planoGeom';
import { TABLA_MEDIDA, celdaDe, rotuloFija, type CeldaMedida } from './planoMedida';
import type {
  Herramienta,
  MedDim,
  MedForma,
  MedLine,
  OrigenCad,
  ParteCad,
  Partida,
  PlanoCadRef,
} from './types';

/** Una parte de la medida: lo que será una línea. */
export interface ParteMedida {
  parte: ParteCad;
  /** Cómo se llama: el título de la hoja, el nombre del recinto, el bloque. */
  nombre: string;
  /** ud, m o m². Positiva. */
  cantidad: number;
  elementos: number;
  ids?: string[];
}

/** Lo que dio el dibujo para una consulta: lo pega `agente/editar` a la operación. */
export interface MedidaCad {
  /** Identidad de la medición: la comparten sus líneas. */
  id: string;
  at: string;
  plano: PlanoCadRef;
  unidades: UnidadDibujo;
  unidadesDadas?: boolean;
  que: QueMedir;
  cantidad: number;
  elementos: number;
  partes: ParteMedida[];
  /** Lo que conviene que sepa quien mide (lo que no se contó, lo que no cuadra). */
  avisos: string[];
}

export const DESGLOSES = ['total', 'hoja', 'elemento'] as const;
export type Desglose = (typeof DESGLOSES)[number];
/** [v17] Los del agente y del plan: además, una línea por zona de la obra (`core/zonas`)
 *  y [v18] una por rótulo (`partesPorRotulo`). */
export const DESGLOSES_ZONA = [...DESGLOSES, 'zona', 'rotulo'] as const;
export type DesgloseZona = (typeof DESGLOSES_ZONA)[number];

const idsDe = (l: string[]): { ids?: string[] } =>
  l.length <= TOPES_CAD.idsPorLinea ? { ids: l } : {};

/** Las partes de una medida, según el desglose: lo que será cada línea. */
export function partesDe(m: Medida, desglose: Desglose): ParteMedida[] {
  if (desglose === 'total')
    return [
      {
        parte: { por: 'total' },
        nombre: '',
        cantidad: m.cantidad,
        elementos: m.elementos,
        ...idsDe(idsDeItems(m.items)),
      },
    ];
  if (desglose === 'hoja')
    return m.porHoja.map((h) => ({
      parte: { por: 'hoja', hoja: h.hoja },
      nombre: h.hoja === 0 ? 'Fuera de las hojas' : h.titulo || `Hoja ${h.hoja}`,
      cantidad: h.cantidad,
      elementos: h.elementos,
      ...idsDe(idsDeItems(m.items.filter((i) => i.hoja === h.hoja))),
    }));
  return m.items.map((i) => ({
    parte: { por: 'elemento', id: i.id },
    // Un recinto sin rótulo dentro: se dice, para que no pase por una estancia.
    nombre: i.nombre ?? i.bloque ?? `${i.capa} (sin nombre)`,
    cantidad: i.valor,
    elementos: 1,
    ids: i.miembros ?? [i.id],
  }));
}

export const NOMBRE_SIN_ROTULO = 'Sin rótulo';

/**
 * [v18] Una parte por rótulo (el que lleva cada elemento al lado, `Consulta.rotulo`),
 * en orden de rótulo («C2» antes que «C10»), y otra con lo que no lleva ninguno.
 * `m` tiene que traer todos sus elementos (`max` sin tope).
 */
export function partesPorRotulo(m: Medida): ParteMedida[] {
  const por = new Map<string, { cantidad: number; elementos: number; ids: string[] }>();
  for (const i of m.items) {
    const r = i.rotulo ?? '';
    const g = por.get(r) ?? { cantidad: 0, elementos: 0, ids: [] };
    g.cantidad += i.valor;
    g.elementos++;
    g.ids.push(...(i.miembros ?? [i.id]));
    por.set(r, g);
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return [...por.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'es', { numeric: true })))
    .map(([r, g]) => ({
      parte: { por: 'rotulo', rotulo: r },
      nombre: r || NOMBRE_SIN_ROTULO,
      cantidad: r2(g.cantidad),
      elementos: g.elementos,
      ...idsDe(g.ids),
    }));
}

/** Línea nueva de un plano CAD, antes de que el store le dé id. */
export type NewCadLine = Omit<MedLine, 'id'> & { origen: OrigenCad };

/* ---- leer una medida escrita por otro (el diario) ------------------------- */

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const esTexto = (x: unknown): x is string => typeof x === 'string';
const finito = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const LARGO_TEXTO = 300;
const corto = (x: unknown): x is string => esTexto(x) && x.length <= LARGO_TEXTO;

function parte(x: unknown): ParteCad | null {
  if (!esObj(x)) return null;
  if (x.por === 'total') return { por: 'total' };
  if (x.por === 'hoja' && Number.isInteger(x.hoja) && (x.hoja as number) >= 0)
    return { por: 'hoja', hoja: x.hoja as number };
  if (x.por === 'elemento' && corto(x.id) && x.id) return { por: 'elemento', id: x.id };
  if (x.por === 'zona' && corto(x.zona)) return { por: 'zona', zona: x.zona };
  if (x.por === 'rotulo' && corto(x.rotulo)) return { por: 'rotulo', rotulo: x.rotulo };
  return null;
}

/**
 * Lee la medida pegada a un `medir_en_plano` del diario. Es un fichero de
 * fuera: se comprueba entera y se copia campo a campo. `null` si no vale.
 */
export function leerMedidaCad(raw: unknown): MedidaCad | null {
  if (!esObj(raw)) return null;
  const p = raw.plano;
  if (!esObj(p) || !corto(p.nombre) || !p.nombre || !corto(p.huella) || !p.huella) return null;
  if (p.ruta !== undefined && !corto(p.ruta)) return null;
  if (p.huellaRefs !== undefined && !corto(p.huellaRefs)) return null;
  if (!corto(raw.id) || !raw.id || !corto(raw.at)) return null;
  if (!(UNIDADES_DIBUJO as readonly unknown[]).includes(raw.unidades)) return null;
  if (!(QUE_MEDIR as readonly unknown[]).includes(raw.que)) return null;
  if (!finito(raw.cantidad) || raw.cantidad < 0 || !Number.isInteger(raw.elementos)) return null;
  if (!Array.isArray(raw.partes) || raw.partes.length > TOPES_CAD.lineasPorMedicion) return null;
  const partes: ParteMedida[] = [];
  for (const x of raw.partes as unknown[]) {
    if (!esObj(x)) return null;
    const pt = parte(x.parte);
    if (!pt || !corto(x.nombre) || !finito(x.cantidad) || x.cantidad < 0) return null;
    if (!Number.isInteger(x.elementos) || (x.elementos as number) < 0) return null;
    let ids: string[] | undefined;
    if (x.ids !== undefined) {
      if (!Array.isArray(x.ids) || x.ids.length > TOPES_CAD.idsPorLinea || !x.ids.every(corto))
        return null;
      ids = [...(x.ids as string[])];
    }
    partes.push({
      parte: pt,
      nombre: x.nombre,
      cantidad: x.cantidad,
      elementos: x.elementos as number,
      ...(ids ? { ids } : {}),
    });
  }
  const avisos = Array.isArray(raw.avisos) ? raw.avisos.filter(esTexto).slice(0, 20) : [];
  return {
    id: raw.id,
    at: raw.at,
    plano: {
      nombre: p.nombre,
      ...(p.ruta !== undefined ? { ruta: p.ruta } : {}),
      huella: p.huella,
      ...(p.huellaRefs !== undefined ? { huellaRefs: p.huellaRefs } : {}),
    },
    unidades: raw.unidades as UnidadDibujo,
    ...(raw.unidadesDadas === true ? { unidadesDadas: true } : {}),
    que: raw.que as QueMedir,
    cantidad: raw.cantidad,
    elementos: raw.elementos as number,
    partes,
    avisos,
  };
}

/* ---- de la medida a las líneas -------------------------------------------- */

/** La fila de la tabla del visor con la que se interpreta cada magnitud. */
const FILA: Record<QueMedir, Herramienta> = {
  recuento: 'recuento',
  longitud: 'longitud',
  perimetro: 'longitud',
  area: 'superficie',
};

const NOMBRE: Record<QueMedir, string> = {
  recuento: 'un recuento',
  longitud: 'una longitud',
  perimetro: 'un perímetro',
  area: 'una superficie',
};

export interface EntradaLineasCad {
  medida: MedidaCad;
  consulta: Consulta;
  partida: Pick<Partida, 'medForma' | 'ud' | 'med' | 'pos'>;
  /** Lo que va delante en el comentario de cada línea. */
  comentario?: string;
  restar?: boolean;
  /** Dimensiones fijas, por casilla (la altura del tabique, el espesor). */
  fijas?: Partial<Record<MedDim, number>>;
  /** La altura que multiplica una longitud en una partida de superficie directa. */
  factor?: number;
  /** La altura de cada planta, por hoja («2») o por zona (su nombre): cada línea
   *  lleva la de su parte, en la casilla de la altura (`casillaAltura`). Con el
   *  desglose por hoja o por zona. Lo que no nombre toma `fijas`/`factor`. */
  alturas?: Record<string, number>;
  /** Una superficie en una partida de largo × ancho CON líneas: pasarla a superficie directa. */
  superficieDirecta?: boolean;
  /** `false`: las mide el técnico en el visor, que las ve al hacerlas; no son
   *  propuestas. Por defecto lo son (las escribe el agente). */
  propuesta?: boolean;
  /** La fila del plan de medición con la que se mide (su id). */
  fila?: string;
}

export type LineasCad =
  | { ok: true; lineas: NewCadLine[]; cambioForma?: 'area'; forma: MedForma }
  | { ok: false; mensaje: string };

const casilla = (s: MedDim) => `«${s}»`;

/** Dónde va la altura de un paramento medido por su longitud, según la forma de
 *  medir: el factor (superficie directa), la anchura (largo × ancho, que es la
 *  altura del paramento) o el alto (m³). `null`: la forma no lleva altura. */
export function casillaAltura(forma: MedForma): 'factor' | 'ancho' | 'alto' | null {
  const c = TABLA_MEDIDA.longitud[forma];
  if (c.encaja !== true) return null;
  if (c.factor) return 'factor';
  if (forma === 'sup') return 'ancho';
  if (forma === 'vol') return 'alto';
  return null;
}

/** Con qué se nombra una parte en «alturas»: su hoja o su zona (nombre o id). */
const clavesAltura = (pt: ParteMedida): string[] =>
  pt.parte.por === 'hoja'
    ? [String(pt.parte.hoja)]
    : pt.parte.por === 'zona'
      ? [pt.nombre.trim().toLowerCase(), pt.parte.zona.toLowerCase()]
      : [];

/**
 * Las líneas de una medida, para la partida. Si no encajan, el motivo dicho
 * para quien tiene que arreglarlo (el agente, con lo que le diga el técnico).
 */
export function prepararLineasCad(e: EntradaLineasCad): LineasCad {
  const { medida: m, partida: p } = e;
  const mal = (mensaje: string): LineasCad => ({ ok: false, mensaje });
  if (m.elementos === 0 || m.partes.length === 0)
    return mal('la consulta no encuentra nada en el plano: no hay nada que escribir');
  if (m.partes.length > TOPES_CAD.lineasPorMedicion)
    return mal(
      `saldrían ${m.partes.length} líneas (el tope es ${TOPES_CAD.lineasPorMedicion}): desglosa por hoja o da el total`,
    );

  const forma0 = medFormaDe(p);
  const def0 = medFormaDef(forma0);
  const fila = FILA[m.que];
  const raw: CeldaMedida = TABLA_MEDIDA[fila][forma0];
  if (raw.encaja === false)
    return mal(
      forma0 === 'ud'
        ? `la partida ${p.pos} se mide por unidades: sobre ella solo vale un recuento, no ${NOMBRE[m.que]}`
        : `${NOMBRE[m.que]} no encaja en la partida ${p.pos}, que se mide por «${def0.nombre}» (${def0.cols.join(' × ')}). El técnico puede cambiarle la forma de medir en la app`,
    );
  let cambioForma: 'area' | undefined;
  if (raw.encaja === 'pasa-a-area') {
    if (p.med.length > 0 && !e.superficieDirecta)
      return mal(
        `la partida ${p.pos} mide la superficie por largo × ancho y ya tiene líneas. Una superficie del plano va en una sola casilla: repite con superficieDirecta: true (la partida pasa a «Superficie directa»; sus líneas conservan sus números)`,
      );
    cambioForma = 'area';
  }
  const forma: MedForma = cambioForma ?? forma0;
  const celda = celdaDe(fila, forma) as Extract<CeldaMedida, { encaja: true }>;
  // Una superficie en una partida de metros sería su perímetro: eso se pide con su nombre.
  if (m.que === 'area' && celda.magnitud !== 'area')
    return mal(
      `la partida ${p.pos} se mide en metros («${medFormaDef(forma).nombre}»): para el contorno de los recintos pide «perimetro»`,
    );

  // La altura de cada planta: en qué casilla va, y la de cada parte.
  const alturas = e.alturas && Object.keys(e.alturas).length ? e.alturas : undefined;
  const dondeAltura = m.que === 'recuento' ? null : casillaAltura(forma);
  const alturaDe = new Map<ParteMedida, number>();
  if (alturas) {
    if (!dondeAltura)
      return mal(
        `«alturas» no hace falta: la partida ${p.pos} se mide por «${medFormaDef(forma).nombre}», que no multiplica la longitud por una altura`,
      );
    if (m.partes.some((x) => x.parte.por !== 'hoja' && x.parte.por !== 'zona'))
      return mal('«alturas» va por planta: desglosa por hoja (desglose: "hoja") o por zona (desglose: "zona")');
    const claves = new Map<string, number>();
    for (const [k, v] of Object.entries(alturas)) claves.set(k.trim().toLowerCase(), v);
    const usadas = new Set<string>();
    for (const pt of m.partes)
      for (const k of clavesAltura(pt))
        if (claves.has(k)) {
          alturaDe.set(pt, claves.get(k)!);
          usadas.add(k);
          break;
        }
    const sobran = [...claves.keys()].filter((k) => !usadas.has(k));
    if (sobran.length)
      return mal(
        `«alturas» nombra ${sobran.map((k) => `«${k}»`).join(', ')}, que no sale en la medida (salen: ${m.partes
          .map((x) => (x.parte.por === 'hoja' ? `hoja ${x.parte.hoja}` : `«${x.nombre}»`))
          .join(', ')})`,
      );
  }
  const general =
    dondeAltura === 'factor' ? e.factor : dondeAltura ? e.fijas?.[dondeAltura] : undefined;
  if (alturas && !(finito(general) && general > 0)) {
    const falta = m.partes.filter((x) => !alturaDe.has(x));
    if (falta.length)
      return mal(
        `falta la altura de ${falta
          .map((x) => (x.parte.por === 'hoja' ? `la hoja ${x.parte.hoja}` : `«${x.nombre}»`))
          .join(', ')} en «alturas». Es un dato del proyecto: si no lo tienes, pregúntaselo al técnico`,
      );
  }
  // Con todas las alturas dadas por parte, la casilla de la altura no hace falta en «fijas».
  const porParte = alturas !== undefined;

  // Las fijas: las que hacen falta, todas; y ninguna de más.
  const dadas = e.fijas ?? {};
  const fijas: Partial<Record<MedDim, number>> = {};
  for (const s of celda.fijas) {
    const v = dadas[s];
    if (porParte && s === dondeAltura && v === undefined) continue;
    if (!finito(v) || v <= 0)
      return mal(
        `la partida ${p.pos} se mide por «${medFormaDef(forma).nombre}»: falta ${casilla(s)} en «fijas» (${rotuloFija(forma, s, celda.magnitud)}). Es un dato del proyecto: si no lo tienes, pregúntaselo al técnico`,
      );
    fijas[s] = v;
  }
  for (const s of Object.keys(dadas) as MedDim[]) {
    if (!MED_SLOTS.includes(s))
      return mal(`${casilla(s)} no es una casilla (son largo, ancho y alto)`);
    if (!celda.fijas.includes(s))
      return mal(
        `${casilla(s)} no hace falta en «fijas»: ${
          celda.slots.includes(s)
            ? 'esa casilla la escribe el plano'
            : `la partida ${p.pos} se mide por «${medFormaDef(forma).nombre}» y no la usa`
        }`,
      );
  }
  let factor: number | undefined;
  if (celda.factor && porParte && e.factor === undefined) factor = undefined;
  else if (celda.factor) {
    if (!finito(e.factor) || e.factor <= 0)
      return mal(
        `la partida ${p.pos} se mide por superficie y el plano da una longitud: falta «factor», la altura que la multiplica`,
      );
    factor = e.factor;
  } else if (e.factor !== undefined)
    return mal(
      `«factor» no hace falta: ${
        celda.fijas.length
          ? `la altura va en «fijas» (${celda.fijas.map(casilla).join(', ')})`
          : `la partida ${p.pos} no multiplica la medida por nada`
      }`,
    );

  const signo = e.restar ? -1 : 1;
  const base = e.comentario?.trim() ?? '';
  const lineas: NewCadLine[] = [];
  for (const pt of m.partes) {
    const valores: Partial<Record<MedDim, number>> = {};
    const expr: Partial<Record<MedDim, string>> = {};
    // La altura de su planta, si se dio: en su casilla, solo en esta línea.
    const h = alturaDe.get(pt);
    const factorL = h !== undefined && dondeAltura === 'factor' ? h : factor;
    const fijasL: Partial<Record<MedDim, number>> =
      h !== undefined && dondeAltura && dondeAltura !== 'factor' ? { ...fijas, [dondeAltura]: h } : fijas;
    if (m.que === 'recuento') valores.uds = signo * pt.cantidad;
    else if (factorL !== undefined) {
      expr.largo = `${cifra(pt.cantidad)}×${cifra(factorL)}`;
      valores.largo = evalEsExpr(expr.largo) ?? NaN;
    } else valores.largo = pt.cantidad;
    if (Object.values(valores).some((v) => !Number.isFinite(v)))
      return mal('la medida no da un número: no se ha escrito nada');

    const nombre =
      pt.parte.por === 'total'
        ? base || nombreConsulta(e.consulta)
        : [base, pt.nombre].filter(Boolean).join(' · ');
    const origen: OrigenCad = {
      tipo: 'cad',
      plano: { ...m.plano },
      medicionId: m.id,
      ...(e.fila ? { fila: e.fila } : {}),
      consulta: e.consulta,
      unidades: m.unidades,
      ...(m.unidadesDadas ? { unidadesDadas: true } : {}),
      parte: pt.parte,
      magnitud: m.que,
      cantidad: pt.cantidad,
      elementos: pt.elementos,
      ...(pt.ids ? { ids: pt.ids } : {}),
      slots: [...celda.slots],
      valores,
      ...(Object.keys(fijasL).length ? { fijas: { ...fijasL } } : {}),
      ...(factorL !== undefined ? { factor: factorL } : {}),
      ...(e.propuesta === false ? {} : { propuesta: true as const }),
      at: m.at,
    };
    const linea: NewCadLine = {
      comment: nombre,
      uds: m.que === 'recuento' ? (valores.uds as number) : signo,
      largo: '',
      ancho: '',
      alto: '',
      origen,
    };
    for (const s of celda.slots) if (s !== 'uds') linea[s] = valores[s] as number;
    for (const [s, v] of Object.entries(fijasL) as [MedDim, number][]) linea[s] = v;
    if (Object.keys(expr).length) linea.expr = expr;
    lineas.push(linea);
  }
  return { ok: true, lineas, ...(cambioForma ? { cambioForma } : {}), forma };
}
