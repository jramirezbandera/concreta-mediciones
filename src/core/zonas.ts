/* ===========================================================================
   core/zonas — las zonas con nombre de un plano (v17).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §3.4, punto 3)

   Un DWG trae todas las plantas en el mismo espacio modelo, y a menudo dos
   viviendas en la misma hoja. Hasta ahora cada medida se acotaba con un
   rectángulo escrito a mano (`dentro`). Una zona es ese rectángulo, con
   nombre, guardado en la obra una vez:

     «Nave norte» = hoja 3 · [x0, y0, x1, y1]

   y sirve para tres cosas:

     · acotar una medida: `zona: "Nave norte"` en vez de `dentro`. La consulta
       guarda las dos cosas (el rectángulo, para repetirla igual, y el nombre,
       para leerla);
     · repartir una medida en líneas, una por zona (`desglose: "zona"`);
     · el comentario de lo que el técnico mide en el visor, y la leyenda del
       plano exportado.

   Una zona es de un plano: de un DWG o un DXF (el rectángulo, en coordenadas
   del dibujo) o de un PDF (en las de su página). El plano se nombra como lo
   nombran las líneas medidas (`PlanoCadRef`): por su huella y su nombre de
   fichero, que es lo que casa en el agente (el fichero del disco) y en la app
   (el plano adjunto). Una revisión del dibujo con el mismo nombre conserva sus
   zonas.

   Puro: corre en la app y en el agente.
   =========================================================================== */
import type { Caja, Consulta } from './cadConsulta';
import type { ParteMedida } from './cadLineas';
import type { Medida } from './cadMedir';
import { TOPES_CAD } from './planoDatos';
import type { Ilegible, PlanoMeta } from './types';

export interface PlanoZona {
  /** El nombre del fichero («proyecto.dwg»). */
  nombre: string;
  /** Desde la carpeta de la obra, con «/», si se sabe. */
  ruta?: string;
  /** sha256 del fichero con el que se marcó. */
  huella: string;
}

export interface Zona {
  id: string;
  /** «Nave norte», «Vivienda B», «Planta baja». Único en su plano. */
  nombre: string;
  plano: PlanoZona;
  /** De qué se mide: un dibujo CAD o un PDF. Dice en qué coordenadas va `caja`. */
  tipo: 'cad' | 'pdf';
  /** CAD: la hoja (0 = el dibujo no tiene hojas o la zona no cae en ninguna).
   *  PDF: la página, desde 1. */
  hoja: number;
  /** [x0, y0, x1, y1] con x0 ≤ x1, y0 ≤ y1: del dibujo (CAD) o de la página (PDF). */
  caja: Caja;
}

export const TOPES_ZONAS = { zonas: 500, nombre: 80 } as const;

/* ---- leer las de otro ------------------------------------------------------- */

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const texto = (x: unknown, max = 300): x is string =>
  typeof x === 'string' && x.length <= max && x.trim().length > 0;
const finito = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Un rectángulo con las esquinas en orden, o `null` si no es uno (o no tiene área). */
export function cajaOrdenada(x: unknown): Caja | null {
  if (!Array.isArray(x) || x.length !== 4 || !x.every(finito)) return null;
  const c = x as number[];
  const caja: Caja = [
    Math.min(c[0]!, c[2]!),
    Math.min(c[1]!, c[3]!),
    Math.max(c[0]!, c[2]!),
    Math.max(c[1]!, c[3]!),
  ];
  return caja[2] > caja[0] && caja[3] > caja[1] ? caja : null;
}

