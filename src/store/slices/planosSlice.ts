/* ===========================================================================
   store/slices/planosSlice — acciones de los planos PDF (medir sobre planos).
   Especificación · Etapa A, §4 (docs/plan-medir-planos-pdf.md).

   Todas son iguales por fuera:
   · UN `set` dentro de `structural()` (cortes de historial antes y después):
     UN paso de Deshacer, que se lleva también los planos (`planos` está en
     `DOMAIN_KEYS`);
   · reciben `expect` con lo que el usuario revisó y, si el estado vivo ya no
     cuadra, devuelven `reason: 'stale'` con qué cambió SIN tocar nada; las que
     no tocan líneas comprueban al menos el `docToken`;
   · devuelven `MedResult` (ids afectados o el motivo).

   Las líneas nuevas las prepara `core/planoMedida.prepararMedida` en el visor;
   aquí se comprueba contra el estado vivo con la MISMA regla de valores
   (`valoresDesdeOrigen`) antes de aplicarlas, todo o nada.
   =========================================================================== */
import { medFormaDe } from '../../core/medForma';
import { indiceInsercion, lineaParaDestino, lineasCertificadas } from '../../core/medPaste';
import {
  TOPES,
  escalaDe,
  escalaLegible,
  origenCadLegible,
  origenLegible,
  paginaValida,
  planoLegible,
} from '../../core/planoDatos';
import { lineaRetocada, lineasConEscala, valoresDesdeOrigen, type NewPlanoLine } from '../../core/planoMedida';
import { planRecalculo, recalcularLinea } from '../../core/planoRecalculo';
import { siguienteRevision } from '../../core/planoRevision';
import type { Escala, MedDim, MedForma, MedLine, Partida, PlanoMeta } from '../../core/types';
import { nextCalRev, nextMedLineId } from '../base';
import type { MedResult, ObraSlice, ObraState } from '../obraStore';
import { withoutHistory } from '../temporal';
import { structural } from './estructuraSlice';

/** Lo mínimo que comprueba una acción que no toca líneas: la misma obra. */
export interface ExpectDoc {
  docToken: string;
}

/** Lo que el usuario revisó al medir (§4.2). */
export interface ExpectMedida extends ExpectDoc {
  planoId: string;
  huella: string;
  pagina: number;
  /** `rev` de la escala de la página al preparar; `null` en Recuento. */
  calRev: string | null;
}

export interface DestinoPlano {
  chapterId: string;
  partidaId: string;
  lineas: NewPlanoLine[];
  /** La partida pasa a Superficie directa con esta medida (§3.2). */
  medForma?: 'area';
  /** Detrás de qué línea (el punto de inserción del visor); null = al final. */
  afterId?: string | null;
  /** Forma de medir y unidad de la partida al preparar. */
  expectForma: MedForma;
  expectUd: string;
}

export interface ExpectRemedir extends ExpectMedida {
  /** Forma y unidad de la partida de la línea al preparar. */
  expectForma: MedForma;
  expectUd: string;
  /** Casillas y comentario de la línea al preparar: si cambiaron, `stale`. */
  valores: Pick<MedLine, 'comment' | 'uds' | 'largo' | 'ancho' | 'alto'>;
  /** El usuario confirmó sustituir una línea certificada (guarda de certificadas). */
  certificadaOk?: boolean;
}

/** Una línea tal como el usuario la vio (sus casillas). */
export interface ExpectLinea extends ExpectDoc {
  valores: Pick<MedLine, 'uds' | 'largo' | 'ancho' | 'alto'>;
}

/** Lo que el usuario revisó en la pregunta de recalcular (§4.2, §4.4). */
export interface ExpectRecalculo extends ExpectDoc {
  huella: string;
  /** `rev` de la escala activa de la página al preguntar (null: sin calibrar). */
  calRev: string | null;
  /** Casillas de cada candidata al preguntar: si alguna cambió, `stale`. */
  valores: Record<string, Pick<MedLine, 'uds' | 'largo' | 'ancho' | 'alto'>>;
}

