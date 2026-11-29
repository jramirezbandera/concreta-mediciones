/* ===========================================================================
   core/planMedicion — el plan de medición de una obra (v14, etapa B3).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §6)

   Antes de medir se decide QUÉ se mide: una lista de filas, cada una con lo
   del plano que la mide (un dibujo y una consulta), la partida a la que va y
   lo que se espera encontrar. La propone el agente con el inventario, el
   técnico la corrige y la aprueba en la app, y luego se mide fila a fila.

   Tres reglas, que son las que hacen que el plan sirva:

     · Una fila la APRUEBA el técnico. El agente no puede: sin aprobar, no
       se mide con ella.
     · Las líneas medidas con una fila llevan su id (`OrigenCad.fila`): el
       estado de la fila sale de la obra, no se escribe a mano.
     · «Comprobada» la pone el motor, cuando una segunda medida por OTRO
       método cuadra con la primera. Si no cuadra, queda «no cuadra» con las
       dos cifras. Así el agente no puede darse por bueno a sí mismo.

   Puro y sin el lector de DWG: corre en la app y en el agente.
   =========================================================================== */
import { describirConsulta, leerConsulta, type Consulta, type QueMedir } from './cadConsulta';
import type { Ilegible, MedLine, OrigenCad, Partida, PartidasMap } from './types';

export const DESGLOSES_PLAN = ['total', 'hoja', 'elemento', 'zona', 'rotulo'] as const;
export type DesglosePlan = (typeof DESGLOSES_PLAN)[number];

/** El dibujo de una fila: su nombre y cómo encontrarlo. */
export interface PlanoFila {
  nombre: string;
  /** Desde la carpeta de la obra, con «/». Falta si está en otro disco. */
  ruta?: string;
  /** La huella con la que se propuso la fila. */
  huella?: string;
}

/** La segunda medida de una fila, por otro método. La escribe el motor. */
export interface ComprobacionFila {
  at: string;
  /** Con qué se comprobó, para leer: «textos «E16*» · hoja 12». */
  metodo: string;
  /** Lo que da la consulta de la fila. */
  medido: number;
  /** Lo que da el otro método. */
  otro: number;
  /** Cuánto pueden diferir, en fracción (0,02 = 2 %). */
  tolerancia: number;
  cuadra: boolean;
}

export interface FilaPlan {
  id: string;
  /** Qué es, dicho para el técnico: «Bases de enchufe». */
  que: string;
  plano: PlanoFila;
  consulta: Consulta;
  /** En cuántas líneas sale. Sin decirlo: por hoja si hay varias, si no el total. */
  desglose?: DesglosePlan;
  /** La partida a la que va, por su id. Sin ella, la fila está por asignar. */
  partidaId?: string;
  /** Lo que se espera encontrar, por el inventario. No es una medición. */
  aprox?: number;
  /** Cómo se mide: «se descuentan los huecos de más de 1 m²». */
  criterio?: string;
  /** La aprobó el técnico. */
  aprobada?: true;
  comprobacion?: ComprobacionFila;
}

export interface PlanMedicion {
  filas: FilaPlan[];
}

/** Topes de un plan escrito por otro. */
export const TOPES_PLAN = { filas: 500, texto: 300 } as const;

/** Cuánto pueden diferir dos medidas de lo mismo: nada si se cuenta; un 2 % si se mide. */
export const toleranciaDe = (que: QueMedir): number => (que === 'recuento' ? 0 : 0.02);

/** ¿Cuadran dos medidas, dentro de la tolerancia (y del céntimo de redondeo)? */
export function cuadran(a: number, b: number, tolerancia: number): boolean {
  return Math.abs(a - b) <= tolerancia * Math.max(Math.abs(a), Math.abs(b)) + 0.005;
}

export const UNIDAD_QUE: Record<QueMedir, string> = {
  recuento: 'ud',
  longitud: 'm',
  perimetro: 'm',
  area: 'm²',
};

