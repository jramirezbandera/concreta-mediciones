/* ===========================================================================
   features/planos/queMedir — las filas del panel «Qué medir» y la cola de la
   revisión (C2). Puro: de la obra, a lo que se enseña.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §3.4, puntos 1 y 5)

   · «Qué medir»: las partidas de la obra, en el orden del presupuesto, cada
     una con su estado: pendiente (sin cantidad), por revisar (tiene líneas
     que propuso el agente y nadie ha dado por buenas) o medida.
   · La revisión: las líneas propuestas, en ese mismo orden, para recorrerlas
     una a una en el plano.

   Las filas son las partidas porque el plan de medición guardado (etapa B3)
   aún no existe: cuando exista, cada fila dirá además qué del plano la mide.
   =========================================================================== */
import { lineParcial, partidaCantidad } from '../../core/medicion';
import { origenCadLegible, origenLegible } from '../../core/planoDatos';
import { flattenContainers, partidasByContainer } from '../../core/tree';
import type { Chapter, MedLine, OrigenCad, Partida, PartidasMap, PlanoMeta } from '../../core/types';
import { esDeEstePlano } from './cadMarcas';

export type EstadoFila = 'pendiente' | 'por-revisar' | 'medida';

export interface FilaQueMedir {
  chapterId: string;
  partida: Partida;
  estado: EstadoFila;
  cantidad: number;
  /** Líneas de medición. */
  lineas: number;
  /** De ellas, las que salen de un plano (un PDF o un dibujo). */
  dePlano: number;
  /** Las que propuso el agente y están sin revisar. */
  propuestas: number;
  /** Las medidas sobre el plano abierto. */
  enPlano: number;
}

export interface GrupoQueMedir {
  chapter: Pick<Chapter, 'id' | 'code' | 'title'>;
  filas: FilaQueMedir[];
}

const esPropuesta = (l: MedLine): l is MedLine & { origen: OrigenCad } =>
  origenCadLegible(l.origen) && !!l.origen.propuesta;

/** ¿Se midió esta línea sobre este plano? */
export function lineaDePlano(l: MedLine, plano: PlanoMeta): boolean {
  const o = l.origen;
  if (origenLegible(o)) return o.planoId === plano.id;
  return origenCadLegible(o) && esDeEstePlano(o, plano);
}

/** Las partidas de un capítulo en el orden del presupuesto: las suyas y las de sus subcapítulos. */
function enOrden(chapter: Chapter, partidas: Partida[]): Partida[] {
  const por = partidasByContainer(chapter, partidas);
  return [
    ...(por.get(null) ?? []),
    ...flattenContainers(chapter).flatMap((f) => por.get(f.sub.id) ?? []),
  ];
}

export function filaDe(chapterId: string, p: Partida, plano: PlanoMeta | null): FilaQueMedir {
  const propuestas = p.med.filter(esPropuesta).length;
  const cantidad = partidaCantidad(p);
  return {
    chapterId,
    partida: p,
    estado: propuestas ? 'por-revisar' : cantidad === 0 ? 'pendiente' : 'medida',
    cantidad,
    lineas: p.med.length,
    dePlano: p.med.filter((l) => origenLegible(l.origen) || origenCadLegible(l.origen)).length,
    propuestas,
    enPlano: plano ? p.med.filter((l) => lineaDePlano(l, plano)).length : 0,
  };
}

/** Las filas de «Qué medir», por capítulo. Los capítulos sin partidas no salen. */
export function filasQueMedir(
  chapters: readonly Chapter[],
  partidas: PartidasMap,
  plano: PlanoMeta | null,
): GrupoQueMedir[] {
  return chapters.flatMap((c) => {
    const filas = enOrden(c, partidas[c.id] ?? []).map((p) => filaDe(c.id, p, plano));
    return filas.length ? [{ chapter: { id: c.id, code: c.code, title: c.title }, filas }] : [];
  });
}

export interface CuentaQueMedir {
  total: number;
  pendientes: number;
  porRevisar: number;
  medidas: number;
  /** Líneas propuestas sin revisar, en toda la obra. */
  propuestas: number;
}

export function cuentaQueMedir(grupos: readonly GrupoQueMedir[]): CuentaQueMedir {
  const c: CuentaQueMedir = { total: 0, pendientes: 0, porRevisar: 0, medidas: 0, propuestas: 0 };
  for (const g of grupos)
    for (const f of g.filas) {
      c.total++;
      if (f.estado === 'pendiente') c.pendientes++;
      else if (f.estado === 'por-revisar') c.porRevisar++;
      else c.medidas++;
      c.propuestas += f.propuestas;
    }
  return c;
}

export type FiltroQueMedir = 'todas' | 'pendientes' | 'por-revisar';

const sinAcentos = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

/** Las filas que pasan el filtro y la búsqueda (por posición, código o título). */
export function filtrarQueMedir(
  grupos: readonly GrupoQueMedir[],
  filtro: FiltroQueMedir,
  busca: string,
): GrupoQueMedir[] {
  const t = sinAcentos(busca.trim());
  return grupos.flatMap((g) => {
    const filas = g.filas.filter(
      (f) =>
        (filtro === 'todas' ||
          (filtro === 'pendientes' ? f.estado === 'pendiente' : f.estado === 'por-revisar')) &&
        (!t || sinAcentos(`${f.partida.pos} ${f.partida.code} ${f.partida.title}`).includes(t)),
    );
    return filas.length ? [{ ...g, filas }] : [];
  });
}

/* ---- la revisión ----------------------------------------------------------- */

export interface Propuesta {
  lineId: string;
  chapterId: string;
  partida: Partida;
  linea: MedLine;
  origen: OrigenCad;
  /** Su número en la partida, desde 1. */
  n: number;
  parcial: number;
}

/** Las líneas propuestas y sin revisar, en el orden del presupuesto. */
export function propuestasPendientes(
  chapters: readonly Chapter[],
  partidas: PartidasMap,
): Propuesta[] {
  return chapters.flatMap((c) =>
    enOrden(c, partidas[c.id] ?? []).flatMap((p) =>
      p.med.flatMap((l, i) =>
        esPropuesta(l)
          ? [
              {
                lineId: l.id,
                chapterId: c.id,
                partida: p,
                linea: l,
                origen: l.origen,
                n: i + 1,
                parcial: lineParcial(l),
              },
            ]
          : [],
      ),
    ),
  );
}

/**
 * A cuál se pasa desde `actual`, hacia delante o hacia atrás, sin contar las de
 * `menos` (las que se van a decidir ahora). `null`: no queda ninguna por ahí.
 */
export function otraPropuesta(
  lista: readonly Propuesta[],
  actual: string | null,
  dir: 1 | -1,
  menos: ReadonlySet<string> = new Set(),
): string | null {
  const i = lista.findIndex((p) => p.lineId === actual);
  if (i < 0) return lista.find((p) => !menos.has(p.lineId))?.lineId ?? null;
  for (let k = i + dir; k >= 0 && k < lista.length; k += dir)
    if (!menos.has(lista[k]!.lineId)) return lista[k]!.lineId;
  return null;
}