type PlanosSlice = Pick<
  ObraState,
  | 'attachPlano'
  | 'removePlano'
  | 'renamePlano'
  | 'setPlanoPageLabel'
  | 'setPlanoPageScale'
  | 'addPlanoLines'
  | 'remeasureLine'
  | 'rescalePlanoPage'
  | 'copyPlanoPageScale'
  | 'acceptLineValues'
  | 'unlinkLineOrigen'
  | 'acceptCadPropuestas'
  | 'attachPlanoRevision'
  | 'relinkPlano'
  | 'releerPlanoCad'
>;

/** Las líneas medidas a mano sobre las páginas de un plano (las del agente y las
 *  de «Iguales» van por consulta, sin página). */
export function lineasDePlano(
  partidas: Record<string, readonly Pick<Partida, 'med'>[]>,
  planoId: string,
): number {
  let n = 0;
  for (const ps of Object.values(partidas))
    for (const p of ps)
      for (const l of p.med) if (origenLegible(l.origen) && l.origen.planoId === planoId) n++;
  return n;
}

const stale = (cambio: NonNullable<MedResult['detalle']>['cambio'], extra: Partial<NonNullable<MedResult['detalle']>> = {}): MedResult => ({
  ids: [],
  reason: 'stale',
  detalle: { cambio, ...extra },
});

/** Plano legible por id (los opacos no se tocan). */
function planoDe(s: Pick<ObraState, 'planos'>, id: string): PlanoMeta | undefined {
  return s.planos.find((p) => planoLegible(p) && p.id === id);
}

function partidaDe(s: Pick<ObraState, 'partidas'>, chapterId: string, partidaId: string): Partida | undefined {
  const hit = s.partidas[chapterId]?.find((p) => p.id === partidaId);
  if (hit) return hit;
  for (const list of Object.values(s.partidas)) {
    const p = list.find((x) => x.id === partidaId);
    if (p) return p;
  }
  return undefined;
}

function lineaPorId(s: Pick<ObraState, 'partidas'>, lineId: string): { partida: Partida; index: number } | null {
  for (const list of Object.values(s.partidas))
    for (const partida of list) {
      const index = partida.med.findIndex((l) => l.id === lineId);
      if (index >= 0) return { partida, index };
    }
  return null;
}

const mismasCasillas = (l: MedLine, v: Pick<MedLine, 'uds' | 'largo' | 'ancho' | 'alto'>) =>
  l.uds === v.uds && l.largo === v.largo && l.ancho === v.ancho && l.alto === v.alto;

const iguales = (a: Partial<Record<MedDim, number>>, b: Partial<Record<MedDim, number>>) => {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k as MedDim] === b[k as MedDim]);
};

/** Comprueba una medida preparada contra el estado vivo: plano, huella, escala
 *  y valores (con la misma función pura que la preparó). */
function comprobarMedida(s: ObraState, expect: ExpectMedida, lineas: readonly NewPlanoLine[]): MedResult | null {
  if (expect.docToken !== s.docToken) return stale('obra');
  const plano = planoDe(s, expect.planoId);
  if (!plano) return { ids: [], reason: 'no-plano' };
  if (plano.huella !== expect.huella) return stale('plano');
  const escala = escalaDe(plano, expect.pagina);
  const conEscala = lineas.some((l) => l.origen.herramienta !== 'recuento');
  if (conEscala) {
    if (!escala) return { ids: [], reason: 'sin-calibrar' };
    if (escala.rev !== expect.calRev) return stale('escala');
  }
  for (const l of lineas) {
    if (!origenLegible(l.origen) || l.origen.planoId !== plano.id || l.origen.pagina !== expect.pagina)
      return stale('plano');
    if (l.origen.puntos.length > TOPES.puntosPorOrigen) return stale('plano');
    const signo = (typeof l.uds === 'number' && l.uds < 0 ? -1 : 1) as 1 | -1;
    const m = l.origen.herramienta === 'recuento' ? 1 : escala!.mPorUnidad;
    if (!iguales(valoresDesdeOrigen(l.origen, { mPorUnidad: m, signo }).valores, l.origen.valores))
      return stale('escala');
  }
  return null;
}

