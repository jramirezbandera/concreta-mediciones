/* ===========================================================================
   core/diccionarioOficina — lo que cada bloque y cada capa es, de obra en obra.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §6, «el diccionario de la oficina»)

   Los estándares de CAD de una oficina se repiten: el bloque `ENCH16` es una
   base de enchufe en todas sus obras, y la capa `TABIQUE-PYL`, el tabique de
   placa. El diccionario guarda eso FUERA de la obra, en un fichero del técnico:

     obra medida ──► aprender ──► entradas («recuento · bloque ENCH16» → la
                                   partida a la que fue, su criterio)
     obra nueva  ──► proponer ──► las entradas que casan con su plano, listas
                                   para ser filas del plan de medición

   Tres reglas:

     · Solo se aprende de filas que APROBÓ el técnico y que tienen partida. Lo
       que el agente propuso y nadie miró no entra.
     · De la consulta se guarda lo que es de la oficina (bloques, capas, el
       tamaño de los recintos) y no lo que es de aquel dibujo (hojas, zonas).
     · Lo que sale del diccionario es una PROPUESTA: la fila la sigue aprobando
       el técnico, y el precio de la partida sale de su base, no de aquí.

   Puro: no toca el disco ni el lector de DWG (`agente/diccionario` sí).
   =========================================================================== */
import { describirConsulta, leerConsulta, type Consulta } from './cadConsulta';
import {
  DESGLOSES_PLAN,
  resumenFila,
  type DesglosePlan,
  type FilaPlan,
  type PlanMedicion,
} from './planMedicion';
import type { PartidasMap } from './types';

export const FORMATO_DICCIONARIO = 'concreta-mediciones/diccionario';
export const VERSION_DICCIONARIO = 1;
export const TOPES_DICCIONARIO = { entradas: 2000, texto: 300, obras: 12 } as const;

/** La partida a la que va lo que mide una entrada. */
export interface PartidaDiccionario {
  codigo: string;
  titulo: string;
  ud: string;
  /** La base de la que salió su precio, si salió de una («BCCA 2023»). */
  base?: string;
}

export interface EntradaDiccionario {
  /** Corto y estable: sale de lo que mide. */
  id: string;
  /** Qué es, dicho para el técnico: «Bases de enchufe». */
  que: string;
  /** Lo que se mide, sin hojas ni zonas. */
  mide: Consulta;
  desglose?: DesglosePlan;
  /** Cómo se mide: «se descuentan los huecos de más de 1 m²». */
  criterio?: string;
  partida: PartidaDiccionario;
  /** Las obras en las que se ha visto (las últimas). */
  obras: string[];
  /** Cuántas veces se ha aprendido. */
  veces: number;
  /** La última vez. */
  at: string;
}

export interface Diccionario {
  formato: typeof FORMATO_DICCIONARIO;
  version: number;
  entradas: EntradaDiccionario[];
}

export const diccionarioVacio = (): Diccionario => ({
  formato: FORMATO_DICCIONARIO,
  version: VERSION_DICCIONARIO,
  entradas: [],
});

/* ---- lo que es de la oficina ------------------------------------------------ */

const ordenados = (l: readonly string[]) =>
  [...new Set(l.map((x) => x.trim().toLowerCase()))].sort();

/**
 * La consulta de una fila, sin lo que es de aquel dibujo (hojas, zonas). `null`
 * si no nombra ni un bloque ni una capa: «todo lo de esta zona» no se repite en
 * otra obra.
 */
export function loDeLaOficina(c: Consulta): Consulta | null {
  if (!c.bloque?.length && !c.capa?.length) return null;
  const m: Consulta = { que: c.que };
  if (c.bloque?.length) m.bloque = [...c.bloque];
  if (c.texto?.length) m.texto = [...c.texto];
  if (c.capa?.length) m.capa = [...c.capa];
  if (c.contenedores === 'todos') m.contenedores = 'todos';
  else if (c.contenedores?.length) m.contenedores = [...c.contenedores];
  if (c.areaMin !== undefined) m.areaMin = c.areaMin;
  if (c.areaMax !== undefined) m.areaMax = c.areaMax;
  if (c.sombreados) m.sombreados = c.sombreados;
  if (c.patron?.length) m.patron = [...c.patron];
  // Cómo agrupa la oficina (dos bases juntas, una doble) también es suyo.
  if (c.grupo !== undefined && c.agrupar !== undefined) {
    m.agrupar = c.agrupar;
    m.grupo = c.grupo;
  }
  return m;
}

