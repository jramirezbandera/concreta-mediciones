/* ===========================================================================
   core/cadDibujo — un DWG o un DXF, listo para medir.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §4, B1; docs/spike/04-e0-dwg-reales.md)

   El lector (`vendor/cad`) da las entidades con sus pares de DXF. Aquí se saca
   lo que hace falta para contar y medir:

   · las referencias externas, fundidas en el dibujo (`fundirXrefs`);
   · cada bloque insertado, también los anidados, situado por el centro de su
     geometría y no por su punto de inserción (hay bloques con el punto base a
     kilómetros de su dibujo);
   · cada línea, arco, círculo y polilínea con su longitud y, si cierra, su área;
   · los textos y las cotas, con su posición;
   · las hojas: los marcos del dibujo, con su título;
   · las unidades, por el tamaño de los marcos o de las cotas (`$INSUNITS` no
     vale: en los planos reales es 0 o dice milímetros en dibujos en metros).

   Puro: no lee ficheros. Las medidas van en unidades de dibujo; `unidades`
   dice cuántos metros son.
   =========================================================================== */
import type { Caja } from './cadConsulta';
import { aplanarDxf, type DibujoDxf } from '../vendor/cad/dxf/aplanar';
import { areaPerimetro, areaSombreada, contornosSombreado } from './cadSombreado';
import { num, texto, tiene, type Bloque, type Dxf, type Entidad } from '../vendor/cad/dxf/lector';

/* ---- tipos -------------------------------------------------------------- */

export type { Caja };

/** SOMBREADO: un HATCH. Solo se mide si la consulta lo pide (`sombreados`). */
export type ClaseCad = 'INSERT' | 'LINE' | 'ARC' | 'CIRCLE' | 'POLILINEA' | 'SOMBREADO';

export interface ElementoCad {
  /** Los handles de los INSERT que lo contienen y el suyo: «A96A0/1B3». */
  id: string;
  clase: ClaseCad;
  /** La capa efectiva: la «0» de dentro de un bloque toma la de su inserción. */
  capa: string;
  /** El centro de su geometría. */
  x: number;
  y: number;
  caja: Caja;
  /** 0 = está en el espacio modelo; 1 = dentro de un bloque insertado; … */
  nivel: number;
  /** El bloque más exterior que lo contiene, sin contar las referencias externas
   *  ('' = está en el espacio modelo o en una referencia externa). */
  contenedor: string;
  /** 1…n; 0 = fuera de toda hoja. */
  hoja: number;
  /** INSERT: el nombre del bloque y sus atributos. */
  bloque?: string;
  atributos?: Record<string, string>;
  /** Trazos: longitud y, si cierra, área. En unidades de dibujo. Un sombreado:
   *  el perímetro de sus contornos y su área sombreada (sin los huecos). */
  longitud?: number;
  cerrada?: boolean;
  area?: number;
  /** POLILINEA cerrada: sus vértices (los arcos, en tramos), x0 y0 x1 y1…
   *  SOMBREADO: los de su contorno mayor. */
  pts?: number[];
  /** LINE y POLILINEA abierta: sus vértices, x0 y0 x1 y1… (los arcos, en tramos).
   *  Para emparejar las caras de los tabiques (`core/cadEjes`). */
  recorrido?: number[];
  /** SOMBREADO: el nombre de su patrón («SOLID», «ANSI31», «AR-HBONE»). */
  patron?: string;
  /** POLILINEA cerrada: es un rectángulo recto. */
  rect?: boolean;
  /** Su dibujo, x0 y0 x1 y1… (los arcos, en tramos). Solo si se pide
   *  (`trazos`): lo usa el visor para marcar lo que se midió. */
  trazo?: number[];
}

export interface TextoCad {
  texto: string;
  x: number;
  y: number;
  altura: number;
  capa: string;
  hoja: number;
}

export interface CotaCad {
  id: string;
  capa: string;
  /** Lo que mide (código 42), en unidades de dibujo. */
  medida: number;
  x: number;
  y: number;
  hoja: number;
}

export interface HojaCad {
  n: number;
  caja: Caja;
  /** Los textos más altos de la hoja que no se repiten en las demás. */
  titulo: string[];
  capa: string;
}

export type UnidadCad = 'm' | 'cm' | 'mm';

export interface UnidadesCad {
  unidad: UnidadCad;
  /** Metros por unidad de dibujo. */
  aMetros: number;
  /** De dónde sale. */
  motivo: string;
  /** false: es una suposición por el tamaño; hay que decírselo al técnico. */
  seguro: boolean;
}

export interface DibujoCad {
  version: string | null;
  insunits: number | null;
  unidades: UnidadesCad;
  extension: Caja | null;
  elementos: ElementoCad[];
  textos: TextoCad[];
  cotas: CotaCad[];
  hojas: HojaCad[];
  /** Los bloques insertados que no tienen definición: referencias externas. */
  xrefs: { nombre: string; cargada: boolean }[];
  /** Entidades que no se miden, por tipo (HATCH, ELLIPSE, SPLINE…). */
  noLeido: Record<string, number>;
  avisos: string[];
}