export const createPlanosSlice: ObraSlice<PlanosSlice> = (set, get) => ({
  attachPlano: ({ meta, expect, nuevo }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    if (!planoLegible(meta) || meta.paginas > TOPES.paginasPorPlano) return { ids: [], reason: 'noop' };
    // Volver a adjuntar el mismo PDF revive un plano quitado con sus escalas y líneas.
    const quitado = nuevo
      ? undefined
      : s0.planos.find((p): p is PlanoMeta => planoLegible(p) && !!p.quitado && p.huella === meta.huella);
    if (!quitado && s0.planos.filter((p) => planoLegible(p) && !p.quitado).length >= TOPES.planos)
      return { ids: [], reason: 'noop' };
    const id = quitado?.id ?? meta.id;
    structural(() =>
      set((s) => {
        if (quitado) {
          const p = s.planos.find((x) => planoLegible(x) && x.id === quitado.id);
          if (p) delete p.quitado;
        } else s.planos.push(JSON.parse(JSON.stringify(meta)) as PlanoMeta);
      }),
    );
    return { ids: [id] };
  },

  removePlano: ({ planoId, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    if (p0.quitado) return { ids: [], reason: 'noop' };
    const at = new Date().toISOString();
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (p) p.quitado = at; // el blob no se borra: Deshacer lo recupera entero
      }),
    );
    return { ids: [planoId] };
  },

  renamePlano: ({ planoId, nombre, revision, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    const n = nombre.trim();
    const r = revision === undefined ? (p0.revision ?? '') : revision.trim().slice(0, 24);
    if (!n || (n === p0.nombre && r === (p0.revision ?? ''))) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        p.nombre = n;
        if (r) p.revision = r;
        else delete p.revision;
      }),
    );
    return { ids: [planoId] };
  },

  attachPlanoRevision: ({ meta, sustituye, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const viejo = planoDe(s0, sustituye);
    if (!viejo || viejo.quitado) return { ids: [], reason: 'no-plano' };
    if (!planoLegible(meta) || meta.paginas > TOPES.paginasPorPlano) return { ids: [], reason: 'noop' };
    if (s0.planos.filter((p) => planoLegible(p) && !p.quitado).length >= TOPES.planos) return { ids: [], reason: 'noop' };
    const nuevo = JSON.parse(JSON.stringify(meta)) as PlanoMeta;
    nuevo.sustituye = sustituye;
    nuevo.revision = meta.revision?.trim() || siguienteRevision(viejo.revision);
    // Otro PDF: se calibra de nuevo. Un dibujo CAD trae su escala.
    if (nuevo.tipo !== 'cad') nuevo.escalas = {};
    // Las etiquetas de página («PB») pasan a las páginas que existen en la revisión.
    const etiquetas = Object.entries(viejo.etiquetas ?? {}).filter(([k]) => paginaValida(k, nuevo.paginas));
    if (!nuevo.etiquetas && etiquetas.length) nuevo.etiquetas = Object.fromEntries(etiquetas);
    structural(() =>
      set((s) => {
        s.planos.push(nuevo);
      }),
    );
    return { ids: [nuevo.id] };
  },

  relinkPlano: ({ planoId, huella, tamano, archivo, paginas, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0 || p0.quitado) return { ids: [], reason: 'no-plano' };
    if (p0.huella !== expect.huella) return stale('plano');
    if (!huella || huella === p0.huella || paginas !== p0.paginas || !(tamano > 0)) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        // Las líneas conservan su `origen.huella`: manda en «Ver en plano».
        p.huellasAnteriores = [...(p.huellasAnteriores ?? []).filter((h) => h !== huella && h !== p.huella), p.huella];
        p.huella = huella;
        p.tamano = tamano;
        p.archivo = archivo;
        // Misma escala y misma `rev` (las líneas siguen al día); la
        // comprobación era del PDF anterior.
        for (const k of Object.keys(p.escalas)) {
          const e = p.escalas[Number(k)];
          if (escalaLegible(e)) delete e.comprobacion;
        }
      }),
    );
    return { ids: [planoId] };
  },

  releerPlanoCad: ({ planoId, paginas, escalas, hojasDeZonas, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0 || p0.quitado || p0.tipo !== 'cad') return { ids: [], reason: 'no-plano' };
    if (p0.huella !== expect.huella) return stale('plano');
    if (!Number.isInteger(paginas) || paginas < 1 || paginas > TOPES.paginasPorPlano)
      return { ids: [], reason: 'noop' };
    if (paginas === p0.paginas) return { ids: [], reason: 'noop' };
    // Lo medido a mano sobre sus páginas se quedaría en otra hoja: no se toca.
    const n = lineasDePlano(s0.partidas, planoId);
    if (n > 0) return { ids: [], reason: 'has-lines', detalle: { n } };
    const nuevas: Record<number, Escala> = {};
    for (const [k, e] of Object.entries(escalas))
      if (paginaValida(k, paginas) && escalaLegible(e))
        nuevas[Number(k)] = JSON.parse(JSON.stringify(e)) as Escala;
    // No es un cambio del técnico (lo dice el dibujo): no es un paso de Deshacer.
    withoutHistory(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        p.paginas = paginas;
        p.escalas = nuevas;
        // Los rótulos eran de las páginas de antes, que ahora son otras.
        delete p.etiquetas;
        for (const z of s.zonas ?? []) {
          const h = hojasDeZonas[z.id];
          if (z.tipo === 'cad' && z.plano.huella === p.huella && Number.isInteger(h) && h! >= 0)
            z.hoja = h!;
        }
      }),
    );
    return { ids: [planoId] };
  },

  setPlanoPageLabel: ({ planoId, pagina, etiqueta, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    if (!paginaValida(pagina, p0.paginas)) return { ids: [], reason: 'noop' };
    const e = etiqueta.trim();
    const actual = (p0.etiquetas as Record<string, unknown> | undefined)?.[String(pagina)];
    if ((actual ?? '') === e) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        if (e) (p.etiquetas ??= {})[pagina] = e;
        else if (p.etiquetas) {
          delete p.etiquetas[pagina];
          if (Object.keys(p.etiquetas).length === 0) delete p.etiquetas;
        }
      }),
    );
    return { ids: [planoId] };
  },

  setPlanoPageScale: ({ planoId, pagina, escala, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    if (!paginaValida(pagina, p0.paginas) || !escalaLegible(escala)) return { ids: [], reason: 'noop' };
    // Una calibración activa por página: con líneas medidas (las de Recuento no
    // cuentan) recalcular llega en A1; aquí la escala no cambia.
    const n = lineasConEscala(s0.partidas, planoId, pagina);
    if (n > 0) return { ids: [], reason: 'has-lines', detalle: { n } };
    const copia = JSON.parse(JSON.stringify(escala)) as Escala;
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (p) p.escalas[pagina] = copia;
      }),
    );
    return { ids: [planoId] };
  },

  addPlanoLines: ({ destinos, expect }) => {
    const s0 = get();
    if (!destinos.length || destinos.some((d) => !d.lineas.length)) return { ids: [], reason: 'no-lines' };
    const fallo = comprobarMedida(s0, expect, destinos.flatMap((d) => d.lineas));
    if (fallo) return fallo;
    // Todo o nada: cada destino se valida antes de tocar nada.
    for (const d of destinos) {
      const p = partidaDe(s0, d.chapterId, d.partidaId);
      if (!p) return { ids: [], reason: 'no-partida', detalle: { partidaId: d.partidaId } };
      if (medFormaDe(p) !== d.expectForma || p.ud !== d.expectUd)
        return stale('forma', { partidaId: d.partidaId });
    }
    const altas = destinos.map((d) => {
      const forma = d.medForma ?? d.expectForma;
      return {
        d,
        nuevas: d.lineas.map((l) => ({ ...lineaParaDestino({ ...l, id: '' }, forma), id: nextMedLineId() })),
      };
    });
    structural(() =>
      set((s) => {
        for (const { d, nuevas } of altas) {
          const p = partidaDe(s, d.chapterId, d.partidaId);
          if (!p) continue;
          if (d.medForma) p.medForma = d.medForma; // mismo paso de Deshacer que la medida
          p.med.splice(indiceInsercion(p.med, d.afterId ?? null), 0, ...nuevas);
          p.fromBase = false;
        }
      }),
    );
    return { ids: altas.flatMap((a) => a.nuevas.map((l) => l.id)) };
  },

  remeasureLine: ({ lineId, preparada, expect }) => {
    const s0 = get();
    const hit = lineaPorId(s0, lineId);
    if (!hit) return { ids: [], reason: 'no-lines' };
    const fallo = comprobarMedida(s0, expect, [preparada]);
    if (fallo) return fallo;
    const { partida } = hit;
    if (medFormaDe(partida) !== expect.expectForma || partida.ud !== expect.expectUd)
      return stale('forma', { partidaId: partida.id });
    const l0 = partida.med[hit.index]!;
    const v = expect.valores;
    if (l0.comment !== v.comment || l0.uds !== v.uds || l0.largo !== v.largo || l0.ancho !== v.ancho || l0.alto !== v.alto)
      return stale('linea', { linea: hit.index + 1 });
    const cert = lineasCertificadas(s0.certs, partida.id, [lineId]);
    if (cert.lineIds.length && !expect.certificadaOk)
      return { ids: [], reason: 'certificada', detalle: { linea: hit.index + 1, certNums: cert.certNums } };
    const forma = medFormaDe(partida);
    const nueva = lineaParaDestino({ ...preparada, id: lineId }, forma);
    // Fuera de Recuento, `uds` no sale del plano: se conserva (un 2 tecleado, el signo).
    if (preparada.origen.herramienta !== 'recuento') nueva.uds = l0.uds;
    structural(() =>
      set((s) => {
        const h = lineaPorId(s, lineId);
        if (!h) return;
        h.partida.med[h.index] = nueva;
        h.partida.fromBase = false;
      }),
    );
    return { ids: [lineId] };
  },

  rescalePlanoPage: ({ planoId, pagina, escala, lineIds, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    if (p0.huella !== expect.huella) return stale('plano');
    if (!paginaValida(pagina, p0.paginas) || !escalaLegible(escala)) return { ids: [], reason: 'noop' };
    if ((escalaDe(p0, pagina)?.rev ?? null) !== expect.calRev) return stale('escala');
    // Se vuelve a planificar contra el estado vivo con la MISMA función: solo
    // se aplica si las candidatas y sus casillas son las que el usuario vio.
    const plan = planRecalculo(s0, planoId, pagina, escala);
    const ids = plan.candidatas.map((c) => c.lineId);
    if (ids.length !== lineIds.length || ids.some((id) => !lineIds.includes(id))) return stale('lineas');
    const nuevas = new Map<string, MedLine>();
    for (const c of plan.candidatas) {
      const h = lineaPorId(s0, c.lineId)!;
      const l = h.partida.med[h.index]!;
      const v = expect.valores[c.lineId];
      if (!v || v.uds !== l.uds || v.largo !== l.largo || v.ancho !== l.ancho || v.alto !== l.alto)
        return stale('linea', { linea: c.numero, partidaId: c.partidaId });
      nuevas.set(c.lineId, recalcularLinea(l, escala));
    }
    const copia = JSON.parse(JSON.stringify(escala)) as Escala;
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        p.escalas[pagina] = copia;
        for (const [id, l] of nuevas) {
          const h = lineaPorId(s, id);
          if (!h) continue;
          h.partida.med[h.index] = l;
          h.partida.fromBase = false;
        }
      }),
    );
    return { ids: [planoId, ...ids] };
  },

  acceptLineValues: ({ lineId, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const hit = lineaPorId(s0, lineId);
    if (!hit) return { ids: [], reason: 'no-lines' };
    const l0 = hit.partida.med[hit.index]!;
    if (!mismasCasillas(l0, expect.valores)) return stale('linea', { linea: hit.index + 1 });
    const o = l0.origen;
    if (!origenLegible(o) || o.aceptada || !lineaRetocada(l0)) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        const h = lineaPorId(s, lineId);
        const og = h?.partida.med[h.index]?.origen;
        if (og && origenLegible(og)) og.aceptada = true; // `valores` sigue siendo lo que dio la geometría
      }),
    );
    return { ids: [lineId] };
  },

  unlinkLineOrigen: ({ lineId, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const hit = lineaPorId(s0, lineId);
    if (!hit) return { ids: [], reason: 'no-lines' };
    const l0 = hit.partida.med[hit.index]!;
    if (!mismasCasillas(l0, expect.valores)) return stale('linea', { linea: hit.index + 1 });
    if (l0.origen === undefined) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        const h = lineaPorId(s, lineId);
        if (!h) return;
        delete h.partida.med[h.index]!.origen; // los números (y su `expr`) se quedan
        h.partida.fromBase = false;
      }),
    );
    return { ids: [lineId] };
  },

  acceptCadPropuestas: ({ lineIds, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const pendientes = lineIds.filter((id) => {
      const h = lineaPorId(s0, id);
      const o = h?.partida.med[h.index]?.origen;
      return origenCadLegible(o) && !!o.propuesta;
    });
    if (!pendientes.length) return { ids: [], reason: 'noop' };
    structural(() =>
      set((s) => {
        for (const id of pendientes) {
          const h = lineaPorId(s, id);
          const o = h?.partida.med[h.index]?.origen;
          if (origenCadLegible(o)) delete o.propuesta; // los números no cambian
        }
      }),
    );
    return { ids: pendientes };
  },

  copyPlanoPageScale: ({ planoId, desde, paginas, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return stale('obra');
    const p0 = planoDe(s0, planoId);
    if (!p0) return { ids: [], reason: 'no-plano' };
    const e = escalaDe(p0, desde);
    if (!e) return { ids: [], reason: 'sin-calibrar' };
    if (e.rev !== expect.calRev) return stale('escala');
    const destino = [...new Set(paginas)].filter((n) => n !== desde && paginaValida(n, p0.paginas));
    if (!destino.length) return { ids: [], reason: 'noop' };
    // Solo a páginas sin escala: una página calibrada entretanto no se pisa.
    if (destino.some((n) => escalaDe(p0, n))) return stale('escala');
    const at = new Date().toISOString();
    const copias = destino.map((n) => {
      const c = JSON.parse(JSON.stringify(e)) as Escala;
      c.rev = nextCalRev();
      c.at = at;
      // La cota y la comprobación son de la página de origen: la copia lleva la escala.
      delete c.ref;
      delete c.comprobacion;
      return [n, c] as const;
    });
    structural(() =>
      set((s) => {
        const p = planoDe(s, planoId);
        if (!p) return;
        for (const [n, c] of copias) p.escalas[n] = c;
      }),
    );
    return { ids: [planoId] };
  },
});