/** Lee una zona y la copia campo a campo. `null` si no vale. */
export function leerZona(x: unknown): Zona | null {
  if (!esObj(x) || !texto(x.id) || !texto(x.nombre, TOPES_ZONAS.nombre)) return null;
  const p = x.plano;
  if (!esObj(p) || !texto(p.nombre) || !texto(p.huella)) return null;
  if (p.ruta !== undefined && !texto(p.ruta)) return null;
  if (x.tipo !== 'cad' && x.tipo !== 'pdf') return null;
  if (!Number.isInteger(x.hoja) || (x.hoja as number) < 0) return null;
  if (x.tipo === 'pdf' && (x.hoja as number) < 1) return null;
  const caja = cajaOrdenada(x.caja);
  if (!caja) return null;
  return {
    id: x.id,
    nombre: x.nombre.trim(),
    plano: {
      nombre: p.nombre,
      ...(p.ruta !== undefined ? { ruta: p.ruta } : {}),
      huella: p.huella,
    },
    tipo: x.tipo,
    hoja: x.hoja as number,
    caja,
  };
}

/** Como el plan de medición: lo que no se entiende se aparta a `_ilegible`. */
export function apartarZonasIlegibles<T extends { zonas?: unknown; _ilegible?: Ilegible[] }>(
  d: T,
): T {
  const zs = d.zonas;
  if (zs === undefined) return d;
  if (!Array.isArray(zs) || zs.length > TOPES_ZONAS.zonas) {
    console.warn('Concreta: las zonas no se pueden leer; se apartan.', zs);
    return {
      ...d,
      zonas: undefined,
      _ilegible: [...(d._ilegible ?? []), { donde: 'zonas', valor: zs }],
    };
  }
  const fuera: Ilegible[] = [];
  const ids = new Set<string>();
  const buenas = (zs as unknown[]).flatMap((x, i) => {
    const z = leerZona(x);
    if (!z || ids.has(z.id)) {
      fuera.push({ donde: `zonas/${i}`, valor: x });
      return [];
    }
    ids.add(z.id);
    return [z];
  });
  if (!fuera.length) return d;
  console.warn(`Concreta: ${fuera.length} zonas no se pueden leer; se apartan.`, fuera);
  return {
    ...d,
    zonas: buenas.length ? buenas : undefined,
    _ilegible: [...(d._ilegible ?? []), ...fuera],
  };
}

/* ---- de qué plano es -------------------------------------------------------- */

const igualNombre = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** ¿Nombran el mismo plano? Por la huella o por el nombre del fichero (una revisión). */
export const mismoPlano = (a: PlanoZona, b: { nombre: string; huella: string }): boolean =>
  a.huella === b.huella || igualNombre(a.nombre, b.nombre);

/** ¿Es la zona de este dibujo del disco (o de una versión suya con el mismo nombre)? */
export function esDelDibujo(z: Zona, d: { nombre: string; huella: string }): boolean {
  return z.tipo === 'cad' && mismoPlano(z.plano, d);
}

/** ¿Es la zona de este plano de la obra? Por su huella, una anterior o el nombre del fichero. */
export function esDelPlano(
  z: Zona,
  p: Pick<PlanoMeta, 'tipo' | 'huella' | 'archivo' | 'huellasAnteriores'>,
): boolean {
  if (z.tipo !== (p.tipo === 'cad' ? 'cad' : 'pdf')) return false;
  return (
    z.plano.huella === p.huella ||
    (p.huellasAnteriores ?? []).includes(z.plano.huella) ||
    igualNombre(z.plano.nombre, p.archivo)
  );
}

/** Las zonas de un dibujo del disco. */
export const zonasDelDibujo = (
  zonas: readonly Zona[] | undefined,
  d: { nombre: string; huella: string },
) => (zonas ?? []).filter((z) => esDelDibujo(z, d));

/** ¿Valen en la misma hoja? Una zona de hoja 0 vale en todas. */
const mismaHoja = (a: number, b: number) => a === b || a === 0 || b === 0;

/**
 * La zona de ese nombre (sin distinguir mayúsculas). El mismo nombre puede
 * estar en varias hojas (la misma planta copiada en la hoja de cada oficio):
 * con `hojas` se busca en esas; si quedan varias, no se elige.
 */
