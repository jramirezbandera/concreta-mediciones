/* ===========================================================================
   agente/planosCad — los planos en DWG o DXF del disco.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §8, B1)

   Lee un DWG o un DXF con el lector de `vendor/cad`, le funde las referencias
   externas que encuentre en su misma carpeta (por el nombre del bloque que
   falta: «00-BASES» → 00-BASES.dwg) y lo deja listo para medir
   (`core/cadDibujo`). Un plano leído se guarda mientras no cambie su fichero ni
   los de sus referencias: leer uno de 9 MB lleva medio segundo.
   =========================================================================== */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { dibujoCad, fundirXrefs, leerDibujo, type DibujoCad } from '../core/cadDibujo';
import type { DibujoDxf } from '../vendor/cad/dxf/aplanar';
import { esDwg, leerDwg } from '../vendor/cad/dwg/lector';
import { ErrorDxf, leerDxf, type Dxf } from '../vendor/cad/dxf/lector';

export const EXTENSIONES_CAD = ['.dwg', '.dxf'] as const;
export const esFicheroCad = (f: string) =>
  (EXTENSIONES_CAD as readonly string[]).includes(extname(f).toLowerCase());

export type LecturaPlano =
  | {
      ok: true;
      fichero: string;
      dibujo: DibujoCad;
      referencias: string[];
      /** sha256 del fichero. */
      huella: string;
      /** sha256 de sus referencias externas, juntas, si cargó alguna. */
      huellaRefs?: string;
    }
  | { ok: false; mensaje: string };

interface Leido {
  firma: string;
  dibujo: DibujoCad;
  referencias: string[];
  huella: string;
  huellaRefs?: string;
}
const leidos = new Map<string, Leido>();
const LEIDOS_MAX = 4;

/** Vacía la caché (tests). */
export function olvidarPlanos(): void {
  leidos.clear();
}

const firmaDe = (f: string): string => {
  const s = statSync(f);
  return `${s.size}:${s.mtimeMs}`;
};

const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

function leerFichero(f: string): { dxf: Dxf; huella: string } {
  const bytes = new Uint8Array(readFileSync(f));
  return { dxf: esDwg(bytes) ? leerDwg(bytes) : leerDxf(bytes), huella: sha256(bytes) };
}

/** El fichero de una referencia externa: mismo nombre que el bloque, en la misma carpeta. */
function ficheroDeXref(carpeta: string, nombre: string): string | null {
  let dentro: string[];
  try {
    dentro = readdirSync(carpeta);
  } catch {
    return null;
  }
  const n = nombre.toLowerCase();
  // El DWG antes que el DXF, si están los dos.
  for (const ext of EXTENSIONES_CAD) {
    const f = dentro.find((x) => x.toLowerCase() === `${n}${ext}`);
    if (f) return join(carpeta, f);
  }
  return null;
}

/** Lee un plano del disco (o de la caché, si ni él ni sus referencias han cambiado). */
export function leerPlanoCad(fichero: string): LecturaPlano {
  if (!existsSync(fichero) || !statSync(fichero).isFile())
    return { ok: false, mensaje: `no existe el fichero ${fichero}` };
  if (!esFicheroCad(fichero))
    return { ok: false, mensaje: `${basename(fichero)} no es un .dwg ni un .dxf` };
  const ya = leidos.get(fichero);
  if (ya) {
    const firma = [fichero, ...ya.referencias]
      .map((f) => (existsSync(f) ? firmaDe(f) : '-'))
      .join('|');
    if (firma === ya.firma) {
      leidos.delete(fichero);
      leidos.set(fichero, ya);
      return {
        ok: true,
        fichero,
        dibujo: ya.dibujo,
        referencias: ya.referencias,
        huella: ya.huella,
        ...(ya.huellaRefs ? { huellaRefs: ya.huellaRefs } : {}),
      };
    }
  }
  try {
    const carpeta = dirname(fichero);
    const referencias: string[] = [];
    const visto = new Set<string>([fichero.toLowerCase()]);
    const huellasRefs: string[] = [];
    const principal = leerFichero(fichero);
    const { dxf, xrefs } = fundirXrefs(principal.dxf, (nombre) => {
      const f = ficheroDeXref(carpeta, nombre);
      // Una referencia que se referencia a sí misma, o al plano, se corta.
      if (!f || visto.has(f.toLowerCase())) return null;
      visto.add(f.toLowerCase());
      try {
        const x = leerFichero(f);
        referencias.push(f);
        huellasRefs.push(x.huella);
        return x.dxf;
      } catch {
        return null;
      }
    });
    const dibujo = dibujoCad(dxf, xrefs);
    const firma = [fichero, ...referencias].map(firmaDe).join('|');
    const huellaRefs = huellasRefs.length ? sha256(huellasRefs.join('|')) : undefined;
    const leido: Leido = {
      firma,
      dibujo,
      referencias,
      huella: principal.huella,
      ...(huellaRefs ? { huellaRefs } : {}),
    };
    leidos.set(fichero, leido);
    while (leidos.size > LEIDOS_MAX) leidos.delete(leidos.keys().next().value!);
    return {
      ok: true,
      fichero,
      dibujo,
      referencias,
      huella: leido.huella,
      ...(huellaRefs ? { huellaRefs } : {}),
    };
  } catch (e) {
    return {
      ok: false,
      mensaje: `${basename(fichero)} no se puede leer: ${e instanceof ErrorDxf || e instanceof Error ? e.message : String(e)}`,
    };
  }
}

