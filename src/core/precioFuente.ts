/* ===========================================================================
   core/precioFuente — de dónde sale el precio de una partida (B4, v15).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §7)

   Cinco fuentes, de más fiable a menos:

     · base          copiada de una base de precios o de otra obra, sin tocar;
     · adaptada      copiada de una base y con el descompuesto cambiado;
     · descompuesto  propio: el precio es la suma de su justificación;
     · oferta        de una subcontrata o de un proveedor;
     · mano          escrito a mano.

   En la partida se GUARDA solo lo que no se puede deducir (`Partida.precioFuente`:
   base, adaptada, oferta o a mano, con un texto que dice de dónde). Que el precio
   salga del descompuesto se ve en el dato, y no se guarda. `fuenteDePrecio` junta
   las dos cosas: es lo único que leen la app, el agente y `validar`.

   Las partidas de antes de la v15 no llevan nada guardado: si vienen de una base
   (`baseSource`) se dan por de base, aunque después se les cambiara el precio.
   A partir de la v15 el store lo apunta en cada cambio.
   =========================================================================== */
import { precioOrigen } from './banco';
import { partidaImporte } from './medicion';
import type { Cents } from './money';
import type { Banco, Chapter, Partida, PartidasMap } from './types';

/** Las fuentes que se guardan en la partida. */
export const FUENTES_GUARDADAS = ['base', 'adaptada', 'oferta', 'mano'] as const;
export type FuenteGuardada = (typeof FUENTES_GUARDADAS)[number];

/** Las que puede poner quien escribe un precio (el técnico o el agente). */
export const FUENTES_DADAS = ['oferta', 'mano'] as const;
export type FuenteDada = (typeof FUENTES_DADAS)[number];

/** Todas, en el orden en que se enseñan. */
export const FUENTES = [
  'base',
  'adaptada',
  'descompuesto',
  'oferta',
  'mano',
  'sin-precio',
] as const;
export type Fuente = (typeof FUENTES)[number];

/** Letras que caben en `de`. */
export const TOPE_DE = 200;

/** Lo que guarda la partida. */
export interface FuentePrecio {
  tipo: FuenteGuardada;
  /** De dónde: la base («BCCA 2023»), la oferta («Pladur SL, 12/11/2026») o
   *  quién lo dio («el promotor, por teléfono»). */
  de?: string;
}

/** La fuente de una partida, guardada o deducida. */
export interface FuenteVista {
  tipo: Fuente;
  de?: string;
}

/** Lee lo guardado. Lo que no se entiende es como si no estuviera. */
export function leerFuentePrecio(x: unknown): FuentePrecio | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!(FUENTES_GUARDADAS as readonly unknown[]).includes(o.tipo)) return null;
  const de = typeof o.de === 'string' ? o.de.trim().slice(0, TOPE_DE) : '';
  return { tipo: o.tipo as FuenteGuardada, ...(de ? { de } : {}) };
}

/** De dónde sale el precio de `p`. */
export function fuenteDePrecio(p: Partida, banco: Banco): FuenteVista {
  if (!(p.precio > 0)) return { tipo: 'sin-precio' };
  const guardada = leerFuentePrecio(p.precioFuente);
  if (guardada) return guardada;
  if (p.baseSource) return { tipo: 'base', de: p.baseSource };
  return precioOrigen(p, banco) === 'descompuesto' ? { tipo: 'descompuesto' } : { tipo: 'mano' };
}

/** Un precio a mano o de oferta que no dice de dónde sale. */
export const sinFuente = (f: FuenteVista): boolean =>
  (f.tipo === 'mano' || f.tipo === 'oferta') && !f.de;

export const NOMBRE_FUENTE: Record<Fuente, string> = {
  base: 'De base',
  adaptada: 'Adaptada de una base',
  descompuesto: 'Descompuesto propio',
  oferta: 'Oferta',
  mano: 'A mano',
  'sin-precio': 'Sin precio',
};

/** «Adaptada de una base · BCCA 2023», «A mano, sin decir de dónde». */
export function textoFuente(f: FuenteVista): string {
  if (f.de) return `${NOMBRE_FUENTE[f.tipo]} · ${f.de}`;
  return sinFuente(f) ? `${NOMBRE_FUENTE[f.tipo]}, sin decir de dónde` : NOMBRE_FUENTE[f.tipo];
}

/**
 * Pone al día lo guardado cuando el precio de `p` acaba de cambiar porque
 * cambió su descompuesto (un rendimiento, un recurso, un precio del banco).
 * Muta `p`: se llama dentro de una acción del store.
 */
export function fuenteTrasRecalcular(p: Partida): void {
  const guardada = leerFuentePrecio(p.precioFuente);
  const deBase = guardada?.tipo === 'base' || guardada?.tipo === 'adaptada';
  if (deBase || p.baseSource) {
    // Vino de una base y ya no vale lo que valía en ella.
    const de = (deBase ? guardada?.de : undefined) ?? p.baseSource;
    p.precioFuente = { tipo: 'adaptada', ...(de ? { de } : {}) };
  } else {
    // Era a mano o de oferta y ahora sale de su descompuesto: ya no lo es.
    delete p.precioFuente;
  }
}

/** Lo que pesa una fuente en el presupuesto. */
export interface PesoFuente {
  tipo: Fuente;
  partidas: number;
  /** Suma de los importes de sus partidas (costes directos), en céntimos. */
  importe: Cents;
  /** Su parte del total, de 0 a 100. */
  pct: number;
}

/** Cuánto del presupuesto sale de cada fuente (las que no tienen nada no salen). */
export function repartoPorFuente(
  chapters: readonly Chapter[],
  partidas: PartidasMap,
  banco: Banco,
  coefK: number,
): PesoFuente[] {
  const suma = new Map<Fuente, { partidas: number; importe: Cents }>();
  let total = 0;
  for (const ch of chapters)
    for (const p of partidas[ch.id] ?? []) {
      const { tipo } = fuenteDePrecio(p, banco);
      const importe = partidaImporte(p, coefK);
      const s = suma.get(tipo) ?? { partidas: 0, importe: 0 };
      s.partidas += 1;
      s.importe += importe;
      suma.set(tipo, s);
      total += importe;
    }
  return FUENTES.flatMap((tipo) => {
    const s = suma.get(tipo);
    if (!s) return [];
    return [{ tipo, ...s, pct: total > 0 ? Math.round((s.importe / total) * 1000) / 10 : 0 }];
  });
}
