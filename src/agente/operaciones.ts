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
import { DESGLOSES, leerMedidaCad, type Desglose, type MedidaCad } from '../core/cadLineas';
import { TOPES_PLAN, type PlanoFila } from '../core/planMedicion';
import type { RefCopyItem } from '../core/refdata';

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
] as const;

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
  | { op: 'set_precio'; ref: string; valor: number }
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
      desglose?: Desglose;
      /** Las unidades del dibujo, si el técnico las ha dicho. */
      unidades?: UnidadDibujo;
      /** Lo que va delante en el comentario de cada línea. */
      comentario?: string;
      restar?: boolean;
      fijas?: Partial<Record<FijaPlano, number>>;
      factor?: number;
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
      desglose?: Desglose;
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
  crear_partida: ['capitulo', 'codigo', 'titulo', 'ud', 'precio', 'descripcion', 'lineas'],
  agregar_lineas: ['ref', 'lineas', 'forzar'],
  editar_partida: ['ref', 'campo', 'valor'],
  editar_linea: ['ref', 'indice', 'campo', 'valor', 'forzar'],
  borrar_linea: ['ref', 'indice', 'forzar'],
  set_precio: ['ref', 'valor'],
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
    'superficieDirecta',
    'forzar',
  ],
  comprobar: ['fila', 'con', 'tolerancia', 'plano'],
};

/** Lo que pega `agente/editar` a cada op, que solo vale en el diario. */
const INTERNOS: Partial<Record<OpAgenteKind, readonly string[]>> = {
  copiar_de_base: ['copia'],
  medir_en_plano: ['medida'],
  plan_fila: ['planoFila'],
  medir_fila: ['medida', 'consulta'],
  comprobar: ['resultado'],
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
      return limpio({
        op,
        capitulo: texto(o, 'capitulo')!,
        codigo: texto(o, 'codigo', true),
        titulo: texto(o, 'titulo')!,
        ud: texto(o, 'ud')!,
        precio,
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
      return { op, ref: texto(o, 'ref')!, valor };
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
        desglose: o.desglose === undefined ? undefined : uno(o, 'desglose', DESGLOSES),
        unidades: o.unidades === undefined ? undefined : uno(o, 'unidades', UNIDADES_DIBUJO),
        comentario: texto(o, 'comentario', true),
        restar: booleano(o, 'restar'),
        fijas,
        factor,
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
        desglose: o.desglose === undefined ? undefined : uno(o, 'desglose', DESGLOSES),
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
  }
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
