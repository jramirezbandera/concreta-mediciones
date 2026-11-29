/* ===========================================================================
   core/dibujosDeObra — los dibujos que nombra una obra y no tiene adjuntos.
   ---------------------------------------------------------------------------
   El agente mide sobre los DWG de la carpeta de la obra (`planos/…`) y deja su
   nombre y su ruta en cada línea, en cada fila del plan de medición y en cada
   zona. La app, para enseñarlos, necesita esos dibujos como planos de la obra.
   Esto dice cuáles faltan; traerlos de la carpeta es cosa de `persist/carpeta`.

   · Un dibujo ya adjunto, por su huella, por una huella anterior o por el
     nombre del fichero (otra versión), no falta.
   · Un plano QUITADO con ese nombre tampoco: el técnico lo quitó, y no se le
     vuelve a meter por la puerta de atrás.
   · Puro: sin React ni navegador.
   =========================================================================== */
import { origenCadLegible, planoLegible } from './planoDatos';
import type { PartidasMap, PlanoMeta } from './types';

/** Un dibujo nombrado por la obra. */
export interface DibujoNombrado {
  /** El nombre del fichero («I08-ELECTRICIDAD.dwg»). */
  nombre: string;
  /** Desde la carpeta de la obra, con «/» («planos/I08-ELECTRICIDAD.dwg»). */
  ruta?: string;
  /** La huella con la que se midió o se propuso, si se sabe. */
  huella?: string;
}

interface ConDibujos {
  planos: unknown;
  partidas: PartidasMap;
  planMedicion?: { filas?: readonly { plano?: unknown }[] } | null;
  zonas?: readonly { tipo?: unknown; plano?: unknown }[] | null;
}

const RE_CAD = /\.(dwg|dxf)$/i;
const texto = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const clave = (nombre: string) => nombre.trim().toLowerCase();

function referencia(x: unknown): DibujoNombrado | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (!texto(r.nombre) || !RE_CAD.test(r.nombre)) return null;
  return {
    nombre: r.nombre.trim(),
    ...(texto(r.ruta) ? { ruta: r.ruta.trim() } : {}),
    ...(texto(r.huella) ? { huella: r.huella } : {}),
  };
}

/** Los dibujos CAD que nombran las líneas, el plan y las zonas de la obra y que
 *  no están entre sus planos. Uno por nombre de fichero, en el orden en que salen. */
export function dibujosSinAdjuntar(d: ConDibujos): DibujoNombrado[] {
  const cads = (Array.isArray(d.planos) ? d.planos : []).filter(
    (p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad',
  );
  const huellas = new Set(cads.flatMap((p) => [p.huella, ...(p.huellasAnteriores ?? [])]));
  const nombres = new Set(cads.map((p) => clave(p.archivo)));

  const out = new Map<string, DibujoNombrado>();
  const ver = (x: unknown) => {
    const r = referencia(x);
    if (!r) return;
    const k = clave(r.nombre);
    if (nombres.has(k) || (r.huella && huellas.has(r.huella)) || out.has(k)) return;
    out.set(k, r);
  };
  for (const ps of Object.values(d.partidas ?? {}))
    for (const p of ps ?? [])
      for (const l of p.med ?? []) if (origenCadLegible(l.origen)) ver(l.origen.plano);
  for (const f of d.planMedicion?.filas ?? []) ver(f.plano);
  for (const z of d.zonas ?? []) if (z.tipo === 'cad') ver(z.plano);
  return [...out.values()];
}