/* ---- referencias externas ----------------------------------------------- */

/** Los bloques que se insertan y no tienen definición (en el modelo o en otro bloque). */
export function bloquesQueFaltan(dxf: Dxf): string[] {
  const faltan = new Set<string>();
  const mirar = (ents: readonly Entidad[]) => {
    for (const e of ents)
      if (e.tipo === 'INSERT') {
        const n = texto(e, 2);
        if (n && !dxf.bloques.has(n)) faltan.add(n);
      }
  };
  mirar(dxf.entidades);
  for (const b of dxf.bloques.values()) mirar(b.entidades);
  return [...faltan];
}

/** El separador de AutoCAD entre el nombre de la referencia y lo suyo: «00-BASES|formato». */
const SEP_XREF = '|';

/**
 * Funde en `dxf` las referencias externas que `cargar` sepa dar: el espacio modelo de
 * cada una pasa a ser el bloque que faltaba, y sus bloques y sus capas entran con el
 * nombre de la referencia delante («00-BASES|PUERTA»), como en AutoCAD. La capa «0»
 * no se renombra: toma la de la inserción.
 */
export function fundirXrefs(
  dxf: Dxf,
  cargar: (nombre: string) => Dxf | null,
  profundidad = 3,
): { dxf: Dxf; xrefs: { nombre: string; cargada: boolean }[] } {
  const faltan = bloquesQueFaltan(dxf);
  if (!faltan.length) return { dxf, xrefs: [] };
  const bloques = new Map(dxf.bloques);
  const capas = [...dxf.capas];
  const xrefs: { nombre: string; cargada: boolean }[] = [];
  for (const nombre of faltan) {
    let x = profundidad > 0 ? cargar(nombre) : null;
    if (!x) {
      xrefs.push({ nombre, cargada: false });
      continue;
    }
    // Las referencias de la referencia (anidadas), antes de renombrar.
    x = fundirXrefs(x, cargar, profundidad - 1).dxf;
    const pre = (n: string) => `${nombre}${SEP_XREF}${n}`;
    const capa = (c: string) => (c === '0' ? c : pre(c));
    const copiar = (e: Entidad): Entidad => {
      const valores = [...e.valores];
      for (let i = 0; i < e.codigos.length; i++) {
        const c = e.codigos[i];
        if (c === 8) valores[i] = capa(valores[i]!);
        else if (c === 2 && (e.tipo === 'INSERT' || e.tipo === 'DIMENSION'))
          valores[i] = pre(valores[i]!);
      }
      return { ...e, capa: capa(e.capa), valores, hijos: e.hijos?.map(copiar) };
    };
    for (const b of x.bloques.values())
      bloques.set(pre(b.nombre), {
        nombre: pre(b.nombre),
        base: b.base,
        entidades: b.entidades.map(copiar),
      });
    bloques.set(nombre, { nombre, base: [0, 0, 0], entidades: x.entidades.map(copiar) });
    for (const c of x.capas) if (c.nombre !== '0') capas.push({ ...c, nombre: pre(c.nombre) });
    xrefs.push({ nombre, cargada: true });
  }
  return { dxf: { ...dxf, bloques, capas }, xrefs };
}

/* ---- geometría 2D ------------------------------------------------------- */

/** x' = a·x + c·y + e ;  y' = b·x + d·y + f. */
type M2 = readonly [number, number, number, number, number, number];
const ID: M2 = [1, 0, 0, 1, 0, 0];
const ESPEJO: M2 = [-1, 0, 0, 1, 0, 0];
const mul = (m: M2, n: M2): M2 => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const ap = (m: M2, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const det = (m: M2) => m[0] * m[3] - m[1] * m[2];
/** ¿Gira, escala igual en X y en Y, y como mucho hace espejo? Entonces las longitudes escalan todas igual. */
function semejanza(m: M2): boolean {
  const s1 = Math.hypot(m[0], m[1]);
  const s2 = Math.hypot(m[2], m[3]);
  return (
    Math.abs(s1 - s2) <= 1e-9 * Math.max(s1, s2) &&
    Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-9 * s1 * s2
  );
}

const cajaVacia = (): Caja => [Infinity, Infinity, -Infinity, -Infinity];
const hayCaja = (c: Caja) => c[0] <= c[2] && c[1] <= c[3];
function verPunto(c: Caja, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < c[0]) c[0] = x;
  if (y < c[1]) c[1] = y;
  if (x > c[2]) c[2] = x;
  if (y > c[3]) c[3] = y;
}
function unirCaja(c: Caja, o: Caja): void {
  if (!hayCaja(o)) return;
  verPunto(c, o[0], o[1]);
  verPunto(c, o[2], o[3]);
}
export const dentroDeCaja = (c: Caja, x: number, y: number) =>
  x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3];

