/* ===========================================================================
   features/planos/igualesCad — la herramienta Iguales sobre un dibujo CAD (C1).
   ---------------------------------------------------------------------------
   Se pincha algo del dibujo y se mide todo lo que es igual, sin dibujar nada:

     · un símbolo (un bloque)  → cuántos hay                 (contar iguales);
     · una línea               → cuánto miden las de su capa  (longitud por
                                 selección), o la superficie o el contorno
                                 de sus recintos si lo pinchado cierra.

   Lo que sale es una CONSULTA (`core/cadConsulta`), la misma que escribe el
   agente: la línea guarda con qué se midió y se puede repetir. Aquí solo va
   la lógica, pura: de lo pinchado y sus opciones, a la consulta.
   =========================================================================== */
import type { Consulta, QueMedir } from '../../core/cadConsulta';
import type { Desglose } from '../../core/cadLineas';
import { fmtNum } from '../../core/money';
import type { Caja } from '../../core/planoGeom';
import { medFormaDe } from '../../core/medForma';
import { TABLA_MEDIDA, celdaDe, type ValorFijo } from '../../core/planoMedida';
import type { Herramienta, MedDim, MedForma, Partida, Punto } from '../../core/types';
import type { ElegidoCad, MedidaVisor } from './cadTipos';

/** Dónde se busca: en la hoja que se ve, en una zona marcada o en todo el dibujo. */
export type Ambito = 'hoja' | 'zona' | 'todo';

export interface OpcionesIguales {
  que: QueMedir;
  ambito: Ambito;
  /** Un símbolo: solo los que están en su misma capa. */
  soloCapa: boolean;
  /** Recintos: una línea por cada uno, con su nombre. */
  porElemento: boolean;
  /** Superficie y contorno: con los sombreados de la capa (lo pinchado, si es uno, siempre). */
  sombreados: boolean;
}

export interface EstadoIguales {
  elegido: ElegidoCad | null;
  op: OpcionesIguales;
  /** La zona, en puntos de página. */
  zona: Caja | null;
  /** Se están pinchando las dos esquinas de la zona. */
  marcando: { a: Punto | null } | null;
  /** El comentario de las líneas. */
  texto: string;
}

export const igualesInicial = (hayHojas: boolean): EstadoIguales => ({
  elegido: null,
  op: {
    que: 'recuento',
    ambito: hayHojas ? 'hoja' : 'todo',
    soloCapa: false,
    porElemento: true,
    sombreados: false,
  },
  zona: null,
  marcando: null,
  texto: '',
});

/** La fila de la tabla de medir con la que se interpreta cada magnitud. */
export const FILA_QUE: Record<QueMedir, Herramienta> = {
  recuento: 'recuento',
  longitud: 'longitud',
  perimetro: 'longitud',
  area: 'superficie',
};

export const NOMBRE_QUE: Record<QueMedir, string> = {
  recuento: 'Recuento',
  longitud: 'Longitud',
  area: 'Superficie',
  perimetro: 'Contorno',
};

/** Lo que se puede medir de lo pinchado. */
export function quesDe(el: ElegidoCad): QueMedir[] {
  if (el.clase === 'bloque') return ['recuento'];
  if (el.sombreado) return ['area', 'perimetro'];
  return el.cerrada ? ['longitud', 'area', 'perimetro'] : ['longitud'];
}

/** Lo que se mide de entrada: de un recinto, su superficie si la partida la admite. */
export function queInicial(el: ElegidoCad, forma: MedForma | null): QueMedir {
  if (el.clase === 'bloque') return 'recuento';
  if (el.cerrada && forma && TABLA_MEDIDA.superficie[forma].encaja !== false) return 'area';
  if (el.sombreado) return forma && TABLA_MEDIDA.superficie[forma].encaja === false ? 'perimetro' : 'area';
  return 'longitud';
}

