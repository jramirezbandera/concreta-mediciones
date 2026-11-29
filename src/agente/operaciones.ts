/* ===========================================================================
   agente/operaciones — catálogo de OPERACIONES del agente (MCP, CLI).
   ---------------------------------------------------------------------------
   Superconjunto de las del asistente de la app (`ai/ops`): las mismas doce, con
   los mismos nombres y campos, más las que necesita quien monta un presupuesto
   entero desde fuera (renombrar, mover, duplicar y borrar, porcentajes, K y la
   ficha). Las que se añadan aquí se pueden pasar luego al catálogo de la app.

   Diferencias con el asistente de la app (docs/plan-agente-carpeta.md §7):
     · La validación es ESTRICTA: una op mal formada rechaza el lote entero con
       su motivo (el asistente, en cambio, normaliza y descarta lo que le manda
       un modelo pequeño). Aquí quien llama es un agente con herramientas tipadas.
     · Tocar una partida CERTIFICADA (su medición, su cantidad o borrarla) exige
       `forzar: true`: el técnico tiene que haberlo pedido.
     · Sin «contenedor activo»: `crear_partida` dice su capítulo.
     · `copiar_de_base` nombra la base por su ruta en el disco y la partida por
       su código. Quien aplica el lote (`agente/editar`) lee la base y le pega la
       partida entera (`copia`): así el motor no toca el disco y el diario lleva
       todo lo que hace falta para repetirla en la app. Un agente no puede pasar
       `copia` (sería un precio inventado); solo el diario (`interno`).
     · `medir_en_plano` va igual: nombra el plano (DWG o DXF) por su ruta y da
       la consulta; `agente/editar` lee el dibujo, mide y le pega la `medida`.
       El agente no puede pasar `medida` (sería una cantidad inventada).
     · El plan de medición (B3): `plan_fila` y `plan_borrar_fila` lo cambian,
       `medir_fila` mide una fila aprobada y `comprobar` la mide por otro
       método. La aprobación no tiene operación: la pone el técnico en la app.
       Y el `resultado` de `comprobar` lo pega `agente/editar`, como la medida:
       el agente no puede darse por bueno a sí mismo.
     · Los precios (B4): un precio escrito dice de dónde sale (`fuente`, `de`).
       El descompuesto se cambia con `descompuesto_agregar`, `_editar` y
       `_quitar`; un recurso de una base lo lee `agente/editar` y lo pega
       (`leido`), como la partida de `copiar_de_base`. Un recurso nuevo o un
       precio de recurso cambiado llevan `de`: quién dio el precio.
     · Las zonas (v17): `zona` marca un rectángulo con nombre en un dibujo (o una
       hoja entera) y `zona_borrar` lo quita. `agente/editar` lee el dibujo y le
       pega la zona ya hecha (`leida`), con su id. Una consulta puede nombrar una
       zona (`zona`) en vez de dar su `dentro`, y `desglose: "zona"` reparte una
       medida en una línea por zona. `zonas_copiar` marca las de una hoja en
       otras: `agente/editar` saca del dibujo cuánto se mueven
       (`core/zonasCopiar`) y pega las copias ya hechas (`leidas`).
     · Las mediciones derivadas: `linea_derivada` escribe una línea que vale
       `factor` veces la cantidad de otra partida, y que la sigue cuando cambia.
   =========================================================================== */
import {
  CERT_AMBITOS,
  CERT_MODOS,
  LINEA_FIELDS,
  OP_KINDS,
  PARTIDA_FIELDS,
  type CertAmbito,
  type CertModo,
  type LineaField,
  type OpLinea,
  type PartidaField,
} from '../ai/ops';
import {
  UNIDADES_DIBUJO,
  leerConsulta,
  type Consulta,
  type UnidadDibujo,
} from '../core/cadConsulta';
import { DESGLOSES_ZONA, leerMedidaCad, type DesgloseZona, type MedidaCad } from '../core/cadLineas';
import { TOPES_ZONAS, leerZona, type Zona } from '../core/zonas';
import { TOPES_PLAN, type PlanoFila } from '../core/planMedicion';
import { FUENTES_DADAS, TOPE_DE, type FuenteDada } from '../core/precioFuente';
import type { RefCopyItem } from '../core/refdata';
import type { Recurso } from '../core/types';

/** Campos de la ficha de la obra que puede cambiar `editar_obra`: los de «Datos
 *  de la obra» (`features/obra/ObraModal`), los del edificio y las notas. */
export const CAMPOS_OBRA_TEXTO = [
  'denominacion',
  'direccion',
  'localidad',
  'provincia',
  'refCatastral',
  'expediente',
  'notes',
  'promotor.nombre',
  'promotor.nif',
  'promotor.telefono',
  'promotor.email',
  'promotor.direccion',
  'constructor.nombre',
  'constructor.cif',
  'constructor.jefe',
  'constructor.telefono',
  'constructor.direccion',
] as const;
export const CAMPOS_OBRA_NUMERO = [
  'superficieConstruida',
  'plantasSobreRasante',
  'plantasBajoRasante',
] as const;
export type CampoObra = (typeof CAMPOS_OBRA_TEXTO)[number] | (typeof CAMPOS_OBRA_NUMERO)[number];

/** Operaciones propias del agente (las de la app están en `ai/ops`). */
export const OP_KINDS_AGENTE = [
  'renombrar',
  'borrar_contenedor',
  'borrar_partida',
  'duplicar_partida',
  'mover_partida',
  'borrar_lineas',
  'set_porcentajes',
  'set_coef_k',
  'editar_obra',
  'copiar_de_base',
  'medir_en_plano',
  'plan_fila',
  'plan_borrar_fila',
  'medir_fila',
  'comprobar',
  'descompuesto_agregar',
  'descompuesto_editar',
  'descompuesto_quitar',
  'precio_descompuesto',
  'linea_derivada',
  'zona',
  'zona_borrar',
  'zonas_copiar',
] as const;

/** Los tipos de un recurso nuevo (un porcentaje no es un recurso). */
export const TIPOS_RECURSO_NUEVO = ['MO', 'MQ', 'MAT'] as const;

/** Un recurso que no está en ninguna base: lo da el técnico o una oferta. */
export interface RecursoNuevo {
  /** Sin él, uno libre. */
  codigo?: string;
  tipo: (typeof TIPOS_RECURSO_NUEVO)[number];
  descripcion: string;
  ud: string;
  precio: number;
}

/** A quién llega el cambio de precio de un recurso que usan varias partidas:
 *  a todas, o solo a esta (con una copia del recurso). */
