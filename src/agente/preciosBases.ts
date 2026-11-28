/* ===========================================================================
   agente/preciosBases — los precios de la obra frente a las bases (Node).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §7.2, B4)

   Un precio a mano, de una oferta o adaptado no tiene quien lo respalde: se
   compara con las partidas parecidas de las bases del técnico (las que da
   `buscar_base` con su título y que tienen su misma unidad) y se avisa si queda
   fuera de lo que valen. No es un error: una oferta puede ser más barata que
   cualquier base. Es para que el técnico lo mire.

   También lee una partida de una base entera, con su descompuesto: de ahí salen
   los rendimientos que el agente propone para una partida parecida.
   =========================================================================== */
import { baseAcumulada, itemImporteRec } from '../core/banco';
import { partidaImporte } from '../core/medicion';
import { fmtEur } from '../core/money';
import { fuenteDePrecio, textoFuente } from '../core/precioFuente';
import type { Banco } from '../core/types';
import { buscarEnIndices, terminos } from '../ai/referenciaBusqueda';
import type { ObraState } from '../store';
import { ficherosDeBases, leerBase, partidaDeBase } from './bases';
import type { Diagnostico } from './validar';

/** Partidas de la obra que se comparan como mucho (las que más pesan primero). */
export const TOPE_COMPARADAS = 150;
/** Parecidas que hacen falta para dar un intervalo. */
export const MIN_PARECIDAS = 3;
/** Cuánto puede salirse del intervalo sin avisar (fracción). */
export const HOLGURA = 0.1;
/** Parecidas que se piden a la búsqueda. */
const PARECIDAS = 12;

/** «M2», «m2» y «m²» son la misma unidad. */
export function unidadNormal(ud: string): string {
  return ud
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^m2$/, 'm²')
    .replace(/^m3$/, 'm³')
    .replace(/^(u|ud|uds|und)$/, 'ud')
    .replace(/^(ml|m\.l)$/, 'm');
}

export interface ComparacionPrecios {
  avisos: Diagnostico[];
  /** Precios a mano, de oferta o adaptados que hay en la obra. */
  candidatas: number;
  /** Las que se han comparado (con parecidas bastantes en las bases). */
  comparadas: number;
  /** Las que no tienen parecidas bastantes: no se puede decir nada de ellas. */
  sinParecidas: number;
  fueraDeRango: number;
  /** Si había más candidatas que el tope. */
  truncado: boolean;
  bases: { base: string; nombre: string }[];
  fallidas: { base: string; mensaje: string }[];
}

/** Compara con las bases los precios de la obra que no vienen de una base. */
export function compararPreciosConBases(
  st: ObraState,
  rutas: readonly string[],
): ComparacionPrecios {
  const { ficheros, fallidas } = ficherosDeBases(rutas);
  const out: ComparacionPrecios = {
    avisos: [],
    candidatas: 0,
    comparadas: 0,
    sinParecidas: 0,
    fueraDeRango: 0,
    truncado: false,
    bases: [],
    fallidas,
  };
  const indices = [];
  for (const f of ficheros) {
    const l = leerBase(f);
    if (!l.ok) {
      out.fallidas.push({ base: f, mensaje: l.mensaje });
      continue;
    }
    out.bases.push({ base: f, nombre: l.base.fuente.name });
    indices.push(l.base.indice);
  }
  if (!indices.length) return out;

  const candidatas = st.chapters
    .flatMap((ch) => st.partidas[ch.id] ?? [])
    .map((p) => ({ p, fuente: fuenteDePrecio(p, st.recursos) }))
    .filter(
      ({ p, fuente }) =>
        (fuente.tipo === 'mano' || fuente.tipo === 'oferta' || fuente.tipo === 'adaptada') &&
        terminos(p.title).length > 0,
    )
    .sort((a, b) => partidaImporte(b.p, st.rates.coefK) - partidaImporte(a.p, st.rates.coefK));
  out.candidatas = candidatas.length;
  out.truncado = candidatas.length > TOPE_COMPARADAS;

  for (const { p, fuente } of candidatas.slice(0, TOPE_COMPARADAS)) {
    const ud = unidadNormal(p.ud);
    const parecidas = buscarEnIndices(indices, p.title, PARECIDAS)
      .map((a) => a.entrada)
      .filter((e) => e.precio > 0 && unidadNormal(e.ud) === ud);
    if (parecidas.length < MIN_PARECIDAS) {
      out.sinParecidas += 1;
      continue;
    }
    out.comparadas += 1;
    const precios = parecidas.map((e) => e.precio);
    const min = Math.min(...precios);
    const max = Math.max(...precios);
    if (p.precio >= min * (1 - HOLGURA) && p.precio <= max * (1 + HOLGURA)) continue;
    out.fueraDeRango += 1;
    const cerca = [...parecidas].sort(
      (a, b) => Math.abs(a.precio - p.precio) - Math.abs(b.precio - p.precio),
    )[0]!;
    out.avisos.push({
      codigo: 'precio/fuera-de-rango',
      mensaje:
        `la partida ${p.pos} ${p.title} vale ${fmtEur(p.precio)}/${p.ud || 'ud'} (${textoFuente(fuente)}) y las ${parecidas.length} parecidas de las bases van de ${fmtEur(min)} a ${fmtEur(max)}; ` +
        `la más cercana es ${cerca.code} ${cerca.title} (${fmtEur(cerca.precio)}). Míralo con el técnico`,
      ref: p.pos,
    });
  }
  return out;
}

export type PartidaBaseEntera =
  | { ok: true; fuente: string; partida: ReturnType<typeof entera> }
  | { ok: false; mensaje: string };

function entera(
  p: NonNullable<Extract<ReturnType<typeof partidaDeBase>, { ok: true }>>['copia']['partida'],
) {
  // El banco de esta partida sola: con él sale el importe de cada línea, también
  // el de los porcentajes, que van sobre lo acumulado.
  const banco: Banco = {};
  for (const it of p.items)
    if (it.type !== '%CI')
      banco[it.code] = {
        type: it.type,
        desc: it.desc ?? '',
        ud: it.ud ?? '',
        precio: it.precio ?? 0,
      };
  return {
    codigo: p.code,
    titulo: p.title,
    ud: p.ud,
    precio: p.precio,
    ...(p.desc ? { descripcion: p.desc } : {}),
    descompuesto: p.items.map((it, i) => {
      const pct = it.type === '%CI';
      const base = pct ? baseAcumulada(p.items, banco, i) : 0;
      return {
        codigo: it.code,
        tipo: it.type,
        rendimiento: it.cantidad,
        ud: pct ? '%' : (it.ud ?? ''),
        descripcion: it.desc ?? '',
        precio: pct ? base : (it.precio ?? 0),
        importe: itemImporteRec(it, banco, base),
      };
    }),
  };
}

/** Una partida de una base, con su descompuesto: sus recursos y rendimientos. */
export function partidaBaseEntera(ruta: string, ref: string): PartidaBaseEntera {
  const r = partidaDeBase(ruta, ref);
  if (!r.ok) return r;
  return { ok: true, fuente: r.copia.sourceName, partida: entera(r.copia.partida) };
}