export function buscarZona(
  zonas: readonly Zona[],
  nombre: string,
  hojas?: readonly number[],
): { ok: true; zona: Zona } | { ok: false; mensaje: string } {
  const todas = zonas.filter((z) => igualNombre(z.nombre, nombre));
  if (!todas.length) return { ok: false, mensaje: `no hay ninguna zona «${nombre}»: ${lista(zonas)}` };
  const enHojas = hojas?.length
    ? todas.filter((z) => hojas.some((h) => mismaHoja(z.hoja, h)))
    : todas;
  const dondeEstan = `está en ${todas.length > 1 ? 'las hojas' : 'la hoja'} ${todas.map((z) => z.hoja).join(', ')}`;
  if (!enHojas.length)
    return { ok: false, mensaje: `no hay zona «${nombre}» en la hoja ${hojas!.join(', ')}: ${dondeEstan}` };
  if (enHojas.length > 1)
    return { ok: false, mensaje: `la zona «${nombre}» ${dondeEstan}: di cuál con «hoja»` };
  return { ok: true, zona: enHojas[0]! };
}

/** La zona de ese nombre, si es una sola (sin distinguir mayúsculas). */
export const zonaPorNombre = (zonas: readonly Zona[], nombre: string, hojas?: readonly number[]) => {
  const r = buscarZona(zonas, nombre, hojas);
  return r.ok ? r.zona : undefined;
};

/**
 * Por qué no vale este nombre en estas zonas (las del mismo plano), o `null`.
 * El nombre es único en cada hoja: la misma vivienda puede tener su zona en la
 * hoja de distribución y en la de electricidad.
 */
export function problemaNombre(
  nombre: string,
  delPlano: readonly Zona[],
  id: string | undefined,
  hoja: number,
): string | null {
  const n = nombre.trim();
  if (!n) return 'la zona necesita un nombre';
  if (n.length > TOPES_ZONAS.nombre)
    return `el nombre de una zona tiene ${TOPES_ZONAS.nombre} caracteres como mucho`;
  const otra = delPlano.find(
    (z) => z.id !== id && igualNombre(z.nombre, n) && mismaHoja(z.hoja, hoja),
  );
  if (!otra) return null;
  return otra.hoja && hoja
    ? `ya hay una zona «${otra.nombre}» en esta ${otra.tipo === 'pdf' ? 'página' : 'hoja'}`
    : `ya hay una zona «${otra.nombre}» en este plano`;
}

/* ---- geometría -------------------------------------------------------------- */

export const dentroDeZona = (z: Pick<Zona, 'caja'>, x: number, y: number): boolean =>
  x >= z.caja[0] && x <= z.caja[2] && y >= z.caja[1] && y <= z.caja[3];

/** La primera zona de `hoja` que contiene el punto (las de hoja 0 valen en cualquiera). */
export function zonaEn(zonas: readonly Zona[], hoja: number, x: number, y: number): Zona | null {
  return zonas.find((z) => (z.hoja === 0 || z.hoja === hoja) && dentroDeZona(z, x, y)) ?? null;
}

/** El centro de unos puntos: dónde está una medida del visor. */
export function centroDe(puntos: readonly (readonly [number, number])[]): [number, number] | null {
  if (!puntos.length) return null;
  let x = 0;
  let y = 0;
  for (const p of puntos) {
    x += p[0];
    y += p[1];
  }
  return [x / puntos.length, y / puntos.length];
}

/** Las zonas que valen en alguna de esas hojas (las de hoja 0, en todas). */
export const enHojas = (zonas: readonly Zona[], hojas: readonly number[]) =>
  zonas.filter((z) => hojas.some((h) => mismaHoja(z.hoja, h)));

