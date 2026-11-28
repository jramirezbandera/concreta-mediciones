/* ===========================================================================
   agente/lienzo — un lienzo de píxeles y su PNG, sin dependencias (Node).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §8, `plano_vista`, D3)

   Para enseñarle al agente un plano con lo medido marcado hace falta una
   imagen, y el MCP va en un solo `.mjs`: un rasterizador de SVG en WebAssembly
   lo doblaría de tamaño. Un plano son segmentos, así que basta con esto:

     · líneas con suavizado (Xiaolin Wu) y líneas gruesas;
     · polígonos rellenos con transparencia (los recintos medidos);
     · anillos y discos (los símbolos contados);
     · un texto de mapa de bits de 5 × 7 (los rótulos del plano: los nombres
       de las estancias son lo que deja reconocer dónde se está);
     · el PNG: RGB de 8 bits, con el `deflate` de Node.

   Las coordenadas son píxeles, con el origen arriba a la izquierda.
   =========================================================================== */
import { deflateSync } from 'node:zlib';

export type Color = readonly [number, number, number];

export class Lienzo {
  readonly datos: Uint8Array;

  constructor(
    readonly ancho: number,
    readonly alto: number,
    fondo: Color = [255, 255, 255],
  ) {
    this.datos = new Uint8Array(ancho * alto * 3);
    for (let i = 0; i < this.datos.length; i += 3) {
      this.datos[i] = fondo[0];
      this.datos[i + 1] = fondo[1];
      this.datos[i + 2] = fondo[2];
    }
  }

  /** Mezcla `c` en el píxel, con opacidad `a` (0…1). Fuera del lienzo, nada. */
  punto(x: number, y: number, c: Color, a = 1): void {
    if (x < 0 || y < 0 || x >= this.ancho || y >= this.alto || a <= 0) return;
    const i = (y * this.ancho + x) * 3;
    const k = a >= 1 ? 1 : a;
    this.datos[i] = this.datos[i]! + (c[0] - this.datos[i]!) * k;
    this.datos[i + 1] = this.datos[i + 1]! + (c[1] - this.datos[i + 1]!) * k;
    this.datos[i + 2] = this.datos[i + 2]! + (c[2] - this.datos[i + 2]!) * k;
  }

