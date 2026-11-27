/* ===========================================================================
   agente/medirEnPlano — medir sobre un DWG para escribirlo en la obra (Node).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §5, B2)

   · `medirParaObra`: lee el dibujo, lanza la consulta y prepara la MEDIDA que
     `agente/editar` le pega a un `medir_en_plano`. El motor, que no toca el
     disco, la convierte en líneas (`core/cadLineas`), y el diario lleva lo que
     hace falta para repetirla en la app.
   · `remedirObra`: vuelve a lanzar las consultas guardadas en las líneas de la
     obra, sobre su dibujo o sobre otro (su revisión), y dice qué cambió. Solo
     lee: lo que haya que cambiar se cambia con `editar`.
   =========================================================================== */
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  A_METROS,
  describirConsulta,
  leerConsulta,
  type Consulta,
  type UnidadDibujo,
} from '../core/cadConsulta';
import type { DibujoCad } from '../core/cadDibujo';
import type { Desglose, MedidaCad, ParteMedida } from '../core/cadLineas';
import { medir, type Medida } from '../core/cadMedir';
import { rawUuid } from '../core/id';
import { lineParcial } from '../core/medicion';
import { TOPES_CAD, origenCadLegible } from '../core/planoDatos';
import { lineaRetocada } from '../core/planoMedida';
import { resolvePartidaRef } from '../core/tree';
import type { MedLine, OrigenCad, ParteCad, Partida } from '../core/types';
import type { ObraState } from '../store';
import { leerPlanoCad } from './planosCad';

export interface PeticionMedida {
  /** Ruta absoluta del .dwg o .dxf. */
  plano: string;
  consulta: Consulta;
  /** Cómo se reparte en líneas. Sin decirlo: por hoja si hay más de una, si no el total. */
  desglose?: Desglose;
  /** Las unidades del dibujo, dichas por el técnico cuando el dibujo no las da seguras. */
  unidades?: UnidadDibujo;
}

export type ResultadoMedida = { ok: true; medida: MedidaCad } | { ok: false; mensaje: string };

/** El dibujo, con las unidades que diga el técnico si las dio. */
function conUnidades(d: DibujoCad, u: UnidadDibujo | undefined): DibujoCad {
  if (!u) return d;
  return {
    ...d,
    unidades: { unidad: u, aMetros: A_METROS[u], motivo: 'dadas por el técnico', seguro: true },
  };
}

/** Todos los elementos: el tope de la lista es de la orden `medir`, no de aquí. */
const TODOS = Number.MAX_SAFE_INTEGER;

const ids = (l: string[]): { ids?: string[] } =>
  l.length <= TOPES_CAD.idsPorLinea ? { ids: l } : {};

/** Las partes de una medida, según el desglose. */
export function partesDe(m: Medida, desglose: Desglose): ParteMedida[] {
  if (desglose === 'total')
    return [
      {
        parte: { por: 'total' },
        nombre: '',
        cantidad: m.cantidad,
        elementos: m.elementos,
        ...ids(m.items.map((i) => i.id)),
      },
    ];
  if (desglose === 'hoja')
    return m.porHoja.map((h) => ({
      parte: { por: 'hoja', hoja: h.hoja },
      nombre: h.hoja === 0 ? 'Fuera de las hojas' : h.titulo || `Hoja ${h.hoja}`,
      cantidad: h.cantidad,
      elementos: h.elementos,
      ...ids(m.items.filter((i) => i.hoja === h.hoja).map((i) => i.id)),
    }));
  return m.items.map((i) => ({
    parte: { por: 'elemento', id: i.id },
    // Un recinto sin rótulo dentro: se dice, para que no pase por una estancia.
    nombre: i.nombre ?? i.bloque ?? `${i.capa} (sin nombre)`,
    cantidad: i.valor,
    elementos: 1,
    ids: [i.id],
  }));
}

/** La ruta del plano desde la carpeta de la obra, con «/». Sin ella si está en otro disco. */
function rutaDesdeObra(ficheroObra: string, plano: string): string | undefined {
  const r = relative(dirname(ficheroObra), plano);
  return !r || isAbsolute(r) ? undefined : r.replace(/\\/g, '/');
}

