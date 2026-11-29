/* ===========================================================================
   core/cadEjes — los tabiques por su eje: las dos caras de cada muro, emparejadas.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md, «Tabiques por tipo»)

   En planta un tabique son dos líneas paralelas, una por cara. La longitud de
   la capa las suma las dos (el doble), y en una misma capa conviven tabiques
   de varios espesores (tabicón, medio pie, trasdosados) que son partidas
   distintas. Aquí se empareja cada cara con la paralela más cercana de su lado:

   · el tramo que comparten es el tabique, y su eje va por en medio;
   · la distancia entre las dos es el espesor, que dice el tipo;
   · una cara más cerca que `min` (un enlucido, una línea repetida) tapa lo que
     haya detrás: no se empareja por encima de ella;
   · el eje se alarga hasta el del tabique con el que se encuentra (la esquina,
     la T), para no perder medio espesor en cada encuentro.

   Las puertas cortan las caras: el hueco no tiene pareja y no cuenta. Tres
   paralelas seguidas son dos tabiques pegados (un tabique y su trasdosado).

   Puro y en unidades de dibujo: quien llama pasa `min` y `max` ya convertidos.
   =========================================================================== */

/** Una cara posible: una línea o una polilínea (abierta o cerrada). */
export interface Cara {
  id: string;
  hoja: number;
  capa: string;
  /** Vértices x0 y0 x1 y1 … */
  pts: readonly number[];
  cerrada: boolean;
}

/** Un tabique: el tramo que comparten dos caras, por su eje. */
export interface Tabique {
  /** Las dos caras (sus ids): `a` es la de abajo de su normal, `b` la de arriba. */
  a: string;
  b: string;
  hoja: number;
  capa: string;
  /** Distancia entre las caras, unidades de dibujo. */
  espesor: number;
  /** Sus tramos de eje (uno por trozo, si las puertas lo cortan): x0 y0 x1 y1. */
  tramos: [number, number, number, number][];
  /** La suma de los tramos, unidades de dibujo. */
  longitud: number;
}

export interface OpcionesEjes {
  /** Espesor mínimo y máximo, unidades de dibujo. */
  min: number;
  max: number;
  /** Paralelas: hasta este ángulo, radianes (por defecto medio grado). */
  angulo?: number;
  /** A cinta corrida: los huecos de paso de hasta esto (unidades de dibujo)
   *  entre dos tramos del mismo eje y espesor cuentan como tabique. */
  hueco?: number;
}

export interface Ejes {
  tabiques: Tabique[];
  /** Lo que no tiene pareja (en tramos de más de `max`): unidades de dibujo. */
  sinPareja: number;
  /** Con `hueco`: los huecos que se han contado, y cuánto suman (unidades de dibujo). */
  huecos?: { n: number; longitud: number };
}

interface Seg {
  cara: Cara;
  x0: number;
  y0: number;
  ux: number;
  uy: number;
  len: number;
  /** Ángulo, en (−tol, π − tol]. */
  th: number;
}

interface Candidato {
  otro: Seg;
  d: number;
  s0: number;
  s1: number;
}

const ANGULO = (0.5 * Math.PI) / 180;

/** Los tramos de las caras, todos en el mismo sentido (ángulo en (−tol, π − tol]):
 *  así «a la izquierda» es lo mismo para dos paralelas, se dibujaran como se dibujaran. */
function segmentos(caras: readonly Cara[], minLen: number, tol: number): Seg[] {
  const out: Seg[] = [];
  for (const c of caras) {
    const n = c.pts.length / 2;
    const tramos = c.cerrada ? n : n - 1;
    for (let i = 0; i < tramos; i++) {
      const j = (i + 1) % n;
      let x0 = c.pts[2 * i]!;
      let y0 = c.pts[2 * i + 1]!;
      let dx = c.pts[2 * j]! - x0;
      let dy = c.pts[2 * j + 1]! - y0;
      const len = Math.hypot(dx, dy);
      if (!(len > minLen)) continue;
      let th = Math.atan2(dy, dx);
      const girar = th <= -tol || th > Math.PI - tol;
      if (girar) {
        x0 += dx;
        y0 += dy;
        dx = -dx;
        dy = -dy;
        th = Math.atan2(dy, dx);
      }
      out.push({ cara: c, x0, y0, ux: dx / len, uy: dy / len, len, th });
    }
  }
  return out;
}