  /** Recorta el segmento al lienzo (Liang–Barsky). `null` si cae fuera. */
  private recortar(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    margen: number,
  ): [number, number, number, number] | null {
    const xmin = -margen;
    const ymin = -margen;
    const xmax = this.ancho + margen;
    const ymax = this.alto + margen;
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x0 - xmin, xmax - x0, y0 - ymin, ymax - y0];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i]! < 0) return null;
        continue;
      }
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
    return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
  }

  /** Una línea de un píxel, suavizada. */
  linea(x0: number, y0: number, x1: number, y1: number, c: Color, a = 1): void {
    if (![x0, y0, x1, y1].every(Number.isFinite)) return;
    const r = this.recortar(x0, y0, x1, y1, 2);
    if (!r) return;
    [x0, y0, x1, y1] = r;
    const empinada = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    if (empinada) [x0, y0, x1, y1] = [y0, x0, y1, x1];
    if (x0 > x1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    const dx = x1 - x0;
    const m = dx === 0 ? 0 : (y1 - y0) / dx;
    const xa = Math.round(x0);
    const xb = Math.round(x1);
    let y = y0 + m * (xa - x0);
    for (let x = xa; x <= xb; x++) {
      const yi = Math.floor(y);
      const f = y - yi;
      if (empinada) {
        this.punto(yi, x, c, a * (1 - f));
        this.punto(yi + 1, x, c, a * f);
      } else {
        this.punto(x, yi, c, a * (1 - f));
        this.punto(x, yi + 1, c, a * f);
      }
      y += m;
    }
  }

  /** Una línea de `grosor` píxeles: varias, desplazadas a lo ancho. */
  lineaGruesa(x0: number, y0: number, x1: number, y1: number, c: Color, grosor: number): void {
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (!Number.isFinite(l)) return;
    if (l === 0) {
      this.disco(x0, y0, grosor / 2, c);
      return;
    }
    const nx = -(y1 - y0) / l;
    const ny = (x1 - x0) / l;
    const pasos = Math.max(1, Math.ceil(grosor * 2));
    for (let i = 0; i <= pasos; i++) {
      const d = (i / pasos - 0.5) * (grosor - 1);
      this.linea(x0 + nx * d, y0 + ny * d, x1 + nx * d, y1 + ny * d, c, 1);
    }
  }

  /** Un disco relleno. */
  disco(cx: number, cy: number, r: number, c: Color, a = 1): void {
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= r + 0.5) this.punto(x, y, c, a * Math.min(1, r + 0.5 - d));
      }
  }

  /** Un anillo de `grosor` píxeles. */
  anillo(cx: number, cy: number, r: number, c: Color, grosor = 2): void {
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    const h = grosor / 2;
    for (let y = Math.floor(cy - r - h - 1); y <= Math.ceil(cy + r + h + 1); y++)
      for (let x = Math.floor(cx - r - h - 1); x <= Math.ceil(cx + r + h + 1); x++) {
        const d = Math.abs(Math.hypot(x - cx, y - cy) - r);
        if (d <= h + 0.5) this.punto(x, y, c, Math.min(1, h + 0.5 - d));
      }
  }

  /** Un polígono relleno (x0 y0 x1 y1…), con la regla par-impar. */
  poligono(pts: readonly number[], c: Color, a = 1): void {
    const n = pts.length >> 1;
    if (n < 3 || !pts.every(Number.isFinite)) return;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (let i = 1; i < pts.length; i += 2) {
      ymin = Math.min(ymin, pts[i]!);
      ymax = Math.max(ymax, pts[i]!);
    }
    const ya = Math.max(0, Math.ceil(ymin));
    const yb = Math.min(this.alto - 1, Math.floor(ymax));
    const cortes: number[] = [];
    for (let y = ya; y <= yb; y++) {
      cortes.length = 0;
      const yc = y + 0.5;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const y0 = pts[2 * i + 1]!;
        const y1 = pts[2 * j + 1]!;
        if (y0 <= yc === y1 <= yc) continue;
        const x0 = pts[2 * i]!;
        cortes.push(x0 + ((yc - y0) / (y1 - y0)) * (pts[2 * j]! - x0));
      }
      cortes.sort((p, q) => p - q);
      for (let k = 0; k + 1 < cortes.length; k += 2) {
        const xa = Math.max(0, Math.ceil(cortes[k]! - 0.5));
        const xb = Math.min(this.ancho - 1, Math.floor(cortes[k + 1]! - 0.5));
        for (let x = xa; x <= xb; x++) this.punto(x, y, c, a);
      }
    }
  }

  /** Un rectángulo relleno. */
  caja(x0: number, y0: number, x1: number, y1: number, c: Color, a = 1): void {
    const xa = Math.max(0, Math.round(Math.min(x0, x1)));
    const xb = Math.min(this.ancho - 1, Math.round(Math.max(x0, x1)));
    const ya = Math.max(0, Math.round(Math.min(y0, y1)));
    const yb = Math.min(this.alto - 1, Math.round(Math.max(y0, y1)));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) this.punto(x, y, c, a);
  }

  /**
   * Un texto en mayúsculas, con la esquina de arriba a la izquierda en (x, y).
   * `escala` es el lado de cada punto de la letra, en píxeles (entero, ≥ 1).
   */
  texto(x: number, y: number, s: string, c: Color, escala = 1): void {
    const e = Math.max(1, Math.round(escala));
    let cx = Math.round(x);
    const cy = Math.round(y);
    for (const ch of normalizar(s)) {
      const g = LETRAS[ch];
      if (g) {
        for (let fila = 0; fila < 7; fila++)
          for (let col = 0; col < 5; col++)
            if (g[fila]!.charCodeAt(col) === 35)
              for (let dy = 0; dy < e; dy++)
                for (let dx = 0; dx < e; dx++) this.punto(cx + col * e + dx, cy + fila * e + dy, c);
      }
      cx += 6 * e;
      if (cx > this.ancho) break;
    }
  }

  /** El PNG (RGB de 8 bits). */
  png(): Buffer {
    const fila = this.ancho * 3 + 1;
    const crudo = Buffer.alloc(fila * this.alto);
    for (let y = 0; y < this.alto; y++) {
      crudo[y * fila] = 0; // sin filtro
      crudo.set(this.datos.subarray(y * this.ancho * 3, (y + 1) * this.ancho * 3), y * fila + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.ancho, 0);
    ihdr.writeUInt32BE(this.alto, 4);
    ihdr[8] = 8; // bits por canal
    ihdr[9] = 2; // RGB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      trozo('IHDR', ihdr),
      trozo('IDAT', deflateSync(crudo, { level: 6 })),
      trozo('IEND', Buffer.alloc(0)),
    ]);
  }
}

/** Lo que mide un texto, en píxeles. */
export const anchoTexto = (s: string, escala = 1): number =>
  Math.max(0, normalizar(s).length * 6 - 1) * Math.max(1, Math.round(escala));

/* ---- PNG -------------------------------------------------------------------- */

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function trozo(tipo: string, datos: Uint8Array): Buffer {
  const cabeza = Buffer.alloc(8);
  cabeza.writeUInt32BE(datos.length, 0);
  cabeza.write(tipo, 4, 'ascii');
  const cuerpo = Buffer.concat([cabeza.subarray(4), datos]);
  const fin = Buffer.alloc(4);
  fin.writeUInt32BE(crc32(cuerpo), 0);
  return Buffer.concat([cabeza.subarray(0, 4), cuerpo, fin]);
}

/* ---- las letras ------------------------------------------------------------- */

/** Mayúsculas y sin acentos: es lo que hay dibujado. */
function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/²/g, '2').replace(/³/g, '3');
}

/** 5 × 7, por filas: «#» es tinta. */
const LETRAS: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '%': ['##...', '##..#', '...#.', '..#..', '.#...', '#..##', '...##'],
  '*': ['.....', '#.#.#', '.###.', '#####', '.###.', '#.#.#', '.....'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  Ñ: ['.###.', '.....', '#...#', '##..#', '#.#.#', '#..##', '#...#'],
};