/** ¿Se pisan dos zonas de la misma hoja? Lo que cae en las dos se cuenta en la primera. */
export function solapes(zonas: readonly Zona[]): [Zona, Zona][] {
  const out: [Zona, Zona][] = [];
  for (let i = 0; i < zonas.length; i++)
    for (let j = i + 1; j < zonas.length; j++) {
      const a = zonas[i]!;
      const b = zonas[j]!;
      if (a.hoja !== b.hoja && a.hoja !== 0 && b.hoja !== 0) continue;
      if (
        a.caja[0] < b.caja[2] &&
        b.caja[0] < a.caja[2] &&
        a.caja[1] < b.caja[3] &&
        b.caja[1] < a.caja[3]
      )
        out.push([a, b]);
    }
  return out;
}

/* ---- medir con zonas -------------------------------------------------------- */

export type ConsultaConZona =
  | { ok: true; consulta: Consulta; zona?: Zona }
  | { ok: false; mensaje: string };

const lista = (zs: readonly Zona[]) =>
  zs.length
    ? `las de este plano son: ${zs.map((z) => `«${z.nombre}»`).join(', ')}`
    : 'este plano no tiene ninguna';

/**
 * Pone el rectángulo de la zona que nombra la consulta (`zona`) en su `dentro`,
 * y su hoja, si la consulta no dice otra. Una consulta sin `zona`, o que ya
 * trae su rectángulo (una repetición), se deja como está.
 */
export function resolverZona(c: Consulta, delDibujo: readonly Zona[]): ConsultaConZona {
  if (!c.zona) return { ok: true, consulta: c };
  const r = buscarZona(delDibujo, c.zona, c.hoja);
  if (c.dentro) {
    // Ya resuelta (el diario, una fila del plan): vale tal cual.
    return { ok: true, consulta: c, ...(r.ok ? { zona: r.zona } : {}) };
  }
  if (!r.ok) return r;
  const z = r.zona;
  return {
    ok: true,
    zona: z,
    consulta: {
      ...c,
      zona: z.nombre,
      dentro: [...z.caja],
      ...(c.hoja === undefined && z.hoja > 0 ? { hoja: [z.hoja] } : {}),
    },
  };
}

export const NOMBRE_FUERA = 'Fuera de las zonas';

/**
 * Reparte una medida por zonas: una parte por zona con algo dentro, en el orden
 * de las zonas, y otra con lo que no cae en ninguna. `m` tiene que traer todos
 * sus elementos (`max` sin tope). Lo que cae en dos zonas se cuenta en la
 * primera.
 */
export function partesPorZona(m: Medida, zonas: readonly Zona[]): ParteMedida[] {
  type Grupo = { cantidad: number; elementos: number; ids: string[] };
  const por = new Map<string, Grupo>();
  const fuera: Grupo = { cantidad: 0, elementos: 0, ids: [] };
  for (const it of m.items) {
    const z = zonaEn(zonas, it.hoja, it.x, it.y);
    const g = z ? (por.get(z.id) ?? por.set(z.id, { cantidad: 0, elementos: 0, ids: [] }).get(z.id)!) : fuera;
    g.cantidad += it.valor;
    g.elementos++;
    // Un grupo (`grupo`) marca todos sus bloques.
    g.ids.push(...(it.miembros ?? [it.id]));
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const parte = (
    zona: string,
    nombre: string,
    g: Grupo,
  ): ParteMedida => ({
    parte: { por: 'zona', zona },
    nombre,
    cantidad: r2(g.cantidad),
    elementos: g.elementos,
    ...(g.ids.length <= TOPES_CAD.idsPorLinea ? { ids: g.ids } : {}),
  });
  const conAlgo = zonas.filter((z) => por.has(z.id));
  // El mismo nombre en dos hojas medidas a la vez: cada línea dice la suya.
  const repetido = (z: Zona) => conAlgo.some((o) => o !== z && igualNombre(o.nombre, z.nombre));
  const out = conAlgo.map((z) =>
    parte(z.id, repetido(z) ? `${z.nombre} (hoja ${z.hoja})` : z.nombre, por.get(z.id)!),
  );
  if (fuera.elementos) out.push(parte('', NOMBRE_FUERA, fuera));
  return out;
}
