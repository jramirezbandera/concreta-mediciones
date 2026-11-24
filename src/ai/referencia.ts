/* ===========================================================================
   ai/referencia — el asistente busca en las bases de precios y obras de
   referencia del usuario (op `buscar_referencia`) y copia lo encontrado al
   presupuesto (op `copiar_referencia`).
   ---------------------------------------------------------------------------
   Una base como el BCCA trae ~12.000 partidas y la de Extremadura ~55.000: no
   caben en el prompt. El asistente pide una BÚSQUEDA con palabras clave, la app
   la resuelve aquí en local (nada sale del navegador salvo los resultados) y se
   los devuelve en el turno siguiente con un id corto (R1, R2…) por resultado.
   Con ese id puede luego copiar la partida tal cual (descompuesto y precio de la
   base) igual que el panel Referencia.

   Las fuentes son las que ofrece el panel Referencia: las bases importadas y las
   demás obras guardadas (no la abierta, que ya va en los datos de la obra).

   Memoria: de cada fuente se guarda solo un ÍNDICE de texto (código, título,
   unidad, precio, ruta y un trozo de la descripción), no la fuente hidratada
   (~50 MB una base grande). Al buscar, las fuentes con aciertos se releen para
   sacar la partida entera de cada acierto; las dos últimas se quedan en caché.
   =========================================================================== */
import { fmtEur } from '../core/money';
import { REF_SOURCES, obraToRefSource, type RefPartida, type RefSource } from '../core/refdata';
import { esFuenteOficial } from '../core/basesOficiales';
import { getActiveObraId, loadObraData, useSessionStore } from '../persist';
import {
  MAX_CONSULTAS,
  buscarEnIndices,
  indexarFuente,
  normalizar,
  type Acierto,
  type EntradaRef,
  type FuenteRef,
  type IndiceRef,
} from './referenciaBusqueda';

// El índice y la búsqueda (puros) están en `referenciaBusqueda`, que comparte el
// agente de fuera; se re-exportan para quien los importaba de aquí.
export * from './referenciaBusqueda';

/* ---- fuentes ---------------------------------------------------------------- */

/** Fuentes que puede consultar el asistente: las del panel Referencia. */
export function fuentesDisponibles(): FuenteRef[] {
  const activa = getActiveObraId();
  const estaticas: FuenteRef[] = REF_SOURCES.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    version: 'fija',
  }));
  const obras: FuenteRef[] = useSessionStore
    .getState()
    .obras.filter((o) => o.id !== activa)
    .map((o) => ({
      id: `obra:${o.id}`,
      name: o.name,
      kind: o.kind === 'reference' || esFuenteOficial(o.fuente) ? 'base' : 'presupuesto',
      version: o.savedAt,
    }));
  // Las bases primero: es donde se busca de verdad; luego las obras propias.
  return [...estaticas, ...obras].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === 'base' ? -1 : 1,
  );
}

/** Línea para el contexto del asistente: qué fuentes hay para buscar. */
export function textoFuentesDisponibles(fuentes: FuenteRef[]): string {
  if (!fuentes.length)
    return 'REFERENCIA: no hay bases de precios ni otras obras guardadas donde buscar.';
  const bases = fuentes.filter((f) => f.kind === 'base').map((f) => f.name);
  const obras = fuentes.filter((f) => f.kind === 'presupuesto').map((f) => f.name);
  const partes: string[] = [];
  if (bases.length) partes.push(`bases de precios: ${bases.join('; ')}`);
  if (obras.length)
    partes.push(
      `otras obras: ${obras.slice(0, 12).join('; ')}${obras.length > 12 ? `; y ${obras.length - 12} más` : ''}`,
    );
  return `REFERENCIA (para buscar_referencia): ${partes.join(' · ')}`;
}

/* ---- resultados para el asistente -------------------------------------------- */

/** Un resultado con su id corto (R1, R2…) y la partida entera, lista para copiar. */
export interface ResultadoRef {
  id: string;
  fuente: FuenteRef;
  entrada: EntradaRef;
  partida: RefPartida;
}

/** Lo que ha dado una ronda de búsqueda. */
export interface Busqueda {
  consultas: { consulta: string; ids: string[]; parcial: boolean }[];
  resultados: ResultadoRef[];
  fuentes: { fuente: FuenteRef; partidas: number }[];
  /** Fuentes que no se pudieron leer (dañadas o de una versión más nueva). */
  fallidas: string[];
}

/** Texto de la búsqueda para el asistente (va en el siguiente turno). */
export function textoBusqueda(b: Busqueda): string {
  const lines: string[] = [];
  const consultadas = b.fuentes.map(
    (f) => `${f.fuente.name} (${f.partidas.toLocaleString('es-ES')} partidas)`,
  );
  lines.push(
    `BÚSQUEDA EN REFERENCIA · fuentes consultadas: ${consultadas.join('; ') || 'ninguna'}`,
  );
  if (b.fallidas.length) lines.push(`No se pudieron leer: ${b.fallidas.join('; ')}`);
  const porId = new Map(b.resultados.map((r) => [r.id, r]));
  for (const c of b.consultas) {
    if (!c.ids.length) {
      lines.push(`«${c.consulta}»: sin resultados`);
      continue;
    }
    lines.push(
      `«${c.consulta}»: ${c.ids.length} resultado(s)${c.parcial ? ' (ninguno casa con todas las palabras; estos fallan en una)' : ''}`,
    );
    for (const id of c.ids) {
      const r = porId.get(id);
      if (!r) continue;
      const e = r.entrada;
      lines.push(
        `${id} · ${r.fuente.name} · ${e.code} · ${e.title} · ${e.ud || 'sin ud'} · ${fmtEur(e.precio)} · en: ${e.ruta}`,
      );
      if (e.desc && normalizar(e.desc) !== normalizar(e.title)) lines.push(`   ${e.desc}`);
    }
  }
  lines.push(
    'Con estos ids (R1, R2…) puedes copiar una partida con copiar_referencia. No hay más resultados que estos.',
  );
  return lines.join('\n');
}

