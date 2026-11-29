/* ===========================================================================
   core/cadConsulta — la consulta con la que se mide sobre un plano CAD.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §5, B2)

   Una consulta es lo que se le pide a `core/cadMedir`: qué se mide y dónde
   (capas, bloques, hojas, una zona). Es JSON puro y va en tres sitios:

     · la orden `medir` del agente, que solo lee;
     · la operación `medir_en_plano`, que escribe las líneas;
     · el `origen` de cada línea medida así, para poder repetirla.

   Aquí no entra el lector de DWG: esto corre también en la app, que enseña la
   consulta de una línea y repite el diario del agente sin tener el dibujo.
   =========================================================================== */

/** [x0, y0, x1, y1], en coordenadas del dibujo. */
export type Caja = [number, number, number, number];

export type QueMedir = 'recuento' | 'longitud' | 'area' | 'perimetro';
export const SOMBREADOS = ['solo', 'tambien'] as const;
export type Sombreados = (typeof SOMBREADOS)[number];
export const QUE_MEDIR: readonly QueMedir[] = ['recuento', 'longitud', 'area', 'perimetro'];

export const UNIDADES_DIBUJO = ['m', 'cm', 'mm'] as const;
export type UnidadDibujo = (typeof UNIDADES_DIBUJO)[number];
export const A_METROS: Record<UnidadDibujo, number> = { m: 1, cm: 0.01, mm: 0.001 };

export interface Consulta {
  que: QueMedir;
  /** Capas (patrones con «*»). Sin decirlas, todas. */
  capa?: string[];
  /** Bloques (patrones). Solo para el recuento. */
  bloque?: string[];
  /** Recuento de rótulos: los textos que son esto (patrones, el texto entero:
   *  «P2», «V1*»), en vez de bloques. Para lo que el plano solo nombra con su
   *  etiqueta: la carpintería («P2» en cada puerta de ese tipo). */
  texto?: string[];
  /** Hojas, por su número. */
  hoja?: number[];
  /** Solo lo que cae en este rectángulo, en coordenadas del dibujo. */
  dentro?: Caja;
  /** [v17] El nombre de la zona de la obra que da `dentro` («Nave norte»). Lo
   *  que cuenta es `dentro`: el nombre es para leerla. Sin `dentro`, quien mide
   *  la busca en las zonas de la obra (`core/zonas.resolverZona`). */
  zona?: string;
  /** Menos lo que cae en estos (la leyenda, el cajetín). */
  fuera?: Caja[];
  /** Bloques cuyo interior también cuenta (patrones), o 'todos'. */
  contenedores?: string[] | 'todos';
  /** Recuento: los que estén a menos de esta distancia (m) cuentan como un grupo. */
  agrupar?: number;
  /** Recuento, con `agrupar`: solo los grupos de exactamente tantos, y cada grupo
   *  cuenta 1 (dos bases juntas son una base doble). Sin él, `agrupar` solo informa. */
  grupo?: number;
  /** Área y perímetro: los sombreados (HATCH), que si no no cuentan. 'solo': solo
   *  ellos (una superficie que solo está sombreada); 'tambien': ellos y los
   *  recintos, sin contar dos veces el sombreado que rellena un recinto. */
  sombreados?: Sombreados;
  /** Con `sombreados`: solo los sombreados de estos patrones (patrones con «*»):
   *  «AR-HBONE», «ANSI3*». Los recintos no tienen patrón: este filtro no los toca. */
  patron?: string[];
  /** [v18] El rótulo que lleva cada elemento al lado (patrones del texto
   *  entero: «C?», «C??» para los circuitos): el más cercano a menos de
   *  `RADIO_ROTULO`. Da el reparto por rótulo y el desglose `rotulo`. */
  rotulo?: string[];
  /** Longitud por el eje: cada tabique (las dos caras paralelas de la capa,
   *  emparejadas, `core/cadEjes`) cuenta una vez, por su eje, y no sus dos caras.
   *  Da el reparto por espesor. */
  eje?: boolean;
  /** Con `eje`: solo los tabiques de este espesor, [mín, máx] en metros
   *  (`[0.09, 0.11]`). El espesor es lo que distingue el tipo de tabique. */
  espesor?: [number, number];
  /** Con `eje`: a cinta corrida, sin descontar los huecos de paso (las puertas):
   *  dos tramos del mismo eje y espesor a menos de `HUECO_CINTA` cuentan seguidos. */
  cintaCorrida?: boolean;
  /** Área: solo los recintos entre estos m². */
  areaMin?: number;
  areaMax?: number;
  /** Cuántos elementos se listan (por defecto 60). */
  max?: number;
}