export const ALCANCES = ['todas', 'aparte'] as const;
export type Alcance = (typeof ALCANCES)[number];

/** Un recurso leído de una base (lo pone `agente/editar`). */
export interface RecursoPegado {
  codigo: string;
  recurso: Recurso;
  fuente: string;
}

/** Con qué se comprueba una fila del plan: otra medida, por OTRO método. */
export type ConComprobar =
  /** Otra consulta sobre el dibujo (otro bloque, otra capa, otra magnitud). */
  | { consulta: Consulta }
  /** Un recuento, frente a los textos que contienen esto (las etiquetas). */
  | { textos: { buscar: string; capa?: string[] } }
  /** Una superficie, frente a la que lleva escrita cada recinto. */
  | { escrito: true };

/** Lo que dieron las dos medidas de un `comprobar` (lo pone `agente/editar`). */
export interface ResultadoComprobar {
  at: string;
  metodo: string;
  medido: number;
  otro: number;
}

/** Las casillas que puede fijar el agente en un `medir_en_plano` (uds la da el plano). */
export const FIJAS_PLANO = ['largo', 'ancho', 'alto'] as const;
export type FijaPlano = (typeof FIJAS_PLANO)[number];

/** Qué hacer con un recurso de la base que ya está en la obra a otro precio o
 *  con otra unidad: quedarse con el de la obra o meter el de la base aparte. */
export const COLISIONES = ['fusionar', 'aparte'] as const;
export type Colision = (typeof COLISIONES)[number];

export const TODAS_LAS_OPS = [...OP_KINDS, ...OP_KINDS_AGENTE] as const;
export type OpAgenteKind = (typeof TODAS_LAS_OPS)[number];

/**
 * Una operación del agente, ya validada. Las referencias:
 *   · a una PARTIDA (`ref`): su número en el árbol («1.2.3», `pos`) o su id;
 *   · a un CONTENEDOR (`capitulo`, `padre`, `destino`, `ref` de renombrar o
 *     borrar_contenedor): su código («2», «2.1»), su título exacto o su id;
 *   · a una LÍNEA (`indice`, `indices`): su número en la partida, desde 1, en
 *     el momento de aplicar la op (las ops de un lote van en orden).
 */
export type OperacionAgente =
  | { op: 'crear_capitulo'; titulo: string }
  | { op: 'crear_subcapitulo'; padre: string; titulo: string }
  | {
      op: 'crear_partida';
      capitulo: string;
      codigo?: string;
      titulo: string;
      ud: string;
      precio?: number;
      /** De dónde sale el `precio`: una oferta o a mano (por defecto). */
      fuente?: FuenteDada;
      /** Quién lo dio: «Oferta de Pladur SL, 12/11/2026», «el promotor». */
      de?: string;
      descripcion?: string;
      lineas?: OpLinea[];
    }
  | { op: 'agregar_lineas'; ref: string; lineas: OpLinea[]; forzar?: boolean }
  | { op: 'editar_partida'; ref: string; campo: PartidaField; valor: string }
  | {
      op: 'editar_linea';
      ref: string;
      indice: number;
      campo: LineaField;
      valor: string | number;
      forzar?: boolean;
    }
  | { op: 'borrar_linea'; ref: string; indice: number; forzar?: boolean }
  | { op: 'set_precio'; ref: string; valor: number; fuente?: FuenteDada; de?: string }
  | { op: 'set_cantidad'; ref: string; valor: number; forzar?: boolean }
  | { op: 'certificar'; ref: string; valor: number; modo: CertModo }
  | { op: 'certificar_100'; ambito: Exclude<CertAmbito, 'visible'>; ref?: string }
  | { op: 'crear_certificacion'; periodo?: string }
  | { op: 'renombrar'; ref: string; titulo: string }
  | { op: 'borrar_contenedor'; ref: string }
  | { op: 'borrar_partida'; ref: string; forzar?: boolean }
  | { op: 'duplicar_partida'; ref: string }
  | { op: 'mover_partida'; ref: string; destino: string }
  | { op: 'borrar_lineas'; ref: string; indices: number[]; forzar?: boolean }
  | { op: 'set_porcentajes'; gg?: number; bi?: number; iva?: number; ci?: number }
  | { op: 'set_coef_k'; valor: number }
  | { op: 'editar_obra'; campo: CampoObra; valor: string | number | null }
  | {
      op: 'copiar_de_base';
      /** Ruta absoluta del .bc3, .zip u obra de donde se copia. */
      base: string;
      /** Código de la partida en la base (o su id, si el código se repite). */
      partida: string;
      capitulo: string;
      colision?: Colision;
      /** La partida ya leída de la base (la pone `agente/editar`, no el agente). */
      copia?: RefCopyItem;
    }
  | {
      op: 'medir_en_plano';
      ref: string;
      /** Ruta absoluta del .dwg o .dxf. */
      plano: string;
      consulta: Consulta;
      desglose?: DesgloseZona;
      /** Las unidades del dibujo, si el técnico las ha dicho. */
      unidades?: UnidadDibujo;
      /** Lo que va delante en el comentario de cada línea. */
      comentario?: string;
      restar?: boolean;
      fijas?: Partial<Record<FijaPlano, number>>;
      factor?: number;
      /** La altura de cada planta, por hoja («2») o por zona (su nombre). */
      alturas?: Record<string, number>;
      superficieDirecta?: boolean;
      forzar?: boolean;
      /** Lo que dio el plano (lo pone `agente/editar`, no el agente). */
      medida?: MedidaCad;
    }
  | {
      op: 'plan_fila';
      /** La fila que se cambia (su id). Sin él, se crea. */
      fila?: string;
      /** Qué es, para el técnico: «Bases de enchufe». */
      que: string;
      /** Ruta absoluta del .dwg o .dxf. */
      plano: string;
      consulta: Consulta;
      desglose?: DesgloseZona;
      /** La partida a la que va (su número o su id). */
      partida?: string;
      /** Lo que se espera encontrar, por el inventario. */
      aprox?: number;
      criterio?: string;
      /** El dibujo, ya leído (lo pone `agente/editar`). */
      planoFila?: PlanoFila;
    }
  | { op: 'plan_borrar_fila'; fila: string }
  | {
      op: 'medir_fila';
      fila: string;
      /** Ruta absoluta del dibujo, si no se encuentra por la que guarda la fila. */
      plano?: string;
      unidades?: UnidadDibujo;
      comentario?: string;
      restar?: boolean;
      fijas?: Partial<Record<FijaPlano, number>>;
      factor?: number;
      /** La altura de cada planta, por hoja («2») o por zona (su nombre). */
      alturas?: Record<string, number>;
      superficieDirecta?: boolean;
      forzar?: boolean;
      /** Lo que dio el plano y con qué consulta (lo pone `agente/editar`). */
      medida?: MedidaCad;
      consulta?: Consulta;
    }
  | {
      op: 'comprobar';
      fila: string;
      con: ConComprobar;
      /** Cuánto pueden diferir, en fracción. Sin decirlo: nada al contar, un 2 % al medir. */
      tolerancia?: number;
      plano?: string;
      /** Las dos medidas (lo pone `agente/editar`). */
      resultado?: ResultadoComprobar;
    }
  | {
      op: 'descompuesto_agregar';
      ref: string;
      rendimiento: number;
      /** El código del recurso: en la `base`, o sin ella en la propia obra. */
      recurso?: string;
      /** Ruta absoluta de la base de donde sale el recurso. */
      base?: string;
      /** O un recurso nuevo, con el precio que ha dado alguien (`de`). */
      nuevo?: RecursoNuevo;
      /** Quién dio el precio del recurso nuevo. */
      de?: string;
      colision?: Colision;
      /** El recurso ya leído de la base (lo pone `agente/editar`). */
      leido?: RecursoPegado;
    }
  | {
      op: 'descompuesto_editar';
      ref: string;
      /** El código del recurso en el descompuesto de la partida. */
      recurso: string;
      rendimiento?: number;
      precio?: number;
      /** Quién dio el `precio`. */
      de?: string;
      alcance?: Alcance;
    }
  | { op: 'descompuesto_quitar'; ref: string; recurso: string }
  | { op: 'precio_descompuesto'; ref: string }
  | {
      op: 'linea_derivada';
      ref: string;
      /** La partida de la que sale la cantidad. */
      partida: string;
      /** Cuánto de `ref` por cada unidad de `partida`. */
      factor: number;
      comentario?: string;
      forzar?: boolean;
    }
  | {
      op: 'zona';
      /** La zona que se cambia (su id o su nombre). Sin él, se crea. */
      zona?: string;
      nombre: string;
      /** Ruta absoluta del .dwg o .dxf. */
      plano: string;
      /** La hoja. Sin `caja`, la zona es la hoja entera. */
      hoja?: number;
      /** [x0, y0, x1, y1], en coordenadas del dibujo. */
      caja?: [number, number, number, number];
      /** La zona ya preparada, con su id (la pone `agente/editar`). */
      leida?: Zona;
    }
  | { op: 'zona_borrar'; zona: string }
  | {
      op: 'zonas_copiar';
      /** Ruta absoluta del .dwg o .dxf. */
      plano: string;
      /** La hoja de la que se copian. */
      de: number;
      /** La hoja, o las hojas, a las que van. */
      a: number[];
      /** Solo estas (su nombre o su id). Sin él, todas las de la hoja. */
      zonas?: string[];
      /** [dx, dy], en unidades del dibujo. Sin él, sale de los marcos y del dibujo. */
      desplazamiento?: [number, number];
      /** Lo que se añade al nombre de cada copia (« · saneamiento»). */
      sufijo?: string;
      /** Las copias ya preparadas y cómo salieron (las pone `agente/editar`). */
      leidas?: Zona[];
      detalle?: string;
    };

