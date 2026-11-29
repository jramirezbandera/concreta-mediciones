/* ===========================================================================
   features/planos/referencias — las referencias externas de un dibujo CAD.
   ---------------------------------------------------------------------------
   Un proyecto dibujado en varios DWG suele colgar de uno con la planta
   («00-BASES»): las hojas y los muros están en él, y cada DWG de instalación
   solo trae lo suyo. El agente las lee de la carpeta del plano; en la app no
   hay carpeta, así que una referencia es OTRO plano de la obra, adjunto como
   cualquiera, que se llama como ella («00-BASES.dwg»).

   · Se busca por el nombre del fichero, sin extensión y sin mayúsculas, como
     el agente (`agente/planosCad.ficheroDeXref`): el DWG antes que el DXF.
   · Un plano quitado sigue sirviendo de referencia mientras estén sus bytes:
     quitarlo de la lista no cambia las hojas de los demás.
   · Si al abrir un dibujo sus hojas no son las que tiene apuntadas (ha llegado
     su referencia, o ya no está), `cuadrarConElDibujo` lo pone al día. Con
     líneas medidas a mano sobre sus páginas no se toca: se sigue leyendo como
     se midió.
   =========================================================================== */
import { planoLegible } from '../../core/planoDatos';
import { nombreSinExtension } from '../../core/planoTipo';
import type { Escala, PlanoMeta } from '../../core/types';
import { leerBytes } from '../../persist/planos';
import { useObraStore } from '../../store';
import { nextCalRev } from '../../store/base';
import { lineasDePlano } from '../../store/slices/planosSlice';
import type { DocCad } from './cadTipos';
import type { CargarReferencia } from './pdfTipos';

const cads = (): PlanoMeta[] =>
  useObraStore.getState().planos.filter((p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad');

/** El plano de la obra que es la referencia `nombre` de `archivo`. */
function planoDeReferencia(nombre: string, archivo: string): PlanoMeta | undefined {
  const n = nombre.toLowerCase();
  const candidatos = cads().filter(
    (p) => p.archivo !== archivo && nombreSinExtension(p.archivo).toLowerCase() === n,
  );
  const orden = (p: PlanoMeta) => (p.quitado ? 2 : 0) + (/\.dwg$/i.test(p.archivo) ? 0 : 1);
  return candidatos.sort((a, b) => orden(a) - orden(b))[0];
}

/** De dónde salen las referencias externas del dibujo `archivo`: de los planos
 *  de la obra en pantalla. */
export function referenciasDeLaObra(archivo: string): CargarReferencia {
  return async (nombre) => {
    const p = planoDeReferencia(nombre, archivo);
    if (!p) return undefined;
    try {
      return await leerBytes(p.huella);
    } catch {
      return undefined;
    }
  };
}

/** Lo que cambia las referencias de los dibujos de la obra: sus planos CAD.
 *  Sirve de clave para volver a abrir uno cuando llega (o se va) otro. */
export function claveReferencias(planos: readonly unknown[], archivo: string): string {
  return planos
    .filter((p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad' && p.archivo !== archivo)
    .map((p) => `${p.archivo.toLowerCase()}:${p.huella}`)
    .sort()
    .join('|');
}

/** Las escalas que trae el dibujo, una por página; vacío si sus unidades son
 *  una suposición (se calibra a mano). */
export function escalasDelDibujo(doc: DocCad): Record<number, Escala> {
  const at = new Date().toISOString();
  const escalas: Record<number, Escala> = {};
  doc.escalas()?.forEach((e, i) => {
    escalas[i + 1] = { rev: nextCalRev(), mPorUnidad: e.mPorUnidad, n: e.n, at };
  });
  return escalas;
}

/** «Falta la referencia externa «00-BASES»: adjunta también…», o nada. */
export function avisoReferencias(doc: DocCad): string | undefined {
  const f = doc.referenciasQueFaltan();
  if (!f.length) return undefined;
  const nombres = f.map((n) => `«${n}»`).join(', ');
  return f.length === 1
    ? `Falta la referencia externa ${nombres}: lo que dibuja no se ve ni se cuenta. Adjunta también ese fichero (${f[0]}.dwg) y aparecerá en este plano, con sus hojas.`
    : `Faltan las referencias externas ${nombres}: lo que dibujan no se ve ni se cuenta. Adjunta también esos ficheros y aparecerán en este plano, con sus hojas.`;
}

export type Cuadre =
  /** Las hojas del dibujo son las apuntadas. */
  | { tipo: 'igual' }
  /** Se han puesto al día los planos de la obra con esa huella. */
  | { tipo: 'actualizado'; antes: number; ahora: number }
  /** Tiene líneas medidas a mano sobre las páginas de antes: no se toca. */
  | { tipo: 'con-lineas'; apuntadas: number };

/**
 * Pone al día los planos de la obra que usan este dibujo (`huella`) si sus
 * hojas ya no son las apuntadas. No es un cambio del técnico: es la obra
 * diciendo lo que el dibujo es ahora.
 */
export function cuadrarConElDibujo(huella: string, doc: DocCad): Cuadre {
  const obra = useObraStore.getState();
  const suyos = cads().filter((p) => !p.quitado && p.huella === huella);
  const distintos = suyos.filter((p) => p.paginas !== doc.paginas);
  if (!distintos.length) return { tipo: 'igual' };
  const conLineas = distintos.find((p) => lineasDePlano(obra.partidas, p.id) > 0);
  if (conLineas) return { tipo: 'con-lineas', apuntadas: conLineas.paginas };
  const hojasDeZonas: Record<string, number> = {};
  for (const z of obra.zonas ?? [])
    if (z.tipo === 'cad' && z.plano.huella === huella)
      hojasDeZonas[z.id] = doc.hojaEn((z.caja[0] + z.caja[2]) / 2, (z.caja[1] + z.caja[3]) / 2);
  const antes = distintos[0]!.paginas;
  for (const p of distintos)
    useObraStore.getState().releerPlanoCad({
      planoId: p.id,
      paginas: doc.paginas,
      escalas: escalasDelDibujo(doc),
      hojasDeZonas,
      expect: { docToken: useObraStore.getState().docToken, huella },
    });
  return { tipo: 'actualizado', antes, ahora: doc.paginas };
}
