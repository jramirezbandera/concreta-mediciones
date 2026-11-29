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
import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  A_METROS,
  RADIO_ROTULO,
  describirConsulta,
  leerConsulta,
  type Consulta,
  type UnidadDibujo,
} from '../core/cadConsulta';
import type { DibujoCad } from '../core/cadDibujo';
import {
  NOMBRE_SIN_ROTULO,
  partesDe,
  partesPorRotulo,
  type DesgloseZona,
  type MedidaCad,
} from '../core/cadLineas';
import {
  cajaOrdenada,
  esDelDibujo,
  partesPorZona,
  buscarZona,
  enHojas,
  problemaNombre,
  resolverZona,
  solapes,
  zonasDelDibujo,
  type Zona,
} from '../core/zonas';
import { copiarZonasAHoja } from '../core/zonasCopiar';
import { cifra } from '../core/planoGeom';
import { buscarTextos, medir } from '../core/cadMedir';
import type { FilaPlan, PlanoFila } from '../core/planMedicion';
import { rawUuid } from '../core/id';
import { lineParcial } from '../core/medicion';
import { TOPES_CAD, origenCadLegible } from '../core/planoDatos';
import { lineaRetocada } from '../core/planoMedida';
import { resolvePartidaRef } from '../core/tree';
import type { MedLine, OrigenCad, ParteCad, Partida } from '../core/types';
import type { ObraState } from '../store';
import type { ConComprobar, ResultadoComprobar } from './operaciones';
import { leerPlanoCad } from './planosCad';

export interface PeticionMedida {
  /** Ruta absoluta del .dwg o .dxf. */
  plano: string;
  consulta: Consulta;
  /** Cómo se reparte en líneas. Sin decirlo: por hoja si hay más de una, si no el total. */
  desglose?: DesgloseZona;
  /** Las zonas de la obra (las de este dibujo se buscan dentro): las que nombra
   *  la consulta (`zona`) y las del desglose por zona. */
  zonas?: readonly Zona[];
  /** Las unidades del dibujo, dichas por el técnico cuando el dibujo no las da seguras. */
  unidades?: UnidadDibujo;
}

/** `consulta` es la que se ha medido: con el rectángulo de su zona, si nombraba una. */
export type ResultadoMedida =
  | { ok: true; medida: MedidaCad; consulta: Consulta }
  | { ok: false; mensaje: string };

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

export { partesDe };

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
  const delDibujo = zonasDelDibujo(p.zonas, { nombre: basename(l.fichero), huella: l.huella });
  const rz = resolverZona(p.consulta, delDibujo);
  if (!rz.ok) return { ok: false, mensaje: rz.mensaje };
  const consulta = rz.consulta;
  const m = medir(dibujo, { ...consulta, max: TODOS });
  const desglose: DesgloseZona = p.desglose ?? (m.porHoja.length > 1 ? 'hoja' : 'total');
  const avisos = [...m.avisos];
  if (desglose === 'zona') {
    if (!delDibujo.length)
      return {
        ok: false,
        mensaje: `${basename(l.fichero)} no tiene zonas: márcalas antes con la operación zona, o desglosa por hoja`,
      };
    // Solo las de las hojas medidas, y cada aviso una vez (la misma pareja en varias hojas).
    const hojas = consulta.hoja ?? m.porHoja.map((h) => h.hoja);
    const dichos = new Set(
      solapes(enHojas(delDibujo, hojas)).map(
        ([a, b]) => `Las zonas «${a.nombre}» y «${b.nombre}» se pisan: lo que cae en las dos va a «${a.nombre}».`,
      ),
    );
    avisos.push(...dichos);
  }
  if (desglose === 'rotulo' && !consulta.rotulo?.length)
    return {
      ok: false,
      mensaje:
        'el desglose por rótulo necesita «rotulo» en la consulta: el texto que lleva cada elemento al lado («C?» para los circuitos)',
    };
  const partes =
    desglose === 'zona'
      ? partesPorZona(m, delDibujo)
      : desglose === 'rotulo'
        ? partesPorRotulo(m)
        : partesDe(m, desglose);
  if (desglose === 'rotulo' && partes.length > TOPES_CAD.lineasPorMedicion)
    return { ok: false, mensaje: `saldrían ${partes.length} líneas, una por rótulo: son demasiadas` };
  const sinRotulo =
    desglose === 'rotulo' ? partes.find((x) => x.parte.por === 'rotulo' && !x.parte.rotulo) : undefined;
  if (sinRotulo)
    avisos.push(
      `${sinRotulo.elementos} elementos no llevan ningún rótulo de esos a menos de ${String(RADIO_ROTULO).replace('.', ',')} m: van en «${NOMBRE_SIN_ROTULO}». Míralos.`,
    );
  if (desglose === 'zona' && partes.length > TOPES_CAD.lineasPorMedicion)
    return { ok: false, mensaje: `saldrían ${partes.length} líneas, una por zona: son demasiadas` };
  if (desglose === 'elemento' && m.elementos > TOPES_CAD.lineasPorMedicion)
    return {
      ok: false,
      mensaje: `son ${m.elementos} elementos y por elemento saldría una línea de cada uno (el tope es ${TOPES_CAD.lineasPorMedicion}): desglosa por hoja, da el total o acota la consulta`,
    };
  const ruta = rutaDesdeObra(ficheroObra, l.fichero);
  return {
    ok: true,
    consulta,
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
      partes,
      avisos,
    },
  };
}