/** Error de forma de una op del lote: cuál (desde 0) y por qué. */
export interface ErrorForma {
  indice: number;
  op: string;
  mensaje: string;
}

export type LecturaOps =
  | { ok: true; ops: OperacionAgente[] }
  | { ok: false; errores: ErrorForma[] };

/* ---- validación estricta --------------------------------------------------- */

class Forma extends Error {}

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

function texto(o: Obj, k: string, opcional = false): string | undefined {
  const v = o[k];
  if (v === undefined || v === null) {
    if (opcional) return undefined;
    throw new Forma(`falta «${k}»`);
  }
  if (typeof v !== 'string') throw new Forma(`«${k}» tiene que ser un texto`);
  if (!opcional && !v.trim()) throw new Forma(`«${k}» está vacío`);
  return v;
}

function numero(o: Obj, k: string, opcional = false): number | undefined {
  const v = o[k];
  if (v === undefined || v === null) {
    if (opcional) return undefined;
    throw new Forma(`falta «${k}»`);
  }
  if (typeof v !== 'number' || !Number.isFinite(v))
    throw new Forma(`«${k}» tiene que ser un número`);
  return v;
}

function entero(o: Obj, k: string): number {
  const v = numero(o, k)!;
  if (!Number.isInteger(v) || v < 1) throw new Forma(`«${k}» tiene que ser un entero desde 1`);
  return v;
}