/** Un patrón con «*» y «?», sin distinguir mayúsculas. Casa con el nombre entero o con
 *  lo que va tras el «|» de una referencia externa («formato» casa con «00-BASES|formato»). */
export function patron(p: string): (nombre: string) => boolean {
  const re = new RegExp(
    `^${p
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    'i',
  );
  return (nombre) =>
    re.test(nombre) || (nombre.includes('|') && re.test(nombre.slice(nombre.lastIndexOf('|') + 1)));
}
/** Metros: los espesores entre los que se emparejan las caras de un tabique (`eje`). */
export const ESPESOR_EJE = { min: 0.03, max: 0.4 } as const;
/** Metros: a cinta corrida, el hueco más ancho que se cuenta (una puerta de paso). */
export const HUECO_CINTA = 1.5;
/** Metros: un espesor solo («espesor: 0.1») vale por ± esto. */
export const HOLGURA_ESPESOR = 0.005;
/** Metros: el rótulo de un elemento (`rotulo`) está a menos de esto. */
export const RADIO_ROTULO = 0.6;

/** Topes de una consulta escrita por otro (un agente, un diario, un .json importado). */
export const TOPES_CONSULTA = {
  patrones: 50,
  largoPatron: 120,
  hojas: 500,
  cajas: 50,
  /** Metros: el espesor más grueso que se empareja con `eje`. */
  espesor: 1,
  /** Metros: más lejos ya no son «juntos». */
  agrupar: 5,
  grupo: 20,
} as const;

const CAMPOS = [
  'que',
  'capa',
  'bloque',
  'texto',
  'hoja',
  'dentro',
  'zona',
  'fuera',
  'contenedores',
  'agrupar',
  'grupo',
  'areaMin',
  'areaMax',
  'sombreados',
  'patron',
  'rotulo',
  'eje',
  'espesor',
  'cintaCorrida',
] as const;

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const finito = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

class Mal extends Error {}
const r4 = (x: number) => Math.round(x * 10000) / 10000;

function patrones(o: Obj, k: string): string[] | undefined {
  const v = o[k];
  if (v === undefined || v === null) return undefined;
  const lista = typeof v === 'string' ? [v] : v;
  if (
    !Array.isArray(lista) ||
    lista.length === 0 ||
    lista.length > TOPES_CONSULTA.patrones ||
    lista.some((x) => typeof x !== 'string' || !x.trim() || x.length > TOPES_CONSULTA.largoPatron)
  )
    throw new Mal(`«${k}» tiene que ser una lista de nombres o patrones («TABIQUE*»)`);
  return lista as string[];
}

function caja(v: unknown, k: string): Caja {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(finito))
    throw new Mal(`«${k}» tiene que ser un rectángulo [x0, y0, x1, y1]`);
  const c = v as number[];
  // Las esquinas, en cualquier orden.
  return [
    Math.min(c[0]!, c[2]!),
    Math.min(c[1]!, c[3]!),
    Math.max(c[0]!, c[2]!),
    Math.max(c[1]!, c[3]!),
  ];
}

function positivo(o: Obj, k: string): number | undefined {
  const v = o[k];
  if (v === undefined || v === null) return undefined;
  if (!finito(v) || v < 0) throw new Mal(`«${k}» tiene que ser un número, y no negativo`);
  return v;
}

export type LecturaConsulta = { ok: true; consulta: Consulta } | { ok: false; mensaje: string };

/**
 * `agrupar` y `grupo` de una consulta que se guarda (la de una línea o una
 * fila): van juntos y solo en un recuento. `agrupar` solo, que da el reparto
 * por tamaños, es de la orden `medir`, que lo mira; aquí no mediría nada.
 * Devuelve el problema, los dos, o `null` si no hay ninguno.
 */
export function problemaGrupo(
  raw: Record<string, unknown>,
): string | { agrupar: number; grupo: number } | null {
  const a = raw.agrupar;
  const g = raw.grupo;
  if ((a === undefined || a === null) && (g === undefined || g === null)) return null;
  if (g === undefined || g === null)
    return '«agrupar» solo no mide nada: con «grupo» cuenta los grupos de ese tamaño (2 = las bases dobles). Para ver cuántos hay de cada tamaño, mira antes con medir y agrupar';
  if (!Number.isInteger(g) || (g as number) < 1 || (g as number) > TOPES_CONSULTA.grupo)
    return `«grupo» es cuántos van juntos: un número entero de 1 a ${TOPES_CONSULTA.grupo}`;
  if (raw.que !== 'recuento') return '«grupo» solo vale para el recuento';
  if (a === undefined || a === null)
    return '«grupo» necesita «agrupar»: a cuántos metros como mucho están los del mismo grupo (0,3 para unas bases juntas)';
  if (!finito(a) || a <= 0 || a > TOPES_CONSULTA.agrupar)
    return `«agrupar» es una distancia en metros, mayor que 0 y de ${TOPES_CONSULTA.agrupar} como mucho`;
  return { agrupar: a, grupo: g as number };
}

/**
 * Lee una consulta con validación estricta: un campo que no existe o mal
 * escrito es un error, no se calla. `max` no entra (es de la orden `medir`:
 * cuántos se listan), y `agrupar` solo entra con `grupo` (`problemaGrupo`).
 */
export function leerConsulta(raw: unknown): LecturaConsulta {
  try {
    if (!esObj(raw)) throw new Mal('la consulta tiene que ser un objeto');
    for (const k of Object.keys(raw))
      if (!(CAMPOS as readonly string[]).includes(k))
        throw new Mal(`«${k}» no es un campo de la consulta (son: ${CAMPOS.join(', ')})`);
    const que = raw.que;
    if (typeof que !== 'string' || !(QUE_MEDIR as readonly string[]).includes(que))
      throw new Mal(`«que» es ${QUE_MEDIR.join(', ')}`);
    const c: Consulta = { que: que as QueMedir };
    const capa = patrones(raw, 'capa');
    if (capa) c.capa = capa;
    const bloque = patrones(raw, 'bloque');
    if (bloque) {
      if (que !== 'recuento') throw new Mal('«bloque» solo vale para el recuento');
      c.bloque = bloque;
    }
    const texto = patrones(raw, 'texto');
    if (texto) {
      if (que !== 'recuento') throw new Mal('«texto» solo vale para el recuento (de rótulos)');
      if (bloque) throw new Mal('«texto» cuenta rótulos y «bloque» cuenta bloques: uno de los dos');
      c.texto = texto;
    }
    if (raw.hoja !== undefined && raw.hoja !== null) {
      const h = typeof raw.hoja === 'number' ? [raw.hoja] : raw.hoja; // «hoja: 8» vale por [8]
      if (
        !Array.isArray(h) ||
        h.length === 0 ||
        h.length > TOPES_CONSULTA.hojas ||
        h.some((x) => !Number.isInteger(x) || (x as number) < 0)
      )
        throw new Mal('«hoja» tiene que ser una lista de números de hoja');
      c.hoja = h as number[];
    }
    if (raw.dentro !== undefined && raw.dentro !== null) c.dentro = caja(raw.dentro, 'dentro');
    if (raw.zona !== undefined && raw.zona !== null) {
      if (typeof raw.zona !== 'string' || !raw.zona.trim() || raw.zona.length > TOPES_CONSULTA.largoPatron)
        throw new Mal('«zona» tiene que ser el nombre de una zona de la obra');
      c.zona = raw.zona.trim();
    }
    if (raw.fuera !== undefined && raw.fuera !== null) {
      if (!Array.isArray(raw.fuera) || raw.fuera.length > TOPES_CONSULTA.cajas)
        throw new Mal('«fuera» tiene que ser una lista de rectángulos [x0, y0, x1, y1]');
      if (raw.fuera.length) c.fuera = raw.fuera.map((x) => caja(x, 'fuera'));
    }
    if (raw.contenedores === 'todos') c.contenedores = 'todos';
    else {
      const cont = patrones(raw, 'contenedores');
      if (cont) c.contenedores = cont.includes('*') ? 'todos' : cont;
    }
    const g = problemaGrupo(raw);
    if (typeof g === 'string') throw new Mal(g);
    if (g) {
      c.agrupar = g.agrupar;
      c.grupo = g.grupo;
    }
    const min = positivo(raw, 'areaMin');
    const max = positivo(raw, 'areaMax');
    if (min !== undefined) c.areaMin = min;
    if (max !== undefined) c.areaMax = max;
    if (raw.sombreados !== undefined && raw.sombreados !== null) {
      if (!(SOMBREADOS as readonly unknown[]).includes(raw.sombreados))
        throw new Mal(
          '«sombreados» es "solo" (solo los sombreados) o "tambien" (ellos y los recintos)',
        );
      if (que !== 'area' && que !== 'perimetro')
        throw new Mal('«sombreados» solo vale para el área y el perímetro');
      c.sombreados = raw.sombreados as Sombreados;
    }
    if (raw.eje !== undefined && raw.eje !== null && raw.eje !== false) {
      if (raw.eje !== true) throw new Mal('«eje» es true (medir los tabiques por su eje) o no se pone');
      if (que !== 'longitud') throw new Mal('«eje» solo vale para la longitud');
      c.eje = true;
    }
    if (raw.espesor !== undefined && raw.espesor !== null) {
      if (!c.eje) throw new Mal('«espesor» es el de los tabiques medidos por su eje: va con «eje»');
      const v = raw.espesor;
      const par = finito(v) ? [v - HOLGURA_ESPESOR, v + HOLGURA_ESPESOR] : v;
      if (
        !Array.isArray(par) ||
        par.length !== 2 ||
        !par.every(finito) ||
        (par[0] as number) < 0 ||
        (par[1] as number) <= 0 ||
        (par[0] as number) > (par[1] as number) ||
        (par[1] as number) > TOPES_CONSULTA.espesor
      )
        throw new Mal(
          `«espesor» es [mín, máx] en metros ([0.09, 0.11]) o un espesor solo (0.1, que vale por ± ${HOLGURA_ESPESOR} m), de ${TOPES_CONSULTA.espesor} m como mucho`,
        );
      c.espesor = [r4(par[0] as number), r4(par[1] as number)];
    }
    if (raw.cintaCorrida !== undefined && raw.cintaCorrida !== null && raw.cintaCorrida !== false) {
      if (raw.cintaCorrida !== true)
        throw new Mal('«cintaCorrida» es true (sin descontar los huecos de paso) o no se pone');
      if (!c.eje) throw new Mal('«cintaCorrida» es de los tabiques medidos por su eje: va con «eje»');
      c.cintaCorrida = true;
    }
    const rot = patrones(raw, 'rotulo');
    if (rot) c.rotulo = rot;
    const pat = patrones(raw, 'patron');
    if (pat) {
      if (!c.sombreados) throw new Mal('«patron» es el de los sombreados: va con «sombreados»');
      c.patron = pat;
    }
    return { ok: true, consulta: c };
  } catch (e) {
    if (e instanceof Mal) return { ok: false, mensaje: e.message };
    throw e;
  }
}

const NOMBRE_QUE: Record<QueMedir, string> = {
  recuento: 'Recuento',
  longitud: 'Longitud',
  area: 'Superficie',
  perimetro: 'Perímetro',
};

/** Un espesor en centímetros, para leerlo: «10 cm», «11,5 cm». */
export const centimetros = (m: number): string =>
  `${String(Math.round(m * 1000) / 10).replace('.', ',')} cm`;

/** Un rango de espesor, para leerlo: «de 9 a 11 cm» o, si es uno solo con su holgura, «10 cm». */
export function textoEspesor([a, b]: readonly [number, number]): string {
  if (Math.abs(b - a - 2 * HOLGURA_ESPESOR) < 1e-6) return centimetros((a + b) / 2);
  return `de ${centimetros(a).replace(' cm', '')} a ${centimetros(b)}`;
}

/** La consulta en una línea, para leerla: «Recuento · bloque ENCH16 · hoja 7». */
export function describirConsulta(c: Consulta): string {
  const bits: string[] = [NOMBRE_QUE[c.que]];
  if (c.bloque?.length) bits.push(`bloque ${c.bloque.join(', ')}`);
  if (c.texto?.length) bits.push(`rótulo ${c.texto.join(', ')}`);
  if (c.grupo !== undefined && c.agrupar !== undefined)
    bits.push(
      c.grupo === 1
        ? `sueltos (sin otro a menos de ${String(c.agrupar).replace('.', ',')} m)`
        : `en grupos de ${c.grupo} (a menos de ${String(c.agrupar).replace('.', ',')} m)`,
    );
  if (c.eje) bits.push('por el eje');
  if (c.espesor) bits.push(`espesor ${textoEspesor(c.espesor)}`);
  if (c.cintaCorrida) bits.push('a cinta corrida');
  if (c.capa?.length) bits.push(`capa ${c.capa.join(', ')}`);
  const pat = c.patron?.length ? ` ${c.patron.join(', ')}` : '';
  if (c.sombreados === 'solo') bits.push(`sombreados${pat}`);
  else if (c.sombreados === 'tambien') bits.push(`con los sombreados${pat}`);
  if (c.hoja?.length) bits.push(`hoja ${c.hoja.join(', ')}`);
  if (c.zona) bits.push(`en «${c.zona}»`);
  else if (c.dentro) bits.push('dentro de un rectángulo');
  if (c.fuera?.length)
    bits.push(c.fuera.length === 1 ? 'menos un rectángulo' : `menos ${c.fuera.length} rectángulos`);
  if (c.contenedores === 'todos') bits.push('con lo de dentro de los bloques');
  else if (c.contenedores?.length) bits.push(`con lo de dentro de ${c.contenedores.join(', ')}`);
  if (c.rotulo?.length) bits.push(`por rótulo ${c.rotulo.join(', ')}`);
  if (c.areaMin !== undefined && c.areaMax !== undefined)
    bits.push(`de ${c.areaMin} a ${c.areaMax} m²`);
  else if (c.areaMin !== undefined) bits.push(`desde ${c.areaMin} m²`);
  else if (c.areaMax !== undefined) bits.push(`hasta ${c.areaMax} m²`);
  return bits.join(' · ');
}

/** Lo que nombra la consulta, para el comentario de una línea: «ENCH16», «SUTIL». */
export function nombreConsulta(c: Consulta): string {
  const n = [...(c.bloque ?? []), ...(c.texto ?? []), ...(c.capa ?? [])]
    .map((p) => p.replace(/\*/g, ''))
    .filter(Boolean);
  if (c.espesor) n.push(textoEspesor(c.espesor));
  return n.length ? n.join(', ') : NOMBRE_QUE[c.que];
}