/** ¿El punto está dentro del polígono `pts` (x0 y0 x1 y1 …)? */
export function dentroDePoligono(pts: readonly number[], x: number, y: number): boolean {
  let c = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i]!;
    const yi = pts[2 * i + 1]!;
    const xj = pts[2 * j]!;
    const yj = pts[2 * j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

interface Vertice {
  x: number;
  y: number;
  /** Bulge: tan(θ/4) del arco hasta el vértice siguiente; 0 = recto. */
  b: number;
}

/** Los vértices de una LWPOLYLINE: el 42 es del vértice que lo precede y falta si es 0. */
function verticesLw(e: Entidad): Vertice[] {
  const vs: Vertice[] = [];
  for (let i = 0; i < e.codigos.length; i++) {
    const c = e.codigos[i];
    const v = Number.parseFloat(e.valores[i]!);
    if (c === 10) vs.push({ x: v, y: 0, b: 0 });
    else if (c === 20 && vs.length) vs[vs.length - 1]!.y = v;
    else if (c === 42 && vs.length && Number.isFinite(v)) vs[vs.length - 1]!.b = v;
  }
  return vs;
}

/** Puntos intermedios del arco de bulge `b` entre p y q (sin los extremos). */
function teselarBulge(
  p: Vertice,
  q: { x: number; y: number },
  b: number,
  porVuelta: number,
): [number, number][] {
  const ang = 4 * Math.atan(b);
  const cx = q.x - p.x;
  const cy = q.y - p.y;
  const cuerda = Math.hypot(cx, cy);
  if (cuerda === 0 || ang === 0) return [];
  const r = cuerda / (2 * Math.sin(Math.abs(ang) / 2));
  // El centro, a la izquierda de la cuerda si el arco es antihorario (b > 0).
  const h =
    Math.sqrt(Math.max(0, r * r - (cuerda / 2) ** 2)) * (Math.abs(b) > 1 ? -1 : 1) * Math.sign(b);
  const ox = (p.x + q.x) / 2 - (cy / cuerda) * h;
  const oy = (p.y + q.y) / 2 + (cx / cuerda) * h;
  const a0 = Math.atan2(p.y - oy, p.x - ox);
  const n = Math.max(2, Math.ceil((Math.abs(ang) / (2 * Math.PI)) * porVuelta));
  const out: [number, number][] = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + (ang * i) / n;
    out.push([ox + r * Math.cos(a), oy + r * Math.sin(a)]);
  }
  return out;
}

/** Longitud y área con signo de una polilínea con arcos, exactas, en sus coordenadas. */
function medidaExacta(
  vs: readonly Vertice[],
  cerrada: boolean,
): { longitud: number; area: number } {
  const n = vs.length;
  const tramos = cerrada ? n : n - 1;
  let longitud = 0;
  let area = 0;
  for (let i = 0; i < tramos; i++) {
    const p = vs[i]!;
    const q = vs[(i + 1) % n]!;
    const cuerda = Math.hypot(q.x - p.x, q.y - p.y);
    area += (p.x * q.y - q.x * p.y) / 2;
    if (p.b === 0 || cuerda === 0) {
      longitud += cuerda;
      continue;
    }
    const ang = 4 * Math.atan(Math.abs(p.b));
    const r = cuerda / (2 * Math.sin(ang / 2));
    longitud += r * ang;
    // El segmento circular entre la cuerda y el arco: suma si el arco es antihorario.
    area += Math.sign(p.b) * ((r * r) / 2) * (ang - Math.sin(ang));
  }
  return { longitud, area: cerrada ? area : 0 };
}

function medidaPoligonal(
  pts: readonly number[],
  cerrada: boolean,
): { longitud: number; area: number } {
  const n = pts.length / 2;
  const tramos = cerrada ? n : n - 1;
  let longitud = 0;
  let area = 0;
  for (let i = 0; i < tramos; i++) {
    const j = (i + 1) % n;
    longitud += Math.hypot(pts[2 * j]! - pts[2 * i]!, pts[2 * j + 1]! - pts[2 * i + 1]!);
    area += (pts[2 * i]! * pts[2 * j + 1]! - pts[2 * j]! * pts[2 * i + 1]!) / 2;
  }
  return { longitud, area: cerrada ? Math.abs(area) : 0 };
}

/** ¿Los vértices son las cuatro esquinas de su caja? */
function esRectangulo(pts: readonly number[], c: Caja): boolean {
  let n = pts.length / 2;
  if (n === 5 && Math.abs(pts[0]! - pts[8]!) < 1e-9 && Math.abs(pts[1]! - pts[9]!) < 1e-9) n = 4;
  if (n !== 4) return false;
  const tx = 1e-6 * Math.max(c[2] - c[0], 1e-12);
  const ty = 1e-6 * Math.max(c[3] - c[1], 1e-12);
  if (!(c[2] - c[0] > 0) || !(c[3] - c[1] > 0)) return false;
  const esquinas = new Set<string>();
  for (let i = 0; i < 4; i++) {
    const x = pts[2 * i]!;
    const y = pts[2 * i + 1]!;
    const ix = Math.abs(x - c[0]) <= tx ? 0 : Math.abs(x - c[2]) <= tx ? 1 : -1;
    const iy = Math.abs(y - c[1]) <= ty ? 0 : Math.abs(y - c[3]) <= ty ? 1 : -1;
    if (ix < 0 || iy < 0) return false;
    esquinas.add(`${ix}${iy}`);
  }
  return esquinas.size === 4;
}