function booleano(o: Obj, k: string): boolean | undefined {
  const v = o[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new Forma(`«${k}» tiene que ser true o false`);
  return v;
}

function uno<T extends string>(o: Obj, k: string, valores: readonly T[]): T {
  const v = o[k];
  if (typeof v !== 'string' || !(valores as readonly string[]).includes(v)) {
    throw new Forma(`«${k}» tiene que ser uno de: ${valores.join(', ')}`);
  }
  return v as T;
}

function lineas(o: Obj, k: string, opcional = false): OpLinea[] | undefined {
  const v = o[k];
  if (v === undefined || v === null) {
    if (opcional) return undefined;
    throw new Forma(`falta «${k}»`);
  }
  if (!Array.isArray(v) || v.length === 0)
    throw new Forma(`«${k}» tiene que ser una lista de líneas no vacía`);
  return v.map((l, i) => {
    if (!isObj(l)) throw new Forma(`la línea ${i + 1} no es un objeto`);
    const out: OpLinea = {};
    for (const key of Object.keys(l)) {
      if (!['comentario', 'uds', 'largo', 'ancho', 'alto'].includes(key)) {
        throw new Forma(
          `la línea ${i + 1} tiene un campo que no existe: «${key}» (son comentario, uds, largo, ancho y alto)`,
        );
      }
    }
    const c = texto(l, 'comentario', true);
    if (c !== undefined) out.comentario = c;
    for (const d of ['uds', 'largo', 'ancho', 'alto'] as const) {
      const n = numero(l, d, true);
      if (n !== undefined) out[d] = n;
    }
    return out;
  });
}

/** Los campos que admite cada op: uno de más es un error (el agente lo escribió
 *  mal, y callarlo sería aplicar otra cosa de la que pidió). */
const CAMPOS: Record<OpAgenteKind, readonly string[]> = {
  crear_capitulo: ['titulo'],
  crear_subcapitulo: ['padre', 'titulo'],
  crear_partida: [
    'capitulo',
    'codigo',
    'titulo',
    'ud',
    'precio',
    'fuente',
    'de',
    'descripcion',
    'lineas',
  ],
  agregar_lineas: ['ref', 'lineas', 'forzar'],
  editar_partida: ['ref', 'campo', 'valor'],
  editar_linea: ['ref', 'indice', 'campo', 'valor', 'forzar'],
  borrar_linea: ['ref', 'indice', 'forzar'],
  set_precio: ['ref', 'valor', 'fuente', 'de'],
  set_cantidad: ['ref', 'valor', 'forzar'],
  certificar: ['ref', 'valor', 'modo'],
  certificar_100: ['ambito', 'ref'],
  crear_certificacion: ['periodo'],
  renombrar: ['ref', 'titulo'],
  borrar_contenedor: ['ref'],
  borrar_partida: ['ref', 'forzar'],
  duplicar_partida: ['ref'],
  mover_partida: ['ref', 'destino'],
  borrar_lineas: ['ref', 'indices', 'forzar'],
  set_porcentajes: ['gg', 'bi', 'iva', 'ci'],
  set_coef_k: ['valor'],
  editar_obra: ['campo', 'valor'],
  copiar_de_base: ['base', 'partida', 'capitulo', 'colision'],
  medir_en_plano: [
    'ref',
    'plano',
    'consulta',
    'desglose',
    'unidades',
    'comentario',
    'restar',
    'fijas',
    'factor',
    'alturas',
    'superficieDirecta',
    'forzar',
  ],
  plan_fila: ['fila', 'que', 'plano', 'consulta', 'desglose', 'partida', 'aprox', 'criterio'],
  plan_borrar_fila: ['fila'],
  medir_fila: [
    'fila',
    'plano',
    'unidades',
    'comentario',
    'restar',
    'fijas',
    'factor',
    'alturas',
    'superficieDirecta',
    'forzar',
  ],
  comprobar: ['fila', 'con', 'tolerancia', 'plano'],
  descompuesto_agregar: ['ref', 'rendimiento', 'recurso', 'base', 'nuevo', 'de', 'colision'],
  descompuesto_editar: ['ref', 'recurso', 'rendimiento', 'precio', 'de', 'alcance'],
  descompuesto_quitar: ['ref', 'recurso'],
  precio_descompuesto: ['ref'],
  linea_derivada: ['ref', 'partida', 'factor', 'comentario', 'forzar'],
  zona: ['zona', 'nombre', 'plano', 'hoja', 'caja'],
  zona_borrar: ['zona'],
  zonas_copiar: ['plano', 'de', 'a', 'zonas', 'desplazamiento', 'sufijo'],
};

/** Lo que pega `agente/editar` a cada op, que solo vale en el diario. */
const INTERNOS: Partial<Record<OpAgenteKind, readonly string[]>> = {
  copiar_de_base: ['copia'],
  medir_en_plano: ['medida'],
  plan_fila: ['planoFila'],
  medir_fila: ['medida', 'consulta'],
  comprobar: ['resultado'],
  descompuesto_agregar: ['leido'],
  zona: ['leida'],
  zonas_copiar: ['leidas', 'detalle'],
};

/** ¿Ruta absoluta? (Windows o POSIX; sin `node:path`: esto corre también en la app.) */
const esAbsoluta = (r: string): boolean => /^(?:[a-zA-Z]:[\\/]|[\\/])/.test(r);

/** La partida pegada a un `copiar_de_base` del diario: se comprueba su forma. */
function copia(o: Obj): RefCopyItem {
  const c = o.copia;
  if (!isObj(c) || typeof c.sourceName !== 'string' || !isObj(c.partida))
    throw new Forma('falta «copia», la partida leída de la base');
  const p = c.partida;
  for (const k of ['id', 'code', 'title', 'ud'])
    if (typeof p[k] !== 'string') throw new Forma(`«copia.partida.${k}» tiene que ser un texto`);
  if (typeof p.precio !== 'number' || !Number.isFinite(p.precio))
    throw new Forma('«copia.partida.precio» tiene que ser un número');
  if (!Array.isArray(p.items)) throw new Forma('«copia.partida.items» tiene que ser una lista');
  for (const it of p.items)
    if (
      !isObj(it) ||
      typeof it.code !== 'string' ||
      typeof it.type !== 'string' ||
      typeof it.cantidad !== 'number'
    )
      throw new Forma('«copia.partida.items» tiene un recurso mal escrito');
  return c as unknown as RefCopyItem;
}

/** Copia `o` sin las claves `undefined` (los opcionales que no vinieron). */
function limpio<T extends Obj>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

function leerUna(raw: unknown, interno: boolean): OperacionAgente {
  if (!isObj(raw)) throw new Forma('no es un objeto');
  const kind = raw.op;
  if (typeof kind !== 'string' || !(TODAS_LAS_OPS as readonly string[]).includes(kind)) {
    throw new Forma(`«op» no es una operación conocida (son: ${TODAS_LAS_OPS.join(', ')})`);
  }
  const op = kind as OpAgenteKind;
  const propios = INTERNOS[op];
  const permitidos = interno && propios ? [...CAMPOS[op], ...propios] : CAMPOS[op];
  for (const k of Object.keys(raw)) {
    if (k !== 'op' && !permitidos.includes(k)) {
      throw new Forma(
        `«${k}» no es un campo de ${op} (son: ${permitidos.join(', ') || 'ninguno'})`,
      );
    }
  }
  const o = raw;
  switch (op) {
    case 'crear_capitulo':
      return { op, titulo: texto(o, 'titulo')! };
    case 'crear_subcapitulo':
      return { op, padre: texto(o, 'padre')!, titulo: texto(o, 'titulo')! };
    case 'crear_partida': {
      const precio = numero(o, 'precio', true);
      if (precio !== undefined && precio < 0) throw new Forma('«precio» no puede ser negativo');
      const f = fuenteDada(o);
      if (precio === undefined && (f.fuente || f.de))
        throw new Forma('«fuente» y «de» dicen de dónde sale el «precio»: sin precio no van');
      return limpio({
        op,
        capitulo: texto(o, 'capitulo')!,
        codigo: texto(o, 'codigo', true),
        titulo: texto(o, 'titulo')!,
        ud: texto(o, 'ud')!,
        precio,
        ...f,
        descripcion: texto(o, 'descripcion', true),
        lineas: lineas(o, 'lineas', true),
      });
    }
    case 'agregar_lineas':
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        lineas: lineas(o, 'lineas')!,
        forzar: booleano(o, 'forzar'),
      });
    case 'editar_partida':
      return {
        op,
        ref: texto(o, 'ref')!,
        campo: uno(o, 'campo', PARTIDA_FIELDS),
        valor: texto(o, 'valor')!,
      };
    case 'editar_linea': {
      const campo = uno(o, 'campo', LINEA_FIELDS);
      const valor = campo === 'comentario' ? (texto(o, 'valor', true) ?? '') : numero(o, 'valor')!;
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        indice: entero(o, 'indice'),
        campo,
        valor,
        forzar: booleano(o, 'forzar'),
      });
    }
    case 'borrar_linea':
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        indice: entero(o, 'indice'),
        forzar: booleano(o, 'forzar'),
      });
    case 'set_precio': {
      const valor = numero(o, 'valor')!;
      if (valor < 0) throw new Forma('«valor» no puede ser negativo');
      return limpio({ op, ref: texto(o, 'ref')!, valor, ...fuenteDada(o) });
    }
    case 'set_cantidad': {
      const valor = numero(o, 'valor')!;
      if (valor < 0) throw new Forma('«valor» no puede ser negativo');
      return limpio({ op, ref: texto(o, 'ref')!, valor, forzar: booleano(o, 'forzar') });
    }
    case 'certificar': {
      const valor = numero(o, 'valor')!;
      if (valor < 0) throw new Forma('«valor» no puede ser negativo');
      return { op, ref: texto(o, 'ref')!, valor, modo: uno(o, 'modo', CERT_MODOS) };
    }
    case 'certificar_100': {
      // Sin «visible»: el agente no ve qué tiene abierto el técnico (eso es `seleccion`).
      const ambito = uno(
        o,
        'ambito',
        CERT_AMBITOS.filter((a) => a !== 'visible') as Exclude<CertAmbito, 'visible'>[],
      );
      const ref = texto(o, 'ref', ambito === 'obra');
      return limpio({ op, ambito, ref });
    }
    case 'crear_certificacion':
      return limpio({ op, periodo: texto(o, 'periodo', true) });
    case 'renombrar':
      return { op, ref: texto(o, 'ref')!, titulo: texto(o, 'titulo')! };
    case 'borrar_contenedor':
      return { op, ref: texto(o, 'ref')! };
    case 'borrar_partida':
      return limpio({ op, ref: texto(o, 'ref')!, forzar: booleano(o, 'forzar') });
    case 'duplicar_partida':
      return { op, ref: texto(o, 'ref')! };
    case 'mover_partida':
      return { op, ref: texto(o, 'ref')!, destino: texto(o, 'destino')! };
    case 'borrar_lineas': {
      const v = o.indices;
      if (!Array.isArray(v) || v.length === 0)
        throw new Forma('«indices» tiene que ser una lista no vacía');
      const indices = v.map((x) => {
        if (typeof x !== 'number' || !Number.isInteger(x) || x < 1)
          throw new Forma('cada índice es un entero desde 1');
        return x;
      });
      if (new Set(indices).size !== indices.length) throw new Forma('«indices» tiene repetidos');
      return limpio({ op, ref: texto(o, 'ref')!, indices, forzar: booleano(o, 'forzar') });
    }
    case 'set_porcentajes': {
      const r = limpio({
        op,
        gg: numero(o, 'gg', true),
        bi: numero(o, 'bi', true),
        iva: numero(o, 'iva', true),
        ci: numero(o, 'ci', true),
      });
      const dados = (['gg', 'bi', 'iva', 'ci'] as const).filter((k) => r[k] !== undefined);
      if (dados.length === 0) throw new Forma('da al menos uno: gg, bi, iva o ci (en %)');
      for (const k of dados) {
        const n = r[k]!;
        if (n < 0 || n > 100)
          throw new Forma(`«${k}» es un porcentaje entre 0 y 100 (13 es el 13 %)`);
      }
      return r;
    }
    case 'set_coef_k': {
      const valor = numero(o, 'valor')!;
      if (valor <= 0) throw new Forma('«valor» tiene que ser mayor que 0 (1 = sin ajuste)');
      return { op, valor };
    }
    case 'editar_obra': {
      const campo = uno(o, 'campo', [...CAMPOS_OBRA_TEXTO, ...CAMPOS_OBRA_NUMERO]);
      if ((CAMPOS_OBRA_NUMERO as readonly string[]).includes(campo)) {
        const valor = o.valor === null ? null : numero(o, 'valor')!;
        if (valor !== null && valor < 0) throw new Forma('«valor» no puede ser negativo');
        return { op, campo, valor };
      }
      return { op, campo, valor: texto(o, 'valor', true) ?? '' };
    }
    case 'copiar_de_base': {
      const base = texto(o, 'base')!;
      if (!esAbsoluta(base)) throw new Forma(`«base» tiene que ser una ruta absoluta (${base})`);
      return limpio({
        op,
        base,
        partida: texto(o, 'partida')!.trim(),
        capitulo: texto(o, 'capitulo')!,
        colision: o.colision === undefined ? undefined : uno(o, 'colision', COLISIONES),
        copia: interno ? copia(o) : undefined,
      });
    }
    case 'medir_en_plano': {
      const plano = texto(o, 'plano')!;
      if (!esAbsoluta(plano)) throw new Forma(`«plano» tiene que ser una ruta absoluta (${plano})`);
      const c = leerConsulta(o.consulta);
      if (!c.ok) throw new Forma(`«consulta»: ${c.mensaje}`);
      const fijas = fijasDe(o);
      const factor = factorDe(o);
      let medida: MedidaCad | undefined;
      if (interno) {
        medida = leerMedidaCad(o.medida) ?? undefined;
        if (!medida) throw new Forma('falta «medida», lo que dio el plano');
      }
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        plano,
        consulta: c.consulta,
        desglose: o.desglose === undefined ? undefined : uno(o, 'desglose', DESGLOSES_ZONA),
        unidades: o.unidades === undefined ? undefined : uno(o, 'unidades', UNIDADES_DIBUJO),
        comentario: texto(o, 'comentario', true),
        restar: booleano(o, 'restar'),
        fijas,
        factor,
        alturas: alturasDe(o),
        superficieDirecta: booleano(o, 'superficieDirecta'),
        forzar: booleano(o, 'forzar'),
        medida,
      });
    }
    case 'plan_fila': {
      const plano = texto(o, 'plano')!;
      if (!esAbsoluta(plano)) throw new Forma(`«plano» tiene que ser una ruta absoluta (${plano})`);
      const c = leerConsulta(o.consulta);
      if (!c.ok) throw new Forma(`«consulta»: ${c.mensaje}`);
      const aprox = numero(o, 'aprox', true);
      if (aprox !== undefined && aprox < 0) throw new Forma('«aprox» no puede ser negativo');
      let planoFila: PlanoFila | undefined;
      if (interno) {
        const p = o.planoFila;
        if (!isObj(p) || typeof p.nombre !== 'string' || !p.nombre)
          throw new Forma('falta «planoFila», el dibujo leído');
        planoFila = {
          nombre: p.nombre,
          ...(typeof p.ruta === 'string' ? { ruta: p.ruta } : {}),
          ...(typeof p.huella === 'string' ? { huella: p.huella } : {}),
        };
      }
      return limpio({
        op,
        fila: corto(o, 'fila', true),
        que: corto(o, 'que')!.trim(),
        plano,
        consulta: c.consulta,
        desglose: o.desglose === undefined ? undefined : uno(o, 'desglose', DESGLOSES_ZONA),
        partida: texto(o, 'partida', true),
        aprox,
        criterio: corto(o, 'criterio', true),
        planoFila,
      });
    }
    case 'plan_borrar_fila':
      return { op, fila: corto(o, 'fila')! };
    case 'medir_fila': {
      let medida: MedidaCad | undefined;
      let consulta: Consulta | undefined;
      if (interno) {
        medida = leerMedidaCad(o.medida) ?? undefined;
        if (!medida) throw new Forma('falta «medida», lo que dio el plano');
        const c = leerConsulta(o.consulta);
        if (!c.ok) throw new Forma(`«consulta»: ${c.mensaje}`);
        consulta = c.consulta;
      }
      return limpio({
        op,
        fila: corto(o, 'fila')!,
        plano: planoOpcional(o),
        unidades: o.unidades === undefined ? undefined : uno(o, 'unidades', UNIDADES_DIBUJO),
        comentario: texto(o, 'comentario', true),
        restar: booleano(o, 'restar'),
        fijas: fijasDe(o),
        factor: factorDe(o),
        alturas: alturasDe(o),
        superficieDirecta: booleano(o, 'superficieDirecta'),
        forzar: booleano(o, 'forzar'),
        medida,
        consulta,
      });
    }
    case 'comprobar': {
      const tolerancia = numero(o, 'tolerancia', true);
      if (tolerancia !== undefined && (tolerancia < 0 || tolerancia > 0.1))
        throw new Forma('«tolerancia» va de 0 a 0.1 (un 10 %)');
      let resultado: ResultadoComprobar | undefined;
      if (interno) {
        const r = o.resultado;
        if (
          !isObj(r) ||
          typeof r.at !== 'string' ||
          typeof r.metodo !== 'string' ||
          typeof r.medido !== 'number' ||
          typeof r.otro !== 'number' ||
          !Number.isFinite(r.medido) ||
          !Number.isFinite(r.otro)
        )
          throw new Forma('falta «resultado», lo que dieron las dos medidas');
        resultado = { at: r.at, metodo: r.metodo, medido: r.medido, otro: r.otro };
      }
      return limpio({
        op,
        fila: corto(o, 'fila')!,
        con: conComprobar(o.con),
        tolerancia,
        plano: planoOpcional(o),
        resultado,
      });
    }
    case 'descompuesto_agregar': {
      const rendimiento = numero(o, 'rendimiento')!;
      if (rendimiento <= 0) throw new Forma('«rendimiento» tiene que ser mayor que 0');
      const recurso = texto(o, 'recurso', true)?.trim();
      const base = texto(o, 'base', true);
      const de = deQuien(o);
      const como =
        'di el recurso de una de estas formas: «recurso» y «base» (de una base de precios), «recurso» solo (ya está en la obra) o «nuevo» y «de» (uno nuevo, con el precio que te han dado)';
      if ((recurso === undefined) === (o.nuevo === undefined || o.nuevo === null)) throw new Forma(como);
      if (recurso !== undefined) {
        if (!recurso) throw new Forma('«recurso» está vacío');
        if (base !== undefined && !esAbsoluta(base))
          throw new Forma(`«base» tiene que ser una ruta absoluta (${base})`);
        if (de !== undefined)
          throw new Forma('«de» es para un recurso «nuevo»: el de una base ya dice de dónde sale');
        let leido: RecursoPegado | undefined;
        if (interno && base !== undefined) {
          leido = recursoPegado(o.leido);
          if (!leido) throw new Forma('falta «leido», el recurso leído de la base');
        }
        return limpio({
          op,
          ref: texto(o, 'ref')!,
          rendimiento,
          recurso,
          base,
          colision: o.colision === undefined ? undefined : uno(o, 'colision', COLISIONES),
          leido,
        });
      }
      if (base !== undefined) throw new Forma(como);
      if (!de) throw new Forma('falta «de»: quién ha dado el precio del recurso nuevo (el técnico, una oferta…)');
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        rendimiento,
        nuevo: recursoNuevo(o.nuevo),
        de,
        colision: o.colision === undefined ? undefined : uno(o, 'colision', COLISIONES),
      });
    }
    case 'descompuesto_editar': {
      const rendimiento = numero(o, 'rendimiento', true);
      const precio = numero(o, 'precio', true);
      if (rendimiento === undefined && precio === undefined)
        throw new Forma('da «rendimiento», «precio» o los dos');
      if (rendimiento !== undefined && rendimiento <= 0)
        throw new Forma('«rendimiento» tiene que ser mayor que 0 (para quitarlo, descompuesto_quitar)');
      if (precio !== undefined && precio < 0) throw new Forma('«precio» no puede ser negativo');
      const de = deQuien(o);
      if (precio !== undefined && !de)
        throw new Forma('falta «de»: quién ha dado el precio del recurso (el técnico, una oferta…)');
      if (precio === undefined && (de !== undefined || o.alcance !== undefined))
        throw new Forma('«de» y «alcance» van con «precio»');
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        recurso: texto(o, 'recurso')!.trim(),
        rendimiento,
        precio,
        de,
        alcance: o.alcance === undefined ? undefined : uno(o, 'alcance', ALCANCES),
      });
    }
    case 'descompuesto_quitar':
      return { op, ref: texto(o, 'ref')!, recurso: texto(o, 'recurso')!.trim() };
    case 'precio_descompuesto':
      return { op, ref: texto(o, 'ref')! };
    case 'zona': {
      const plano = texto(o, 'plano')!;
      if (!esAbsoluta(plano)) throw new Forma(`«plano» tiene que ser una ruta absoluta (${plano})`);
      const nombre = texto(o, 'nombre')!.trim();
      if (nombre.length > TOPES_ZONAS.nombre)
        throw new Forma(`«nombre» tiene ${TOPES_ZONAS.nombre} caracteres como mucho`);
      let caja: [number, number, number, number] | undefined;
      if (o.caja !== undefined && o.caja !== null) {
        const c = o.caja;
        if (!Array.isArray(c) || c.length !== 4 || !c.every((x) => typeof x === 'number' && Number.isFinite(x)))
          throw new Forma('«caja» tiene que ser un rectángulo [x0, y0, x1, y1], en coordenadas del dibujo');
        caja = c as [number, number, number, number];
      }
      const hoja = o.hoja === undefined || o.hoja === null ? undefined : entero(o, 'hoja');
      if (!caja && hoja === undefined)
        throw new Forma('di la zona con «caja» (un rectángulo del dibujo) o con «hoja» (la hoja entera)');
      let leida: Zona | undefined;
      if (interno) {
        leida = leerZona(o.leida) ?? undefined;
        if (!leida) throw new Forma('falta «leida», la zona preparada');
      }
      return limpio({ op, zona: texto(o, 'zona', true)?.trim(), nombre, plano, hoja, caja, leida });
    }
    case 'zona_borrar':
      return { op, zona: texto(o, 'zona')!.trim() };
    case 'zonas_copiar': {
      const plano = texto(o, 'plano')!;
      if (!esAbsoluta(plano)) throw new Forma(`«plano» tiene que ser una ruta absoluta (${plano})`);
      const de = entero(o, 'de');
      // Una hoja suelta vale por una lista de una.
      const aDado = typeof o.a === 'number' ? [o.a] : o.a;
      if (
        !Array.isArray(aDado) ||
        !aDado.length ||
        aDado.length > 100 ||
        !aDado.every((x) => Number.isInteger(x) && (x as number) >= 1)
      )
        throw new Forma('«a» tiene que ser una hoja o una lista de hojas (enteros desde 1)');
      const a = [...new Set(aDado as number[])];
      let zonas: string[] | undefined;
      if (o.zonas !== undefined && o.zonas !== null) {
        if (
          !Array.isArray(o.zonas) ||
          !o.zonas.length ||
          o.zonas.length > TOPES_ZONAS.zonas ||
          !o.zonas.every((x) => typeof x === 'string' && x.trim())
        )
          throw new Forma('«zonas» tiene que ser una lista de nombres (o ids) de zonas');
        zonas = (o.zonas as string[]).map((x) => x.trim());
      }
      let desplazamiento: [number, number] | undefined;
      if (o.desplazamiento !== undefined && o.desplazamiento !== null) {
        const d = o.desplazamiento;
        if (!Array.isArray(d) || d.length !== 2 || !d.every((x) => typeof x === 'number' && Number.isFinite(x)))
          throw new Forma('«desplazamiento» tiene que ser [dx, dy], en unidades del dibujo');
        if (a.length > 1) throw new Forma('con «desplazamiento», «a» es una sola hoja');
        desplazamiento = d as [number, number];
      }
      if (a.includes(de) && !desplazamiento)
        throw new Forma('para copiar dentro de la misma hoja, di el «desplazamiento»');
      const sufijo = texto(o, 'sufijo', true);
      if (sufijo !== undefined && sufijo.length > TOPES_ZONAS.nombre)
        throw new Forma(`«sufijo» tiene ${TOPES_ZONAS.nombre} caracteres como mucho`);
      let leidas: Zona[] | undefined;
      let detalle: string | undefined;
      if (interno) {
        if (!Array.isArray(o.leidas) || !o.leidas.length)
          throw new Forma('faltan «leidas», las copias preparadas');
        leidas = o.leidas.map((x) => {
          const z = leerZona(x);
          if (!z) throw new Forma('«leidas» tiene una zona mal escrita');
          return z;
        });
        detalle = texto(o, 'detalle')!;
      }
      return limpio({ op, plano, de, a, zonas, desplazamiento, sufijo: sufijo || undefined, leidas, detalle });
    }
    case 'linea_derivada': {
      const factor = numero(o, 'factor')!;
      if (factor === 0) throw new Forma('«factor» no puede ser 0');
      return limpio({
        op,
        ref: texto(o, 'ref')!,
        partida: texto(o, 'partida')!,
        factor,
        comentario: texto(o, 'comentario', true),
        forzar: booleano(o, 'forzar'),
      });
    }
  }
}