/** Lo que identifica a una entrada: lo que mide, sin mayúsculas ni orden. */
export function claveEntrada(m: Consulta): string {
  return JSON.stringify([
    m.que,
    ordenados(m.bloque ?? []),
    ordenados(m.capa ?? []),
    m.contenedores === 'todos' ? '*' : ordenados(m.contenedores ?? []),
    m.areaMin ?? null,
    m.areaMax ?? null,
    // Solo si agrupa: las claves de las entradas de antes no cambian.
    ...(m.grupo !== undefined ? [m.grupo, m.agrupar ?? null] : []),
    ...(m.sombreados ? [`sombreados:${m.sombreados}`] : []),
    ...(m.patron?.length ? [`patron:${ordenados(m.patron).join(',')}`] : []),
    ...(m.texto?.length ? [`texto:${ordenados(m.texto).join(',')}`] : []),
  ]);
}

/** Un id corto y estable a partir de la clave (FNV-1a de 32 bits, en base 36). */
export function idEntrada(m: Consulta): string {
  let h = 0x811c9dc5;
  for (const ch of claveEntrada(m)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `d${h.toString(36).padStart(7, '0')}`;
}

/* ---- leer uno escrito por otro ---------------------------------------------- */

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const corto = (x: unknown): x is string =>
  typeof x === 'string' && x.length <= TOPES_DICCIONARIO.texto;

function leerEntrada(x: unknown): EntradaDiccionario | null {
  if (!esObj(x) || !corto(x.que)) return null;
  const c = leerConsulta(x.mide);
  if (!c.ok) return null;
  const mide = loDeLaOficina(c.consulta);
  if (!mide) return null;
  const p = x.partida;
  if (!esObj(p) || !corto(p.codigo) || !corto(p.titulo) || !corto(p.ud)) return null;
  if (p.base !== undefined && !corto(p.base)) return null;
  if (x.desglose !== undefined && !(DESGLOSES_PLAN as readonly unknown[]).includes(x.desglose))
    return null;
  if (x.criterio !== undefined && !corto(x.criterio)) return null;
  const obras = Array.isArray(x.obras) ? x.obras.filter(corto) : [];
  return {
    id: idEntrada(mide),
    que: x.que,
    mide,
    ...(x.desglose !== undefined ? { desglose: x.desglose as DesglosePlan } : {}),
    ...(x.criterio ? { criterio: x.criterio } : {}),
    partida: {
      codigo: p.codigo,
      titulo: p.titulo,
      ud: p.ud,
      ...(p.base ? { base: p.base } : {}),
    },
    obras: obras.slice(-TOPES_DICCIONARIO.obras),
    veces: typeof x.veces === 'number' && x.veces >= 1 ? Math.floor(x.veces) : 1,
    at: corto(x.at) ? x.at : '',
  };
}

export type LecturaDiccionario =
  | { ok: true; diccionario: Diccionario; ilegibles: number }
  | { ok: false; mensaje: string };

/**
 * Lee un diccionario (el JSON ya parseado). Una entrada que no se entiende se
 * salta y se cuenta; dos que miden lo mismo, la última gana.
 */
export function leerDiccionario(raw: unknown): LecturaDiccionario {
  if (!esObj(raw) || raw.formato !== FORMATO_DICCIONARIO)
    return { ok: false, mensaje: 'no es un diccionario de Concreta Mediciones' };
  if (typeof raw.version !== 'number' || raw.version > VERSION_DICCIONARIO)
    return {
      ok: false,
      mensaje: 'es de una versión más nueva que esta herramienta: actualízala',
    };
  if (!Array.isArray(raw.entradas) || raw.entradas.length > TOPES_DICCIONARIO.entradas)
    return { ok: false, mensaje: 'sus entradas no se pueden leer' };
  const porId = new Map<string, EntradaDiccionario>();
  let ilegibles = 0;
  for (const x of raw.entradas as unknown[]) {
    const e = leerEntrada(x);
    if (e) porId.set(e.id, e);
    else ilegibles++;
  }
  return {
    ok: true,
    diccionario: { ...diccionarioVacio(), entradas: [...porId.values()] },
    ilegibles,
  };
}

/* ---- aprender de una obra ---------------------------------------------------- */

export interface Aprendida {
  entrada: string;
  que: string;
  mide: string;
  partida: string;
  /** Ya estaba y ahora va a otra partida (la de esta obra gana). */
  cambia?: string;
  nueva: boolean;
}

export interface Saltada {
  fila: string;
  que: string;
  motivo: string;
}

export interface Aprendizaje {
  diccionario: Diccionario;
  aprendidas: Aprendida[];
  saltadas: Saltada[];
}

/**
 * Lo que enseña el plan de una obra: una entrada por fila aprobada con partida.
 * No cambia `dic`: devuelve otro. La misma obra aprendida dos veces no cuenta
 * dos veces.
 */
export function aprenderDeObra(
  dic: Diccionario,
  a: {
    plan: PlanMedicion | undefined;
    partidas: PartidasMap;
    obra: string;
    at: string;
    /** De qué base sale el precio de una partida, por su id. */
    baseDe?: (partidaId: string) => string | undefined;
  },
): Aprendizaje {
  const porId = new Map(dic.entradas.map((e) => [e.id, e]));
  const aprendidas: Aprendida[] = [];
  const saltadas: Saltada[] = [];
  const obra = a.obra.trim().slice(0, TOPES_DICCIONARIO.texto) || '(sin nombre)';
  for (const f of a.plan?.filas ?? []) {
    const salta = (motivo: string) => saltadas.push({ fila: f.id, que: f.que, motivo });
    if (!f.aprobada) {
      salta('el técnico no la ha aprobado');
      continue;
    }
    const r = resumenFila(f, a.partidas);
    if (!r.partida) {
      salta('no tiene partida');
      continue;
    }
    const mide = loDeLaOficina(f.consulta);
    if (!mide) {
      salta('no nombra ni un bloque ni una capa: no se puede reconocer en otro plano');
      continue;
    }
    const id = idEntrada(mide);
    const antes = porId.get(id);
    const base = a.baseDe?.(r.partida.id);
    const partida: PartidaDiccionario = {
      codigo: r.partida.code,
      titulo: r.partida.title,
      ud: r.partida.ud,
      ...(base ? { base } : {}),
    };
    const yaVista = !!antes && antes.obras.includes(obra);
    const obras = [...(antes?.obras ?? []).filter((o) => o !== obra), obra].slice(
      -TOPES_DICCIONARIO.obras,
    );
    porId.set(id, {
      id,
      que: f.que || antes?.que || '',
      mide,
      ...((f.desglose ?? antes?.desglose) ? { desglose: f.desglose ?? antes!.desglose! } : {}),
      ...((f.criterio ?? antes?.criterio) ? { criterio: f.criterio ?? antes!.criterio! } : {}),
      partida,
      obras,
      veces: (antes?.veces ?? 0) + (yaVista ? 0 : 1),
      at: a.at,
    });
    const cambia = antes && antes.partida.codigo !== partida.codigo ? antes.partida : null;
    aprendidas.push({
      entrada: id,
      que: f.que,
      mide: describirConsulta(mide),
      partida: `${partida.codigo} ${partida.titulo}`.trim(),
      ...(cambia ? { cambia: `${cambia.codigo} ${cambia.titulo}`.trim() } : {}),
      nueva: !antes,
    });
  }
  return {
    diccionario: { ...diccionarioVacio(), entradas: [...porId.values()] },
    aprendidas,
    saltadas,
  };
}

/** Quita entradas por su id. Devuelve el diccionario nuevo y las que no estaban. */
export function olvidarEntradas(
  dic: Diccionario,
  ids: readonly string[],
): { diccionario: Diccionario; quitadas: EntradaDiccionario[]; noEstaban: string[] } {
  const quitar = new Set(ids);
  const quitadas = dic.entradas.filter((e) => quitar.has(e.id));
  const estaban = new Set(quitadas.map((e) => e.id));
  return {
    diccionario: { ...dic, entradas: dic.entradas.filter((e) => !quitar.has(e.id)) },
    quitadas,
    noEstaban: ids.filter((id) => !estaban.has(id)),
  };
}

/** La fila del plan que propone una entrada (sin plano ni partida: los pone quien llama). */
export function filaDeEntrada(
  e: EntradaDiccionario,
): Pick<FilaPlan, 'que' | 'consulta' | 'desglose' | 'criterio'> {
  return {
    que: e.que,
    consulta: e.mide,
    ...(e.desglose ? { desglose: e.desglose } : {}),
    ...(e.criterio ? { criterio: e.criterio } : {}),
  };
}