/* ---- el recorrido ------------------------------------------------------- */

/** Tramos por vuelta al partir un arco: el error de longitud es de 1 en 80 000. */
const POR_VUELTA = 360;
const PROFUNDIDAD = 32;
const TOPE_MINSERT = 10_000;
/** Lo que no dibuja nada. */
const SIN_DIBUJO = new Set([
  'ATTDEF',
  'VIEWPORT',
  'SEQEND',
  'ENDBLK',
  'TEXT',
  'MTEXT',
  'ATTRIB',
  'POINT',
]);

interface Recorrido {
  /** Guardar el dibujo de cada elemento (`ElementoCad.trazo`). */
  trazos: boolean;
  elementos: ElementoCad[];
  cotas: CotaCad[];
  noLeido: Record<string, number>;
  avisos: Set<string>;
}

function recorrer(
  dxf: Dxf,
  ents: readonly Entidad[],
  m: M2,
  capaPadre: string | null,
  nivel: number,
  contenedor: string,
  ruta: string,
  activos: string[],
  out: Recorrido,
  esXref: (n: string) => boolean,
): Caja {
  const total = cajaVacia();
  const sem = semejanza(m);
  const escala = Math.sqrt(Math.abs(det(m)));
  for (const e of ents) {
    const capa = e.capa === '0' && capaPadre !== null ? capaPadre : e.capa;
    const id = `${ruta}${texto(e, 5) || '?'}`;
    // El OCS: solo se entiende el plano XY, del derecho o en espejo.
    let ocs: M2 = ID;
    if (e.tipo !== 'LINE' && (tiene(e, 210) || tiene(e, 230))) {
      const nx = num(e, 210);
      const ny = num(e, 220);
      const nz = num(e, 230, 1);
      if (Math.abs(nx) > 1e-6 || Math.abs(ny) > 1e-6) {
        out.noLeido[`${e.tipo} (inclinada)`] = (out.noLeido[`${e.tipo} (inclinada)`] ?? 0) + 1;
        continue;
      }
      if (nz < 0) ocs = ESPEJO;
    }
    const ml = ocs === ID ? m : mul(m, ocs);
    const caja = cajaVacia();
    const poner = (
      el: Omit<ElementoCad, 'id' | 'capa' | 'x' | 'y' | 'caja' | 'nivel' | 'contenedor' | 'hoja'>,
    ) => {
      if (!hayCaja(caja)) return;
      out.elementos.push({
        id,
        capa,
        x: (caja[0] + caja[2]) / 2,
        y: (caja[1] + caja[3]) / 2,
        caja,
        nivel,
        contenedor,
        hoja: 0,
        ...el,
      });
      unirCaja(total, caja);
    };
    switch (e.tipo) {
      case 'LINE': {
        const p = ap(m, num(e, 10), num(e, 20));
        const q = ap(m, num(e, 11), num(e, 21));
        verPunto(caja, p[0], p[1]);
        verPunto(caja, q[0], q[1]);
        poner({
          clase: 'LINE',
          longitud: Math.hypot(q[0] - p[0], q[1] - p[1]),
          cerrada: false,
          recorrido: [p[0], p[1], q[0], q[1]],
          ...(out.trazos ? { trazo: [p[0], p[1], q[0], q[1]] } : {}),
        });
        break;
      }
      case 'ARC':
      case 'CIRCLE': {
        const cx = num(e, 10);
        const cy = num(e, 20);
        const r = num(e, 40);
        if (!(r > 0)) break;
        const circulo = e.tipo === 'CIRCLE';
        const a0 = circulo ? 0 : (num(e, 50) * Math.PI) / 180;
        let barrido = circulo
          ? 2 * Math.PI
          : ((((num(e, 51) - num(e, 50)) % 360) + 360) % 360) * (Math.PI / 180);
        if (barrido === 0) barrido = 2 * Math.PI;
        const n = Math.max(8, Math.ceil((barrido / (2 * Math.PI)) * POR_VUELTA));
        const pts: number[] = [];
        // Para dibujarlo basta un punto de cada cinco (cuerdas de 5°).
        const trazo: number[] = [];
        for (let i = 0; i <= n; i++) {
          const a = a0 + (barrido * i) / n;
          const p = ap(ml, cx + r * Math.cos(a), cy + r * Math.sin(a));
          verPunto(caja, p[0], p[1]);
          if (!sem) pts.push(p[0], p[1]);
          if (out.trazos && (i % 5 === 0 || i === n)) trazo.push(p[0], p[1]);
        }
        if (sem)
          poner({
            clase: e.tipo,
            longitud: r * barrido * escala,
            cerrada: circulo,
            ...(circulo ? { area: Math.PI * r * r * escala * escala } : {}),
            ...(out.trazos ? { trazo } : {}),
          });
        else {
          // Escala distinta en X y en Y: el arco ya no es un arco; se mide por tramos.
          const md = medidaPoligonal(circulo ? pts.slice(0, -2) : pts, circulo);
          poner({
            clase: e.tipo,
            longitud: md.longitud,
            cerrada: circulo,
            ...(circulo ? { area: md.area } : {}),
            ...(out.trazos ? { trazo } : {}),
          });
        }
        break;
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const banderas = num(e, 70);
        let vs: Vertice[];
        if (e.tipo === 'LWPOLYLINE') vs = verticesLw(e);
        else {
          if (banderas & (16 | 64)) {
            out.noLeido['POLYLINE (malla)'] = (out.noLeido['POLYLINE (malla)'] ?? 0) + 1;
            break;
          }
          vs = (e.hijos ?? [])
            .filter((v) => v.tipo === 'VERTEX' && !(num(v, 70) & 16))
            .map((v) => ({ x: num(v, 10), y: num(v, 20), b: num(v, 42) }));
        }
        if (vs.length < 2) break;
        const cerrada = (banderas & 1) === 1 && vs.length > 2;
        const n = vs.length;
        const tramos = cerrada ? n : n - 1;
        const pts: number[] = [];
        for (let i = 0; i < n; i++) {
          const v = vs[i]!;
          const p = ap(ml, v.x, v.y);
          pts.push(p[0], p[1]);
          verPunto(caja, p[0], p[1]);
          if (v.b !== 0 && i < tramos)
            for (const [x, y] of teselarBulge(v, vs[(i + 1) % n]!, v.b, sem ? 64 : POR_VUELTA)) {
              const q = ap(ml, x, y);
              pts.push(q[0], q[1]);
              verPunto(caja, q[0], q[1]);
            }
        }
        const md = sem
          ? (() => {
              const x = medidaExacta(vs, cerrada);
              return { longitud: x.longitud * escala, area: Math.abs(x.area) * escala * escala };
            })()
          : medidaPoligonal(pts, cerrada);
        poner({
          clase: 'POLILINEA',
          longitud: md.longitud,
          cerrada,
          ...(cerrada
            ? { area: md.area, pts, rect: vs.every((v) => v.b === 0) && esRectangulo(pts, caja) }
            : { recorrido: pts }),
          ...(out.trazos ? { trazo: cerrada ? [...pts, pts[0]!, pts[1]!] : pts } : {}),
        });
        break;
      }
      case 'HATCH': {
        const cs = contornosSombreado(e);
        if (!cs || !cs.contornos.length) {
          out.noLeido.HATCH = (out.noLeido.HATCH ?? 0) + 1;
          break;
        }
        const contornos = cs.contornos.map((c) =>
          c.map(([x, y]) => {
            const p = ap(ml, x, y);
            verPunto(caja, p[0], p[1]);
            return p;
          }),
        );
        const area = areaSombreada(contornos, cs.estilo);
        if (!(area > 0)) {
          // Se lee, pero sus islas tapan todo su contorno (o se pisan entre ellas).
          out.noLeido['HATCH (sin área)'] = (out.noLeido['HATCH (sin área)'] ?? 0) + 1;
          break;
        }
        const medidas = contornos.map(areaPerimetro);
        const mayor = contornos[medidas.reduce((m, x, i) => (x.area > medidas[m]!.area ? i : m), 0)]!;
        const pts = mayor.flat();
        poner({
          clase: 'SOMBREADO',
          patron: texto(e, 2) || 'SOLID',
          longitud: medidas.reduce((s2, x) => s2 + x.perimetro, 0),
          cerrada: true,
          area,
          pts,
          ...(out.trazos ? { trazo: [...pts, pts[0]!, pts[1]!] } : {}),
        });
        break;
      }
      case 'INSERT': {
        const nombre = texto(e, 2);
        const b: Bloque | undefined = dxf.bloques.get(nombre);
        const sx = num(e, 41, 1) || 1;
        const sy = num(e, 42, 1) || 1;
        const g = (num(e, 50) * Math.PI) / 180;
        const c = Math.cos(g);
        const s = Math.sin(g);
        const cols = Math.max(1, num(e, 70, 1));
        const filas = Math.max(1, num(e, 71, 1));
        const dc = num(e, 44);
        const df = num(e, 45);
        const xref = esXref(nombre);
        let atributos: Record<string, string> | undefined;
        for (const a of e.hijos ?? [])
          if (a.tipo === 'ATTRIB' && texto(a, 2)) (atributos ??= {})[texto(a, 2)] = texto(a, 1);
        if (cols * filas > TOPE_MINSERT)
          out.avisos.add(
            `Un MINSERT de ${cols} × ${filas} bloques «${nombre}»: se leen los ${TOPE_MINSERT} primeros.`,
          );
        let hechas = 0;
        for (let fi = 0; fi < filas; fi++)
          for (let co = 0; co < cols; co++) {
            if (hechas++ >= TOPE_MINSERT) break;
            const ox = co * dc;
            const oy = fi * df;
            const ix = num(e, 10) + c * ox - s * oy;
            const iy = num(e, 20) + s * ox + c * oy;
            const idi = cols * filas > 1 ? `${id}#${hechas}` : id;
            let cajaB = cajaVacia();
            if (b) {
              const bx = b.base[0];
              const by = b.base[1];
              const local: M2 = [
                c * sx,
                s * sx,
                -s * sy,
                c * sy,
                ix - (c * sx * bx - s * sy * by),
                iy - (s * sx * bx + c * sy * by),
              ];
              if (activos.includes(nombre) || activos.length >= PROFUNDIDAD)
                out.avisos.add(
                  `El bloque «${nombre}» se inserta a sí mismo o anida más de ${PROFUNDIDAD} niveles: se corta.`,
                );
              else {
                activos.push(nombre);
                cajaB = recorrer(
                  dxf,
                  b.entidades,
                  mul(ml, local),
                  capa,
                  // Una referencia externa no cuenta como nivel ni como contenedor: es el dibujo.
                  xref ? nivel : nivel + 1,
                  xref ? contenedor : contenedor || nombre,
                  `${idi}/`,
                  activos,
                  out,
                  esXref,
                );
                activos.pop();
              }
            }
            // Sin geometría (solo textos o atributos), su punto de inserción.
            if (!hayCaja(cajaB)) {
              const p = ap(ml, ix, iy);
              verPunto(cajaB, p[0], p[1]);
            }
            if (!xref)
              out.elementos.push({
                id: idi,
                clase: 'INSERT',
                capa,
                x: (cajaB[0] + cajaB[2]) / 2,
                y: (cajaB[1] + cajaB[3]) / 2,
                caja: cajaB,
                nivel,
                contenedor,
                hoja: 0,
                bloque: nombre,
                ...(atributos ? { atributos } : {}),
              });
            unirCaja(total, cajaB);
          }
        break;
      }
      case 'DIMENSION': {
        const o = tiene(e, 11) ? ap(ml, num(e, 11), num(e, 21)) : ap(ml, num(e, 10), num(e, 20));
        const medida = num(e, 42) * (sem ? escala : 1);
        if (medida > 0) out.cotas.push({ id, capa, medida, x: o[0], y: o[1], hoja: 0 });
        break;
      }
      default:
        if (!SIN_DIBUJO.has(e.tipo)) out.noLeido[e.tipo] = (out.noLeido[e.tipo] ?? 0) + 1;
    }
  }
  return total;
}