/* ---- leer un plan escrito por otro ----------------------------------------- */

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const corto = (x: unknown): x is string => typeof x === 'string' && x.length <= TOPES_PLAN.texto;
const finito = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function leerComprobacion(x: unknown): ComprobacionFila | null {
  if (!esObj(x) || !corto(x.at) || !corto(x.metodo)) return null;
  if (!finito(x.medido) || !finito(x.otro) || !finito(x.tolerancia)) return null;
  if (typeof x.cuadra !== 'boolean') return null;
  return {
    at: x.at,
    metodo: x.metodo,
    medido: x.medido,
    otro: x.otro,
    tolerancia: x.tolerancia,
    cuadra: x.cuadra,
  };
}

/** Lee una fila con validación estricta y la copia campo a campo. `null` si no vale. */
export function leerFila(x: unknown): FilaPlan | null {
  if (!esObj(x) || !corto(x.id) || !x.id || !corto(x.que)) return null;
  const p = x.plano;
  if (!esObj(p) || !corto(p.nombre) || !p.nombre) return null;
  if (p.ruta !== undefined && !corto(p.ruta)) return null;
  if (p.huella !== undefined && !corto(p.huella)) return null;
  const c = leerConsulta(x.consulta);
  if (!c.ok) return null;
  if (x.desglose !== undefined && !(DESGLOSES_PLAN as readonly unknown[]).includes(x.desglose))
    return null;
  if (x.partidaId !== undefined && (!corto(x.partidaId) || !x.partidaId)) return null;
  if (x.aprox !== undefined && (!finito(x.aprox) || x.aprox < 0)) return null;
  if (x.criterio !== undefined && !corto(x.criterio)) return null;
  if (x.aprobada !== undefined && x.aprobada !== true) return null;
  let comprobacion: ComprobacionFila | undefined;
  if (x.comprobacion !== undefined) {
    const leida = leerComprobacion(x.comprobacion);
    if (!leida) return null;
    comprobacion = leida;
  }
  return {
    id: x.id,
    que: x.que,
    plano: {
      nombre: p.nombre,
      ...(p.ruta !== undefined ? { ruta: p.ruta } : {}),
      ...(p.huella !== undefined ? { huella: p.huella } : {}),
    },
    consulta: c.consulta,
    ...(x.desglose !== undefined ? { desglose: x.desglose as DesglosePlan } : {}),
    ...(x.partidaId !== undefined ? { partidaId: x.partidaId } : {}),
    ...(x.aprox !== undefined ? { aprox: x.aprox } : {}),
    ...(x.criterio !== undefined ? { criterio: x.criterio } : {}),
    ...(x.aprobada ? { aprobada: true as const } : {}),
    ...(comprobacion ? { comprobacion } : {}),
  };
}

/**
 * Como en los anejos y las ofertas: un plan mal formado no manda la obra a
 * recuperación. Lo que no se entiende se aparta a `_ilegible` con su valor
 * crudo y la obra se abre sin ello.
 */
export function apartarPlanIlegible<T extends { planMedicion?: unknown; _ilegible?: Ilegible[] }>(
  d: T,
): T {
  const plan = d.planMedicion;
  if (plan === undefined) return d;
  if (!esObj(plan) || !Array.isArray(plan.filas) || plan.filas.length > TOPES_PLAN.filas) {
    console.warn('Concreta: el plan de medición no se puede leer; se aparta.', plan);
    return {
      ...d,
      planMedicion: undefined,
      _ilegible: [...(d._ilegible ?? []), { donde: 'planMedicion', valor: plan }],
    };
  }
  const fuera: Ilegible[] = [];
  const ids = new Set<string>();
  const filas = (plan.filas as unknown[]).flatMap((x, i) => {
    const f = leerFila(x);
    if (!f || ids.has(f.id)) {
      fuera.push({ donde: `planMedicion/filas/${i}`, valor: x });
      return [];
    }
    ids.add(f.id);
    return [f];
  });
  if (!fuera.length) return d;
  console.warn(`Concreta: ${fuera.length} filas del plan de medición no se pueden leer; se apartan.`, fuera);
  return {
    ...d,
    planMedicion: filas.length ? { filas } : undefined,
    _ilegible: [...(d._ilegible ?? []), ...fuera],
  };
}

/* ---- el estado de una fila, que sale de la obra ----------------------------- */

export type EstadoFilaPlan = 'sin-aprobar' | 'pendiente' | 'medida' | 'comprobada' | 'no-cuadra';

