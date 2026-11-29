/* ===========================================================================
   core/cadSombreado — los contornos de un sombreado (HATCH) de un DXF o un DWG.
   ---------------------------------------------------------------------------
   Una superficie que solo está sombreada (el falso techo de un baño) no tiene
   polilínea que medir: su área está en los contornos del sombreado. Aquí se
   leen de los pares del HATCH (los del DXF, que es también como los da el
   lector de DWG) y se pasan a polígonos:

     · un contorno de polilínea, con sus arcos (bulges);
     · un contorno de aristas: líneas, arcos, arcos de elipse y splines, que
       se encadenan por sus extremos.

   El área es la de los contornos según el estilo del sombreado: con el normal,
   un contorno dentro de otro es un hueco y uno dentro del hueco vuelve a
   contar (par e impar); con «el exterior», solo los de fuera y sus huecos; con
   «ignorar», solo los de fuera.

   Puro: corre en la app y en el agente.
   =========================================================================== */
import { puntoSpline } from '../vendor/cad/dxf/aplanar';
import type { Entidad } from '../vendor/cad/dxf/lector';

export type Pt = [number, number];

export interface ContornosSombreado {
  /** Cada contorno, cerrado (sin repetir el primer punto), en el sistema del HATCH. */
  contornos: Pt[][];
  /** 0 normal (par e impar), 1 exterior, 2 ignorar islas. */
  estilo: number;
}

/** Tramos por vuelta al partir un arco (como `cadDibujo`). */
const POR_VUELTA = 360;
const MUESTRAS_SPLINE = 16;
const TOPE_PUNTOS = 200_000;

class Lector {
  i: number;
  constructor(
    private readonly e: Entidad,
    desde: number,
  ) {
    this.i = desde;
  }
  get codigo(): number | undefined {
    return this.e.codigos[this.i];
  }
  /** El valor de `c`, si es el siguiente; si no, `def` (y no avanza). */
  num(c: number, def?: number): number {
    if (this.e.codigos[this.i] === c) {
      const v = Number.parseFloat(this.e.valores[this.i++]!);
      if (Number.isFinite(v)) return v;
      throw new SinContorno();
    }
    if (def === undefined) throw new SinContorno();
    return def;
  }
  pt(c: number): Pt {
    return [this.num(c), this.num(c + 10)];
  }
}