/* ---- hojas -------------------------------------------------------------- */

/** Capas que por su nombre llevan los marcos. */
const RE_CAPA_MARCO = /formato|marco|l[aá]mina|cajet[ií]n/i;
/** Proporción de un marco de papel (A0…A4 menos márgenes), de 1,25 a 1,55. */
const papel = (c: Caja) => {
  const w = c[2] - c[0];
  const h = c[3] - c[1];
  const r = Math.max(w, h) / Math.min(w, h);
  return r >= 1.25 && r <= 1.55;
};
const areaCaja = (c: Caja) => (c[2] - c[0]) * (c[3] - c[1]);
const contiene = (a: Caja, b: Caja) => {
  const t = 1e-6 * Math.max(a[2] - a[0], a[3] - a[1]);
  return a[0] <= b[0] + t && a[1] <= b[1] + t && a[2] >= b[2] - t && a[3] >= b[3] - t;
};

/**
 * Las hojas del dibujo: los rectángulos con proporción de papel que no están dentro
 * de otro. Si hay capas de marco («formato»), solo se miran esas. A cada una se le
 * suma la tira del cajetín que tenga pegada (un rectángulo de su misma altura).
 */
export function detectarHojas(elementos: readonly ElementoCad[]): { caja: Caja; capa: string }[] {
  const rects = elementos.filter((e) => e.rect && areaCaja(e.caja) > 0);
  const enMarco = rects.filter((e) => RE_CAPA_MARCO.test(e.capa));
  const base = (enMarco.some((e) => papel(e.caja)) ? enMarco : rects).filter((e) => papel(e.caja));
  if (!base.length) return [];
  const mayor = Math.max(...base.map((e) => areaCaja(e.caja)));
  // Las hojas de un dibujo se parecen en tamaño: fuera lo que no llega a un 10 % de la mayor.
  const grandes = base.filter((e) => areaCaja(e.caja) >= mayor * 0.1);
  const hojas: { caja: Caja; capa: string }[] = [];
  for (const e of [...grandes].sort((a, b) => areaCaja(b.caja) - areaCaja(a.caja))) {
    if (hojas.some((h) => contiene(h.caja, e.caja))) continue; // dentro de otra, o el mismo marco dos veces
    hojas.push({ caja: [...e.caja] as Caja, capa: e.capa });
  }
  // La tira del cajetín: un rectángulo de la misma altura pegado a un lado (o de la misma anchura, arriba o abajo).
  for (const h of hojas) {
    const [x0, y0, x1, y1] = h.caja;
    const t = 0.01 * Math.min(x1 - x0, y1 - y0);
    for (const r of rects) {
      const c = r.caja;
      const mismaAltura = Math.abs(c[1] - y0) < t && Math.abs(c[3] - y1) < t;
      const mismaAnchura = Math.abs(c[0] - x0) < t && Math.abs(c[2] - x1) < t;
      if (mismaAltura && c[2] - c[0] < (x1 - x0) / 2) {
        if (Math.abs(c[0] - x1) < t) h.caja[2] = Math.max(h.caja[2], c[2]);
        else if (Math.abs(c[2] - x0) < t) h.caja[0] = Math.min(h.caja[0], c[0]);
      } else if (mismaAnchura && c[3] - c[1] < (y1 - y0) / 2) {
        if (Math.abs(c[1] - y1) < t) h.caja[3] = Math.max(h.caja[3], c[3]);
        else if (Math.abs(c[3] - y0) < t) h.caja[1] = Math.min(h.caja[1], c[1]);
      }
    }
  }
  // De arriba abajo y de izquierda a derecha, como se leen.
  const alto = Math.max(...hojas.map((h) => h.caja[3] - h.caja[1]));
  hojas.sort((a, b) =>
    Math.abs(a.caja[1] - b.caja[1]) > alto / 2 ? b.caja[1] - a.caja[1] : a.caja[0] - b.caja[0],
  );
  return hojas;
}

