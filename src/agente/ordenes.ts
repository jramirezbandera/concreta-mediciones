/* ===========================================================================
   agente/ordenes — las órdenes del agente, comunes al MCP y a la CLI.
   ---------------------------------------------------------------------------
   (docs/plan-agente-carpeta.md §6, F2)

   Cada orden es: nombre, descripción, esquema JSON de su entrada y una función
   que devuelve un objeto JSON. El MCP las publica como herramientas tal cual
   (`agente/mcp`) y la CLI las ejecuta con los mismos argumentos (`agente/cli`):
   la misma salida por los dos caminos.

   Cada orden que lee la obra la lee del disco en ese momento (regla 3 de la
   guía): nunca se trabaja con una copia vieja en memoria.
   =========================================================================== */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { APP_VERSION } from '../persist/persist';
import { SCHEMA_VERSION, selectCounts, selectPem, useObraStore } from '../store';
import { toEur } from '../core/money';
import { rawUuid } from '../core/id';
import { arbolObra, buscarEnObra, partidaObra, resumenObra } from './consultas';
import { cargarEnStore, editarObra, nuevaObra } from './editar';
import { leerObra, obrasEnCarpeta, resolverObra } from './fichero';
import { CARPETA_DERIVADOS, SUFIJO_OBRA, nombreAppJson, nombreFicheroObra } from './formato';
import type { Autor } from './diario';
import { leerEstadoApp, seleccionPara } from './seleccion';
import { TODAS_LAS_OPS } from './operaciones';
import { TIPOS_RECURSO, buscarEnBases, buscarRecursosEnBases, type TipoRecurso } from './bases';
import { compararPreciosConBases, partidaBaseEntera } from './preciosBases';
import { MAX_CONSULTAS, terminos } from '../ai/referenciaBusqueda';
import { TOPE as TOPE_AVISOS, validarObra } from './validar';
import { leerPlanoCad, leerPlanoConGeometria, planosEnCarpeta } from './planosCad';
import { ficheroDeFila, remedirObra } from './medirEnPlano';
import { ANCHO_VISTA, vistaDePlano } from './planoVista';
import { cuentaPlan, resumenFila } from '../core/planMedicion';
import {
  A_METROS,
  SOMBREADOS,
  UNIDADES_DIBUJO,
  leerConsulta,
  problemaGrupo,
  type Sombreados,
  type UnidadDibujo,
} from '../core/cadConsulta';
import { QUE_MEDIR, buscarTextos, inventario, medir, type Consulta, type QueMedir } from '../core/cadMedir';
import type { Caja } from '../core/cadDibujo';
import { aprenderDeObra, olvidarEntradas } from '../core/diccionarioOficina';
import {
  NOMBRE_FUERA,
  partesPorZona,
  resolverZona,
  enHojas,
  solapes,
  zonasDelDibujo,
  type Zona,
} from '../core/zonas';
import { fuenteDePrecio } from '../core/precioFuente';
import {
  entradaVista,
  escribirFicheroDiccionario,
  leerFicheroDiccionario,
  proponerParaPlano,
} from './diccionario';
import GUIA from './guia.md?raw';
import GUIA_MEDIR from './medir-planos.md?raw';

/** La app publicada. */
export const URL_APP = 'https://jramirezbandera.github.io/concreta-mediciones/';
export const NOMBRE_MCP = 'concreta-mediciones';

/** Las guías: la general y la de medir una obra entera sobre sus planos. */
export const TEMAS_GUIA = ['mediciones', 'medir-planos'] as const;
export type TemaGuia = (typeof TEMAS_GUIA)[number];

/** La guía sin la cabecera de la skill (`name`, `description`). */
export function textoGuia(tema: TemaGuia = 'mediciones'): string {
  return (tema === 'medir-planos' ? GUIA_MEDIR : GUIA).replace(/^---[\s\S]*?---\s*/, '');
}

type Esquema = Record<string, unknown>;
type Args = Record<string, unknown>;

/** Lo que devuelve una orden: `ok: false` con su motivo es un error para el cliente. */
export type Salida = Record<string, unknown> & { ok: boolean };

/**
 * Una orden puede devolver una imagen bajo esta clave (`{ mime, base64 }`). No
 * es parte de su JSON: el MCP la manda como imagen y la CLI no la escribe.
 */
export const CLAVE_IMAGEN = '_imagen';
export interface ImagenSalida {
  mime: string;
  base64: string;
}

/** Separa la imagen de una salida de lo que se escribe como JSON. */
export function sinImagen(s: Salida): { datos: Salida; imagen: ImagenSalida | null } {
  const { [CLAVE_IMAGEN]: imagen, ...datos } = s;
  return { datos: datos as Salida, imagen: (imagen as ImagenSalida | undefined) ?? null };
}

/** La sesión de este proceso: un MCP es una sesión del agente; una llamada de la CLI, otra. */
const SESION = rawUuid().replace(/-/g, '').slice(0, 10);

/** El autor de los lotes de este proceso, para el diario. */
export function autorDeEstaSesion(cliente?: string): Autor {
  return { sesion: SESION, ...(cliente ? { cliente } : {}), carpeta: process.cwd() };
}

/** Quién llama: el MCP lo saca de su cliente; la CLI se presenta como «cli». */
export interface Contexto {
  autor?: Autor;
}

export interface Orden {
  nombre: string;
  descripcion: string;
  entrada: Esquema;
  /** true si no cambia nada (el cliente puede no pedir permiso). */
  soloLectura: boolean;
  ejecutar(a: Args, ctx: Contexto): Salida;
}

const obj = (properties: Record<string, Esquema>, required: string[] = []): Esquema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const OBRA: Esquema = {
  type: 'string',
  description: `Ruta absoluta del fichero de la obra (*${SUFIJO_OBRA}) o de la carpeta de la obra, si solo tiene uno.`,
};