class SinContorno extends Error {}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Los puntos de un arco de `r` centrado en c, de a0 a a1 (rad), antihorario si `ccw`. */
function arco(
  c: Pt,
  r: number,
  a0: number,
  a1: number,
  ccw: boolean,
  elipse?: { eje: Pt; razon: number },
): Pt[] {
  let barrido = ccw ? a1 - a0 : a0 - a1;
  barrido = ((barrido % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (barrido < 1e-12) barrido = 2 * Math.PI;
  const n = Math.max(2, Math.ceil((barrido / (2 * Math.PI)) * POR_VUELTA));
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const a = a0 + ((ccw ? 1 : -1) * (barrido * k)) / n;
    if (elipse) {
      const [mx, my] = elipse.eje;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      out.push([
        c[0] + mx * cos - elipse.razon * my * sin,
        c[1] + my * cos + elipse.razon * mx * sin,
      ]);
    } else out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return out;
}

/** Los puntos intermedios del arco de bulge `b` entre p y q (sin los extremos). */
function bulge(p: Pt, q: Pt, b: number): Pt[] {
  const ang = 4 * Math.atan(b);
  const cx = q[0] - p[0];
  const cy = q[1] - p[1];
  const cuerda = Math.hypot(cx, cy);
  if (cuerda === 0 || ang === 0) return [];
  const r = cuerda / (2 * Math.sin(Math.abs(ang) / 2));
  const h =
    Math.sqrt(Math.max(0, r * r - (cuerda / 2) ** 2)) * (Math.abs(b) > 1 ? -1 : 1) * Math.sign(b);
  const ox = (p[0] + q[0]) / 2 - (cy / cuerda) * h;
  const oy = (p[1] + q[1]) / 2 + (cx / cuerda) * h;
  const a0 = Math.atan2(p[1] - oy, p[0] - ox);
  const n = Math.max(2, Math.ceil((Math.abs(ang) / (2 * Math.PI)) * POR_VUELTA));
  const out: Pt[] = [];
  for (let k = 1; k < n; k++) {
    const a = a0 + (ang * k) / n;
    out.push([ox + r * Math.cos(a), oy + r * Math.sin(a)]);
  }
  return out;
}

/** Una arista: sus posibles trazados (un arco horario puede venir de dos maneras). */
type Arista = Pt[][];

function leerArista(l: Lector): Arista {
  const tipo = l.num(72);
  switch (tipo) {
    case 1:
      return [[l.pt(10), l.pt(11)]];
    case 2: {
      const c = l.pt(10);
      const r = l.num(40);
      const a0 = (l.num(50) * Math.PI) / 180;
      const a1 = (l.num(51) * Math.PI) / 180;
      const ccw = l.num(73, 1) !== 0;
      if (!(r > 0)) throw new SinContorno();
      // Horario: AutoCAD guarda los ángulos cambiados de signo. Por si no, también tal cual;
      // se queda el que encaja con sus vecinas.
      return ccw
        ? [arco(c, r, a0, a1, true)]
        : [arco(c, r, -a0, -a1, false), arco(c, r, a0, a1, false)];
    }
    case 3: {
      const c = l.pt(10);
      const eje = l.pt(11);
      const razon = l.num(40);
      const a0 = (l.num(50) * Math.PI) / 180;
      const a1 = (l.num(51) * Math.PI) / 180;
      const ccw = l.num(73, 1) !== 0;
      const el = { eje, razon };
      return ccw
        ? [arco(c, 0, a0, a1, true, el)]
        : [arco(c, 0, -a0, -a1, false, el), arco(c, 0, a0, a1, false, el)];
    }
    case 4: {
      const grado = l.num(94);
      const racional = l.num(73, 0) !== 0;
      l.num(74, 0);
      const nNudos = l.num(95);
      const nCtrl = l.num(96);
      if (nNudos < 0 || nCtrl < 0 || nNudos + nCtrl > TOPE_PUNTOS) throw new SinContorno();
      const nudos: number[] = [];
      for (let k = 0; k < nNudos; k++) nudos.push(l.num(40));
      const ctrl: [number, number, number][] = [];
      const pesos: number[] = [];
      for (let k = 0; k < nCtrl; k++) {
        const p = l.pt(10);
        ctrl.push([p[0], p[1], 0]);
        pesos.push(racional ? l.num(42, 1) : 1);
      }
      // Desde 2010, sus puntos de ajuste (97). El 97 que cierra el contorno es otro: se distingue
      // por lo que le sigue.
      const ajuste: Pt[] = [];
      if (l.codigo === 97) {
        const valor = l.num(97);
        const sigue = l.codigo as number | undefined; // ya ha avanzado
        const esAjuste = valor > 0 ? sigue === 11 : sigue === 97 || sigue === 72;
        if (!esAjuste)
          l.i--; // era el de los objetos del contorno
        else {
          for (let k = 0; k < valor; k++) ajuste.push(l.pt(11));
          if (valor > 0) {
            l.num(12, 0);
            l.num(22, 0);
            l.num(13, 0);
            l.num(23, 0);
          }
        }
      }
      if (ctrl.length > grado && nudos.length === ctrl.length + grado + 1) {
        const ps: Pt[] = [];
        const w = pesos.some((x) => x !== 1) ? pesos : null;
        for (let k = grado; k < ctrl.length; k++) {
          const u0 = nudos[k]!;
          const u1 = nudos[k + 1]!;
          if (!(u1 > u0)) continue;
          for (let j = 0; j < MUESTRAS_SPLINE; j++) {
            const q = puntoSpline(grado, nudos, ctrl, w, u0 + ((u1 - u0) * j) / MUESTRAS_SPLINE);
            ps.push([q[0], q[1]]);
          }
        }
        const q = puntoSpline(grado, nudos, ctrl, w, nudos[ctrl.length]!);
        ps.push([q[0], q[1]]);
        return [ps];
      }
      if (ajuste.length >= 2) return [ajuste];
      throw new SinContorno();
    }
    default:
      throw new SinContorno();
  }
}

/** Encadena las aristas por sus extremos: elige el trazado de cada una y su sentido. */
function encadenar(aristas: Arista[]): Pt[] {
  const extremos = (a: Arista): Pt[] => a.flatMap((t) => [t[0]!, t[t.length - 1]!]);
  const cerca = (p: Pt, ps: Pt[]) => (ps.length ? Math.min(...ps.map((q) => dist(p, q))) : 0);
  // El trazado de cada arista: el que mejor encaja con los extremos de sus vecinas.
  const elegidos = aristas.map((a, i) => {
    if (a.length === 1) return a[0]!;
    const vecinas = [
      ...extremos(aristas[(i - 1 + aristas.length) % aristas.length]!),
      ...extremos(aristas[(i + 1) % aristas.length]!),
    ];
    const error = (t: Pt[]) => cerca(t[0]!, vecinas) + cerca(t[t.length - 1]!, vecinas);
    return a.reduce((m, t) => (error(t) < error(m) ? t : m));
  });
  const out: Pt[] = [];
  let fin: Pt | null = null;
  elegidos.forEach((t0, i) => {
    let t = t0;
    if (fin === null) {
      // La primera, en el sentido que la une con la segunda.
      const sig = elegidos[i + 1];
      if (sig) {
        const ext = [sig[0]!, sig[sig.length - 1]!];
        if (cerca(t[0]!, ext) < cerca(t[t.length - 1]!, ext)) t = [...t].reverse();
      }
    } else if (dist(t[t.length - 1]!, fin) < dist(t[0]!, fin)) t = [...t].reverse();
    for (const p of t) if (!out.length || dist(out[out.length - 1]!, p) > 0) out.push(p);
    fin = t[t.length - 1]!;
  });
  if (out.length > 1 && dist(out[0]!, out[out.length - 1]!) < 1e-9) out.pop();
  return out;
}

/** Los contornos de un HATCH, o `null` si no se entienden. */
export function contornosSombreado(e: Entidad): ContornosSombreado | null {
  const i91 = e.codigos.indexOf(91);
  if (i91 < 0) return null;
  try {
    const l = new Lector(e, i91);
    const n = l.num(91);
    if (!(n >= 0) || n > 10_000) return null;
    const contornos: Pt[][] = [];
    let total = 0;
    for (let c = 0; c < n; c++) {
      const banderas = l.num(92);
      let ps: Pt[];
      if (banderas & 2) {
        const conBulge = l.num(72, 0) !== 0;
        l.num(73, 1);
        const nv = l.num(93);
        if (nv < 0 || nv > TOPE_PUNTOS) return null;
        const vs: { p: Pt; b: number }[] = [];
        for (let k = 0; k < nv; k++) {
          const p = l.pt(10);
          // El 42 puede faltar aunque diga que hay bulges.
          const b = conBulge || l.codigo === 42 ? l.num(42, 0) : 0;
          vs.push({ p, b });
        }
        if (vs.length > 1 && dist(vs[0]!.p, vs[vs.length - 1]!.p) < 1e-9) vs.pop();
        ps = [];
        vs.forEach((v, k) => {
          ps.push(v.p);
          if (v.b !== 0) ps.push(...bulge(v.p, vs[(k + 1) % vs.length]!.p, v.b));
        });
      } else {
        const na = l.num(93);
        if (na < 0 || na > TOPE_PUNTOS) return null;
        const aristas: Arista[] = [];
        for (let k = 0; k < na; k++) aristas.push(leerArista(l));
        ps = encadenar(aristas);
      }
      // Los objetos de los que sale el contorno.
      const nObj = l.codigo === 97 ? l.num(97) : 0;
      for (let k = 0; k < nObj && l.codigo === 330; k++) l.i++;
      total += ps.length;
      if (total > TOPE_PUNTOS) return null;
      if (ps.length >= 3) contornos.push(ps);
    }
    const estilo = l.codigo === 75 ? l.num(75) : 0;
    return { contornos, estilo };
  } catch (err) {
    if (err instanceof SinContorno) return null;
    throw err;
  }
}

/** Área (sin signo) y perímetro de un polígono cerrado. */
export function areaPerimetro(ps: readonly Pt[]): { area: number; perimetro: number } {
  let a = 0;
  let p = 0;
  const [x0, y0] = ps[0]!;
  for (let k = 0; k < ps.length; k++) {
    const u = ps[k]!;
    const v = ps[(k + 1) % ps.length]!;
    a += (u[0] - x0) * (v[1] - y0) - (v[0] - x0) * (u[1] - y0);
    p += dist(u, v);
  }
  return { area: Math.abs(a) / 2, perimetro: p };
}

function dentro(ps: readonly Pt[], x: number, y: number): boolean {
  let d = false;
  for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) {
    const [xi, yi] = ps[i]!;
    const [xj, yj] = ps[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

/** La caja de un contorno. */
function cajaDe(ps: readonly Pt[]): [number, number, number, number] {
  let c: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ps)
    c = [Math.min(c[0], x), Math.min(c[1], y), Math.max(c[2], x), Math.max(c[3], y)];
  return c;
}

/**
 * Sin los contornos repetidos: AutoCAD guarda a veces una isla dos veces (con
 * el punto de cierre o sin él), y el par e impar la restaría dos veces.
 */
function sinRepetir(contornos: readonly Pt[][]): Pt[][] {
  const vistos: { caja: [number, number, number, number]; area: number }[] = [];
  return contornos.filter((ps) => {
    const caja = cajaDe(ps);
    const { area } = areaPerimetro(ps);
    const t = 1e-6 * Math.max(caja[2] - caja[0], caja[3] - caja[1], 1e-9);
    const igual = vistos.some(
      (v) =>
        v.caja.every((x, i) => Math.abs(x - caja[i]!) <= t) &&
        Math.abs(v.area - area) <= 1e-6 * Math.max(area, 1e-12),
    );
    if (!igual) vistos.push({ caja, area });
    return !igual;
  });
}

/**
 * El área sombreada de unos contornos (ya en el dibujo) con su estilo: cada
 * contorno suma o resta según en cuántos otros está.
 */
export function areaSombreada(todos: readonly Pt[][], estilo: number): number {
  const contornos = sinRepetir(todos);
  const medidas = contornos.map(areaPerimetro);
  let total = 0;
  contornos.forEach((ps, i) => {
    const a = medidas[i]!.area;
    // Un punto del contorno que no esté en el borde de los otros: el medio de su primer lado.
    const x = (ps[0]![0] + ps[1]![0]) / 2;
    const y = (ps[0]![1] + ps[1]![1]) / 2;
    let prof = 0;
    contornos.forEach((otro, j) => {
      if (j !== i && medidas[j]!.area > a && dentro(otro, x, y)) prof++;
    });
    if (estilo === 2 && prof > 0) return;
    if (estilo === 1 && prof > 1) return;
    total += prof % 2 === 0 ? a : -a;
  });
  return Math.max(0, total);
}