/** «de»: quién dio un precio. Un texto corto, no vacío si viene. */
function deQuien(o: Obj): string | undefined {
  const de = texto(o, 'de', true)?.trim();
  if (de === undefined) return undefined;
  if (!de) throw new Forma('«de» está vacío: di quién ha dado el precio');
  if (de.length > TOPE_DE) throw new Forma(`«de» es demasiado largo (el tope son ${TOPE_DE} letras)`);
  return de;
}

/** La fuente de un precio escrito: `fuente` (oferta o a mano) y `de`. */
function fuenteDada(o: Obj): { fuente?: FuenteDada; de?: string } {
  return {
    fuente: o.fuente === undefined || o.fuente === null ? undefined : uno(o, 'fuente', FUENTES_DADAS),
    de: deQuien(o),
  };
}

function recursoNuevo(x: unknown): RecursoNuevo {
  if (!isObj(x)) throw new Forma('«nuevo» es un objeto: { "tipo": "MAT", "descripcion": "…", "ud": "m²", "precio": 4.2 }');
  for (const k of Object.keys(x))
    if (!['codigo', 'tipo', 'descripcion', 'ud', 'precio'].includes(k))
      throw new Forma(`«nuevo.${k}» no existe (son codigo, tipo, descripcion, ud y precio)`);
  const precio = numero(x, 'precio')!;
  if (precio < 0) throw new Forma('«nuevo.precio» no puede ser negativo');
  const codigo = texto(x, 'codigo', true)?.trim();
  if (codigo !== undefined && (!codigo || codigo.startsWith('%')))
    throw new Forma('«nuevo.codigo» no puede estar vacío ni empezar por «%»');
  return limpio({
    codigo,
    tipo: uno(x, 'tipo', TIPOS_RECURSO_NUEVO),
    descripcion: texto(x, 'descripcion')!.trim(),
    ud: texto(x, 'ud')!.trim(),
    precio,
  });
}