/** Lee el plano, mide y prepara lo que se pega a un `medir_en_plano`. */
export function medirParaObra(ficheroObra: string, p: PeticionMedida): ResultadoMedida {
  const l = leerPlanoCad(p.plano);
  if (!l.ok) return { ok: false, mensaje: l.mensaje };
  const u = l.dibujo.unidades;
  if (!p.unidades && p.consulta.que !== 'recuento' && !u.seguro)
    return {
      ok: false,
      mensaje: `las unidades de ${basename(p.plano)} no son seguras (${u.unidad}: ${u.motivo}). Una longitud o una superficie saldrían mal: pregúntale al técnico en qué unidades dibuja y repite con unidades: "m", "cm" o "mm"`,
    };
  const dibujo = conUnidades(l.dibujo, p.unidades);
  const m = medir(dibujo, { ...p.consulta, max: TODOS });
  const desglose: Desglose = p.desglose ?? (m.porHoja.length > 1 ? 'hoja' : 'total');
  if (desglose === 'elemento' && m.elementos > TOPES_CAD.lineasPorMedicion)
    return {
      ok: false,
      mensaje: `son ${m.elementos} elementos y por elemento saldría una línea de cada uno (el tope es ${TOPES_CAD.lineasPorMedicion}): desglosa por hoja, da el total o acota la consulta`,
    };
  const ruta = rutaDesdeObra(ficheroObra, l.fichero);
  return {
    ok: true,
    medida: {
      id: rawUuid().replace(/-/g, '').slice(0, 12),
      at: new Date().toISOString(),
      plano: {
        nombre: basename(l.fichero),
        ...(ruta ? { ruta } : {}),
        huella: l.huella,
        ...(l.huellaRefs ? { huellaRefs: l.huellaRefs } : {}),
      },
      unidades: dibujo.unidades.unidad,
      ...(p.unidades ? { unidadesDadas: true } : {}),
      que: m.que,
      cantidad: m.cantidad,
      elementos: m.elementos,
      partes: partesDe(m, desglose),
      avisos: m.avisos,
    },
  };
}

/* ---- repetir las medidas guardadas ---------------------------------------- */

const claveParte = (p: ParteCad): string =>
  p.por === 'total' ? 'total' : p.por === 'hoja' ? `hoja:${p.hoja}` : `elemento:${p.id}`;

const iguales = (a: number, b: number) => Math.abs(a - b) < 0.005;

export interface LineaRemedida {
  /** Su número en la partida, desde 1. */
  n: number;
  comentario: string;
  parte: ParteCad;
  /** Lo que dio el plano al medir y lo que da ahora. */
  antes: number;
  ahora: number;
  cambia: boolean;
  /** Alguna casilla ya no es la que escribió el plano. */
  retocada?: boolean;
  /** El técnico aún no la ha dado por buena. */
  propuesta?: boolean;
  parcial: number;
}

export interface MedicionRemedida {
  partida: string;
  titulo: string;
  medicion: string;
  plano: string;
  consulta: string;
  estado: 'igual' | 'cambia' | 'sin-plano' | 'ilegible';
  /** El dibujo ya no es el fichero con el que se midió. */
  planoCambiado?: boolean;
  mensaje?: string;
  lineas: LineaRemedida[];
  /** Partes que da ahora el plano y que no tienen línea (una hoja o un recinto nuevos). */
  nuevas?: { parte: ParteCad; nombre: string; cantidad: number }[];
}

export interface ResultadoRemedir {
  mediciones: MedicionRemedida[];
  cuantas: { mediciones: number; iguales: number; cambian: number; sinPlano: number };
}

/**
 * Repite las medidas de plano de la obra (de todas las partidas, o de `ref`).
 * Con `plano`, sobre ese dibujo en vez del suyo: es comparar con la revisión.
 */
