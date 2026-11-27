/* ===========================================================================
   features/planos/cadTipos — lo que un dibujo CAD da de más al visor (C1).

   Un DWG o un DXF se abre con el mismo contrato que un PDF (`DocPdf`): cada
   hoja es una página y se pinta por regiones. Además tiene capas que se
   encienden y se apagan, sabe su escala sin calibrar y puede decir dónde está
   cada elemento del dibujo, para marcar lo que midió el agente.
   =========================================================================== */
import type { Caja } from '../../core/planoGeom';
import type { Punto } from '../../core/types';
import type { DocPdf } from './pdfTipos';

export interface CapaCad {
  nombre: string;
  /** Apagada o congelada en el dibujo: empieza oculta. */
  oculta: boolean;
  /** Entidades del espacio modelo en ella. */
  entidades: number;
}

/** Lo que se marca de una medida en una página: sus trazos y sus símbolos. */
export interface MarcaCad {
  pagina: number;
  /** Líneas, arcos y polilíneas, en puntos de página. */
  trazos: Punto[][];
  /** El centro de cada bloque contado. */
  puntos: Punto[];
  /** Lo que ocupa todo, para encuadrarlo. */
  caja: Caja;
}

export interface DocCad extends DocPdf {
  readonly cad: true;
  capas(): CapaCad[];
  /** Deja de pintar estas capas. Quien lo llame vuelve a pintar. */
  ocultar(nombres: ReadonlySet<string>): void;
  /** La escala de cada página, o `null` si las unidades del dibujo son una
   *  suposición (entonces se calibra a mano, como un PDF). */
  escalas(): { mPorUnidad: number; n: number }[] | null;
  /** El título de cada página (el de su hoja), '' si no tiene. */
  titulos(): string[];
  /** Con qué unidades se ha leído el dibujo y por qué. */
  unidades(): { unidad: 'm' | 'cm' | 'mm'; motivo: string; seguro: boolean };
  /** Lo que conviene que sepa el técnico (referencias externas que faltan…). */
  avisos(): string[];
  /** Dónde están estos elementos (por su id en el dibujo), página a página. */
  marcas(ids: readonly string[]): MarcaCad[];
}

export const esDocCad = (d: DocPdf | null | undefined): d is DocCad =>
  !!d && (d as Partial<DocCad>).cad === true;