/** El recurso pegado a un `descompuesto_agregar` del diario: se comprueba su forma. */
function recursoPegado(x: unknown): RecursoPegado | undefined {
  if (!isObj(x) || typeof x.codigo !== 'string' || !x.codigo || typeof x.fuente !== 'string') return undefined;
  const r = x.recurso;
  if (
    !isObj(r) ||
    !(TIPOS_RECURSO_NUEVO as readonly unknown[]).includes(r.type) ||
    typeof r.desc !== 'string' ||
    typeof r.ud !== 'string' ||
    typeof r.precio !== 'number' ||
    !Number.isFinite(r.precio) ||
    r.precio < 0
  )
    return undefined;
  return {
    codigo: x.codigo,
    fuente: x.fuente,
    recurso: { type: r.type as Recurso['type'], desc: r.desc, ud: r.ud, precio: r.precio },
  };
}

/** Un texto corto (un id de fila, lo que es, un criterio). */
function corto(o: Obj, k: string, opcional = false): string | undefined {
  const v = texto(o, k, opcional);
  if (v !== undefined && v.length > TOPES_PLAN.texto)
    throw new Forma(`«${k}» es demasiado largo (el tope son ${TOPES_PLAN.texto} letras)`);
  return v;
}

function planoOpcional(o: Obj): string | undefined {
  const plano = texto(o, 'plano', true);
  if (plano !== undefined && !esAbsoluta(plano))
    throw new Forma(`«plano» tiene que ser una ruta absoluta (${plano})`);
  return plano;
}