export function remedirObra(
  ficheroObra: string,
  st: Pick<ObraState, 'partidas'>,
  o: { ref?: string; plano?: string } = {},
): ResultadoRemedir | { error: string } {
  let partidas: Partida[];
  if (o.ref) {
    const hit = resolvePartidaRef(st.partidas, o.ref);
    if (!hit) return { error: `no encuentro la partida ${o.ref}` };
    partidas = [hit.partida];
  } else partidas = Object.values(st.partidas).flatMap((ps) => ps ?? []);

  const mediciones: MedicionRemedida[] = [];
  for (const p of partidas) {
    const grupos = new Map<string, { l: MedLine; o: OrigenCad; n: number }[]>();
    p.med.forEach((l, i) => {
      if (!origenCadLegible(l.origen)) return;
      const g = grupos.get(l.origen.medicionId) ?? [];
      g.push({ l, o: l.origen, n: i + 1 });
      grupos.set(l.origen.medicionId, g);
    });
    for (const [medicion, lineas] of grupos) {
      const o0 = lineas[0]!.o;
      const base = {
        partida: p.pos,
        titulo: p.title,
        medicion,
        plano: o0.plano.ruta ?? o0.plano.nombre,
      };
      const fila = (ahora: (parte: ParteCad) => number | null): LineaRemedida[] =>
        lineas.map(({ l, o: og, n }) => {
          const a = ahora(og.parte);
          return {
            n,
            comentario: l.comment,
            parte: og.parte,
            antes: og.cantidad,
            ahora: a ?? og.cantidad,
            cambia: a !== null && !iguales(a, og.cantidad),
            ...(lineaRetocada(l) ? { retocada: true } : {}),
            ...(og.propuesta ? { propuesta: true } : {}),
            parcial: lineParcial(l),
          };
        });
      const c = leerConsulta(o0.consulta);
      if (!c.ok) {
        mediciones.push({
          ...base,
          consulta: '',
          estado: 'ilegible',
          mensaje: `la consulta guardada no se puede leer: ${c.mensaje}`,
          lineas: fila(() => null),
        });
        continue;
      }
      const consulta = describirConsulta(c.consulta);
      const fichero =
        o.plano ?? (o0.plano.ruta ? resolve(dirname(ficheroObra), o0.plano.ruta) : null);
      const leido = fichero ? leerPlanoCad(fichero) : null;
      if (!leido || !leido.ok) {
        mediciones.push({
          ...base,
          consulta,
          estado: 'sin-plano',
          mensaje: leido
            ? leido.mensaje
            : `no sé dónde está ${o0.plano.nombre}: da su ruta en «plano»`,
          lineas: fila(() => null),
        });
        continue;
      }
      const m = medir(conUnidades(leido.dibujo, o0.unidades), { ...c.consulta, max: TODOS });
      const partes = new Map(
        partesDe(m, o0.parte.por).map((x) => [claveParte(x.parte), x] as const),
      );
      const filas = fila((parte) => partes.get(claveParte(parte))?.cantidad ?? 0);
      const conLinea = new Set(lineas.map((x) => claveParte(x.o.parte)));
      const nuevas = [...partes.values()]
        .filter((x) => !conLinea.has(claveParte(x.parte)))
        .map((x) => ({ parte: x.parte, nombre: x.nombre, cantidad: x.cantidad }));
      const planoCambiado =
        leido.huella !== o0.plano.huella ||
        (leido.huellaRefs ?? '') !== (o0.plano.huellaRefs ?? '');
      mediciones.push({
        ...base,
        consulta,
        estado: filas.some((f) => f.cambia) || nuevas.length ? 'cambia' : 'igual',
        ...(planoCambiado ? { planoCambiado: true } : {}),
        lineas: filas,
        ...(nuevas.length ? { nuevas } : {}),
      });
    }
  }
  return {
    mediciones,
    cuantas: {
      mediciones: mediciones.length,
      iguales: mediciones.filter((m) => m.estado === 'igual').length,
      cambian: mediciones.filter((m) => m.estado === 'cambia').length,
      sinPlano: mediciones.filter((m) => m.estado === 'sin-plano').length,
    },
  };
}
