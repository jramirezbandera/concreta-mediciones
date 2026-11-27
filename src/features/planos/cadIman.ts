/* ===========================================================================
   features/planos/cadIman — el imán a las entidades de un dibujo CAD (C1).
   ---------------------------------------------------------------------------
   Dado un punto, el punto del dibujo al que engancha: un extremo o un vértice,
   un cruce de dos trazos, el punto medio de una recta, el centro de un arco o,
   si no hay ninguno cerca, el punto más cercano de un trazo.

   Se pregunta en cada movimiento del ratón, así que los segmentos y los puntos
   de la hoja van en una rejilla: solo se miran los de las celdas de alrededor.
   Todo en unidades de dibujo; puro, sin lienzo.
   =========================================================================== */
import type { Caja } from '../../core/planoGeom';

export type TipoEnganche = 'extremo' | 'cruce' | 'medio' | 'centro' | 'cerca';

export interface PuntoIman {
  x: number;
  y: number;
  tipo: TipoEnganche;
}

/** Lo que da `aplanarDxf`: segmentos (x0 y0 x1 y1…), puntos (x y…) y sus grupos. */
export interface FuenteIman {
  lineas: Float64Array;
  grupoLineas: Uint32Array;
  curvas: Float64Array;
  grupoCurvas: Uint32Array;
  puntos: Float64Array;
  /** Por punto: 0 extremo, 1 vértice, 2 centro, 3 medio (de un arco). */
  tipoPuntos: Uint8Array;
  grupoPuntos: Uint32Array;
}

export type Iman = (
  x: number,
  y: number,
  radio: number,
  /** Por grupo: 1 = oculto (su capa está apagada), no engancha. */
  oculto?: Uint8Array,
) => PuntoIman | null;

/** Celdas en el lado largo de la hoja. */
const CELDAS = 192;
/** Cuántos trazos de alrededor se cruzan entre sí (los más cercanos). */
const TOPE_CRUCES = 24;
const TIPO_PUNTO: readonly TipoEnganche[] = ['extremo', 'extremo', 'centro', 'medio'];

/** Una rejilla de listas, en dos pasadas (contar y rellenar): sin un array por celda. */
function rejilla(n: number, meter: (a: (celda: number, que: number) => void) => void) {
  const cuenta = new Uint32Array(n + 1);
  meter((c) => cuenta[c + 1]!++);
  for (let i = 0; i < n; i++) cuenta[i + 1]! += cuenta[i]!;
  const datos = new Uint32Array(cuenta[n]!);
  const cursor = cuenta.slice(0, n);
  meter((c, que) => {
    datos[cursor[c]!++] = que;
  });
  return { inicio: cuenta, datos };
}

/** El punto de un segmento más cercano a (x, y): su parámetro 0…1. */
function masCerca(x0: number, y0: number, x1: number, y1: number, x: number, y: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return 0;
  return Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / l2));
}

/**
 * El imán de una hoja. `cuales` son los índices de los segmentos que la tocan
 * (los que ya tiene el documento para pintarla).
 */