class Fallo extends Error {
  constructor(
    public motivo: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function ruta(a: Args, k: string): string {
  const v = a[k];
  if (typeof v !== 'string' || !v.trim()) throw new Fallo('argumentos', `falta «${k}»`);
  if (!isAbsolute(v))
    throw new Fallo('argumentos', `«${k}» tiene que ser una ruta absoluta (${v})`);
  return resolve(v);
}

/** Una lista de textos no vacíos (de 1 a `max`). */
function textos(a: Args, k: string, max = Infinity): string[] {
  const v = a[k];
  if (v === undefined || v === null) throw new Fallo('argumentos', `falta «${k}»`);
  if (!Array.isArray(v) || v.length === 0)
    throw new Fallo('argumentos', `«${k}» tiene que ser una lista no vacía`);
  if (v.length > max) throw new Fallo('argumentos', `«${k}» admite ${max} como mucho`);
  return v.map((x, i) => {
    if (typeof x !== 'string' || !x.trim())
      throw new Fallo('argumentos', `el ${i + 1}.º de «${k}» tiene que ser un texto no vacío`);
    return x;
  });
}

function textoArg(a: Args, k: string, opcional = false): string | undefined {
  const v = a[k];
  if (v === undefined || v === null) {
    if (opcional) return undefined;
    throw new Fallo('argumentos', `falta «${k}»`);
  }
  if (typeof v !== 'string') throw new Fallo('argumentos', `«${k}» tiene que ser un texto`);
  return v;
}

const PLANO: Esquema = { type: 'string', description: 'Ruta absoluta del plano (.dwg o .dxf).' };
const HOJAS: Esquema = {
  type: 'array',
  items: { type: 'integer', minimum: 0 },
  description: 'Hojas, por su número (el de plano_inventario; 0 = lo que está fuera de todas).',
};
const PATRONES = (que: string): Esquema => ({
  type: 'array',
  items: { type: 'string' },
  description: `${que}: nombres o patrones con «*» («TABIQUE*»), sin distinguir mayúsculas.`,
});
const CAJA = (description: string): Esquema => ({
  type: 'array',
  items: { type: 'number' },
  minItems: 4,
  maxItems: 4,
  description: `${description} [x0, y0, x1, y1], en coordenadas del dibujo.`,
});

/** Un número opcional. */
function numero(a: Args, k: string): number | undefined {
  const v = a[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v))
    throw new Fallo('argumentos', `«${k}» tiene que ser un número`);
  return v;
}

function entero(a: Args, k: string): number | undefined {
  const v = numero(a, k);
  if (v !== undefined && !Number.isInteger(v))
    throw new Fallo('argumentos', `«${k}» tiene que ser un número entero`);
  return v;
}

/** [x0, y0, x1, y1] con x0 ≤ x1 e y0 ≤ y1, se den las esquinas que se den. */
const ordenarCaja = (c: number[]): number[] => [
  Math.min(c[0]!, c[2]!),
  Math.min(c[1]!, c[3]!),
  Math.max(c[0]!, c[2]!),
  Math.max(c[1]!, c[3]!),
];

/** Una lista opcional de números: de `n`, o de los que sean (un número suelto vale por una lista de uno). */
function numeros(a: Args, k: string, n?: number): number[] | undefined {
  const crudo = a[k];
  if (crudo === undefined || crudo === null) return undefined;
  const v = n === undefined && typeof crudo === 'number' ? [crudo] : crudo;
  if (
    !Array.isArray(v) ||
    v.some((x) => typeof x !== 'number' || !Number.isFinite(x)) ||
    (n !== undefined && v.length !== n)
  )
    throw new Fallo('argumentos', `«${k}» tiene que ser una lista de ${n ? `${n} ` : ''}números`);
  return n === 4 ? ordenarCaja(v as number[]) : (v as number[]);
}

function enteros(a: Args, k: string): number[] | undefined {
  const v = numeros(a, k);
  if (v?.some((x) => !Number.isInteger(x)))
    throw new Fallo('argumentos', `«${k}» tiene que ser una lista de números enteros`);
  return v;
}

function cajas(a: Args, k: string): Caja[] {
  const v = a[k];
  if (!Array.isArray(v))
    throw new Fallo('argumentos', `«${k}» tiene que ser una lista de rectángulos [x0, y0, x1, y1]`);
  return v.map((c) => numeros({ [k]: c }, k, 4) as Caja);
}

/** Una lista opcional de patrones (o uno solo, como texto). */
function patrones(a: Args, k: string): string[] | undefined {
  const v = a[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string' && v.trim()) return [v];
  return textos(a, k);
}

/** El plano de `a.plano`, leído. */
function plano(a: Args) {
  const l = leerPlanoCad(ruta(a, 'plano'));
  if (!l.ok) throw new Fallo('plano', l.mensaje);
  return l;
}

const UNIDADES: Esquema = {
  type: 'string',
  enum: [...UNIDADES_DIBUJO],
  description:
    'Las unidades del dibujo, SOLO si el plano no las da seguras y el técnico te las ha dicho.',
};

function unidades(a: Args): UnidadDibujo | undefined {
  const v = a.unidades;
  if (v === undefined || v === null) return undefined;
  if (!(UNIDADES_DIBUJO as readonly unknown[]).includes(v))
    throw new Fallo('argumentos', `«unidades» es ${UNIDADES_DIBUJO.join(', ')}`);
  return v as UnidadDibujo;
}

/** Resuelve la obra y la carga en el store, recién leída del disco. */
function cargar(a: Args) {
  const r = resolverObra(ruta(a, 'obra'));
  if (!r.ok) throw new Fallo('obra', r.mensaje, r.candidatos ? { candidatos: r.candidatos } : {});
  const l = leerObra(r.fichero);
  if (!l.ok) throw new Fallo('lectura', l.mensaje);
  cargarEnStore(l.data);
  return {
    fichero: r.fichero,
    sello: l.sello,
    versionFichero: l.versionFichero,
    st: useObraStore.getState(),
  };
}

/** Lo esencial de una obra cargada: para `obra`, y tras cada `editar`. */
function estado() {
  const st = useObraStore.getState();
  const c = selectCounts(st);
  return {
    denominacion: st.obra.denominacion,
    pem: toEur(selectPem(st)),
    recuento: { capitulos: c.chapters, partidas: c.partidas, lineas: c.lineas },
  };
}

function abrirNavegador(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args as string[], { stdio: 'ignore', detached: true }).unref();
}

const RESUMEN_OPS = TODAS_LAS_OPS.join(', ');

const SOMBREADOS_ARG: Esquema = {
  type: 'string',
  enum: [...SOMBREADOS],
  description:
    'Área y perímetro: los sombreados (HATCH), que si no no cuentan. "solo": solo ellos (una superficie que solo está sombreada, como el falso techo de un baño); "tambien": ellos y los recintos, sin contar dos veces el sombreado que rellena un recinto.',
};
function sombreadosArg(a: Args): Sombreados | undefined {
  const v = textoArg(a, 'sombreados', true);
  if (v === undefined) return undefined;
  if (!(SOMBREADOS as readonly string[]).includes(v))
    throw new Fallo('argumentos', '«sombreados» es "solo" o "tambien"');
  return v as Sombreados;
}

const EJE_ARG: Esquema = {
  type: 'boolean',
  description:
    'Longitud por el eje: empareja las dos caras paralelas de cada tabique o muro (entre 3 y 40 cm) y cuenta cada uno una vez, por su eje, en vez de sus dos líneas. Da el reparto por espesor («porEspesor»), que es lo que distingue el tipo (tabicón, medio pie, trasdosado). Vale también en la consulta de medir_en_plano y plan_fila.',
};
const ESPESOR_ARG: Esquema = {
  description:
    'Con «eje»: solo los tabiques de este espesor, en metros: [mín, máx] ([0.09, 0.11]) o uno solo (0.1, ± 5 mm). Sale de «porEspesor»: una consulta (y una partida) por espesor.',
  anyOf: [
    { type: 'number', exclusiveMinimum: 0, maximum: 1 },
    { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 2, maxItems: 2 },
  ],
};
const CINTA_ARG: Esquema = {
  type: 'boolean',
  description:
    'Con «eje»: a cinta corrida, sin descontar los huecos de paso. Dos tramos del mismo tabique en línea, a menos de 1,5 m (una puerta), cuentan seguidos. Lo decide el técnico en la ronda de criterios.',
};
/** «eje», «espesor» y «cintaCorrida», comprobados como en una consulta guardada. */
function ejeArgs(a: Args, que: QueMedir): Pick<Consulta, 'eje' | 'espesor' | 'cintaCorrida'> {
  const raw: Record<string, unknown> = { que };
  for (const k of ['eje', 'espesor', 'cintaCorrida'] as const)
    if (a[k] !== undefined && a[k] !== null) raw[k] = a[k];
  const r = leerConsulta(raw);
  if (!r.ok) throw new Fallo('argumentos', r.mensaje);
  const { eje, espesor, cintaCorrida } = r.consulta;
  return Object.fromEntries(
    Object.entries({ eje, espesor, cintaCorrida }).filter(([, v]) => v !== undefined),
  );
}

const AGRUPAR: Esquema = {
  type: 'number',
  exclusiveMinimum: 0,
  maximum: 5,
  description:
    'Recuento: los bloques a menos de esta distancia (m) forman un grupo. Solo, da cuántos grupos hay de 1, de 2, de 3… (bases dobles y triples); con «grupo», cuenta los de ese tamaño.',
};
const GRUPO: Esquema = {
  type: 'integer',
  minimum: 1,
  maximum: 20,
  description:
    'Recuento, con «agrupar»: cuenta solo los grupos de exactamente tantos bloques juntos, cada grupo como 1 (2 = las bases dobles, 1 = las sueltas). Vale también en la consulta de medir_en_plano y plan_fila.',
};

const DICCIONARIO: Esquema = {
  type: 'string',
  description:
    'Ruta absoluta del diccionario de la oficina (un .json; lo natural, junto a las bases de precios). Pregúntasela al técnico la primera vez.',
};

/** Las zonas de la obra de `a.obra`, si se da; si no, ninguna. */
function zonasDe(a: Args): Zona[] {
  return a.obra === undefined || a.obra === null ? [] : (cargar(a).st.zonas ?? []);
}

/** La consulta con el rectángulo de la zona que nombre (las de la obra, en este dibujo). */
function conZona(
  a: Args,
  consulta: Consulta,
  dibujo: { fichero: string; huella: string },
): { consulta: Consulta; delDibujo: Zona[] } {
  const delDibujo = zonasDelDibujo(zonasDe(a), { nombre: basename(dibujo.fichero), huella: dibujo.huella });
  if (consulta.zona && (a.obra === undefined || a.obra === null))
    throw new Fallo('argumentos', '«zona» es una zona de la obra: da también «obra»');
  const r = resolverZona(consulta, delDibujo);
  if (!r.ok) throw new Fallo('argumentos', r.mensaje);
  return { consulta: r.consulta, delDibujo };
}

/** Una zona, como se enseña. */
const zonaVista = (z: Zona) => ({
  zona: z.id,
  nombre: z.nombre,
  plano: z.plano.ruta ?? z.plano.nombre,
  tipo: z.tipo,
  hoja: z.hoja,
  caja: z.caja,
});

/** El diccionario de `fichero`, leído (vacío si aún no existe). */
function diccionario(fichero: string) {
  const d = leerFicheroDiccionario(fichero);
  if (!d.ok) throw new Fallo('diccionario', d.mensaje);
  return d;
}

/** Las rutas absolutas de `a.bases`. */
function rutasDeBases(a: Args): string[] {
  return textos(a, 'bases').map((b) => {
    if (!isAbsolute(b)) throw new Fallo('argumentos', `«bases» lleva rutas absolutas (${b})`);
    return resolve(b);
  });
}

export const ORDENES: Orden[] = [
  {
    nombre: 'guia',
    descripcion:
      'La guía de trabajo con Concreta Mediciones: reglas (los precios y las mediciones no se inventan), flujo, referencias, todas las operaciones de editar con ejemplos, los planos en DWG y el diccionario de la oficina. Léela antes de empezar. ' +
      'Con tema: "medir-planos", la de medir una obra entera sobre sus planos en DWG o DXF: el plan de medición, las trampas del CAD y cómo comprobar cada medida.',
    entrada: obj({
      tema: {
        type: 'string',
        enum: [...TEMAS_GUIA],
        description: 'Qué guía: «mediciones» (la general, por defecto) o «medir-planos».',
      },
    }),
    soloLectura: true,
    ejecutar: (a) => {
      const tema = a.tema === undefined || a.tema === null ? 'mediciones' : a.tema;
      if (!(TEMAS_GUIA as readonly unknown[]).includes(tema))
        throw new Fallo('argumentos', `«tema» es uno de: ${TEMAS_GUIA.join(', ')}`);
      return { ok: true, tema, guia: textoGuia(tema as TemaGuia) };
    },
  },
  {
    nombre: 'obra',
    descripcion:
      'Qué obra hay en una carpeta (o en un fichero): su fichero, su denominación, su PEM, cuántos capítulos, partidas y líneas tiene, y las versiones del formato. Con varias en la carpeta, las lista para elegir; sin ninguna, dilo y ofrece nueva_obra.',
    entrada: obj({ obra: OBRA }, ['obra']),
    soloLectura: true,
    ejecutar: (a) => {
      const r = resolverObra(ruta(a, 'obra'));
      if (!r.ok) {
        if (r.candidatos)
          return { ok: true, varias: true, candidatos: r.candidatos, mensaje: r.mensaje };
        throw new Fallo('obra', r.mensaje);
      }
      const c = cargar({ obra: r.fichero });
      return {
        ok: true,
        fichero: c.fichero,
        ...estado(),
        sello: c.sello,
        version: { fichero: c.versionFichero, herramienta: SCHEMA_VERSION, app: APP_VERSION },
      };
    },
  },
  {
    nombre: 'nueva_obra',
    descripcion: `Crea una obra vacía en una carpeta: el fichero «<denominación>${SUFIJO_OBRA}». Crea la carpeta si no existe (su carpeta madre, sí). Nunca pisa una obra que ya esté.`,
    entrada: obj(
      {
        carpeta: { type: 'string', description: 'Ruta absoluta de la carpeta de la obra.' },
        denominacion: {
          type: 'string',
          description: 'Nombre de la obra («Vivienda unifamiliar en calle Mayor 12»).',
        },
      },
      ['carpeta', 'denominacion'],
    ),
    soloLectura: false,
    ejecutar: (a) => {
      const carpeta = ruta(a, 'carpeta');
      const denominacion = textoArg(a, 'denominacion')!.trim();
      if (!denominacion) throw new Fallo('argumentos', '«denominacion» está vacía');
      if (existsSync(carpeta) && !statSync(carpeta).isDirectory())
        throw new Fallo('argumentos', `${carpeta} no es una carpeta`);
      if (!existsSync(carpeta)) {
        if (!existsSync(dirname(carpeta)))
          throw new Fallo('argumentos', `no existe la carpeta ${dirname(carpeta)}`);
        mkdirSync(carpeta);
      }
      const ya = obrasEnCarpeta(carpeta);
      const fichero = join(carpeta, nombreFicheroObra(denominacion));
      const r = nuevaObra(fichero, denominacion);
      if (!r.ok) throw new Fallo('existe', r.mensaje);
      return {
        ok: true,
        fichero: r.fichero,
        sello: r.sello,
        ...(ya.length ? { otrasObrasEnLaCarpeta: ya } : {}),
      };
    },
  },
  {
    nombre: 'resumen',
    descripcion:
      'El resumen económico de la obra: la ficha, los capítulos con su importe y su peso, costes directos e indirectos, PEM, gastos generales, beneficio industrial, PEC, IVA y total (en euros), los porcentajes (en %), el coeficiente K y las certificaciones. ' +
      'Y de dónde salen los precios (preciosPorFuente): cuánto del presupuesto viene de una base, de partidas adaptadas, de descompuestos propios, de ofertas, a mano o está sin precio.',
    entrada: obj({ obra: OBRA }, ['obra']),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      return { ok: true, fichero: c.fichero, sello: c.sello, ...resumenObra(c.st) };
    },
  },
  {
    nombre: 'arbol',
    descripcion:
      'El árbol del presupuesto: capítulos y subcapítulos con su importe y, en cada uno, sus partidas (número, id, código, título, ud, cantidad, precio, importe y nº de líneas). Para obras grandes, pide un capítulo, o sin partidas, o hasta una profundidad.',
    entrada: obj(
      {
        obra: OBRA,
        capitulo: {
          type: 'string',
          description: 'Solo este capítulo o subcapítulo (código, título o id).',
        },
        profundidad: {
          type: 'integer',
          minimum: 0,
          description: 'Niveles de subcapítulos bajo cada capítulo (0 = solo capítulos).',
        },
        partidas: { type: 'boolean', description: 'Incluir las partidas (por defecto, sí).' },
      },
      ['obra'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      const r = arbolObra(c.st, {
        capitulo: textoArg(a, 'capitulo', true),
        profundidad: typeof a.profundidad === 'number' ? a.profundidad : undefined,
        partidas: typeof a.partidas === 'boolean' ? a.partidas : undefined,
      });
      if (!r.ok) throw new Fallo('no-encontrado', r.mensaje);
      return { ok: true, fichero: c.fichero, sello: c.sello, capitulos: r.capitulos };
    },
  },
  {
    nombre: 'partida',
    descripcion:
      'Una partida entera: descripción, precio, de dónde sale (fuentePrecio) y lo que suma su descompuesto, cantidad e importe, sus líneas de medición una a una (número, comentario, dimensiones, fórmulas, parcial y si sale de un plano), su descompuesto y lo certificado.',
    entrada: obj(
      {
        obra: OBRA,
        ref: { type: 'string', description: 'Su número en el árbol («1.2.3») o su id.' },
      },
      ['obra', 'ref'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      const r = partidaObra(c.st, textoArg(a, 'ref')!);
      if (!r.ok) throw new Fallo('no-encontrado', r.mensaje);
      return { ok: true, fichero: c.fichero, sello: c.sello, partida: r.partida };
    },
  },
  {
    nombre: 'buscar',
    descripcion:
      'Busca partidas de la obra por texto o código (en su número, código y título). Da dónde está cada una.',
    entrada: obj(
      {
        obra: OBRA,
        texto: { type: 'string', description: 'Lo que se busca (2 letras como mínimo).' },
      },
      ['obra', 'texto'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      return { ok: true, fichero: c.fichero, ...buscarEnObra(c.st, textoArg(a, 'texto')!) };
    },
  },
  {
    nombre: 'buscar_base',
    descripcion:
      'Busca partidas en bases de precios del disco: un .bc3 (BCCA, Extremadura u otro banco FIEBDC-3), el .zip oficial que lo trae u otra obra (*.mediciones.json); o una carpeta con varias. ' +
      `Hasta ${MAX_CONSULTAS} consultas de palabras clave («demolición muro capuchina»). Da cada resultado con su base, código, título, ud, precio, capítulo de la base y el principio de la descripción. ` +
      'Cópialo a la obra con la operación copiar_de_base de editar (base y código). Las bases de la app no se ven desde aquí: pregúntale al técnico dónde tiene el .bc3. ' +
      'Con que: "recursos" busca recursos sueltos (un oficial, una placa de yeso, una hormigonera) con su precio y en cuántas partidas de la base están: se meten en un descompuesto con descompuesto_agregar.',
    entrada: obj(
      {
        bases: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
          description:
            'Rutas absolutas de las bases: ficheros .bc3, .zip o *.mediciones.json, o carpetas que los tengan.',
        },
        consultas: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_CONSULTAS,
          items: { type: 'string' },
          description:
            'Palabras clave, una consulta por partida buscada («demolición muro capuchina», «solería gres porcelánico»).',
        },
        que: {
          type: 'string',
          enum: ['partidas', 'recursos'],
          description: 'Qué se busca: partidas (por defecto) o recursos sueltos.',
        },
        tipo: {
          type: 'string',
          enum: [...TIPOS_RECURSO],
          description:
            'Con que: "recursos", solo los de este tipo: MO (mano de obra), MQ (maquinaria) o MAT (materiales).',
        },
      },
      ['bases', 'consultas'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const bases = rutasDeBases(a);
      const consultas = textos(a, 'consultas', MAX_CONSULTAS);
      for (const c of consultas)
        if (!terminos(c).length)
          throw new Fallo('argumentos', `«${c}» no tiene palabras que buscar`);
      const que = a.que === undefined || a.que === null ? 'partidas' : a.que;
      if (que !== 'partidas' && que !== 'recursos')
        throw new Fallo('argumentos', '«que» es partidas o recursos');
      const tipo = a.tipo === undefined || a.tipo === null ? undefined : a.tipo;
      if (tipo !== undefined && !(TIPOS_RECURSO as readonly unknown[]).includes(tipo))
        throw new Fallo('argumentos', `«tipo» es ${TIPOS_RECURSO.join(', ')}`);
      if (tipo !== undefined && que !== 'recursos')
        throw new Fallo('argumentos', '«tipo» va con que: "recursos"');
      const r =
        que === 'recursos'
          ? buscarRecursosEnBases(bases, consultas, { tipo: tipo as TipoRecurso | undefined })
          : buscarEnBases(bases, consultas);
      if (!r.fuentes.length)
        throw new Fallo('base', 'no se ha podido leer ninguna base', { fallidas: r.fallidas });
      return { ok: true, que, ...r };
    },
  },
  {
    nombre: 'partida_base',
    descripcion:
      'Una partida de una base de precios, entera: su descripción, su precio y su descompuesto (cada recurso con su código, tipo, rendimiento, unidad, precio e importe). ' +
      'Sirve para ver de qué está hecha antes de copiarla, y para sacar de una partida parecida los rendimientos de un descompuesto propio: cítala al proponérselos al técnico.',
    entrada: obj(
      {
        base: { type: 'string', description: 'Ruta absoluta de la base (la que dio buscar_base).' },
        partida: {
          type: 'string',
          description: 'El código de la partida en la base (o su id, si buscar_base lo dio).',
        },
      },
      ['base', 'partida'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const base = ruta(a, 'base');
      const r = partidaBaseEntera(base, textoArg(a, 'partida')!);
      if (!r.ok) throw new Fallo('base', r.mensaje);
      return { ok: true, base, fuente: r.fuente, partida: r.partida };
    },
  },
  {
    nombre: 'validar',
    descripcion:
      'Comprueba la obra: errores (referencias rotas, números que no lo son; no debería haber ninguno) y avisos de lo que falta (partidas sin precio, sin medición o sin unidad, capítulos vacíos, partidas distintas con el mismo código, precios a mano que no dicen de dónde salen). Úsala al terminar un trabajo. ' +
      'Con «bases», compara además los precios a mano, de oferta y adaptados con las partidas parecidas de esas bases, y avisa de los que quedan fuera de lo que valen.',
    entrada: obj(
      {
        obra: OBRA,
        bases: {
          type: 'array',
          minItems: 1,
          items: { type: 'string' },
          description:
            'Opcional: rutas absolutas de las bases de precios del técnico (ficheros o carpetas, como en buscar_base) con las que comparar los precios que no vienen de una base.',
        },
      },
      ['obra'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      const v = validarObra(c.st);
      if (a.bases === undefined || a.bases === null) return { ...v, fichero: c.fichero };
      const { avisos, ...precios } = compararPreciosConBases(c.st, rutasDeBases(a));
      return {
        ...v,
        avisos: [...v.avisos, ...avisos.slice(0, TOPE_AVISOS)],
        cuantos: {
          ...v.cuantos,
          ...(avisos.length ? { 'precio/fuera-de-rango': avisos.length } : {}),
        },
        precios,
        fichero: c.fichero,
      };
    },
  },
  {
    nombre: 'editar',
    descripcion:
      `Cambia la obra con una lista de operaciones, en orden, todas o ninguna: si una falla, no se guarda nada y se dice cuál y por qué. Cada lote es un paso de deshacer para el técnico: hazlos pequeños (una partida con sus líneas). ` +
      `Operaciones: ${RESUMEN_OPS}. Sus campos y ejemplos están en la guía (herramienta guia). ` +
      'Partidas por su número («1.2.3») o id; capítulos por código, título o id; líneas por su número en la partida, desde 1. ' +
      'Lo certificado solo con forzar: true y si el técnico lo pidió. Los precios no se inventan: un precio escrito dice de dónde sale (fuente, de), ' +
      'y el descompuesto se cambia con descompuesto_agregar, descompuesto_editar y descompuesto_quitar. ' +
      'Las cantidades que salen de un DWG o un DXF se escriben con medir_en_plano (el plano y la consulta), no con agregar_lineas. ' +
      'Lo que sale de otra partida (8 m de cable por luminaria) se escribe con linea_derivada, que la sigue cuando cambia. ' +
      'Las zonas con nombre de un dibujo («Vivienda A») se marcan con zona, se copian a las demás hojas con zonas_copiar y se quitan con zona_borrar; una consulta las nombra con «zona», y desglose: "zona" escribe una línea por zona y desglose: "rotulo", una por rótulo (con «rotulo» en la consulta: el circuito de cada base). ' +
      'Con plan de medición: plan_fila propone una fila, el técnico la aprueba en la app, medir_fila la mide y comprobar la mide por otro método.',
    entrada: obj(
      {
        obra: OBRA,
        operaciones: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { op: { type: 'string', enum: [...TODAS_LAS_OPS] } },
            required: ['op'],
          },
          description: 'Las operaciones, en orden. Ver la guía.',
        },
        sello: {
          type: 'string',
          description:
            'Opcional: el sello de tu última lectura; si la obra cambió desde entonces, no se aplica nada.',
        },
        subirVersion: {
          type: 'boolean',
          description:
            'Solo si la herramienta lo pide al escribir una obra de una versión anterior del formato.',
        },
      },
      ['obra', 'operaciones'],
    ),
    soloLectura: false,
    ejecutar: (a, ctx) => {
      const r0 = resolverObra(ruta(a, 'obra'));
      if (!r0.ok)
        throw new Fallo('obra', r0.mensaje, r0.candidatos ? { candidatos: r0.candidatos } : {});
      const r = editarObra(r0.fichero, a.operaciones, {
        sello: textoArg(a, 'sello', true),
        subirVersion: a.subirVersion === true,
        autor: ctx.autor,
      });
      if (!r.ok) {
        // `resto` lleva también `ok: false`: es lo que devuelve `ejecutar` de todos modos.
        const { motivo, mensaje, ...resto } = r;
        throw new Fallo(motivo, mensaje, resto);
      }
      return {
        ok: true,
        fichero: r.fichero,
        recibos: r.recibos.map(({ status: _s, ...x }) => x),
        sello: r.sello,
        ...estado(),
      };
    },
  },
  {
    nombre: 'seleccion',
    descripcion:
      'Lo que el técnico tiene abierto ahora en la app: la vista, el capítulo, la partida abierta (su número, id, título, cantidad y las líneas que ha elegido), la certificación en curso y el plano. Úsala cuando diga «esta partida», «aquí», «estas líneas». `alDia` dice si la app enseña la versión del fichero de ahora; si no, nombra la partida por su id.',
    entrada: obj({ obra: OBRA }, ['obra']),
    soloLectura: true,
    ejecutar: (a) => {
      const r = resolverObra(ruta(a, 'obra'));
      if (!r.ok) throw new Fallo('obra', r.mensaje, r.candidatos ? { candidatos: r.candidatos } : {});
      const l = leerObra(r.fichero);
      if (!l.ok) throw new Fallo('lectura', l.mensaje);
      const ruta_app = join(dirname(r.fichero), CARPETA_DERIVADOS, nombreAppJson(basename(r.fichero)));
      const e = existsSync(ruta_app) ? leerEstadoApp(readFileSync(ruta_app, 'utf8')) : null;
      if (!e)
        return {
          ok: true,
          fichero: r.fichero,
          abierta: false,
          mensaje:
            'la app no ha dejado lo que tiene abierto: la obra no está abierta en la app desde esta carpeta (en Chrome o Edge, con «Abrir carpeta» o «Pasar a una carpeta»), o el técnico aún no la ha tocado. Pregúntale a qué partida se refiere.',
        };
      cargarEnStore(l.data);
      return {
        ok: true,
        fichero: r.fichero,
        abierta: true,
        sello: l.sello,
        ...seleccionPara(useObraStore.getState(), e, l.huella),
      };
    },
  },
  {
    nombre: 'planos',
    descripcion:
      'Los planos que hay en una carpeta y en sus subcarpetas directas: DWG, DXF y PDF, con su tamaño y su fecha. Los DWG y los DXF se leen con plano_inventario, plano_textos y medir. Los PDF no: se miden en la app.',
    entrada: obj(
      { carpeta: { type: 'string', description: 'Ruta absoluta de la carpeta (la de la obra, o donde estén los planos).' } },
      ['carpeta'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const carpeta = ruta(a, 'carpeta');
      if (!existsSync(carpeta) || !statSync(carpeta).isDirectory())
        throw new Fallo('argumentos', `${carpeta} no es una carpeta`);
      const planos = planosEnCarpeta(carpeta);
      return {
        ok: true,
        carpeta,
        planos,
        ...(planos.some((p) => p.tipo !== 'pdf')
          ? {}
          : {
              mensaje:
                'no hay ningún DWG ni DXF: pídele al técnico el DWG de los planos. De un PDF no se puede medir desde aquí.',
            }),
      };
    },
  },
  {
    nombre: 'plano_inventario',
    descripcion:
      'Qué hay en un plano DWG o DXF, para decidir qué medir: sus unidades, sus hojas (cada marco con su título), sus capas (trazos, longitud, recintos cerrados y su área, sombreados y su área, bloques y textos) y sus bloques (cuántas veces está cada uno, en qué hojas y capas, su tamaño y dónde hay uno). Carga solo las referencias externas que estén en su carpeta. ' +
      'Las posiciones y las cajas van en coordenadas del dibujo; las longitudes y las áreas, en m y m². Con muchas capas o bloques, pide una hoja.',
    entrada: obj(
      {
        plano: PLANO,
        hoja: { type: 'integer', minimum: 0, description: 'Solo lo de esta hoja.' },
        max: {
          type: 'integer',
          minimum: 1,
          maximum: 300,
          description: 'Cuántas capas y cuántos bloques se listan (50 por defecto).',
        },
      },
      ['plano'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const l = plano(a);
      return {
        ok: true,
        plano: l.fichero,
        ...(l.referencias.length ? { referencias: l.referencias } : {}),
        ...inventario(l.dibujo, { hoja: entero(a, 'hoja'), max: entero(a, 'max') }),
      };
    },
  },
  {
    nombre: 'plano_textos',
    descripcion:
      'Los textos de un plano DWG o DXF con su posición: para leer la leyenda, los nombres de las estancias, los cuadros (de superficies, de carpinterías, de luminarias) y lo que hay escrito junto a un símbolo. Se filtran por lo que contienen, por hoja, por capa, por zona, o por cercanía a un punto (los más cercanos primero).',
    entrada: obj(
      {
        plano: PLANO,
        buscar: {
          type: 'string',
          description: 'Lo que tiene que contener (sin distinguir mayúsculas ni acentos).',
        },
        hoja: HOJAS,
        capa: PATRONES('Capas'),
        dentro: CAJA('Solo los textos de este rectángulo.'),
        cerca: {
          type: 'array',
          items: { type: 'number' },
          minItems: 2,
          maxItems: 2,
          description: 'Un punto [x, y] del dibujo: los textos más cercanos a él.',
        },
        radio: {
          type: 'number',
          exclusiveMinimum: 0,
          description: 'Con «cerca»: hasta esta distancia, en unidades del dibujo.',
        },
        max: { type: 'integer', minimum: 1, maximum: 500, description: 'Cuántos se listan (80 por defecto).' },
      },
      ['plano'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const l = plano(a);
      return {
        ok: true,
        plano: l.fichero,
        ...buscarTextos(l.dibujo, {
          buscar: textoArg(a, 'buscar', true),
          hoja: enteros(a, 'hoja'),
          capa: patrones(a, 'capa'),
          dentro: numeros(a, 'dentro', 4) as Caja | undefined,
          cerca: numeros(a, 'cerca', 2) as [number, number] | undefined,
          radio: numero(a, 'radio'),
          max: entero(a, 'max'),
        }),
      };
    },
  },
  {
    nombre: 'medir',
    descripcion:
      'Cuenta o mide sobre un plano DWG o DXF, sin escribir nada en la obra. «que» es recuento (bloques, o rótulos con «texto»), longitud (líneas, arcos y polilíneas), area o perimetro (polilíneas cerradas y círculos; los sombreados, con «sombreados»). Se acota por capa, bloque, hoja y zona. ' +
      'Da la cantidad (ud, m o m²), su reparto por hoja y por capa o bloque, y cada elemento con su posición; en las áreas, el nombre y la superficie escritos dentro del recinto. ' +
      'Lo que está dentro de otros bloques (la leyenda, una planta pegada como bloque) NO se cuenta: sale aparte en «enBloques», y entra con «contenedores». ' +
      'Sirve para mirar antes de escribir: las líneas las escribe la operación medir_en_plano de editar, con la misma consulta. ' +
      'Con «obra», «zona» acota a una zona de la obra y, si el dibujo tiene zonas, da también el reparto por zona («porZona»). Con «rotulo», el reparto por el rótulo que lleva cada elemento al lado («porRotulo»: el circuito de cada base). ' +
      'Con «eje» (una longitud), los tabiques por su eje y no por sus dos caras, con el reparto por espesor («porEspesor»); «espesor» coge los de uno.',
    entrada: obj(
      {
        plano: PLANO,
        obra: OBRA,
      zona: {
        type: 'string',
        description: 'Con «obra»: solo lo que cae en esta zona de la obra («Nave norte»), en vez de «dentro». Las zonas, con zonas.',
      },

        que: { type: 'string', enum: [...QUE_MEDIR], description: 'Qué se mide.' },
        capa: PATRONES('Capas'),
        bloque: PATRONES('Bloques (solo para el recuento)'),
        texto: PATRONES('Recuento de rótulos: los textos que son esto («P2», «V1*»), en vez de bloques. Para la carpintería, que el plano nombra con su etiqueta'),
        hoja: HOJAS,
        dentro: CAJA('Solo lo que cae en este rectángulo (una planta, una vivienda, una zona).'),
        fuera: {
          type: 'array',
          items: CAJA('Un rectángulo.'),
          description: 'Menos lo que cae en estos rectángulos (la leyenda, el cajetín).',
        },
        contenedores: PATRONES('Bloques cuyo interior también cuenta («*» = todos)'),
        agrupar: AGRUPAR,
        grupo: GRUPO,
        areaMin: { type: 'number', minimum: 0, description: 'Área: solo los recintos de al menos estos m².' },
        areaMax: { type: 'number', minimum: 0, description: 'Área: solo los recintos de hasta estos m².' },
        sombreados: SOMBREADOS_ARG,
        patron: PATRONES('Con «sombreados»: solo los de estos patrones de sombreado («AR-HBONE», «ANSI3*»); plano_inventario los da por capa'),
        rotulo: PATRONES('El rótulo que lleva cada elemento al lado, por su texto entero («C?», «C??» para los circuitos): da el reparto por rótulo («porRotulo») y permite desglose: "rotulo". Cuenta el más cercano a menos de 0,6 m'),
        eje: EJE_ARG,
        espesor: ESPESOR_ARG,
        cintaCorrida: CINTA_ARG,
        unidades: UNIDADES,
        max: {
          type: 'integer',
          minimum: 0,
          maximum: 500,
          description: 'Cuántos elementos se listan (60 por defecto).',
        },
      },
      ['plano', 'que'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const l = plano(a);
      const que = textoArg(a, 'que')! as QueMedir;
      if (!QUE_MEDIR.includes(que)) throw new Fallo('argumentos', `«que» es ${QUE_MEDIR.join(', ')}`);
      const cont = patrones(a, 'contenedores');
      const consulta: Consulta = {
        que,
        capa: patrones(a, 'capa'),
        bloque: patrones(a, 'bloque'),
        texto: patrones(a, 'texto'),
        hoja: enteros(a, 'hoja'),
        dentro: numeros(a, 'dentro', 4) as Caja | undefined,
        zona: textoArg(a, 'zona', true),
        fuera: a.fuera === undefined || a.fuera === null ? undefined : cajas(a, 'fuera'),
        contenedores: cont?.includes('*') ? 'todos' : cont,
        agrupar: numero(a, 'agrupar'),
        grupo: entero(a, 'grupo'),
        areaMin: numero(a, 'areaMin'),
        areaMax: numero(a, 'areaMax'),
        sombreados: sombreadosArg(a),
        patron: patrones(a, 'patron'),
        rotulo: patrones(a, 'rotulo'),
        ...ejeArgs(a, que),
        max: entero(a, 'max'),
      };
      // `agrupar` solo informa del reparto por tamaños; con `grupo`, mide.
      if (consulta.grupo !== undefined) {
        const g = problemaGrupo(consulta as unknown as Record<string, unknown>);
        if (typeof g === 'string') throw new Fallo('argumentos', g);
      }
      const z = conZona(a, consulta, l);
      // La consulta, sin lo que no se dijo: es lo que se cita en el comentario de la línea.
      const dicha = Object.fromEntries(Object.entries(z.consulta).filter(([, v]) => v !== undefined));
      const u = unidades(a);
      const dibujo = u
        ? {
            ...l.dibujo,
            unidades: { unidad: u, aMetros: A_METROS[u], motivo: 'dadas por el técnico', seguro: true },
          }
        : l.dibujo;
      const porZona = () => {
        const todo = medir(dibujo, { ...z.consulta, max: Number.MAX_SAFE_INTEGER });
        const hojas = z.consulta.hoja ?? todo.porHoja.map((h) => h.hoja);
        return {
          porZona: partesPorZona(todo, z.delDibujo).map((p) => ({
            zona: p.nombre,
            cantidad: p.cantidad,
            elementos: p.elementos,
          })),
          // Solo si se pisan en las hojas que se miden.
          ...(solapes(enHojas(z.delDibujo, hojas)).length
            ? { avisoZonas: `hay zonas que se pisan: lo que cae en dos va a la primera (y no a «${NOMBRE_FUERA}»)` }
            : {}),
        };
      };
      return {
        ok: true,
        plano: l.fichero,
        unidades: dibujo.unidades.unidad,
        consulta: dicha,
        ...medir(dibujo, z.consulta),
        ...(z.delDibujo.length ? porZona() : {}),
      };
    },
  },
  {
    nombre: 'remedir',
    descripcion:
      'Vuelve a lanzar sobre el plano las consultas guardadas en las líneas que se midieron con medir_en_plano, y dice qué cambió: lo que dio el plano entonces y lo que da ahora, línea a línea, y las hojas o recintos nuevos que no tienen línea. ' +
      'Con «plano», sobre ese dibujo en vez del suyo: sirve para comparar con una revisión del plano. Dice también qué líneas están retocadas a mano o sin dar por buenas. No escribe nada.',
    entrada: obj(
      {
        obra: OBRA,
        ref: { type: 'string', description: 'Solo esta partida (su número o su id). Sin ella, todas.' },
        plano: {
          type: 'string',
          description: 'Ruta absoluta de otro dibujo (la revisión) sobre el que repetir las medidas.',
        },
      },
      ['obra'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      const otro = a.plano === undefined || a.plano === null ? undefined : ruta(a, 'plano');
      const r = remedirObra(c.fichero, c.st, { ref: textoArg(a, 'ref', true), plano: otro });
      if ('error' in r) throw new Fallo('argumentos', r.error);
      return {
        ok: true,
        fichero: c.fichero,
        ...r,
        ...(r.mediciones.length
          ? {}
          : { mensaje: 'no hay ninguna línea medida sobre un plano DWG o DXF' }),
      };
    },
  },
  {
    nombre: 'plan_medicion',
    descripcion:
      'El plan de medición de la obra: qué se mide en cada plano (un dibujo y una consulta), a qué partida va y cómo está cada fila: sin aprobar, pendiente, medida, comprobada o no cuadra. ' +
      'Las filas se proponen con la operación plan_fila de editar; las aprueba el técnico en la app (tú no puedes); se miden con medir_fila y se comprueban por otro método con comprobar. No escribe nada.',
    entrada: obj({ obra: OBRA }, ['obra']),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      const resumenes = (c.st.planMedicion?.filas ?? []).map((f) => resumenFila(f, c.st.partidas));
      return {
        ok: true,
        fichero: c.fichero,
        filas: resumenes.map((r) => ({
          fila: r.fila.id,
          que: r.fila.que,
          plano: r.fila.plano.ruta ?? r.fila.plano.nombre,
          mide: r.consulta,
          consulta: r.fila.consulta,
          ...(r.fila.desglose ? { desglose: r.fila.desglose } : {}),
          partida: r.partida ? `${r.partida.pos} ${r.partida.title}` : null,
          ...(r.fila.aprox !== undefined ? { aprox: r.fila.aprox } : {}),
          ...(r.fila.criterio ? { criterio: r.fila.criterio } : {}),
          aprobada: !!r.fila.aprobada,
          estado: r.estado,
          ...(r.lineas ? { lineas: r.lineas, medido: r.medido, unidad: r.unidad } : {}),
          ...(r.propuestas ? { sinRevisar: r.propuestas } : {}),
          ...(r.fila.comprobacion
            ? {
                comprobacion: {
                  ...r.fila.comprobacion,
                  vigente: r.estado === 'comprobada' || r.estado === 'no-cuadra',
                },
              }
            : {}),
        })),
        cuantas: cuentaPlan(resumenes),
        ...(resumenes.length
          ? {}
          : { mensaje: 'la obra no tiene plan de medición: propón sus filas con plan_fila' }),
      };
    },
  },
  {
    nombre: 'zonas',
    descripcion:
      'Las zonas con nombre de la obra («Nave norte», «Vivienda B», «Planta baja»): de qué plano son, su hoja y su rectángulo. Una consulta las nombra con «zona» en vez de dar «dentro», y desglose: "zona" reparte una medida en una línea por zona. ' +
      'Se marcan con la operación zona de editar (o el técnico, en el visor de la app), se copian de una hoja a otras con zonas_copiar y se quitan con zona_borrar. Con «plano», solo las de ese dibujo. No escribe nada.',
    entrada: obj({ obra: OBRA, plano: PLANO }, ['obra']),
    soloLectura: true,
    ejecutar: (a) => {
      const c = cargar(a);
      let zonas = c.st.zonas ?? [];
      if (a.plano !== undefined && a.plano !== null) {
        const l = plano(a);
        zonas = zonasDelDibujo(zonas, { nombre: basename(l.fichero), huella: l.huella });
      }
      const pisan = solapes(zonas);
      return {
        ok: true,
        fichero: c.fichero,
        zonas: zonas.map(zonaVista),
        ...(pisan.length
          ? { seSolapan: pisan.map(([x, y]) => `«${x.nombre}» y «${y.nombre}»`) }
          : {}),
        ...(zonas.length
          ? {}
          : {
              mensaje:
                'no hay zonas: márcalas con la operación zona (un rectángulo del dibujo o una hoja entera) antes de medir por zonas',
            }),
      };
    },
  },
  {
    nombre: 'plano_vista',
    descripcion:
      'Una imagen (PNG) de un plano DWG o DXF con lo que da una consulta marcado en color: los símbolos contados con un anillo, los trazos medidos en grueso y los recintos rellenos. Sirve para VER lo que una medida ha cogido: el símbolo de la leyenda, un recinto que es el contorno de la planta, lo de otra hoja. ' +
      'La consulta va como en medir (que, capa, bloque, hoja, dentro, fuera…), o con «obra» y «fila», la de esa fila del plan de medición. Sin consulta, el dibujo solo. ' +
      'Con «obra», pinta también las zonas del dibujo, con su nombre. Encuadra la hoja de «verHoja», el rectángulo de «verZona» o, si no se dice, donde cae lo marcado. Los rótulos girados no se escriben. Ningún número se lee de la imagen: las cantidades las da medir. Con «guardar», deja también el PNG en esa ruta.',
    entrada: obj({
      plano: PLANO,
      obra: OBRA,
      fila: { type: 'string', description: 'Con «obra»: la fila del plan de medición que se marca (su id).' },
      zona: {
        type: 'string',
        description: 'Con «obra»: solo lo que cae en esta zona de la obra («Nave norte»), en vez de «dentro». Las zonas, con zonas.',
      },
      que: { type: 'string', enum: [...QUE_MEDIR], description: 'Qué se marca. Sin él (y sin fila), solo el dibujo.' },
      capa: PATRONES('Capas'),
      bloque: PATRONES('Bloques (solo para el recuento)'),
      texto: PATRONES('Recuento de rótulos: los textos que son esto («P2», «V1*»), en vez de bloques'),
      hoja: HOJAS,
      dentro: CAJA('Solo lo que cae en este rectángulo.'),
      fuera: {
        type: 'array',
        items: CAJA('Un rectángulo.'),
        description: 'Menos lo que cae en estos rectángulos.',
      },
      contenedores: PATRONES('Bloques cuyo interior también cuenta («*» = todos)'),
      agrupar: AGRUPAR,
      grupo: GRUPO,
      areaMin: { type: 'number', minimum: 0, description: 'Área: solo los recintos de al menos estos m².' },
      areaMax: { type: 'number', minimum: 0, description: 'Área: solo los recintos de hasta estos m².' },
        sombreados: SOMBREADOS_ARG,
        patron: PATRONES('Con «sombreados»: solo los de estos patrones de sombreado («AR-HBONE», «ANSI3*»); plano_inventario los da por capa'),
        rotulo: PATRONES('El rótulo que lleva cada elemento al lado, por su texto entero («C?», «C??» para los circuitos): da el reparto por rótulo («porRotulo») y permite desglose: "rotulo". Cuenta el más cercano a menos de 0,6 m'),
        eje: EJE_ARG,
        espesor: ESPESOR_ARG,
        cintaCorrida: CINTA_ARG,
      unidades: UNIDADES,
      verHoja: { type: 'integer', minimum: 1, description: 'Encuadrar esta hoja.' },
      verZona: CAJA('Encuadrar este rectángulo (para acercarse a un detalle).'),
      ancho: {
        type: 'integer',
        minimum: ANCHO_VISTA.min,
        maximum: ANCHO_VISTA.max,
        description: `El ancho de la imagen, en píxeles (${ANCHO_VISTA.defecto} por defecto).`,
      },
      guardar: { type: 'string', description: 'Ruta absoluta de un .png donde dejar también la imagen.' },
    }),
    soloLectura: false,
    ejecutar: (a) => {
      let fichero: string;
      let consulta: Consulta | undefined;
      let fila: string | undefined;
      if (a.fila !== undefined && a.fila !== null) {
        const c = cargar(a);
        const id = textoArg(a, 'fila')!;
        const f = c.st.planMedicion?.filas.find((x) => x.id === id);
        if (!f)
          throw new Fallo(
            'argumentos',
            `no hay ninguna fila «${id}» en el plan de medición (míralo con plan_medicion)`,
          );
        const dado = a.plano === undefined || a.plano === null ? undefined : ruta(a, 'plano');
        const donde = ficheroDeFila(c.fichero, f, dado);
        if (!donde)
          throw new Fallo(
            'plano',
            `no encuentro el dibujo de la fila ${f.id} (${f.plano.nombre}): dame su ruta en «plano»`,
          );
        fichero = donde;
        consulta = f.consulta;
        fila = f.id;
      } else {
        fichero = ruta(a, 'plano');
        if (a.que !== undefined && a.que !== null) {
          const que = textoArg(a, 'que')! as QueMedir;
          if (!QUE_MEDIR.includes(que))
            throw new Fallo('argumentos', `«que» es ${QUE_MEDIR.join(', ')}`);
          const cont = patrones(a, 'contenedores');
          consulta = Object.fromEntries(
            Object.entries({
              que,
              capa: patrones(a, 'capa'),
              bloque: patrones(a, 'bloque'),
        texto: patrones(a, 'texto'),
              hoja: enteros(a, 'hoja'),
              dentro: numeros(a, 'dentro', 4) as Caja | undefined,
              zona: textoArg(a, 'zona', true),
              fuera: a.fuera === undefined || a.fuera === null ? undefined : cajas(a, 'fuera'),
              contenedores: cont?.includes('*') ? 'todos' : cont,
              agrupar: numero(a, 'agrupar'),
              grupo: entero(a, 'grupo'),
              areaMin: numero(a, 'areaMin'),
              areaMax: numero(a, 'areaMax'),
        sombreados: sombreadosArg(a),
        patron: patrones(a, 'patron'),
        rotulo: patrones(a, 'rotulo'),
        ...ejeArgs(a, que),
            }).filter(([, v]) => v !== undefined),
          ) as unknown as Consulta;
          if (consulta.grupo !== undefined || consulta.agrupar !== undefined) {
            const g = problemaGrupo(consulta as unknown as Record<string, unknown>);
            if (typeof g === 'string') throw new Fallo('argumentos', g);
          }
        }
      }
      const guardar = a.guardar === undefined || a.guardar === null ? undefined : ruta(a, 'guardar');
      if (guardar && !guardar.toLowerCase().endsWith('.png'))
        throw new Fallo('argumentos', '«guardar» es la ruta de un .png');
      const l = leerPlanoConGeometria(fichero);
      if (!l.ok) throw new Fallo('plano', l.mensaje);
      const u = unidades(a);
      const dibujo = u
        ? {
            ...l.dibujo,
            unidades: { unidad: u, aMetros: A_METROS[u], motivo: 'dadas por el técnico', seguro: true },
          }
        : l.dibujo;
      const z = consulta ? conZona(a, consulta, l) : { consulta, delDibujo: zonasDelDibujo(zonasDe(a), { nombre: basename(l.fichero), huella: l.huella }) };
      const v = vistaDePlano(dibujo, l.plano, {
        consulta: z.consulta,
        zonas: z.delDibujo,
        hoja: entero(a, 'verHoja'),
        vista: numeros(a, 'verZona', 4) as Caja | undefined,
        ancho: entero(a, 'ancho'),
      });
      if (!v.ok) throw new Fallo('plano', v.mensaje);
      if (guardar) {
        mkdirSync(dirname(guardar), { recursive: true });
        writeFileSync(guardar, v.png);
      }
      const { png, ok: _ok, ...datos } = v;
      void _ok;
      return {
        ok: true,
        plano: l.fichero,
        ...(fila ? { fila } : {}),
        ...datos,
        kB: Math.round(png.length / 1024),
        ...(guardar ? { guardada: guardar } : {}),
        [CLAVE_IMAGEN]: { mime: 'image/png', base64: png.toString('base64') },
      };
    },
  },
  {
    nombre: 'diccionario',
    descripcion:
      'El diccionario de la oficina: lo que cada bloque y cada capa de sus planos es, aprendido de obras anteriores (qué se mide y a qué partida va). Es un fichero .json del técnico, fuera de las obras. ' +
      'Sin «plano», lista sus entradas. Con «plano» (un DWG o un DXF), mide cada entrada sobre él y da las que encuentran algo, cada una con su cantidad aproximada y su operación plan_fila ya escrita; con «obra», además, el número de su partida si el presupuesto ya la tiene. ' +
      'Da también los bloques y las capas del plano que ninguna entrada conoce. No escribe nada: las filas se proponen con editar y las aprueba el técnico.',
    entrada: obj(
      {
        diccionario: DICCIONARIO,
        plano: PLANO,
        obra: OBRA,
      },
      ['diccionario'],
    ),
    soloLectura: true,
    ejecutar: (a) => {
      const fichero = ruta(a, 'diccionario');
      const d = diccionario(fichero);
      const base = {
        ok: true,
        diccionario: fichero,
        existe: d.existe,
        entradas: d.diccionario.entradas.length,
        ...(d.ilegibles ? { ilegibles: d.ilegibles } : {}),
      };
      if (a.plano === undefined || a.plano === null)
        return {
          ...base,
          lista: d.diccionario.entradas.map(entradaVista),
          ...(d.diccionario.entradas.length
            ? {}
            : {
                mensaje: d.existe
                  ? 'el diccionario está vacío: se llena con diccionario_aprender, de una obra con su plan de medición aprobado'
                  : 'ese fichero no existe todavía: lo crea diccionario_aprender, de una obra con su plan de medición aprobado',
              }),
        };
      const l = plano(a);
      const partidas =
        a.obra === undefined || a.obra === null ? undefined : cargar(a).st.partidas;
      const r = proponerParaPlano(d.diccionario, l.dibujo, l.fichero, partidas);
      return {
        ...base,
        plano: l.fichero,
        ...r,
        ...(r.propuestas.length
          ? {}
          : { mensaje: 'ninguna entrada del diccionario casa con este plano' }),
      };
    },
  },
  {
    nombre: 'diccionario_aprender',
    descripcion:
      'Apunta en el diccionario de la oficina lo que enseña el plan de medición de una obra: una entrada por cada fila que el técnico aprobó y que tiene partida. Guarda qué se mide (los bloques y las capas, sin hojas ni zonas), a qué partida fue y su criterio. ' +
      'Lo que ya estaba se pone al día con lo de esta obra. Crea el fichero si no existe. Dice las filas que no entran y por qué. Hazlo al acabar una obra, cuando el técnico haya revisado las mediciones, y si te lo pide.',
    entrada: obj({ diccionario: DICCIONARIO, obra: OBRA }, ['diccionario', 'obra']),
    soloLectura: false,
    ejecutar: (a) => {
      const fichero = ruta(a, 'diccionario');
      const d = diccionario(fichero);
      const c = cargar(a);
      const banco = c.st.recursos;
      const r = aprenderDeObra(d.diccionario, {
        plan: c.st.planMedicion,
        partidas: c.st.partidas,
        obra: c.st.obra.denominacion || basename(c.fichero),
        at: new Date().toISOString(),
        baseDe: (id) => {
          const p = Object.values(c.st.partidas)
            .flat()
            .find((x) => x.id === id);
          if (!p) return undefined;
          const f = fuenteDePrecio(p, banco);
          return f.tipo === 'base' || f.tipo === 'adaptada' ? f.de : undefined;
        },
      });
      if (r.aprendidas.length) escribirFicheroDiccionario(fichero, r.diccionario);
      return {
        ok: true,
        diccionario: fichero,
        obra: c.fichero,
        entradas: r.aprendidas.length ? r.diccionario.entradas.length : d.diccionario.entradas.length,
        aprendidas: r.aprendidas,
        saltadas: r.saltadas,
        ...(r.aprendidas.length
          ? {}
          : {
              mensaje: c.st.planMedicion?.filas.length
                ? 'ninguna fila del plan entra: no se ha escrito nada'
                : 'la obra no tiene plan de medición: no hay nada que aprender',
            }),
      };
    },
  },
  {
    nombre: 'diccionario_olvidar',
    descripcion:
      'Quita entradas del diccionario de la oficina, por su id (el «entrada» de diccionario): las que el técnico diga que ya no valen. Lo demás no se toca.',
    entrada: obj(
      {
        diccionario: DICCIONARIO,
        entradas: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Los ids de las entradas.' },
      },
      ['diccionario', 'entradas'],
    ),
    soloLectura: false,
    ejecutar: (a) => {
      const fichero = ruta(a, 'diccionario');
      const d = diccionario(fichero);
      if (!d.existe) throw new Fallo('diccionario', `no existe el fichero ${fichero}`);
      const r = olvidarEntradas(d.diccionario, textos(a, 'entradas'));
      if (r.quitadas.length) escribirFicheroDiccionario(fichero, r.diccionario);
      return {
        ok: true,
        diccionario: fichero,
        entradas: r.diccionario.entradas.length,
        quitadas: r.quitadas.map(entradaVista),
        ...(r.noEstaban.length ? { noEstaban: r.noEstaban } : {}),
      };
    },
  },
  {
    nombre: 'abrir_app',
    descripcion: `Abre la app (${URL_APP}) en el navegador del técnico.`,
    entrada: obj({}),
    soloLectura: true,
    ejecutar: () => {
      abrirNavegador(URL_APP);
      return { ok: true, url: URL_APP };
    },
  },
];

const POR_NOMBRE = new Map(ORDENES.map((o) => [o.nombre, o]));

/** Ejecuta una orden. Nunca lanza: un fallo es `{ ok: false, motivo, mensaje }`. */
export function ejecutar(nombre: string, args: unknown, ctx: Contexto = {}): Salida {
  const o = POR_NOMBRE.get(nombre);
  if (!o)
    return {
      ok: false,
      motivo: 'orden',
      mensaje: `no hay ninguna orden «${nombre}» (son: ${ORDENES.map((x) => x.nombre).join(', ')})`,
    };
  const a = (typeof args === 'object' && args !== null && !Array.isArray(args) ? args : {}) as Args;
  try {
    return o.ejecutar(a, ctx);
  } catch (e) {
    if (e instanceof Fallo) return { ok: false, motivo: e.motivo, mensaje: e.message, ...e.extra };
    return { ok: false, motivo: 'interno', mensaje: e instanceof Error ? e.message : String(e) };
  }
}