export type LecturaGeometria =
  | { ok: true; fichero: string; dibujo: DibujoCad; plano: DibujoDxf; referencias: string[]; huella: string }
  | { ok: false; mensaje: string };

/**
 * El plano con su geometría: el dibujo para medir, con el trazo de cada
 * elemento, y sus segmentos y textos aplanados, que es lo que se pinta
 * (`plano_vista`). No se guarda: pesa mucho más que el dibujo para medir.
 */
export function leerPlanoConGeometria(fichero: string): LecturaGeometria {
  if (!existsSync(fichero) || !statSync(fichero).isFile())
    return { ok: false, mensaje: `no existe el fichero ${fichero}` };
  if (!esFicheroCad(fichero))
    return { ok: false, mensaje: `${basename(fichero)} no es un .dwg ni un .dxf` };
  try {
    const carpeta = dirname(fichero);
    const referencias: string[] = [];
    const visto = new Set<string>([fichero.toLowerCase()]);
    const principal = leerFichero(fichero);
    const { dxf, xrefs } = fundirXrefs(principal.dxf, (nombre) => {
      const f = ficheroDeXref(carpeta, nombre);
      if (!f || visto.has(f.toLowerCase())) return null;
      visto.add(f.toLowerCase());
      try {
        const x = leerFichero(f);
        referencias.push(f);
        return x.dxf;
      } catch {
        return null;
      }
    });
    return { ok: true, fichero, referencias, huella: principal.huella, ...leerDibujo(dxf, xrefs, { trazos: true }) };
  } catch (e) {
    return {
      ok: false,
      mensaje: `${basename(fichero)} no se puede leer: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

export interface FicheroPlano {
  fichero: string;
  nombre: string;
  tipo: 'dwg' | 'dxf' | 'pdf';
  kB: number;
  modificado: string;
}

/** Los planos (DWG, DXF y PDF) de una carpeta y de sus subcarpetas directas. */
export function planosEnCarpeta(carpeta: string): FicheroPlano[] {
  const out: FicheroPlano[] = [];
  const mirar = (dir: string, hondo: boolean) => {
    let dentro: string[];
    try {
      dentro = readdirSync(dir);
    } catch {
      return;
    }
    for (const n of dentro.sort((a, b) => a.localeCompare(b, 'es'))) {
      if (n.startsWith('.')) continue;
      const f = join(dir, n);
      let s;
      try {
        s = statSync(f);
      } catch {
        continue;
      }
      if (s.isDirectory()) {
        if (hondo) mirar(f, false);
        continue;
      }
      const ext = extname(n).toLowerCase();
      if (ext !== '.dwg' && ext !== '.dxf' && ext !== '.pdf') continue;
      out.push({
        fichero: f,
        nombre: n,
        tipo: ext.slice(1) as FicheroPlano['tipo'],
        kB: Math.round(s.size / 1024),
        modificado: s.mtime.toISOString().slice(0, 10),
      });
    }
  };
  mirar(carpeta, true);
  return out;
}