/* ---- carga de fuentes (IndexedDB) -------------------------------------------- */

const indices = new Map<string, IndiceRef>();
/** Fuentes hidratadas recientes (LRU de 2, como el panel). */
const hidratadas = new Map<string, { version: string; src: RefSource }>();
const HIDRATADAS_MAX = 2;

/** Vacía las cachés (tests, o al liberar memoria). */
export function olvidarFuentes(): void {
  indices.clear();
  hidratadas.clear();
}

async function hidratar(f: FuenteRef): Promise<RefSource | null> {
  const h = hidratadas.get(f.id);
  if (h && h.version === f.version) {
    hidratadas.delete(f.id);
    hidratadas.set(f.id, h); // recencia
    return h.src;
  }
  let src: RefSource | null;
  if (f.id.startsWith('obra:')) {
    const id = f.id.slice('obra:'.length);
    const r = await loadObraData(id);
    src =
      r.kind === 'ok'
        ? obraToRefSource(id, f.name, r.data.chapters, r.data.partidas, r.data.recursos)
        : null;
  } else {
    src = REF_SOURCES.find((s) => s.id === f.id) ?? null;
  }
  if (!src) return null;
  hidratadas.set(f.id, { version: f.version, src });
  for (const k of [...hidratadas.keys()].slice(0, Math.max(0, hidratadas.size - HIDRATADAS_MAX)))
    hidratadas.delete(k);
  return src;
}

async function indiceDe(f: FuenteRef): Promise<IndiceRef | null> {
  const ix = indices.get(f.id);
  if (ix && ix.fuente.version === f.version) return ix;
  const src = await hidratar(f);
  if (!src) return null;
  const nuevo = indexarFuente(f, src);
  indices.set(f.id, nuevo);
  return nuevo;
}

/** Tope de resultados en total por ronda. */
export const MAX_RESULTADOS = 20;

/**
 * Resuelve una ronda de consultas sobre todas las fuentes disponibles. `siguiente`
 * da el número del primer id (R<n>): los ids no se repiten en la conversación.
 */
export async function buscarReferencia(
  consultas: string[],
  siguiente: number,
  fuentes: FuenteRef[] = fuentesDisponibles(),
): Promise<Busqueda> {
  const out: Busqueda = { consultas: [], resultados: [], fuentes: [], fallidas: [] };
  const ixs: IndiceRef[] = [];
  for (const f of fuentes) {
    try {
      const ix = await indiceDe(f);
      if (ix) {
        ixs.push(ix);
        out.fuentes.push({ fuente: f, partidas: ix.entradas.length });
      } else out.fallidas.push(f.name);
    } catch {
      out.fallidas.push(f.name);
    }
  }

  // Aciertos por consulta, sin repetir la misma partida entre consultas.
  const vistos = new Map<string, string>(); // fuente::pid → id R
  const pendientes: { id: string; a: Acierto }[] = [];
  let n = siguiente;
  for (const consulta of consultas.slice(0, MAX_CONSULTAS)) {
    const aciertos = buscarEnIndices(ixs, consulta);
    const ids: string[] = [];
    for (const a of aciertos) {
      const k = `${a.fuente.id}::${a.entrada.pid}`;
      let id = vistos.get(k);
      if (!id) {
        if (pendientes.length >= MAX_RESULTADOS) break;
        id = `R${n++}`;
        vistos.set(k, id);
        pendientes.push({ id, a });
      }
      ids.push(id);
    }
    out.consultas.push({
      consulta,
      ids,
      parcial: aciertos.length > 0 && aciertos[0]!.casan < aciertos[0]!.de,
    });
  }

  // La partida entera de cada acierto (para copiarla): se relee su fuente.
  const porFuente = new Map<string, { id: string; a: Acierto }[]>();
  for (const p of pendientes) {
    const l = porFuente.get(p.a.fuente.id);
    if (l) l.push(p);
    else porFuente.set(p.a.fuente.id, [p]);
  }
  const resueltos = new Map<string, ResultadoRef>();
  for (const [, ps] of porFuente) {
    const src = await hidratar(ps[0]!.a.fuente).catch(() => null);
    if (!src) continue;
    const porPid = new Map<string, RefPartida>();
    for (const ch of src.chapters) for (const p of src.partidas[ch.id] ?? []) porPid.set(p.id, p);
    for (const { id, a } of ps) {
      const partida = porPid.get(a.entrada.pid);
      if (partida) resueltos.set(id, { id, fuente: a.fuente, entrada: a.entrada, partida });
    }
  }
  out.resultados = pendientes.map((p) => resueltos.get(p.id)).filter((r): r is ResultadoRef => !!r);
  const validos = new Set(out.resultados.map((r) => r.id));
  for (const c of out.consultas) c.ids = c.ids.filter((id) => validos.has(id));
  return out;
}
