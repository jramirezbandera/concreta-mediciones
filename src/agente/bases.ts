/* ===========================================================================
   agente/bases — las bases de precios del agente, leídas del disco (Node).
   ---------------------------------------------------------------------------
   Las bases que el técnico ha importado en la app viven en el IndexedDB del
   navegador, que el agente no ve. El agente las lee de su fichero: el .bc3 (o
   el .zip oficial que lo trae, como el del BCCA) o el de otra obra
   (*.mediciones.json), con el mismo importador que la app (`bc3ToObra`).

   La búsqueda es la del asistente de la app (`ai/referenciaBusqueda`): el mismo
   índice de texto y el mismo orden de resultados.

   Leer una base grande lleva un segundo (Extremadura, 55.000 partidas): el MCP,
   que vive toda la sesión, guarda las últimas leídas y las vuelve a leer si el
   fichero cambia. La CLI, que es una llamada, la lee cada vez.
   =========================================================================== */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { bc3ToObra } from '../core/bc3import';
import {
  obraToRefSource,
  type RefCopyItem,
  type RefPartida,
  type RefSource,
} from '../core/refdata';
import { recursoUsage } from '../core/banco';
import type { Chapter, Banco, PartidasMap, Recurso, ResourceType } from '../core/types';
import {
  ACIERTOS_POR_CONSULTA,
  buscarEnIndices,
  indexarFuente,
  normalizar,
  type FuenteRef,
  type IndiceRef,
} from '../ai/referenciaBusqueda';
import { leerObra } from './fichero';
import { SUFIJO_OBRA } from './formato';

/** ¿Es un fichero del que se puede leer una base? */
export function esFicheroBase(f: string): boolean {
  const n = f.toLowerCase();
  return n.endsWith('.bc3') || n.endsWith('.zip') || n.endsWith(SUFIJO_OBRA);
}

/** Una base leída: su índice de texto y sus partidas, para copiarlas. */
interface BaseLeida {
  fichero: string;
  fuente: FuenteRef;
  src: RefSource;
  indice: IndiceRef;
  /** Partidas por id y por código (el código puede repetirse en una obra). */
  porId: Map<string, RefPartida>;
  porCodigo: Map<string, RefPartida[]>;
  /** Sus recursos (mano de obra, maquinaria y materiales), por código. */
  recursos: Banco;
  /** El índice de texto de los recursos y en cuántas partidas está cada uno:
   *  se montan la primera vez que se buscan recursos. */
  deRecursos?: { indice: IndiceRef; usos: Record<string, number> };
  partidas: PartidasMap;
}

export type LecturaBase = { ok: true; base: BaseLeida } | { ok: false; mensaje: string };

/** Bases leídas en este proceso, por fichero (las más recientes al final). */
const leidas = new Map<string, { firma: string; base: BaseLeida }>();
const LEIDAS_MAX = 3;

/** Vacía la caché (tests). */
export function olvidarBases(): void {
  leidas.clear();
}

/** El .bc3 de un .zip: tiene que traer uno, y solo uno. */
function bc3DeZip(bytes: Uint8Array, fichero: string): Uint8Array {
  let dentro: Record<string, Uint8Array>;
  try {
    dentro = unzipSync(bytes, { filter: (f) => /\.bc3$/i.test(f.name) });
  } catch {
    throw new Error(`${basename(fichero)} no es un .zip que se pueda abrir`);
  }
  const bc3s = Object.keys(dentro);
  if (bc3s.length !== 1)
    throw new Error(
      bc3s.length === 0
        ? `${basename(fichero)} no trae ningún .bc3`
        : `${basename(fichero)} trae ${bc3s.length} .bc3 (${bc3s.join(', ')}): descomprime el que sea y pasa su ruta`,
    );
  return dentro[bc3s[0]!]!;
}

