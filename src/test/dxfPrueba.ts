/* Un DXF mínimo para las pruebas de planos CAD: entidades y bloques escritos a mano,
   que pasan por el lector de verdad (`vendor/cad/dxf/lector`). Cada entidad lleva su
   handle (código 5), como en un fichero real. */

type Par = [number, string | number];

export interface EntidadPrueba {
  pares: Par[];
}

let handle = 0x100;
const h = (): Par => [5, (handle++).toString(16).toUpperCase()];
const ent = (tipo: string, capa: string, resto: Par[]): EntidadPrueba => ({
  pares: [[0, tipo], h(), [8, capa], ...resto],
});

export const linea = (capa: string, x0: number, y0: number, x1: number, y1: number) =>
  ent('LINE', capa, [
    [10, x0],
    [20, y0],
    [11, x1],
    [21, y1],
  ]);

export const circulo = (capa: string, x: number, y: number, r: number) =>
  ent('CIRCLE', capa, [
    [10, x],
    [20, y],
    [40, r],
  ]);

/** Un arco antihorario de `a0` a `a1` grados. */
export const arco = (capa: string, x: number, y: number, r: number, a0: number, a1: number) =>
  ent('ARC', capa, [
    [10, x],
    [20, y],
    [40, r],
    [50, a0],
    [51, a1],
  ]);

/** Una LWPOLYLINE. Cada vértice es [x, y] o [x, y, bulge]. */
export const poli = (capa: string, vs: readonly (readonly number[])[], cerrada = false) =>
  ent('LWPOLYLINE', capa, [
    [90, vs.length],
    [70, cerrada ? 1 : 0],
    ...vs.flatMap((v): Par[] => [
      [10, v[0]!],
      [20, v[1]!],
      ...(v[2] ? ([[42, v[2]]] as Par[]) : []),
    ]),
  ]);

/** Un rectángulo cerrado. */
export const rectangulo = (capa: string, x0: number, y0: number, x1: number, y1: number) =>
  poli(
    capa,
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    true,
  );

export const texto = (capa: string, x: number, y: number, altura: number, s: string) =>
  ent('TEXT', capa, [
    [10, x],
    [20, y],
    [40, altura],
    [1, s],
  ]);

export const cota = (capa: string, x: number, y: number, medida: number) =>
  ent('DIMENSION', capa, [
    [2, '*D1'],
    [10, x],
    [20, y],
    [11, x],
    [21, y],
    [42, medida],
  ]);

export interface OpcionesInserto {
  sx?: number;
  sy?: number;
  giro?: number;
  /** Con la extrusión hacia abajo (0, 0, −1): el espejo de AutoCAD. La X va en el OCS. */
  espejo?: boolean;
}

export const inserto = (
  capa: string,
  bloque: string,
  x: number,
  y: number,
  o: OpcionesInserto = {},
) =>
  ent('INSERT', capa, [
    [2, bloque],
    [10, x],
    [20, y],
    ...(o.sx !== undefined ? ([[41, o.sx]] as Par[]) : []),
    ...(o.sy !== undefined ? ([[42, o.sy]] as Par[]) : []),
    ...(o.giro !== undefined ? ([[50, o.giro]] as Par[]) : []),
    ...(o.espejo
      ? ([
          [210, 0],
          [220, 0],
          [230, -1],
        ] as Par[])
      : []),
  ]);

export interface BloquePrueba {
  nombre: string;
  base?: [number, number];
  entidades: EntidadPrueba[];
}

const escribir = (pares: readonly Par[]) => pares.map(([c, v]) => `${c}\n${v}\n`).join('');

/** El DXF, en bytes. Con cabecera de 2013, para que el lector lo lea en UTF-8. */
export function dxf(
  entidades: readonly EntidadPrueba[],
  bloques: readonly BloquePrueba[] = [],
): Uint8Array {
  let s = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1027\n0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n';
  for (const b of bloques) {
    s += escribir([
      [0, 'BLOCK'],
      [8, '0'],
      [2, b.nombre],
      [10, b.base?.[0] ?? 0],
      [20, b.base?.[1] ?? 0],
      [30, 0],
    ]);
    for (const e of b.entidades) s += escribir(e.pares);
    s += '0\nENDBLK\n';
  }
  s += '0\nENDSEC\n0\nSECTION\n2\nENTITIES\n';
  for (const e of entidades) s += escribir(e.pares);
  s += '0\nENDSEC\n0\nEOF\n';
  return new TextEncoder().encode(s);
}