/* ---- repetir las medidas guardadas ---------------------------------------- */

/**
 * El dibujo que la app guarda con la obra en carpeta (`planos/<huella>.dwg`): el
 * de una línea medida en el visor, que no lleva ruta. La huella viene de un
 * fichero de fuera: solo vale si es una huella.
 */
function planoEnCarpeta(ficheroObra: string, huella: string): string | null {
  if (!/^[0-9a-f]{64}$/.test(huella)) return null;
  for (const ext of ['dwg', 'dxf']) {
    const f = resolve(dirname(ficheroObra), 'planos', `${huella}.${ext}`);
    if (existsSync(f)) return f;
  }
  return null;
}

const claveParte = (p: ParteCad): string =>
  p.por === 'total'
    ? 'total'
    : p.por === 'hoja'
      ? `hoja:${p.hoja}`
      : p.por === 'zona'
        ? `zona:${p.zona}`
        : p.por === 'rotulo'
          ? `rotulo:${p.rotulo}`
          : `elemento:${p.id}`;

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
  st: Pick<ObraState, 'partidas' | 'zonas'>,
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
        o.plano ??
        (o0.plano.ruta
          ? resolve(dirname(ficheroObra), o0.plano.ruta)
          : planoEnCarpeta(ficheroObra, o0.plano.huella));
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
      // Por zona, con las zonas de la obra de ahora (las de su dibujo o de este).
      const ahora = { nombre: basename(fichero!), huella: leido.huella };
      const zonas = (st.zonas ?? []).filter((z) => esDelDibujo(z, o0.plano) || esDelDibujo(z, ahora));
      const partes = new Map(
        (o0.parte.por === 'zona'
          ? partesPorZona(m, zonas)
          : o0.parte.por === 'rotulo'
            ? partesPorRotulo(m)
            : partesDe(m, o0.parte.por)
        ).map(
          (x) => [claveParte(x.parte), x] as const,
        ),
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

/* ---- el plan de medición (B3) ---------------------------------------------- */

/** El dibujo de una fila nueva: su nombre, su ruta desde la obra y su huella. */
export function planoDeFila(
  ficheroObra: string,
  plano: string,
): { ok: true; plano: PlanoFila } | { ok: false; mensaje: string } {
  const l = leerPlanoCad(plano);
  if (!l.ok) return { ok: false, mensaje: l.mensaje };
  const ruta = rutaDesdeObra(ficheroObra, l.fichero);
  return {
    ok: true,
    plano: { nombre: basename(l.fichero), ...(ruta ? { ruta } : {}), huella: l.huella },
  };
}

/** Dónde está el dibujo de una fila: el que se dé, el de su ruta o el de la carpeta de la obra. */
export function ficheroDeFila(ficheroObra: string, f: FilaPlan, dado?: string): string | null {
  if (dado) return dado;
  if (f.plano.ruta) {
    const r = resolve(dirname(ficheroObra), f.plano.ruta);
    if (existsSync(r)) return r;
  }
  return f.plano.huella ? planoEnCarpeta(ficheroObra, f.plano.huella) : null;
}

const sinDibujo = (f: FilaPlan) =>
  `no sé dónde está ${f.plano.nombre}, el dibujo de la fila ${f.id}: da su ruta en «plano»`;

/** Mide una fila del plan con su consulta: lo que se pega a un `medir_fila`. */
export function medirFilaParaObra(
  ficheroObra: string,
  f: FilaPlan,
  o: { plano?: string; unidades?: UnidadDibujo; zonas?: readonly Zona[] },
): ResultadoMedida {
  const plano = ficheroDeFila(ficheroObra, f, o.plano);
  if (!plano) return { ok: false, mensaje: sinDibujo(f) };
  return medirParaObra(ficheroObra, {
    plano,
    consulta: f.consulta,
    ...(f.desglose ? { desglose: f.desglose } : {}),
    ...(o.unidades ? { unidades: o.unidades } : {}),
    ...(o.zonas ? { zonas: o.zonas } : {}),
  });
}

/**
 * Una zona nueva (o cambiada) de un dibujo: lee el dibujo para su nombre y su
 * huella, y, si no se da el rectángulo, toma el de la hoja. La hoja, si no se
 * dice, es la que contiene el centro del rectángulo. El nombre no puede
 * repetirse en la misma hoja del dibujo.
 */
export function prepararZona(
  ficheroObra: string,
  op: { zona?: string; nombre: string; plano: string; hoja?: number; caja?: [number, number, number, number] },
  zonas: readonly Zona[],
): { ok: true; zona: Zona } | { ok: false; mensaje: string } {
  const l = leerPlanoCad(op.plano);
  if (!l.ok) return { ok: false, mensaje: l.mensaje };
  const ref = { nombre: basename(l.fichero), huella: l.huella };
  const delDibujo = zonasDelDibujo(zonas, ref);
  let antes: Zona | undefined;
  if (op.zona) {
    antes = delDibujo.find((z) => z.id === op.zona);
    if (!antes) {
      const r = buscarZona(delDibujo, op.zona, op.hoja !== undefined ? [op.hoja] : undefined);
      if (!r.ok) return { ok: false, mensaje: `${r.mensaje} (en ${ref.nombre})` };
      antes = r.zona;
    }
  }
  const hojas = l.dibujo.hojas;
  if (op.hoja !== undefined && op.hoja > 0 && !hojas.some((h) => h.n === op.hoja))
    return { ok: false, mensaje: `${ref.nombre} no tiene hoja ${op.hoja} (tiene ${hojas.length}: míralas con plano_inventario)` };
  const caja = op.caja ? cajaOrdenada(op.caja) : (hojas.find((h) => h.n === op.hoja)?.caja ?? null);
  if (!caja)
    return { ok: false, mensaje: op.caja ? 'la «caja» no tiene área' : 'sin «caja», di una hoja que exista' };
  const cx = (caja[0] + caja[2]) / 2;
  const cy = (caja[1] + caja[3]) / 2;
  const hoja =
    op.hoja ?? hojas.find((h) => cx >= h.caja[0] && cx <= h.caja[2] && cy >= h.caja[1] && cy <= h.caja[3])?.n ?? 0;
  const problema = problemaNombre(op.nombre, delDibujo, antes?.id, hoja);
  if (problema) return { ok: false, mensaje: problema };
  const ruta = rutaDesdeObra(ficheroObra, l.fichero);
  return {
    ok: true,
    zona: {
      id: antes?.id ?? `z${rawUuid().replace(/-/g, '').slice(0, 8)}`,
      nombre: op.nombre.trim(),
      plano: { ...ref, ...(ruta ? { ruta } : {}) },
      tipo: 'cad',
      hoja,
      caja,
    },
  };
}

/**
 * Las zonas de una hoja, copiadas a otras (`zonas_copiar`): lee el dibujo, saca
 * de él lo que la planta se mueve de una hoja a otra (`core/zonasCopiar`) y
 * prepara las copias, con su id. La que ya tiene su nombre en la hoja de
 * destino no se copia otra vez. `detalle` cuenta, hoja a hoja, qué se copió,
 * con qué desplazamiento y si el dibujo lo confirma.
 */
export function prepararCopiaZonas(
  ficheroObra: string,
  op: {
    plano: string;
    de: number;
    a: readonly number[];
    zonas?: readonly string[];
    desplazamiento?: [number, number];
    sufijo?: string;
  },
  zonas: readonly Zona[],
): { ok: true; copias: Zona[]; detalle: string } | { ok: false; mensaje: string } {
  const l = leerPlanoCad(op.plano);
  if (!l.ok) return { ok: false, mensaje: l.mensaje };
  const ref = { nombre: basename(l.fichero), huella: l.huella };
  const hojas = l.dibujo.hojas;
  for (const h of [op.de, ...op.a])
    if (!hojas.some((x) => x.n === h))
      return { ok: false, mensaje: `${ref.nombre} no tiene hoja ${h} (tiene ${hojas.length}: míralas con plano_inventario)` };
  const delDibujo = zonasDelDibujo(zonas, ref);
  let origen = delDibujo.filter((z) => z.hoja === op.de);
  if (!origen.length)
    return { ok: false, mensaje: `la hoja ${op.de} de ${ref.nombre} no tiene zonas (míralas con zonas)` };
  if (op.zonas) {
    const elegidas: Zona[] = [];
    for (const n of op.zonas) {
      const z = origen.find((x) => x.id === n) ?? origen.find((x) => x.nombre.trim().toLowerCase() === n.toLowerCase());
      if (!z)
        return {
          ok: false,
          mensaje: `no hay zona «${n}» en la hoja ${op.de}: las suyas son ${origen.map((x) => `«${x.nombre}»`).join(', ')}`,
        };
      if (!elegidas.includes(z)) elegidas.push(z);
    }
    origen = elegidas;
  }
  const ruta = rutaDesdeObra(ficheroObra, l.fichero);
  const plano = { ...ref, ...(ruta ? { ruta } : {}) };
  const par = (d: readonly number[]) => `[${cifra(d[0]!)}; ${cifra(d[1]!)}]`;
  const todas = [...delDibujo];
  const copias: Zona[] = [];
  const partes: string[] = [];
  for (const a of op.a) {
    const r = copiarZonasAHoja(l.dibujo, origen, op.de, a, {
      id: () => `z${rawUuid().replace(/-/g, '').slice(0, 8)}`,
      plano,
      ...(op.desplazamiento ? { desplazamiento: op.desplazamiento } : {}),
      ...(op.sufijo ? { sufijo: op.sufijo } : {}),
    });
    if (!r.ok) return { ok: false, mensaje: r.mensaje };
    const nuevas: Zona[] = [];
    const yaEstaban: string[] = [];
    for (const z of r.copias) {
      if (problemaNombre(z.nombre, todas, undefined, z.hoja)) yaEstaban.push(z.nombre);
      else {
        nuevas.push(z);
        todas.push(z);
      }
    }
    copias.push(...nuevas);
    const como =
      r.como === 'dado'
        ? `desplazamiento ${par(r.d)}, el dado`
        : r.como === 'dibujo'
          ? `desplazamiento ${par(r.d)}, comprobado con el dibujo`
          : `desplazamiento ${par(r.d)}, el de los marcos, SIN COMPROBAR: lo que hay en las zonas no está en la hoja ${a}. Míralas con plano_vista`;
    const otras = r.otras.length
      ? ` · la planta está también a ${r.otras.map(par).join(' y ')} (la hoja la trae más de una vez): esas se marcan con otro zonas_copiar, con «desplazamiento» y «sufijo»`
      : '';
    partes.push(
      `hoja ${a}: ${nuevas.length ? nuevas.map((z) => `«${z.nombre}»`).join(', ') : 'ninguna'}` +
        (nuevas.length ? ` · ${como}${otras}` : '') +
        (yaEstaban.length ? ` · ya estaban: ${yaEstaban.map((n) => `«${n}»`).join(', ')}` : ''),
    );
  }
  if (!copias.length)
    return { ok: false, mensaje: `no hay nada que copiar: ${partes.join(' | ')}` };
  return { ok: true, copias, detalle: partes.join(' | ') };
}

const lista = (l: readonly string[] | undefined) =>
  JSON.stringify([...(l ?? [])].map((x) => x.toLowerCase()).sort());

/**
 * ¿Miden dos consultas lo mismo por el mismo camino? Un recuento, si cuenta los
 * mismos bloques; una medida, si mide las mismas capas (y las dos por el eje, o
 * ninguna). Acotarla más (otra
 * zona, una capa añadida a los mismos bloques) no la hace otro método: saldría
 * siempre lo mismo y no comprobaría nada.
 */
export function mismoMetodo(a: Consulta, b: Consulta): boolean {
  if (a.que !== b.que) return false;
  // Por el eje y por las dos caras son dos caminos: el eje es la mitad de la capa.
  if (!!a.eje !== !!b.eje) return false;
  return a.que === 'recuento' ? lista(a.bloque) === lista(b.bloque) : lista(a.capa) === lista(b.capa);
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Las dos medidas de un `comprobar`: la de la fila y la del otro método, sobre
 * el dibujo tal como está hoy. Solo mide: si cuadran lo decide el motor.
 */
export function comprobarParaObra(
  ficheroObra: string,
  f: FilaPlan,
  o: { con: ConComprobar; plano?: string; unidades?: UnidadDibujo },
): { ok: true; resultado: ResultadoComprobar } | { ok: false; mensaje: string } {
  const plano = ficheroDeFila(ficheroObra, f, o.plano);
  if (!plano) return { ok: false, mensaje: sinDibujo(f) };
  const l = leerPlanoCad(plano);
  if (!l.ok) return { ok: false, mensaje: l.mensaje };
  const que = f.consulta.que;
  if (que !== 'recuento' && !o.unidades && !l.dibujo.unidades.seguro)
    return {
      ok: false,
      mensaje: `las unidades de ${f.plano.nombre} no son seguras y la fila aún no está medida: mídela antes (medir_fila, con sus unidades)`,
    };
  const d = conUnidades(l.dibujo, o.unidades);
  const m = medir(d, { ...f.consulta, max: TODOS });
  let otro: number;
  let metodo: string;
  if ('consulta' in o.con) {
    if (mismoMetodo(o.con.consulta, f.consulta))
      return {
        ok: false,
        mensaje:
          'esa consulta mide lo mismo que la fila y por el mismo camino (los mismos bloques, o las mismas capas): comprobar es medir por OTRO método. Usa otros bloques u otras capas, otra magnitud, las etiquetas con «textos» o la superficie escrita con «escrito»',
      };
    otro = medir(d, { ...o.con.consulta, max: 0 }).cantidad;
    metodo = describirConsulta(o.con.consulta);
  } else if ('textos' in o.con) {
    if (que !== 'recuento')
      return { ok: false, mensaje: 'con «textos» se comprueba un recuento: la fila mide otra cosa' };
    const t = buscarTextos(d, {
      buscar: o.con.textos.buscar,
      ...(o.con.textos.capa ? { capa: o.con.textos.capa } : {}),
      ...(f.consulta.hoja ? { hoja: f.consulta.hoja } : {}),
      ...(f.consulta.dentro ? { dentro: f.consulta.dentro } : {}),
      max: TODOS,
    });
    otro = t.textos.length + t.sinListar;
    metodo = `los textos que contienen «${o.con.textos.buscar}»${
      o.con.textos.capa ? ` · capa ${o.con.textos.capa.join(', ')}` : ''
    }`;
  } else {
    if (que !== 'area')
      return {
        ok: false,
        mensaje: 'con «escrito» se comprueba una superficie: la fila mide otra cosa',
      };
    const sin = m.items.filter((i) => i.escrito === undefined).length;
    if (sin)
      return {
        ok: false,
        mensaje: `${sin} de los ${m.elementos} recintos no llevan su superficie escrita dentro (o llevan varias): no se puede comprobar así`,
      };
    otro = r2(m.items.reduce((s, i) => s + (i.escrito ?? 0), 0));
    metodo = 'la superficie escrita en cada recinto';
  }
  return {
    ok: true,
    resultado: { at: new Date().toISOString(), metodo, medido: m.cantidad, otro },
  };
}