const limpiar = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Un texto del título mide al menos esto de lo que mide el más alto de la hoja. */
const ALTURA_TITULO = 0.7;

/** El título de cada hoja: sus textos más altos que no están en la mayoría de las demás. */
function titulos(hojas: readonly { caja: Caja }[], textos: readonly TextoCad[]): string[][] {
  const porHoja = hojas.map((_, i) => textos.filter((t) => t.hoja === i + 1));
  const enCuantas = new Map<string, number>();
  for (const ts of porHoja)
    for (const s of new Set(ts.map((t) => limpiar(t.texto))))
      enCuantas.set(s, (enCuantas.get(s) ?? 0) + 1);
  const comun = Math.max(2, Math.ceil(hojas.length * 0.6));
  return porHoja.map((ts) => {
    const propios = ts.filter((t) => {
      const s = limpiar(t.texto);
      return (
        s.length > 3 &&
        /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(s) &&
        (hojas.length < 3 || (enCuantas.get(s) ?? 0) < comun)
      );
    });
    const vistos = new Set<string>();
    const out: string[] = [];
    const mayor = Math.max(0, ...propios.map((t) => t.altura));
    for (const t of propios.sort((a, b) => b.altura - a.altura)) {
      if (t.altura < mayor * ALTURA_TITULO) break;
      const s = limpiar(t.texto).slice(0, 80);
      if (vistos.has(s)) continue;
      vistos.add(s);
      out.push(s);
      if (out.length === 3) break;
    }
    return out;
  });
}