/** Restar [a, b] de una lista de intervalos ordenados. */
function restar(iv: [number, number][], a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, y] of iv) {
    if (b <= x || a >= y) out.push([x, y]);
    else {
      if (a > x) out.push([x, a]);
      if (b < y) out.push([b, y]);
    }
  }
  return out;
}

const cortar = (iv: [number, number][], a: number, b: number): [number, number][] =>
  iv.flatMap(([x, y]) => {
    const p = Math.max(x, a);
    const q = Math.min(y, b);
    return q > p ? [[p, q] as [number, number]] : [];
  });

/**
 * Empareja las caras y da los tabiques. Solo se emparejan caras de la misma
 * hoja; el espesor que se filtre después (`espesor` en la consulta) no cambia
 * qué cara va con cuál.
 */
export function ejesDeTabiques(caras: readonly Cara[], o: OpcionesEjes): Ejes {
  const tolA = o.angulo ?? ANGULO;
  const igual = o.min * 0.05; // más cerca: la misma línea, repetida o partida
  const corto = o.min * 0.1;
  const porHoja = new Map<number, Seg[]>();
  for (const s of segmentos(caras, corto, tolA)) {
    const l = porHoja.get(s.cara.hoja) ?? [];
    l.push(s);
    porHoja.set(s.cara.hoja, l);
  }

  // Lo que cada segmento tiene enfrente, por su lado izquierdo (+n) y lo que lo cubre.
  const delante = new Map<Seg, Candidato[]>();
  const cubierto = new Map<Seg, [number, number][]>();
  const emparejar = (a: Seg, b: Seg) => {
    // Normal de a; b tiene que estar a su izquierda.
    const nx = -a.uy;
    const ny = a.ux;
    const mx = b.x0 + (b.ux * b.len) / 2;
    const my = b.y0 + (b.uy * b.len) / 2;
    const d = (mx - a.x0) * nx + (my - a.y0) * ny;
    if (d <= igual || d > o.max) return;
    const p = (b.x0 - a.x0) * a.ux + (b.y0 - a.y0) * a.uy;
    const q = (b.x0 + b.ux * b.len - a.x0) * a.ux + (b.y0 + b.uy * b.len - a.y0) * a.uy;
    const s0 = Math.max(0, Math.min(p, q));
    const s1 = Math.min(a.len, Math.max(p, q));
    if (s1 - s0 <= corto) return;
    const l = delante.get(a) ?? [];
    l.push({ otro: b, d, s0, s1 });
    delante.set(a, l);
  };
  for (const segs of porHoja.values()) {
    segs.sort((p, q) => p.th - q.th);
    const n = segs.length;
    for (let i = 0; i < n; i++) {
      const a = segs[i]!;
      // Las paralelas: las de ángulo parecido (todas van en el mismo sentido).
      for (let j = i + 1; j < n && segs[j]!.th - a.th <= tolA; j++) {
        emparejar(a, segs[j]!);
        emparejar(segs[j]!, a);
      }
    }
  }

  // Cada cara, con la más cercana de su lado izquierdo, tramo a tramo.
  interface Trozo {
    a: Seg;
    b: Seg;
    d: number;
    s0: number;
    s1: number;
  }
  const trozos: Trozo[] = [];
  const cubrir = (s: Seg, a: number, b: number) => {
    const l = cubierto.get(s) ?? [];
    l.push([a, b]);
    cubierto.set(s, l);
  };
  for (const [a, cands] of delante) {
    cands.sort((p, q) => p.d - q.d);
    let libre: [number, number][] = [[0, a.len]];
    for (const c of cands) {
      if (!libre.length) break;
      const tocan = cortar(libre, c.s0, c.s1);
      if (!tocan.length) continue;
      libre = restar(libre, c.s0, c.s1);
      if (c.d < o.min) continue; // la tapa una línea pegada
      for (const [s0, s1] of tocan) {
        if (s1 - s0 <= corto) continue;
        trozos.push({ a, b: c.otro, d: c.d, s0, s1 });
        cubrir(a, s0, s1);
        // En b, lo mismo: su proyección.
        const b = c.otro;
        const pr = (s: number) => (a.x0 + a.ux * s - b.x0) * b.ux + (a.y0 + a.uy * s - b.y0) * b.uy;
        const t0 = pr(s0);
        const t1 = pr(s1);
        cubrir(b, Math.min(t0, t1), Math.max(t0, t1));
      }
    }
  }

  // Lo que queda sin pareja, en tramos largos (los remates de las puertas no cuentan).
  let sinPareja = 0;
  for (const segs of porHoja.values())
    for (const s of segs) {
      let libre: [number, number][] = [[0, s.len]];
      for (const [p, q] of cubierto.get(s) ?? []) libre = restar(libre, p, q);
      for (const [p, q] of libre) if (q - p > o.max) sinPareja += q - p;
    }

  // Los tramos de eje, y cada pareja de caras un tabique.
  interface Tramo {
    t: Tabique;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    ux: number;
    uy: number;
    esp: number;
  }
  const porPareja = new Map<string, Tabique>();
  const tramos: Tramo[] = [];
  for (const z of trozos) {
    const { a } = z;
    const nx = -a.uy;
    const ny = a.ux;
    const h = z.d / 2;
    const x0 = a.x0 + a.ux * z.s0 + nx * h;
    const y0 = a.y0 + a.uy * z.s0 + ny * h;
    const x1 = a.x0 + a.ux * z.s1 + nx * h;
    const y1 = a.y0 + a.uy * z.s1 + ny * h;
    // Dos polilíneas pueden compartir tramos de espesores distintos (dos L
    // desfasadas): cada espesor es otro tabique.
    const clave = `${a.cara.id}\u0000${z.b.cara.id}\u0000${Math.round(z.d / (2 * igual))}`;
    let t = porPareja.get(clave);
    if (!t) {
      t = {
        a: a.cara.id,
        b: z.b.cara.id,
        hoja: a.cara.hoja,
        capa: a.cara.capa,
        espesor: z.d,
        tramos: [],
        longitud: 0,
      };
      porPareja.set(clave, t);
    }
    tramos.push({ t, x0, y0, x1, y1, ux: a.ux, uy: a.uy, esp: z.d });
  }

  // Los encuentros: cada extremo del eje, hasta el eje del otro tabique.
  const SENO_MIN = Math.sin((30 * Math.PI) / 180);
  for (const m of tramos) {
    for (const fin of [0, 1] as const) {
      const ex = fin ? m.x1 : m.x0;
      const ey = fin ? m.y1 : m.y0;
      const vx = fin ? m.ux : -m.ux;
      const vy = fin ? m.uy : -m.uy;
      let mejor = Infinity;
      for (const o2 of tramos) {
        if (o2 === m || o2.t.hoja !== m.t.hoja) continue;
        const sen = vx * o2.uy - vy * o2.ux;
        if (Math.abs(sen) < SENO_MIN) continue;
        // E + λ·v sobre la recta de o2: λ = ((P − E) × u2) / (v × u2).
        const lam = ((o2.x0 - ex) * o2.uy - (o2.y0 - ey) * o2.ux) / sen;
        const tope = (o2.esp / 2 + Math.min(o2.esp, m.esp) / 4) / Math.abs(sen);
        if (!(lam > 1e-9 && lam <= tope)) continue;
        // El punto tiene que caer en el eje de o2, o a medio espesor de sus extremos.
        const xx = ex + vx * lam;
        const yy = ey + vy * lam;
        const l2 = Math.hypot(o2.x1 - o2.x0, o2.y1 - o2.y0);
        const t2 = (xx - o2.x0) * o2.ux + (yy - o2.y0) * o2.uy;
        const holgura = (m.esp / 2 + Math.min(o2.esp, m.esp) / 4) / Math.abs(sen);
        if (t2 < -holgura || t2 > l2 + holgura) continue;
        if (lam < mejor) mejor = lam;
      }
      if (mejor < Infinity) {
        if (fin) {
          m.x1 = ex + vx * mejor;
          m.y1 = ey + vy * mejor;
        } else {
          m.x0 = ex + vx * mejor;
          m.y0 = ey + vy * mejor;
        }
      }
    }
  }
  for (const m of tramos) {
    m.t.tramos.push([m.x0, m.y0, m.x1, m.y1]);
    m.t.longitud += Math.hypot(m.x1 - m.x0, m.y1 - m.y0);
  }
  const huecos =
    o.hueco !== undefined && o.hueco > 0 ? cintaCorrida(tramos, o.hueco, tolA) : undefined;
  return { tabiques: [...porPareja.values()], sinPareja, ...(huecos ? { huecos } : {}) };
}