/** Lo pinchado pasa a ser lo elegido; el ámbito y la zona se conservan. */
export function elegir(e: EstadoIguales, el: ElegidoCad, forma: MedForma | null): EstadoIguales {
  return {
    ...e,
    elegido: el,
    // Si en su capa hay sombreados, cuentan: una superficie que solo está sombreada
    // (el falso techo de un baño) es de las mismas.
    op: { ...e.op, que: queInicial(el, forma), soloCapa: false, sombreados: !!el.capaConSombreados },
    marcando: null,
    texto: el.clase === 'bloque' ? (el.bloque ?? '') : el.capa,
  };
}

/** La consulta de lo elegido, sin validar (`core/cadConsulta.leerConsulta` la lee). */
export function consultaDe(
  el: ElegidoCad,
  op: OpcionesIguales,
  /** La hoja de la página, o `null` si el dibujo no tiene hojas. */
  hoja: number | null,
  /** La zona, en coordenadas del dibujo. */
  dentro: Caja | null,
): Consulta {
  return {
    que: op.que,
    ...(el.clase === 'bloque' ? { bloque: [el.bloque ?? ''] } : {}),
    ...(el.clase === 'trazo' || op.soloCapa ? { capa: [el.capa] } : {}),
    ...((op.que === 'area' || op.que === 'perimetro') && (op.sombreados || el.sombreado)
      ? {
          sombreados: 'tambien' as const,
          // Pinchado un sombreado, los de su patrón: en una misma capa, cada solado tiene el suyo.
          ...(el.sombreado && el.patron ? { patron: [el.patron] } : {}),
        }
      : {}),
    ...(op.ambito === 'hoja' && hoja !== null ? { hoja: [hoja] } : {}),
    ...(op.ambito === 'zona' && dentro ? { dentro } : {}),
    // Lo de dentro de un bloque (una planta pegada como bloque) solo cuenta si se pide.
    ...(el.contenedor ? { contenedores: [el.contenedor] } : {}),
  };
}

/** En cuántas líneas sale: por recinto, por hoja (todo el dibujo) o una sola. */
export function desgloseDe(op: OpcionesIguales, hayHojas: boolean): Desglose {
  if ((op.que === 'area' || op.que === 'perimetro') && op.porElemento) return 'elemento';
  return op.ambito === 'todo' && hayHojas ? 'hoja' : 'total';
}

/**
 * De las dimensiones fijas tecleadas en el visor, las que usa esta medida en
 * esta partida (y la altura que multiplica, si la usa): las demás son de otra
 * herramienta y no entran.
 */
export function fijasPara(
  que: QueMedir,
  partida: Pick<Partida, 'medForma' | 'ud' | 'med'>,
  fijas: Partial<Record<MedDim, ValorFijo>>,
  factor: number | undefined,
): { fijas: Partial<Record<MedDim, number>>; factor?: number } {
  const fila = FILA_QUE[que];
  const forma0 = medFormaDe(partida);
  const forma = TABLA_MEDIDA[fila][forma0].encaja === 'pasa-a-area' ? 'area' : forma0;
  const celda = celdaDe(fila, forma);
  if (celda.encaja !== true) return { fijas: {} };
  const out: Partial<Record<MedDim, number>> = {};
  for (const s of celda.fijas) {
    const v = fijas[s]?.value;
    if (v !== undefined && Number.isFinite(v)) out[s] = v;
  }
  return { fijas: out, ...(celda.factor && factor !== undefined ? { factor } : {}) };
}

const UNIDAD: Record<QueMedir, string> = { recuento: 'ud', longitud: 'm', perimetro: 'm', area: 'm²' };

/** Lo que se ha encontrado, dicho en una frase: «31 × ENCH16». */
export function textoMedida(m: MedidaVisor, el: ElegidoCad): string {
  const n = m.elementos;
  if (m.que === 'recuento') return `${n} × ${el.bloque ?? ''}`;
  const que =
    m.que === 'longitud'
      ? `${n} ${n === 1 ? 'tramo' : 'tramos'}`
      : `${n} ${n === 1 ? 'recinto' : 'recintos'}`;
  return `${fmtNum(m.cantidad)} ${UNIDAD[m.que]} · ${que} de ${el.capa}`;
}

/** El rectángulo de dos esquinas. */
export const cajaDeEsquinas = (a: Punto, b: Punto): Caja => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
];