/* ---- unidades ----------------------------------------------------------- */

const UNIDADES: Record<UnidadCad, number> = { m: 1, cm: 0.01, mm: 0.001 };
/** El lado largo de un marco A3 a tamaño real, en metros de papel: los marcos de la oficina. */
const ESCALAS = [20, 25, 50, 75, 100, 125, 150, 200, 250, 500];
/** Anchos de papel habituales, mm (A4…A0 y sus marcos algo menores). */
const PAPELES = [297, 420, 594, 841, 1189];

function deducirUnidades(
  insunits: number | null,
  hojas: readonly { caja: Caja }[],
  cotas: readonly CotaCad[],
  extension: Caja | null,
): UnidadesCad {
  // 1) Un marco es un papel a una escala normal: solo cuadra en una unidad.
  if (hojas.length) {
    const lado = Math.max(
      hojas[0]!.caja[2] - hojas[0]!.caja[0],
      hojas[0]!.caja[3] - hojas[0]!.caja[1],
    );
    const cuadra = (u: UnidadCad) =>
      ESCALAS.some((n) =>
        PAPELES.some((p) => {
          const real = (p / 1000) * n; // m
          const r = (lado * UNIDADES[u]) / real;
          return r > 0.85 && r <= 1.001;
        }),
      );
    const candidatas = (['m', 'cm', 'mm'] as const).filter(cuadra);
    if (candidatas.length === 1)
      return {
        unidad: candidatas[0]!,
        aMetros: UNIDADES[candidatas[0]!],
        motivo: 'por el tamaño de los marcos de las hojas',
        seguro: true,
      };
  }
  // 2) La cota mediana de un edificio está entre 0,3 y 30 m. Si cuadra en dos unidades
  //    (1400 son 14 m en centímetros o 1,4 m en milímetros), la que la deja más cerca de 2 m.
  if (cotas.length >= 5) {
    const ms = cotas.map((c) => c.medida).sort((a, b) => a - b);
    const med = ms[ms.length >> 1]!;
    const posibles = (['m', 'cm', 'mm'] as const).filter(
      (x) => med * UNIDADES[x] >= 0.3 && med * UNIDADES[x] <= 30,
    );
    if (posibles.length) {
      const lejos = (x: UnidadCad) => Math.abs(Math.log((med * UNIDADES[x]) / 2));
      const u = posibles.reduce((a, b) => (lejos(b) < lejos(a) ? b : a));
      return {
        unidad: u,
        aMetros: UNIDADES[u],
        motivo: `por el tamaño de las cotas (la mediana mide ${med.toFixed(2)})`,
        seguro: posibles.length === 1,
      };
    }
  }
  // 3) Lo que diga el fichero, si es creíble; si no, metros.
  const dice = insunits === 6 ? 'm' : insunits === 5 ? 'cm' : insunits === 4 ? 'mm' : null;
  const lado = extension ? Math.max(extension[2] - extension[0], extension[3] - extension[1]) : 0;
  const creible = (u: UnidadCad) => lado * UNIDADES[u] >= 3 && lado * UNIDADES[u] <= 2000;
  if (dice && creible(dice))
    return {
      unidad: dice,
      aMetros: UNIDADES[dice],
      motivo: 'las que dice el fichero ($INSUNITS)',
      seguro: false,
    };
  const u = (['m', 'cm', 'mm'] as const).find(creible) ?? 'm';
  return {
    unidad: u,
    aMetros: UNIDADES[u],
    motivo: 'supuestas por el tamaño del dibujo',
    seguro: false,
  };
}