function leerDeDisco(fichero: string, firma: string): BaseLeida {
  let nombre: string;
  let kind: FuenteRef['kind'];
  let datos: { chapters: Chapter[]; partidas: PartidasMap; recursos: Banco };
  if (fichero.toLowerCase().endsWith(SUFIJO_OBRA)) {
    const l = leerObra(fichero);
    if (!l.ok) throw new Error(l.mensaje);
    datos = l.data;
    nombre = l.data.obra.denominacion?.trim() || basename(fichero, SUFIJO_OBRA);
    kind = 'presupuesto';
  } else {
    let bytes: Uint8Array = readFileSync(fichero);
    if (extname(fichero).toLowerCase() === '.zip') bytes = bc3DeZip(bytes, fichero);
    try {
      const r = bc3ToObra(bytes);
      datos = r.data;
      nombre = r.data.obra.denominacion?.trim() || basename(fichero, extname(fichero));
    } catch (e) {
      throw new Error(
        `${basename(fichero)} no se puede leer como .bc3: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    kind = 'base';
  }
  const src = {
    ...obraToRefSource(fichero, nombre, datos.chapters, datos.partidas, datos.recursos),
    kind,
  };
  const fuente: FuenteRef = { id: fichero, name: nombre, kind, version: firma };
  const porId = new Map<string, RefPartida>();
  const porCodigo = new Map<string, RefPartida[]>();
  for (const ch of src.chapters)
    for (const p of src.partidas[ch.id] ?? []) {
      porId.set(p.id, p);
      const l = porCodigo.get(p.code);
      if (l) l.push(p);
      else porCodigo.set(p.code, [p]);
    }
  return {
    fichero,
    fuente,
    src,
    indice: indexarFuente(fuente, src),
    porId,
    porCodigo,
    recursos: datos.recursos,
    partidas: datos.partidas,
  };
}

const NOMBRE_TIPO: Record<ResourceType, string> = {
  MO: 'Mano de obra',
  MQ: 'Maquinaria',
  MAT: 'Materiales',
  '%CI': 'Porcentaje',
};

/** El índice de los recursos de una base: el mismo de las partidas, con el
 *  código y la descripción de cada recurso (así se buscan igual). */
function indiceDeRecursos(b: BaseLeida): NonNullable<BaseLeida['deRecursos']> {
  if (!b.deRecursos) {
    const entradas = Object.entries(b.recursos)
      .filter(([, r]) => r.type !== '%CI')
      .map(([code, r]) => ({
        pid: code,
        code,
        title: r.desc,
        ud: r.ud,
        precio: r.precio,
        ruta: NOMBRE_TIPO[r.type] ?? r.type,
        desc: '',
        t: normalizar(`${code} ${r.desc}`),
        d: '',
      }));
    b.deRecursos = { indice: { fuente: b.fuente, entradas }, usos: recursoUsage(b.partidas) };
  }
  return b.deRecursos;
}

/** Lee una base del disco (o de la caché, si el fichero no ha cambiado). */
export function leerBase(ruta: string): LecturaBase {
  const fichero = resolve(ruta);
  if (!existsSync(fichero)) return { ok: false, mensaje: `no existe ${fichero}` };
  const st = statSync(fichero);
  if (!st.isFile() || !esFicheroBase(fichero))
    return {
      ok: false,
      mensaje: `${basename(fichero)} no es una base: tiene que ser un .bc3, un .zip con un .bc3 o una obra (*${SUFIJO_OBRA})`,
    };
  const firma = `${st.mtimeMs}:${st.size}`;
  const c = leidas.get(fichero);
  if (c && c.firma === firma) {
    leidas.delete(fichero);
    leidas.set(fichero, c); // recencia
    return { ok: true, base: c.base };
  }
  let base: BaseLeida;
  try {
    base = leerDeDisco(fichero, firma);
  } catch (e) {
    return { ok: false, mensaje: e instanceof Error ? e.message : String(e) };
  }
  leidas.set(fichero, { firma, base });
  for (const k of [...leidas.keys()].slice(0, Math.max(0, leidas.size - LEIDAS_MAX)))
    leidas.delete(k);
  return { ok: true, base };
}

/** Los ficheros de base de unas rutas: cada una, un fichero o una carpeta (sin bajar). */
export function ficherosDeBases(rutas: readonly string[]): {
  ficheros: string[];
  fallidas: { base: string; mensaje: string }[];
} {
  const ficheros: string[] = [];
  const fallidas: { base: string; mensaje: string }[] = [];
  for (const r0 of rutas) {
    const r = resolve(r0);
    if (!existsSync(r)) {
      fallidas.push({ base: r, mensaje: `no existe ${r}` });
      continue;
    }
    if (statSync(r).isDirectory()) {
      const dentro = readdirSync(r)
        .filter(esFicheroBase)
        .sort((a, b) => a.localeCompare(b, 'es'))
        .map((n) => join(r, n))
        .filter((f) => statSync(f).isFile());
      if (!dentro.length)
        fallidas.push({
          base: r,
          mensaje: `la carpeta ${r} no tiene ninguna base (.bc3, .zip ni *${SUFIJO_OBRA})`,
        });
      for (const f of dentro) if (!ficheros.includes(f)) ficheros.push(f);
    } else if (!ficheros.includes(r)) ficheros.push(r);
  }
  return { ficheros, fallidas };
}

/** Un resultado de `buscar_base`, listo para `copiar_de_base` (base + partida). */
export interface ResultadoBase {
  base: string;
  fuente: string;
  codigo: string;
  /** Solo si el código se repite en la base con partidas distintas: cópiala por su id. */
  id?: string;
  titulo: string;
  ud: string;
  precio: number;
  ruta: string;
  descripcion?: string;
}

export interface BusquedaBases {
  fuentes: { base: string; nombre: string; partidas: number }[];
  fallidas: { base: string; mensaje: string }[];
  consultas: { consulta: string; parcial: boolean; resultados: ResultadoBase[] }[];
}

/** Partidas «iguales» aunque estén en dos capítulos de la base (mismo contenido). */
function mismas(ps: readonly RefPartida[]): boolean {
  const huella = (p: RefPartida) =>
    JSON.stringify({ ...p, id: undefined, sub: undefined, pos: undefined });
  const h = huella(ps[0]!);
  return ps.every((p) => huella(p) === h);
}

/** Busca cada consulta en todas las bases (como el asistente: `buscarEnIndices`). */
export function buscarEnBases(
  rutas: readonly string[],
  consultas: readonly string[],
  tope = ACIERTOS_POR_CONSULTA,
): BusquedaBases {
  const { ficheros, fallidas } = ficherosDeBases(rutas);
  const out: BusquedaBases = { fuentes: [], fallidas, consultas: [] };
  const bases: BaseLeida[] = [];
  for (const f of ficheros) {
    const l = leerBase(f);
    if (!l.ok) {
      out.fallidas.push({ base: f, mensaje: l.mensaje });
      continue;
    }
    bases.push(l.base);
    out.fuentes.push({
      base: f,
      nombre: l.base.fuente.name,
      partidas: l.base.indice.entradas.length,
    });
  }
  const porFuente = new Map(bases.map((b) => [b.fuente.id, b]));
  for (const consulta of consultas) {
    const aciertos = buscarEnIndices(
      bases.map((b) => b.indice),
      consulta,
      tope,
    );
    out.consultas.push({
      consulta,
      parcial: aciertos.length > 0 && aciertos[0]!.casan < aciertos[0]!.de,
      resultados: aciertos.map((a) => {
        const b = porFuente.get(a.fuente.id)!;
        const e = a.entrada;
        const homonimas = b.porCodigo.get(e.code) ?? [];
        return {
          base: b.fichero,
          fuente: b.fuente.name,
          codigo: e.code,
          ...(homonimas.length > 1 && !mismas(homonimas) ? { id: e.pid } : {}),
          titulo: e.title,
          ud: e.ud,
          precio: e.precio,
          ruta: e.ruta,
          ...(e.desc && normalizar(e.desc) !== normalizar(e.title) ? { descripcion: e.desc } : {}),
        };
      }),
    });
  }
  return out;
}

/** Un recurso de `buscar_base`, listo para `descompuesto_agregar` (base + recurso). */
export interface RecursoEncontrado {
  base: string;
  fuente: string;
  codigo: string;
  tipo: ResourceType;
  descripcion: string;
  ud: string;
  precio: number;
  /** En cuántas partidas de la base está. */
  partidas: number;
}

export interface BusquedaRecursos {
  fuentes: { base: string; nombre: string; recursos: number }[];
  fallidas: { base: string; mensaje: string }[];
  consultas: { consulta: string; parcial: boolean; resultados: RecursoEncontrado[] }[];
}

/** Los tipos de recurso que se buscan. */
export const TIPOS_RECURSO = ['MO', 'MQ', 'MAT'] as const;
export type TipoRecurso = (typeof TIPOS_RECURSO)[number];

/** Busca recursos sueltos (un oficial, una placa de yeso) en las bases. */
export function buscarRecursosEnBases(
  rutas: readonly string[],
  consultas: readonly string[],
  opciones: { tipo?: TipoRecurso; tope?: number } = {},
): BusquedaRecursos {
  const { ficheros, fallidas } = ficherosDeBases(rutas);
  const out: BusquedaRecursos = { fuentes: [], fallidas, consultas: [] };
  const bases: BaseLeida[] = [];
  for (const f of ficheros) {
    const l = leerBase(f);
    if (!l.ok) {
      out.fallidas.push({ base: f, mensaje: l.mensaje });
      continue;
    }
    bases.push(l.base);
    out.fuentes.push({
      base: f,
      nombre: l.base.fuente.name,
      recursos: indiceDeRecursos(l.base).indice.entradas.length,
    });
  }
  const porFuente = new Map(bases.map((b) => [b.fuente.id, b]));
  const indices = bases.map((b) => {
    const ix = indiceDeRecursos(b).indice;
    return opciones.tipo
      ? { ...ix, entradas: ix.entradas.filter((e) => b.recursos[e.code]?.type === opciones.tipo) }
      : ix;
  });
  for (const consulta of consultas) {
    const aciertos = buscarEnIndices(indices, consulta, opciones.tope ?? ACIERTOS_POR_CONSULTA);
    out.consultas.push({
      consulta,
      parcial: aciertos.length > 0 && aciertos[0]!.casan < aciertos[0]!.de,
      resultados: aciertos.map((a) => {
        const b = porFuente.get(a.fuente.id)!;
        const r = b.recursos[a.entrada.code]!;
        return {
          base: b.fichero,
          fuente: b.fuente.name,
          codigo: a.entrada.code,
          tipo: r.type,
          descripcion: r.desc,
          ud: r.ud,
          precio: r.precio,
          partidas: indiceDeRecursos(b).usos[a.entrada.code] ?? 0,
        };
      }),
    });
  }
  return out;
}

/** Un recurso leído de una base, para meterlo en un descompuesto. */
export interface RecursoLeido {
  codigo: string;
  recurso: Recurso;
  /** El nombre de la base. */
  fuente: string;
}

export type RecursoDeBase = { ok: true; leido: RecursoLeido } | { ok: false; mensaje: string };

/** El recurso `codigo` de una base. */
export function recursoDeBase(ruta: string, codigo: string): RecursoDeBase {
  const l = leerBase(ruta);
  if (!l.ok) return l;
  const b = l.base;
  const c = codigo.trim();
  const code =
    b.recursos[c] !== undefined
      ? c
      : Object.keys(b.recursos).find((k) => k.toLowerCase() === c.toLowerCase());
  const r = code === undefined ? undefined : b.recursos[code];
  if (!r || r.type === '%CI')
    return {
      ok: false,
      mensaje: `no hay ningún recurso «${c}» en ${b.fuente.name} (${basename(b.fichero)}): búscalo con buscar_base y que: "recursos"`,
    };
  return {
    ok: true,
    leido: {
      codigo: code!,
      recurso: { type: r.type, desc: r.desc, ud: r.ud, precio: r.precio },
      fuente: b.fuente.name,
    },
  };
}

export type PartidaDeBase = { ok: true; copia: RefCopyItem } | { ok: false; mensaje: string };

/** La partida `ref` (su código o, si se repite, su id) de una base, para copiarla. */
export function partidaDeBase(ruta: string, ref: string): PartidaDeBase {
  const l = leerBase(ruta);
  if (!l.ok) return l;
  const b = l.base;
  const r = ref.trim();
  let p = b.porId.get(r);
  if (!p) {
    const ps =
      b.porCodigo.get(r) ??
      [...b.porCodigo.entries()].find(([c]) => c.toLowerCase() === r.toLowerCase())?.[1];
    if (!ps?.length)
      return {
        ok: false,
        mensaje: `no hay ninguna partida «${r}» en ${b.fuente.name} (${basename(b.fichero)}): búscala con buscar_base`,
      };
    if (ps.length > 1 && !mismas(ps))
      return {
        ok: false,
        mensaje: `en ${b.fuente.name} hay ${ps.length} partidas distintas con el código «${r}»: di cuál por su id (${ps.map((x) => x.id).join(', ')})`,
      };
    p = ps[0]!;
  }
  return { ok: true, copia: { sourceName: b.fuente.name, partida: structuredClone(p) } };
}