/**
 * A cinta corrida: en cada eje (los tramos de un mismo espesor en línea), los
 * huecos de hasta `hueco` entre un tramo y el siguiente se suman al tabique del
 * primero, como un tramo más. Lo que se solapa (los encuentros) no se suma dos veces.
 */
function cintaCorrida(
  tramos: readonly {
    t: Tabique;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    ux: number;
    uy: number;
    esp: number;
  }[],
  hueco: number,
  tolA: number,
): { n: number; longitud: number } {
  const usados = new Set<number>();
  let n = 0;
  let longitud = 0;
  for (let i = 0; i < tramos.length; i++) {
    if (usados.has(i)) continue;
    const a = tramos[i]!;
    // Los de su eje: paralelos, en su recta y del mismo espesor.
    const deEje = [i];
    usados.add(i);
    const tolD = Math.max(a.esp * 0.25, 1e-9);
    for (let j = i + 1; j < tramos.length; j++) {
      if (usados.has(j)) continue;
      const b = tramos[j]!;
      if (b.t.hoja !== a.t.hoja || Math.abs(b.esp - a.esp) > tolD) continue;
      if (Math.abs(a.ux * b.uy - a.uy * b.ux) > Math.sin(tolA)) continue;
      const d = Math.abs((b.x0 - a.x0) * -a.uy + (b.y0 - a.y0) * a.ux);
      if (d > tolD) continue;
      deEje.push(j);
      usados.add(j);
    }
    if (deEje.length < 2) continue;
    const pr = (x: number, y: number) => (x - a.x0) * a.ux + (y - a.y0) * a.uy;
    const iv = deEje
      .map((k) => {
        const m = tramos[k]!;
        const p = pr(m.x0, m.y0);
        const q = pr(m.x1, m.y1);
        return { p: Math.min(p, q), q: Math.max(p, q), m };
      })
      .sort((x, y) => x.p - y.p);
    let fin = iv[0]!;
    for (const x of iv.slice(1)) {
      const g = x.p - fin.q;
      if (g > 0 && g <= hueco) {
        const t = fin.m.t;
        const ax = a.x0 + a.ux * fin.q;
        const ay = a.y0 + a.uy * fin.q;
        t.tramos.push([ax, ay, ax + a.ux * g, ay + a.uy * g]);
        t.longitud += g;
        n++;
        longitud += g;
      }
      if (x.q > fin.q) fin = x;
    }
  }
  return { n, longitud };
}