export function crearIman(
  f: FuenteIman,
  caja: Caja,
  cuales: { lineas: Uint32Array; curvas: Uint32Array },
): Iman {
  const w = Math.max(caja[2] - caja[0], 1e-9);
  const h = Math.max(caja[3] - caja[1], 1e-9);
  const celda = Math.max(w, h) / CELDAS;
  const nx = Math.max(1, Math.ceil(w / celda));
  const ny = Math.max(1, Math.ceil(h / celda));
  const cx = (x: number) => Math.floor((x - caja[0]) / celda);
  const cy = (y: number) => Math.floor((y - caja[1]) / celda);

  // Los segmentos: las rectas primero y, detrás, las cuerdas de las curvas.
  const nL = cuales.lineas.length;
  const total = nL + cuales.curvas.length;
  const seg = (k: number): [Float64Array, number, number] =>
    k < nL
      ? [f.lineas, cuales.lineas[k]! * 4, f.grupoLineas[cuales.lineas[k]!]!]
      : [f.curvas, cuales.curvas[k - nL]! * 4, f.grupoCurvas[cuales.curvas[k - nL]!]!];

  const segs = rejilla(nx * ny, (a) => {
    for (let k = 0; k < total; k++) {
      const [arr, i] = seg(k);
      const x0 = arr[i]!;
      const y0 = arr[i + 1]!;
      const dx = arr[i + 2]! - x0;
      const dy = arr[i + 3]! - y0;
      // Un punto cada media celda: ninguna celda que cruce se queda sin él.
      const pasos = Math.max(1, Math.ceil((Math.hypot(dx, dy) / celda) * 2));
      // Solo el tramo que cae en la hoja (hay líneas auxiliares de kilómetros).
      let t0 = 0;
      let t1 = 1;
      const recortar = (p: number, d: number, min: number, max: number) => {
        if (d === 0) return p >= min && p <= max;
        const a0 = (min - p) / d;
        const a1 = (max - p) / d;
        t0 = Math.max(t0, Math.min(a0, a1));
        t1 = Math.min(t1, Math.max(a0, a1));
        return t0 <= t1;
      };
      if (!recortar(x0, dx, caja[0], caja[2]) || !recortar(y0, dy, caja[1], caja[3])) continue;
      let antes = -1;
      for (let s = Math.floor(t0 * pasos); s <= Math.ceil(t1 * pasos); s++) {
        const t = Math.min(t1, Math.max(t0, s / pasos));
        const c =
          Math.min(nx - 1, Math.max(0, cx(x0 + dx * t))) +
          nx * Math.min(ny - 1, Math.max(0, cy(y0 + dy * t)));
        if (c !== antes) a(c, k);
        antes = c;
      }
    }
  });

  const pts = rejilla(nx * ny, (a) => {
    for (let j = 0; j < f.tipoPuntos.length; j++) {
      const x = f.puntos[2 * j]!;
      const y = f.puntos[2 * j + 1]!;
      if (x < caja[0] || x > caja[2] || y < caja[1] || y > caja[3]) continue;
      a(Math.min(nx - 1, cx(x)) + nx * Math.min(ny - 1, cy(y)), j);
    }
  });

  const visto = new Uint32Array(total);
  let vuelta = 0;

  return (x, y, radio, oculto) => {
    if (!(radio > 0)) return null;
    // Una celda de más a cada lado: los segmentos van apuntados cada media celda.
    const i0 = Math.max(0, cx(x - radio) - 1);
    const i1 = Math.min(nx - 1, cx(x + radio) + 1);
    const j0 = Math.max(0, cy(y - radio) - 1);
    const j1 = Math.min(ny - 1, cy(y + radio) + 1);
    if (i0 > i1 || j0 > j1) return null;
    if (++vuelta === 0xffffffff) {
      visto.fill(0);
      vuelta = 1;
    }
    const mejor: { p: PuntoIman | null; d: number } = { p: null, d: radio };
    const probar = (px: number, py: number, tipo: TipoEnganche) => {
      const d = Math.hypot(px - x, py - y);
      if (d < mejor.d || (d === mejor.d && !mejor.p)) {
        mejor.d = d;
        mejor.p = { x: px, y: py, tipo };
      }
    };

    // Los trazos de alrededor, con su punto más cercano.
    const cerca: { k: number; d: number; px: number; py: number }[] = [];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = i + nx * j;
        for (let q = segs.inicio[c]!; q < segs.inicio[c + 1]!; q++) {
          const k = segs.datos[q]!;
          if (visto[k] === vuelta) continue;
          visto[k] = vuelta;
          const [arr, s, g] = seg(k);
          if (oculto?.[g]) continue;
          const t = masCerca(arr[s]!, arr[s + 1]!, arr[s + 2]!, arr[s + 3]!, x, y);
          const px = arr[s]! + (arr[s + 2]! - arr[s]!) * t;
          const py = arr[s + 1]! + (arr[s + 3]! - arr[s + 1]!) * t;
          const d = Math.hypot(px - x, py - y);
          if (d <= radio) cerca.push({ k, d, px, py });
        }
      }

    // 1. Extremos, vértices y centros (los da el lector).
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = i + nx * j;
        for (let q = pts.inicio[c]!; q < pts.inicio[c + 1]!; q++) {
          const p = pts.datos[q]!;
          if (oculto?.[f.grupoPuntos[p]!]) continue;
          probar(f.puntos[2 * p]!, f.puntos[2 * p + 1]!, TIPO_PUNTO[f.tipoPuntos[p]!] ?? 'extremo');
        }
      }
    if (cerca.length) {
      cerca.sort((a, b) => a.d - b.d);
      const unos = cerca.slice(0, TOPE_CRUCES);
      // 2. Los cruces de los trazos de alrededor.
      for (let a = 0; a < unos.length; a++) {
        const [A, sa] = seg(unos[a]!.k);
        const ax = A[sa]!;
        const ay = A[sa + 1]!;
        const adx = A[sa + 2]! - ax;
        const ady = A[sa + 3]! - ay;
        for (let b = a + 1; b < unos.length; b++) {
          const [B, sb] = seg(unos[b]!.k);
          const bdx = B[sb + 2]! - B[sb]!;
          const bdy = B[sb + 3]! - B[sb + 1]!;
          const den = adx * bdy - ady * bdx;
          if (Math.abs(den) < 1e-12 * (Math.hypot(adx, ady) * Math.hypot(bdx, bdy) || 1)) continue;
          const ex = B[sb]! - ax;
          const ey = B[sb + 1]! - ay;
          const t = (ex * bdy - ey * bdx) / den;
          const u = (ex * ady - ey * adx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          // Dos tramos que se tocan por sus puntas no se cruzan: es un vértice (que
          // ya está entre los puntos) o la unión de dos cuerdas de una curva.
          const punta = (v: number) => v < 1e-9 || v > 1 - 1e-9;
          if (punta(t) && punta(u)) continue;
          probar(ax + adx * t, ay + ady * t, 'cruce');
        }
      }
      // 3. El punto medio de las rectas (el de los arcos ya viene con los puntos).
      for (const c of unos) {
        if (c.k >= nL) continue;
        const [A, s] = seg(c.k);
        probar((A[s]! + A[s + 2]!) / 2, (A[s + 1]! + A[s + 3]!) / 2, 'medio');
      }
      // 4. Si no hay nada mejor, el punto más cercano del trazo más cercano.
      if (!mejor.p) return { x: cerca[0]!.px, y: cerca[0]!.py, tipo: 'cerca' };
    }
    return mejor.p;
  };
}
