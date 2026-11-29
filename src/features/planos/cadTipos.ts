/* ===========================================================================
   features/planos/cadTipos — lo que un dibujo CAD da de más al visor (C1).

   Un DWG o un DXF se abre con el mismo contrato que un PDF (`DocPdf`): cada
   hoja es una página y se pinta por regiones. Además tiene capas que se
   encienden y se apagan, sabe su escala sin calibrar y puede decir dónde está
   cada elemento del dibujo, para marcar lo que midió el agente.

   Y se mide sobre él sin dibujar: tiene un imán a sus entidades, sabe qué hay
   bajo un clic y lanza una consulta con el mismo motor que usa el agente
   (`core/cadMedir`), para contar todos los símbolos iguales o medir una capa.
   =========================================================================== */
import type { Consulta, QueMedir, UnidadDibujo } from '../../core/cadConsulta';
import type { Desglose, ParteMedida } from '../../core/cadLineas';
import type { Caja } from '../../core/planoGeom';
import type { Punto } from '../../core/types';
import type { TipoEnganche } from './cadIman';
import type { DocPdf } from './pdfTipos';

/** Dónde engancha el cursor, en puntos de página. */
export interface Enganche {
  p: Punto;
  tipo: TipoEnganche;
}

/** Lo que hay bajo un clic: un bloque insertado (un símbolo) o un trazo. */
export interface ElegidoCad {
  id: string;
  clase: 'bloque' | 'trazo';
  /** De un bloque, su nombre. */
  bloque?: string;
  /** La capa en la que está. */
  capa: string;
  /** Un trazo que cierra: se puede medir su superficie. */
  cerrada: boolean;
  /** Es un sombreado (un HATCH): solo tiene superficie y contorno. */
  sombreado?: boolean;
  /** De un sombreado, su patrón. */
  patron?: string;
  /** En su capa hay sombreados en esta página. */
  capaConSombreados?: boolean;
  /** El bloque que lo contiene ('' = está suelto en el dibujo). */
  contenedor: string;
}

/** Lo que da una consulta lanzada desde el visor. */
export interface MedidaVisor {
  que: QueMedir;
  cantidad: number;
  elementos: number;
  /** El desglose con el que salen las partes (por elemento solo si caben). */
  desglose: Desglose;
  partes: ParteMedida[];
  /** Lo contado, para marcarlo (hasta un tope). */
  ids: string[];
  unidades: UnidadDibujo;
  /** Las unidades no las da el dibujo: salen de la escala de la página. */
  unidadesDadas?: true;
  /** Lo que casa pero está dentro de otros bloques, y no se ha contado. */
  enBloques: { elementos: number; nombres: string[] };
  /** Recintos cuya superficie no cuadra con la que llevan escrita dentro. */
  noCuadran: number;
}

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
  /** Las referencias externas que no se han podido cargar, por su nombre («00-BASES»). */
  referenciasQueFaltan(): string[];
  /** La hoja que contiene este punto del dibujo; 0 si ninguna. */
  hojaEn(x: number, y: number): number;
  /** Dónde están estos elementos (por su id en el dibujo), página a página. */
  marcas(ids: readonly string[]): MarcaCad[];
  /** El imán: el punto del dibujo al que engancha `p`, a menos de `radio`
   *  (unidades de página). Lo de las capas ocultas no engancha. */
  iman(n: number, p: Punto, radio: number): Enganche | null;
  /** El símbolo o el trazo que hay en `p`, a menos de `radio`. */
  elementoEn(n: number, p: Punto, radio: number): ElegidoCad | null;
  /** La hoja del dibujo que es esta página; `null` si el dibujo no tiene hojas. */
  hoja(n: number): number | null;
  /** Un rectángulo de la página, en coordenadas del dibujo (para una consulta). */
  cajaDibujo(n: number, a: Punto, b: Punto): Caja;
  /** Lo que hay que mover unas zonas de la página `de` (sus rectángulos, del
   *  dibujo) para copiarlas a la página `a` (`core/zonasCopiar`); `null` si el
   *  dibujo no tiene hojas o alguna cae fuera de la hoja de destino. `como: 'marco'` = el dibujo no lo confirma. */
  desplazamientoZonas(
    cajas: readonly Caja[],
    de: number,
    a: number,
  ): { d: [number, number]; como: 'dibujo' | 'marco'; otras: number } | null;
  /** [v17] Al revés: un rectángulo del dibujo, en puntos de la página `n`. */
  cajaPagina(n: number, caja: Caja): Caja;
  /** La unidad del dibujo que da esa escala en la página (`mPorUnidad`, m por
   *  punto), o `null` si no es metros, centímetros ni milímetros. */
  unidadDe(n: number, mPorUnidad: number): UnidadDibujo | null;
  /** Mide una consulta sobre el dibujo. Con `unidades`, en esas y no en las
   *  que se le suponen. */
  medir(consulta: Consulta, desglose: Desglose, unidades?: UnidadDibujo): MedidaVisor;
}

export const esDocCad = (d: DocPdf | null | undefined): d is DocCad =>
  !!d && (d as Partial<DocCad>).cad === true;
