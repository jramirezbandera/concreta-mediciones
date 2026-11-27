/* ===========================================================================
   core/cadPagina — las hojas de un dibujo CAD como páginas del visor.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §3.2 punto 8 y §4, C1)

   El visor de planos trabaja con PÁGINAS en puntos de papel (1/72 de pulgada),
   como las de un PDF, y con una escala por página. Un dibujo CAD tiene todas
   sus hojas en el mismo espacio, en unidades de dibujo. Aquí cada hoja (su
   marco) se vuelve una página del tamaño que tendría impresa:

     hoja de 38,5 m de ancho a 1:100  →  385 mm de papel  →  1 091 puntos

   Así todo lo del visor vale igual que en un PDF (el zoom, la precisión de los
   puntos, las herramientas de medir), y la escala no hay que calibrarla: sale
   del dibujo. Un dibujo sin marcos es una sola página con todo.

   La «1:N» de una hoja sale del tamaño de su marco (un papel normal a una
   escala normal) y, si hay varias que cuadran, de la que diga su cajetín.
   =========================================================================== */
import type { Caja } from './cadConsulta';
import type { DibujoCad } from './cadDibujo';
import type { Punto } from './types';

/** Puntos de papel por metro de papel. */
const PT_POR_M = 72 / 0.0254;

/** Escalas normales de un plano de edificación. */
export const ESCALAS_NORMALES = [
  1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000, 2000, 5000,
];
/** Lado largo de los papeles (mm), por orden de preferencia: la oficina imprime en A3. */
const PAPELES = [420, 297, 594, 841, 1189];

export interface PaginaCad {
  /** Desde 1. */
  n: number;
  /** La hoja, en unidades de dibujo. */
  caja: Caja;
  /** La N de «1:N». */
  escalaN: number;
  /** Puntos de página por unidad de dibujo. */
  f: number;
  /** La página, en puntos: [0, 0, ancho, alto]. */
  vista: [number, number, number, number];
  titulo: string;
}

/** Metros por punto de página a la escala 1:N: lo que guarda `Escala.mPorUnidad`. */
export const mPorPunto = (escalaN: number): number => escalaN / PT_POR_M;

/** Las «1:N» escritas en unos textos: «1:100», «1/100» y «1.100» (así las escribe la oficina). */
export function escalasEscritas(textos: readonly string[]): number[] {
  const ns = new Set<number>();
  for (const t of textos)
    for (const m of t.matchAll(/(?<![\d/.,:])1\s*[:/.]\s*(\d{1,4})(?![\d]|[/.,:]\d)/g)) {
      const n = Number(m[1]);
      if (ESCALAS_NORMALES.includes(n) && n >= 10) ns.add(n);
    }
  return [...ns];
}

/**
 * La escala de una hoja: la normal que deja su lado largo en un papel normal (del 85 %
 * al 100 % de su lado, por los márgenes). Si cuadran varias, la que diga el cajetín y,
 * si no, la del papel más habitual. Si no cuadra ninguna (no es un marco: es el dibujo
 * entero), la primera que lo deja caber en un A3.
 */
export function escalaDeHoja(ladoMetros: number, escritas: readonly number[] = []): number {
  if (!(ladoMetros > 0)) return 100;
  const cuadran: { n: number; papel: number }[] = [];
  for (const papel of PAPELES)
    for (const n of ESCALAS_NORMALES) {
      const r = ladoMetros / ((papel / 1000) * n);
      if (r > 0.85 && r <= 1.001) cuadran.push({ n, papel });
    }
  const dicha = cuadran.find((c) => escritas.includes(c.n));
  if (dicha) return dicha.n;
  if (cuadran.length) return cuadran[0]!.n;
  return ESCALAS_NORMALES.find((n) => (ladoMetros * 1000) / n <= 420) ?? 5000;
}

/** Las páginas de un dibujo: una por hoja, o una sola con todo si no tiene marcos. */
export function paginasCad(d: DibujoCad): PaginaCad[] {
  const k = d.unidades.aMetros;
  const hojas: { caja: Caja; titulo: string; textos: string[] }[] = d.hojas.length
    ? d.hojas.map((h) => ({
        caja: h.caja,
        titulo: h.titulo.join(' · '),
        textos: d.textos.filter((t) => t.hoja === h.n).map((t) => t.texto),
      }))
    : [{ caja: conMargen(d.extension ?? [0, 0, 1, 1]), titulo: '', textos: [] }];
  return hojas.map((h, i) => {
    const w = Math.max(h.caja[2] - h.caja[0], 1e-9);
    const alto = Math.max(h.caja[3] - h.caja[1], 1e-9);
    const escalaN = escalaDeHoja(Math.max(w, alto) * k, escalasEscritas(h.textos));
    const f = (k * PT_POR_M) / escalaN;
    return { n: i + 1, caja: h.caja, escalaN, f, vista: [0, 0, w * f, alto * f], titulo: h.titulo };
  });
}

/** Un 2 % de aire alrededor del dibujo cuando no hay marco. */
function conMargen(c: Caja): Caja {
  const m = 0.02 * Math.max(c[2] - c[0], c[3] - c[1], 1e-9);
  return [c[0] - m, c[1] - m, c[2] + m, c[3] + m];
}

/** Del dibujo a la página (puntos, con la y hacia arriba, como en un PDF). */
export const aPagina = (p: PaginaCad, x: number, y: number): Punto => [
  (x - p.caja[0]) * p.f,
  (y - p.caja[1]) * p.f,
];

/** De la página al dibujo. */
export const aDibujo = (p: PaginaCad, q: Punto): [number, number] => [
  q[0] / p.f + p.caja[0],
  q[1] / p.f + p.caja[1],
];

/** La página de un punto del dibujo (la de su hoja), o la primera. */
export function paginaDe(paginas: readonly PaginaCad[], x: number, y: number): PaginaCad {
  return (
    paginas.find((p) => x >= p.caja[0] && x <= p.caja[2] && y >= p.caja[1] && y <= p.caja[3]) ??
    paginas[0]!
  );
}
