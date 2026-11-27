/* ===========================================================================
   features/planos/cadMarcas — las líneas del agente y el plano CAD de la obra.

   Una línea medida con `medir_en_plano` guarda el dibujo con el que se midió
   (su nombre y su huella), no un plano de la obra: el agente mide sobre el
   fichero del disco. Cuando el técnico adjunta ese mismo dibujo, se casan por
   la huella, y la línea se puede ver marcada en el visor. Si adjunta otra
   versión (otra huella, el mismo nombre de fichero), también se casan, y el
   visor avisa de que es otra versión. Puro: sin React.
   =========================================================================== */
import { planoLegible } from '../../core/planoDatos';
import type { OrigenCad, PlanoMeta } from '../../core/types';

const mismoNombre = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** ¿Es `plano` el dibujo con el que se midió `o`, o una versión suya? */
export function esDeEstePlano(o: OrigenCad, plano: PlanoMeta): boolean {
  if (plano.tipo !== 'cad') return false;
  return (
    o.plano.huella === plano.huella ||
    (plano.huellasAnteriores ?? []).includes(o.plano.huella) ||
    mismoNombre(o.plano.nombre, plano.archivo)
  );
}

/** El plano CAD de la obra donde ver una línea: el de su huella y, si no, el de su nombre. */
export function planoDeOrigen(o: OrigenCad, planos: readonly unknown[]): PlanoMeta | null {
  const vivos = planos.filter(
    (p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad' && !p.quitado,
  );
  return (
    vivos.find((p) => p.huella === o.plano.huella) ??
    vivos.find((p) => (p.huellasAnteriores ?? []).includes(o.plano.huella)) ??
    vivos.find((p) => mismoNombre(o.plano.nombre, p.archivo)) ??
    null
  );
}

/** La hoja por la que empezar a buscar lo que midió una línea. */
export function hojaDeOrigen(o: OrigenCad): number {
  if (o.parte.por === 'hoja' && o.parte.hoja >= 1) return o.parte.hoja;
  const h = o.consulta.hoja?.find((n) => n >= 1);
  return h ?? 1;
}