export const TEXTO_ESTADO_FILA: Record<EstadoFilaPlan, string> = {
  'sin-aprobar': 'sin aprobar',
  pendiente: 'pendiente',
  medida: 'medida',
  comprobada: 'comprobada',
  'no-cuadra': 'no cuadra',
};

export interface ResumenFila {
  fila: FilaPlan;
  estado: EstadoFilaPlan;
  /** Su partida, si la tiene y sigue en la obra. */
  partida: Partida | null;
  chapterId: string | null;
  /** Las líneas medidas con esta fila. */
  lineas: number;
  /** Lo que dio el plano en ellas (sin los retoques a mano). */
  medido: number;
  /** De ellas, las que propuso el agente y nadie ha revisado. */
  propuestas: number;
  /** Lo que mide, dicho en corto: «Recuento · bloque ENCH16 · hoja 12». */
  consulta: string;
  unidad: string;
}

const origenDeFila = (l: MedLine, id: string): OrigenCad | null => {
  const o = l.origen as (OrigenCad & { tipo?: unknown }) | undefined;
  return o && o.tipo === 'cad' && o.fila === id ? o : null;
};

/** El estado de una fila con lo que hay medido en la obra. */
export function resumenFila(f: FilaPlan, partidas: PartidasMap): ResumenFila {
  let partida: Partida | null = null;
  let chapterId: string | null = null;
  let lineas = 0;
  let medido = 0;
  let propuestas = 0;
  for (const [ch, ps] of Object.entries(partidas))
    for (const p of ps ?? []) {
      if (p.id === f.partidaId) {
        partida = p;
        chapterId = ch;
      }
      for (const l of p.med ?? []) {
        const o = origenDeFila(l, f.id);
        if (!o) continue;
        lineas++;
        // Restar es el signo de la línea: la medida del plano va en positivo.
        medido += o.cantidad;
        if (o.propuesta) propuestas++;
      }
    }
  medido = Math.round(medido * 100) / 100;
  const c = f.comprobacion;
  // Una comprobación vale mientras lo medido siga siendo lo que se comprobó.
  const vigente = !!c && Math.abs(c.medido - medido) < 0.005;
  const estado: EstadoFilaPlan =
    lineas === 0
      ? f.aprobada
        ? 'pendiente'
        : 'sin-aprobar'
      : vigente
        ? c.cuadra
          ? 'comprobada'
          : 'no-cuadra'
        : 'medida';
  return {
    fila: f,
    estado,
    partida,
    chapterId,
    lineas,
    medido,
    propuestas,
    consulta: describirConsulta(f.consulta),
    unidad: UNIDAD_QUE[f.consulta.que],
  };
}

export interface CuentaPlan {
  filas: number;
  sinAprobar: number;
  pendientes: number;
  medidas: number;
  comprobadas: number;
  noCuadran: number;
  sinPartida: number;
}

export function cuentaPlan(resumenes: readonly ResumenFila[]): CuentaPlan {
  const c: CuentaPlan = {
    filas: resumenes.length,
    sinAprobar: 0,
    pendientes: 0,
    medidas: 0,
    comprobadas: 0,
    noCuadran: 0,
    sinPartida: 0,
  };
  for (const r of resumenes) {
    if (!r.partida) c.sinPartida++;
    if (r.estado === 'sin-aprobar') c.sinAprobar++;
    else if (r.estado === 'pendiente') c.pendientes++;
    else if (r.estado === 'medida') c.medidas++;
    else if (r.estado === 'comprobada') c.comprobadas++;
    else c.noCuadran++;
  }
  return c;
}

/** ¿Cambia `b` lo que el técnico aprobó en `a`? (lo que se mide, de dónde y adónde va) */
export function cambiaLoAprobado(a: FilaPlan, b: FilaPlan): boolean {
  return (
    JSON.stringify(a.consulta) !== JSON.stringify(b.consulta) ||
    a.plano.nombre !== b.plano.nombre ||
    (a.desglose ?? '') !== (b.desglose ?? '') ||
    (a.partidaId ?? '') !== (b.partidaId ?? '') ||
    (a.criterio ?? '') !== (b.criterio ?? '')
  );
}