function fijasDe(o: Obj): Partial<Record<FijaPlano, number>> | undefined {
  if (o.fijas === undefined || o.fijas === null) return undefined;
  if (!isObj(o.fijas)) throw new Forma('«fijas» tiene que ser un objeto: { "alto": 2.7 }');
  const fijas: Partial<Record<FijaPlano, number>> = {};
  for (const [k, v] of Object.entries(o.fijas)) {
    if (!(FIJAS_PLANO as readonly string[]).includes(k))
      throw new Forma(`«fijas.${k}» no existe (son ${FIJAS_PLANO.join(', ')})`);
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
      throw new Forma(`«fijas.${k}» tiene que ser un número mayor que 0`);
    fijas[k as FijaPlano] = v;
  }
  return Object.keys(fijas).length ? fijas : undefined;
}

/** «alturas»: la altura de cada planta, { "2": 2.7, "3": 3.35 } (por hoja) o por zona. */
function alturasDe(o: Obj): Record<string, number> | undefined {
  if (o.alturas === undefined || o.alturas === null) return undefined;
  if (!isObj(o.alturas))
    throw new Forma('«alturas» tiene que ser un objeto: { "2": 2.7, "3": 3.35 } (la altura de cada hoja, o de cada zona por su nombre)');
  const out: Record<string, number> = {};
  const entradas = Object.entries(o.alturas);
  if (entradas.length > 100) throw new Forma('«alturas» tiene demasiadas plantas');
  for (const [k, v] of entradas) {
    if (!k.trim() || k.length > 120) throw new Forma('«alturas»: cada clave es una hoja («2») o el nombre de una zona');
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100)
      throw new Forma(`«alturas.${k}» tiene que ser una altura en metros, mayor que 0`);
    out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function factorDe(o: Obj): number | undefined {
  const factor = numero(o, 'factor', true);
  if (factor !== undefined && factor <= 0) throw new Forma('«factor» tiene que ser mayor que 0');
  return factor;
}

/** El otro método de un `comprobar`: uno, y solo uno. */
function conComprobar(x: unknown): ConComprobar {
  const como =
    '«con» dice el otro método: { "consulta": {…} }, { "textos": { "buscar": "E16" } } o { "escrito": true }';
  if (!isObj(x) || Object.keys(x).length !== 1) throw new Forma(como);
  if (x.consulta !== undefined) {
    const c = leerConsulta(x.consulta);
    if (!c.ok) throw new Forma(`«con.consulta»: ${c.mensaje}`);
    return { consulta: c.consulta };
  }
  if (x.textos !== undefined) {
    const t = x.textos;
    if (!isObj(t) || typeof t.buscar !== 'string' || !t.buscar.trim())
      throw new Forma('«con.textos.buscar» es el texto que llevan las etiquetas');
    for (const k of Object.keys(t))
      if (k !== 'buscar' && k !== 'capa') throw new Forma(`«con.textos.${k}» no existe (son buscar, capa)`);
    let capa: string[] | undefined;
    if (t.capa !== undefined) {
      const lista = typeof t.capa === 'string' ? [t.capa] : t.capa;
      if (!Array.isArray(lista) || !lista.length || lista.some((c) => typeof c !== 'string' || !c.trim()))
        throw new Forma('«con.textos.capa» es una capa o una lista de capas');
      capa = lista as string[];
    }
    return { textos: { buscar: t.buscar.trim(), ...(capa ? { capa } : {}) } };
  }
  if (x.escrito === true) return { escrito: true };
  throw new Forma(como);
}

/**
 * Lee un lote de operaciones con validación ESTRICTA. Si alguna está mal, no
 * devuelve ninguna: el lote se aplica entero o no se aplica. `interno` es para
 * las del diario, que ya se aplicaron: admite la `copia` de `copiar_de_base`.
 */
export function leerOperaciones(raw: unknown, opciones: { interno?: boolean } = {}): LecturaOps {
  if (!Array.isArray(raw))
    return {
      ok: false,
      errores: [{ indice: -1, op: '', mensaje: 'las operaciones tienen que ser una lista' }],
    };
  if (raw.length === 0)
    return {
      ok: false,
      errores: [{ indice: -1, op: '', mensaje: 'la lista de operaciones está vacía' }],
    };
  const ops: OperacionAgente[] = [];
  const errores: ErrorForma[] = [];
  raw.forEach((r, indice) => {
    try {
      ops.push(leerUna(r, opciones.interno === true));
    } catch (e) {
      if (!(e instanceof Forma)) throw e;
      errores.push({
        indice,
        op: isObj(r) && typeof r.op === 'string' ? r.op : '',
        mensaje: e.message,
      });
    }
  });
  return errores.length ? { ok: false, errores } : { ok: true, ops };
}