/* ---- el dibujo ---------------------------------------------------------- */

const hojaDe = (hojas: readonly { caja: Caja }[], x: number, y: number): number => {
  for (let i = 0; i < hojas.length; i++) if (dentroDeCaja(hojas[i]!.caja, x, y)) return i + 1;
  return 0;
};

/**
 * El dibujo listo para medir. `xrefs` es lo que devolvió `fundirXrefs` (las referencias
 * externas cargadas no cuentan como bloque: son parte del dibujo).
 */
export function dibujoCad(
  dxf: Dxf,
  xrefs: readonly { nombre: string; cargada: boolean }[] = [],
): DibujoCad {
  return leerDibujo(dxf, xrefs).dibujo;
}

/**
 * El dibujo para medir y, además, su geometría aplanada (`plano`: los segmentos, los
 * textos y las capas, que es lo que pinta el visor). Con `trazos`, cada elemento lleva
 * también su dibujo.
 */
export function leerDibujo(
  dxf: Dxf,
  xrefs: readonly { nombre: string; cargada: boolean }[] = [],
  opciones: { trazos?: boolean } = {},
): { dibujo: DibujoCad; plano: DibujoDxf } {
  const nombresXref = new Set(xrefs.map((x) => x.nombre));
  const out: Recorrido = {
    trazos: opciones.trazos === true,
    elementos: [],
    cotas: [],
    noLeido: {},
    avisos: new Set(),
  };
  recorrer(dxf, dxf.entidades, ID, null, 0, '', '', [], out, (n) => nombresXref.has(n));

  const plano = aplanarDxf(dxf);
  const hojas = detectarHojas(out.elementos);
  for (const e of out.elementos) e.hoja = hojaDe(hojas, e.x, e.y);
  for (const c of out.cotas) c.hoja = hojaDe(hojas, c.x, c.y);
  const textos: TextoCad[] = plano.textos.map((t) => ({
    texto: limpiar(t.texto),
    x: t.x,
    y: t.y,
    altura: t.altura,
    capa: plano.capas[plano.grupos[2 * t.grupo]!]?.nombre ?? '0',
    hoja: hojaDe(hojas, t.x, t.y),
  }));
  const ts = titulos(hojas, textos);

  const avisos = [...out.avisos];
  for (const x of xrefs)
    if (!x.cargada)
      avisos.push(
        `Falta la referencia externa «${x.nombre}»: su fichero no está junto al plano. Lo que dibuja no se ha leído.`,
      );
  const dinamicos = new Set(
    out.elementos.filter((e) => e.bloque && /^\*U/i.test(e.bloque)).map((e) => e.bloque),
  );
  if (dinamicos.size)
    avisos.push(
      `${dinamicos.size} bloques dinámicos salen sin nombre (*U…): no se pueden contar por su nombre.`,
    );
  if (out.noLeido.HATCH)
    avisos.push(
      `${out.noLeido.HATCH} sombreados sin contorno legible: si alguno es una superficie que solo está sombreada, no se mide.`,
    );
  if (!hojas.length)
    avisos.push('No se han encontrado los marcos de las hojas: di la zona con «dentro».');

  const dibujo: DibujoCad = {
    version: dxf.version,
    insunits: dxf.insunits,
    unidades: deducirUnidades(dxf.insunits, hojas, out.cotas, plano.extension),
    extension: plano.extension,
    elementos: out.elementos,
    textos,
    cotas: out.cotas,
    hojas: hojas.map((h, i) => ({ n: i + 1, caja: h.caja, capa: h.capa, titulo: ts[i]! })),
    xrefs: [...xrefs],
    noLeido: out.noLeido,
    avisos,
  };
  return { dibujo, plano };
}
