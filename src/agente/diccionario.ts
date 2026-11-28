/* ===========================================================================
   agente/diccionario — el diccionario de la oficina, en su fichero (Node).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §6)

   El diccionario es un `.json` del técnico, fuera de las obras: donde él diga
   (lo natural, junto a sus bases de precios). Aquí se lee, se escribe y se
   enfrenta a un plano:

     · `leerFicheroDiccionario`: si no existe, está vacío (se crea al aprender);
       si existe y no es un diccionario, no se toca.
     · `proponerParaPlano`: cada entrada se MIDE sobre el dibujo, con su misma
       consulta. La que encuentra algo es una fila que proponer, con lo que da
       como cantidad aproximada. Y lo que el plano tiene y ninguna entrada
       conoce se lista aparte: es lo que queda por decidir a mano.
   =========================================================================== */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { describirConsulta, patron } from '../core/cadConsulta';
import type { DibujoCad } from '../core/cadDibujo';
import { inventario, medir } from '../core/cadMedir';
import {
  diccionarioVacio,
  filaDeEntrada,
  leerDiccionario,
  type Diccionario,
  type EntradaDiccionario,
} from '../core/diccionarioOficina';
import { UNIDAD_QUE } from '../core/planMedicion';
import type { PartidasMap } from '../core/types';

export type FicheroDiccionario =
  | { ok: true; diccionario: Diccionario; existe: boolean; ilegibles: number }
  | { ok: false; mensaje: string };

export function leerFicheroDiccionario(fichero: string): FicheroDiccionario {
  if (!fichero.toLowerCase().endsWith('.json'))
    return { ok: false, mensaje: `el diccionario es un fichero .json (${basename(fichero)})` };
  if (!existsSync(fichero))
    return { ok: true, diccionario: diccionarioVacio(), existe: false, ilegibles: 0 };
  if (!statSync(fichero).isFile()) return { ok: false, mensaje: `${fichero} no es un fichero` };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(fichero, 'utf8'));
  } catch {
    return { ok: false, mensaje: `${basename(fichero)} no es un JSON que se pueda leer` };
  }
  const l = leerDiccionario(raw);
  if (!l.ok) return { ok: false, mensaje: `${basename(fichero)} ${l.mensaje}` };
  return { ok: true, diccionario: l.diccionario, existe: true, ilegibles: l.ilegibles };
}

/** Escribe el diccionario entero (a un temporal y, de ahí, a su sitio). */
export function escribirFicheroDiccionario(fichero: string, dic: Diccionario): void {
  mkdirSync(dirname(fichero), { recursive: true });
  const ordenado: Diccionario = {
    ...dic,
    entradas: [...dic.entradas].sort(
      (a, b) => a.que.localeCompare(b.que, 'es') || a.id.localeCompare(b.id),
    ),
  };
  const tmp = `${fichero}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(ordenado, null, 2)}\n`, 'utf8');
  renameSync(tmp, fichero);
}

/** Una entrada, como se enseña. */
export function entradaVista(e: EntradaDiccionario) {
  return {
    entrada: e.id,
    que: e.que,
    mide: describirConsulta(e.mide),
    consulta: e.mide,
    partida: e.partida,
    ...(e.desglose ? { desglose: e.desglose } : {}),
    ...(e.criterio ? { criterio: e.criterio } : {}),
    veces: e.veces,
    obras: e.obras,
  };
}

/** Cuántos bloques y capas sin entrada se listan. */
const TOPE_SIN_ENTRADA = 40;

/**
 * Las entradas del diccionario que casan con un plano. Con `partidas` (las de
 * la obra), dice a qué partida iría cada una si ya está en el presupuesto.
 */
export function proponerParaPlano(
  dic: Diccionario,
  dibujo: DibujoCad,
  plano: string,
  partidas?: PartidasMap,
) {
  const porCodigo = new Map<string, string>();
  for (const ps of Object.values(partidas ?? {}))
    for (const p of ps ?? [])
      if (p.code && !porCodigo.has(p.code.toLowerCase()))
        porCodigo.set(p.code.toLowerCase(), p.pos);

  const propuestas = [];
  let sinCasar = 0;
  for (const e of dic.entradas) {
    const m = medir(dibujo, { ...e.mide, max: 0 });
    if (m.elementos === 0) {
      sinCasar++;
      continue;
    }
    const enObra = porCodigo.get(e.partida.codigo.toLowerCase());
    propuestas.push({
      entrada: e.id,
      que: e.que,
      mide: describirConsulta(e.mide),
      aprox: m.cantidad,
      unidad: UNIDAD_QUE[e.mide.que],
      elementos: m.elementos,
      hojas: m.porHoja.map((h) => ({ hoja: h.hoja, cantidad: h.cantidad })),
      partida: e.partida,
      // Si la obra ya tiene esa partida, su número; si no, hay que traerla antes.
      ...(enObra ? { enObra } : {}),
      veces: e.veces,
      plan_fila: {
        op: 'plan_fila' as const,
        ...filaDeEntrada(e),
        plano,
        ...(enObra ? { partida: enObra } : {}),
        aprox: m.cantidad,
      },
      ...(m.enBloques.length
        ? { dentroDeBloques: m.enBloques.reduce((s, r) => s + r.elementos, 0) }
        : {}),
    });
  }
  propuestas.sort((a, b) => b.veces - a.veces || a.que.localeCompare(b.que, 'es'));

  // Lo que el plano tiene y ninguna entrada conoce.
  const inv = inventario(dibujo, { max: 300 });
  const casa = (ps: readonly string[]) => {
    const fs = ps.map(patron);
    return (n: string) => fs.some((f) => f(n));
  };
  const bloquesConocidos = casa(dic.entradas.flatMap((e) => e.mide.bloque ?? []));
  const capasConocidas = casa(dic.entradas.flatMap((e) => e.mide.capa ?? []));
  const bloques = inv.bloques
    .filter((b) => b.n > 0 && !bloquesConocidos(b.bloque))
    .slice(0, TOPE_SIN_ENTRADA)
    .map((b) => ({ bloque: b.bloque, n: b.n, ...(b.sinNombre ? { sinNombre: true } : {}) }));
  const capas = inv.capas
    .filter((c) => (c.trazos > 0 || c.cerradas > 0) && !capasConocidas(c.capa))
    .slice(0, TOPE_SIN_ENTRADA)
    .map((c) => ({
      capa: c.capa,
      ...(c.longitud ? { longitud: c.longitud } : {}),
      ...(c.cerradas ? { recintos: c.cerradas, area: c.area } : {}),
    }));

  return { propuestas, sinCasar, sinEntrada: { bloques, capas } };
}
