/* Los precios del agente (B4): de dónde sale cada uno, el descompuesto (añadir,
   cambiar y quitar recursos), los recursos sueltos de una base, cuánto pesa
   cada fuente en el resumen y lo que avisa `validar`. */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fuenteDePrecio } from '../core/precioFuente';
import type { Partida } from '../core/types';
import { SCHEMA_VERSION } from '../store';
import { olvidarBases } from './bases';
import { leerEntrada, repetirCadena } from './diario';
import { editarObra, nuevaObra } from './editar';
import { carpetaDiario, leerObra } from './fichero';
import { ejecutar } from './ordenes';

const bc3 = (...recs: string[]): Uint8Array =>
  Buffer.from(
    [String.raw`~V|prog|FIEBDC-3/2016|prog|||ANSI||2|||`, ...recs].join('\r\n') + '\r\n',
    'latin1',
  );
/** Cuatro fábricas parecidas (de 25 a 32 €/m²), un peón, un ladrillo y una
 *  hormigonera. Un recurso que no está en ninguna partida no se lee del .bc3. */
const BASE = bc3(
  String.raw`~C|R##||Base de prueba|0|010101|0|`,
  String.raw`~C|02#||Fábricas|0|010101|0|`,
  String.raw`~D|R##|02#\1\1\|`,
  String.raw`~C|FAB010|m2|Fábrica de ladrillo perforado de medio pie|30|010101|0|`,
  String.raw`~C|FAB020|m2|Fábrica de ladrillo perforado de un pie|32|010101|0|`,
  String.raw`~C|FAB030|m2|Fábrica de ladrillo perforado para revestir|25|010101|0|`,
  String.raw`~C|FAB040|m2|Fábrica de ladrillo perforado cara vista|28|010101|0|`,
  String.raw`~C|O01|h|Peón ordinario|20|010101|1|`,
  String.raw`~C|MAT1|u|Ladrillo perforado|0,2|010101|3|`,
  String.raw`~C|MQ1|h|Hormigonera de 250 l|3|010101|2|`,
  String.raw`~C|HOR010|m3|Hormigón en masa|60|010101|0|`,
  String.raw`~D|02#|FAB010\1\1\FAB020\1\1\FAB030\1\1\FAB040\1\1\HOR010\1\1\|`,
  String.raw`~D|HOR010|MQ1\1\0,5\|`,
  String.raw`~D|FAB010|O01\1\0,5\MAT1\1\100\|`,
  String.raw`~D|FAB020|O01\1\0,6\MAT1\1\100\|`,
);
/** El mismo peón, a otro precio. */
const OTRA = bc3(
  String.raw`~C|R##||Otra base|0|010101|0|`,
  String.raw`~C|01#||Demoliciones|0|010101|0|`,
  String.raw`~D|R##|01#\1\1\|`,
  String.raw`~C|DEM030|m2|Demolición de solado|11|010101|0|`,
  String.raw`~C|O01|h|Peón ordinario|22|010101|1|`,
  String.raw`~D|01#|DEM030\1\1\|`,
  String.raw`~D|DEM030|O01\1\0,5\|`,
);

let carpeta: string;
let base: string;
let otra: string;
let fichero: string;

beforeEach(() => {
  olvidarBases();
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-precios-'));
  base = join(carpeta, 'prueba.bc3');
  otra = join(carpeta, 'otra.bc3');
  fichero = join(carpeta, 'Obra.mediciones.json');
  writeFileSync(base, BASE);
  writeFileSync(otra, OTRA);
  nuevaObra(fichero, 'Obra');
  editar([{ op: 'crear_capitulo', titulo: 'Fábricas' }]);
});
afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

const leer = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return l.data;
};
/** Aplica un lote que tiene que salir bien y da sus recibos. */
function editar(ops: unknown[]) {
  const r = editarObra(fichero, ops);
  if (!r.ok) throw new Error(r.mensaje);
  return r.recibos;
}
const partida = (pos: string): Partida => {
  const d = leer();
  const p = Object.values(d.partidas)
    .flat()
    .find((x) => x.pos === pos);
  if (!p) throw new Error(`no hay partida ${pos}`);
  return p;
};
const fuente = (pos: string) => fuenteDePrecio(partida(pos), leer().recursos);

describe('la fuente del precio', () => {
  it('sube el esquema a la 15', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(15);
  });

  it('una partida copiada es de base; al cambiarle un rendimiento, adaptada', () => {
    editar([{ op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' }]);
    expect(partida('1.1').precio).toBe(30);
    expect(fuente('1.1')).toEqual({ tipo: 'base', de: 'Base de prueba' });
    const r = editar([{ op: 'descompuesto_editar', ref: '1.1', recurso: 'O01', rendimiento: 0.6 }]);
    expect(partida('1.1').precio).toBe(32); // 0,6 × 20 + 100 × 0,2
    expect(fuente('1.1')).toEqual({ tipo: 'adaptada', de: 'Base de prueba' });
    expect(r[0]!.detail).toContain('30,00 € → 32,00 €');
    expect(r[0]!.detail).toContain('Adaptada de una base · Base de prueba');
  });

  it('un precio escrito dice de dónde sale; sin decirlo, validar avisa', () => {
    editar([
      { op: 'crear_partida', capitulo: '1', titulo: 'Tabique', ud: 'm²', precio: 31 },
      {
        op: 'crear_partida',
        capitulo: '1',
        titulo: 'Trasdosado',
        ud: 'm²',
        precio: 24,
        fuente: 'oferta',
        de: 'Pladur SL, 12/11/2026',
      },
    ]);
    expect(fuente('1.1')).toEqual({ tipo: 'mano' });
    expect(fuente('1.2')).toEqual({ tipo: 'oferta', de: 'Pladur SL, 12/11/2026' });
    const avisos = () =>
      (ejecutar('validar', { obra: fichero }).avisos as { codigo: string; ref?: string }[])
        .filter((a) => a.codigo === 'precio/sin-fuente')
        .map((a) => a.ref);
    expect(avisos()).toEqual(['1.1']);
    editar([{ op: 'set_precio', ref: '1.1', valor: 31, de: 'el promotor, por teléfono' }]);
    expect(fuente('1.1')).toEqual({ tipo: 'mano', de: 'el promotor, por teléfono' });
    expect(avisos()).toEqual([]);
    expect(ejecutar('partida', { obra: fichero, ref: '1.1' }).partida).toMatchObject({
      fuentePrecio: { tipo: 'mano', texto: 'A mano · el promotor, por teléfono' },
    });
  });

  it('«fuente» y «de» no van sin precio, y «fuente» es oferta o mano', () => {
    const sinPrecio = editarObra(fichero, [
      { op: 'crear_partida', capitulo: '1', titulo: 'X', ud: 'm²', de: 'alguien' },
    ]);
    expect(sinPrecio).toMatchObject({ ok: false, motivo: 'forma' });
    const base_ = editarObra(fichero, [
      { op: 'crear_partida', capitulo: '1', titulo: 'X', ud: 'm²', precio: 3, fuente: 'base' },
    ]);
    expect(base_).toMatchObject({ ok: false, motivo: 'forma' });
  });
});

describe('el descompuesto', () => {
  it('un descompuesto propio: recursos de la base y un material con el precio de una oferta', () => {
    editar([{ op: 'crear_partida', capitulo: '1', titulo: 'Tabique de bloque', ud: 'm²' }]);
    const r = editar([
      { op: 'descompuesto_agregar', ref: '1.1', base, recurso: 'O01', rendimiento: 0.3 },
      {
        op: 'descompuesto_agregar',
        ref: '1.1',
        rendimiento: 1.05,
        nuevo: { codigo: 'BLQ20', tipo: 'MAT', descripcion: 'Bloque de 20', ud: 'm²', precio: 4 },
        de: 'Oferta de Prefabricados Sur, 20/11/2026',
      },
    ]);
    const p = partida('1.1');
    expect(p.items.map((i) => [i.code, i.type, i.cantidad])).toEqual([
      ['O01', 'MO', 0.3],
      ['BLQ20', 'MAT', 1.05],
    ]);
    expect(p.precio).toBe(10.2); // 0,3 × 20 + 1,05 × 4
    expect(p.precioManual).toBeFalsy();
    expect(fuente('1.1')).toEqual({ tipo: 'descompuesto' });
    expect(leer().recursos.BLQ20).toEqual({
      type: 'MAT',
      desc: 'Bloque de 20',
      ud: 'm²',
      precio: 4,
    });
    expect(r[0]!.detail).toContain('de Base de prueba');
    expect(r[1]!.detail).toContain('precio de Oferta de Prefabricados Sur');
    expect(r[1]!.detail).toContain('6,00 € → 10,20 €');
  });

  it('el recurso nuevo va delante de los porcentajes, que se aplican también sobre él', () => {
    editar([{ op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' }]);
    // Un 3 % de costes indirectos al final, como lo traen las bases.
    const d = leer();
    const ch = d.chapters[0]!.id;
    d.partidas[ch]![0]!.items.push({ code: '%CI', type: '%CI', cantidad: 3 });
    writeFileSync(fichero, JSON.stringify(d));
    editar([{ op: 'descompuesto_agregar', ref: '1.1', base, recurso: 'MQ1', rendimiento: 1 }]);
    expect(partida('1.1').items.map((i) => i.code)).toEqual(['O01', 'MAT1', 'MQ1', '%CI']);
  });

  it('validación estricta: una sola forma de dar el recurso, «de» en el nuevo y sin «leido» de fuera', () => {
    editar([{ op: 'crear_partida', capitulo: '1', titulo: 'Tabique', ud: 'm²' }]);
    const mal = (op: Record<string, unknown>) =>
      editarObra(fichero, [{ op: 'descompuesto_agregar', ref: '1.1', rendimiento: 1, ...op }]);
    const nuevo = { tipo: 'MAT', descripcion: 'Bloque', ud: 'm²', precio: 4 };
    expect(mal({})).toMatchObject({ ok: false, motivo: 'forma' });
    expect(mal({ nuevo })).toMatchObject({ ok: false, motivo: 'forma' }); // sin «de»
    expect(mal({ nuevo, de: 'x', recurso: 'O01' })).toMatchObject({ ok: false, motivo: 'forma' });
    expect(mal({ nuevo: { ...nuevo, tipo: '%CI' }, de: 'x' })).toMatchObject({
      ok: false,
      motivo: 'forma',
    });
    expect(mal({ recurso: 'O01', base: 'prueba.bc3' })).toMatchObject({
      ok: false,
      motivo: 'forma',
    });
    expect(
      mal({
        recurso: 'O01',
        base,
        leido: {
          codigo: 'O01',
          fuente: 'x',
          recurso: { type: 'MO', desc: 'Peón', ud: 'h', precio: 1 },
        },
      }),
    ).toMatchObject({ ok: false, motivo: 'forma' });
    expect(mal({ recurso: 'NOESTA', base })).toMatchObject({ ok: false, motivo: 'base' });
    // Sin base, el recurso tiene que estar en la obra.
    expect(mal({ recurso: 'O01' })).toMatchObject({ ok: false, motivo: 'lote' });
    const precioSinDe = editarObra(fichero, [
      { op: 'descompuesto_editar', ref: '1.1', recurso: 'O01', precio: 21 },
    ]);
    expect(precioSinDe).toMatchObject({ ok: false, motivo: 'forma' });
  });

  it('un recurso que ya está en la obra a otro precio: se para; con colision, se elige', () => {
    editar([
      { op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' },
      { op: 'crear_partida', capitulo: '1', titulo: 'Demolición', ud: 'm²' },
    ]);
    const op = {
      op: 'descompuesto_agregar',
      ref: '1.2',
      base: otra,
      recurso: 'O01',
      rendimiento: 0.5,
    };
    const parada = editarObra(fichero, [op]);
    expect(parada).toMatchObject({ ok: false, motivo: 'lote' });
    if (!parada.ok) expect(parada.mensaje).toContain('colision');
    editar([{ ...op, colision: 'aparte' }]);
    expect(partida('1.2').items[0]!.code).toBe('O01~2');
    expect(partida('1.2').precio).toBe(11); // 0,5 × 22
    expect(leer().recursos.O01!.precio).toBe(20);
    editar([
      { op: 'crear_partida', capitulo: '1', titulo: 'Otra demolición', ud: 'm²' },
      { ...op, ref: '1.3', colision: 'fusionar' },
    ]);
    expect(partida('1.3').items[0]!.code).toBe('O01');
    expect(partida('1.3').precio).toBe(10); // con el peón de la obra, a 20
  });

  it('el precio de un recurso que usan varias partidas: en todas o solo en esta', () => {
    editar([
      { op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' },
      { op: 'copiar_de_base', base, partida: 'FAB020', capitulo: '1' },
    ]);
    const op = {
      op: 'descompuesto_editar',
      ref: '1.1',
      recurso: 'O01',
      precio: 24,
      de: 'convenio 2026',
    };
    const parada = editarObra(fichero, [op]);
    expect(parada).toMatchObject({ ok: false, motivo: 'lote' });
    if (!parada.ok) expect(parada.mensaje).toContain('alcance');

    const r = editar([{ ...op, alcance: 'aparte' }]);
    const copia = partida('1.1').items[0]!.code;
    expect(copia).not.toBe('O01');
    expect(leer().recursos[copia]!.precio).toBe(24);
    expect(leer().recursos.O01!.precio).toBe(20);
    expect(partida('1.1').precio).toBe(32); // 0,5 × 24 + 20
    expect(partida('1.2').precio).toBe(32); // la otra no se mueve
    expect(fuente('1.2').tipo).toBe('base');
    expect(r[0]!.detail).toContain('precio de convenio 2026');

    // En todas: la otra partida cambia de precio y deja de ser la de la base.
    editar([
      {
        op: 'descompuesto_editar',
        ref: '1.2',
        recurso: 'MAT1',
        precio: 0.25,
        de: 'tarifa 2026',
        alcance: 'todas',
      },
    ]);
    expect(partida('1.1').precio).toBe(37); // 12 + 100 × 0,25
    expect(partida('1.2').precio).toBe(37); // 0,6 × 20 + 25
    expect(fuente('1.2')).toEqual({ tipo: 'adaptada', de: 'Base de prueba' });
  });

  it('quitar un recurso, y un recurso que no está', () => {
    editar([{ op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' }]);
    const noEsta = editarObra(fichero, [{ op: 'descompuesto_quitar', ref: '1.1', recurso: 'XX' }]);
    expect(noEsta).toMatchObject({ ok: false, motivo: 'lote' });
    if (!noEsta.ok) expect(noEsta.mensaje).toContain('O01, MAT1');
    editar([{ op: 'descompuesto_quitar', ref: '1.1', recurso: 'mat1' }]);
    expect(partida('1.1').items.map((i) => i.code)).toEqual(['O01']);
    expect(partida('1.1').precio).toBe(10);
    expect(fuente('1.1').tipo).toBe('adaptada');
  });

  it('un precio fijado no sigue al descompuesto: se dice, y precio_descompuesto lo liga', () => {
    editar([
      { op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' },
      { op: 'set_precio', ref: '1.1', valor: 40, fuente: 'oferta', de: 'Albañilería Ruiz' },
    ]);
    const r = editar([{ op: 'descompuesto_editar', ref: '1.1', recurso: 'O01', rendimiento: 0.6 }]);
    expect(partida('1.1').precio).toBe(40);
    expect(fuente('1.1').tipo).toBe('oferta');
    expect(r[0]!.detail).toContain('AVISO');
    expect(r[0]!.detail).toContain('precio_descompuesto');
    editar([{ op: 'precio_descompuesto', ref: '1.1' }]);
    expect(partida('1.1').precio).toBe(32);
    expect(partida('1.1').precioManual).toBeFalsy();
    expect(fuente('1.1')).toEqual({ tipo: 'adaptada', de: 'Base de prueba' });
    const otraVez = editarObra(fichero, [{ op: 'precio_descompuesto', ref: '1.1' }]);
    expect(otraVez).toMatchObject({ ok: false, motivo: 'lote' });
  });

  it('el diario lleva el recurso leído: la app repite el lote sin ver la base', () => {
    editar([{ op: 'crear_partida', capitulo: '1', titulo: 'Tabique', ud: 'm²' }]);
    const antes = leer();
    const r = editarObra(
      fichero,
      [
        { op: 'descompuesto_agregar', ref: '1.1', base, recurso: 'o01', rendimiento: 0.4 },
        {
          op: 'descompuesto_agregar',
          ref: '1.1',
          rendimiento: 2,
          nuevo: { tipo: 'MAT', descripcion: 'Mortero', ud: 'kg', precio: 0.5 },
          de: 'el técnico',
        },
      ],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok).toBe(true);
    const nombres = readdirSync(carpetaDiario(fichero));
    const e = leerEntrada(readFileSync(join(carpetaDiario(fichero), nombres[0]!), 'utf8'));
    expect(e).not.toBeNull();
    const op = e!.pasos[0]!.op;
    expect(op.op === 'descompuesto_agregar' && op.leido?.recurso.precio).toBe(20);
    rmSync(base);
    const rep = repetirCadena(antes, [e!]);
    expect(rep.ok).toBe(true);
    if (!rep.ok) return;
    const p = Object.values(rep.data.partidas).flat()[0]!;
    // El recurso nuevo, sin código dado, sale con el mismo código en los dos lados.
    expect(p.items).toEqual(partida('1.1').items);
    expect(p.precio).toBe(9); // 0,4 × 20 + 2 × 0,5
  });
});

describe('los recursos de una base', () => {
  it('buscar_base con que: "recursos" da el recurso, su precio y en cuántas partidas está', () => {
    const r = ejecutar('buscar_base', { bases: [base], consultas: ['peón'], que: 'recursos' });
    expect(r).toMatchObject({ ok: true, que: 'recursos' });
    expect((r.fuentes as unknown[])[0]).toMatchObject({ nombre: 'Base de prueba', recursos: 3 });
    const res = (r.consultas as { resultados: unknown[] }[])[0]!.resultados;
    expect(res).toEqual([
      {
        base,
        fuente: 'Base de prueba',
        codigo: 'O01',
        tipo: 'MO',
        descripcion: 'Peón ordinario',
        ud: 'h',
        precio: 20,
        partidas: 2,
      },
    ]);
    const mat = ejecutar('buscar_base', {
      bases: [base],
      consultas: ['peón'],
      que: 'recursos',
      tipo: 'MAT',
    });
    expect((mat.consultas as { resultados: unknown[] }[])[0]!.resultados).toEqual([]);
    const sinQue = ejecutar('buscar_base', { bases: [base], consultas: ['peón'], tipo: 'MO' });
    expect(sinQue).toMatchObject({ ok: false, motivo: 'argumentos' });
    // Sin «que», busca partidas como siempre.
    const partidas = ejecutar('buscar_base', { bases: [base], consultas: ['fábrica cara vista'] });
    expect(
      (partidas.consultas as { resultados: { codigo: string }[] }[])[0]!.resultados[0]!.codigo,
    ).toBe('FAB040');
  });

  it('partida_base da el descompuesto de una partida de la base, con sus rendimientos', () => {
    const r = ejecutar('partida_base', { base, partida: 'FAB020' });
    expect(r).toMatchObject({ ok: true, fuente: 'Base de prueba' });
    expect(r.partida).toMatchObject({ codigo: 'FAB020', ud: 'm2', precio: 32 });
    expect((r.partida as { descompuesto: unknown[] }).descompuesto).toEqual([
      {
        codigo: 'O01',
        tipo: 'MO',
        rendimiento: 0.6,
        ud: 'h',
        descripcion: 'Peón ordinario',
        precio: 20,
        importe: 12,
      },
      {
        codigo: 'MAT1',
        tipo: 'MAT',
        rendimiento: 100,
        ud: 'u',
        descripcion: 'Ladrillo perforado',
        precio: 0.2,
        importe: 20,
      },
    ]);
    expect(ejecutar('partida_base', { base, partida: 'NOESTA' })).toMatchObject({
      ok: false,
      motivo: 'base',
    });
  });
});

describe('el resumen y validar', () => {
  beforeEach(() => {
    editar([
      { op: 'copiar_de_base', base, partida: 'FAB010', capitulo: '1' },
      { op: 'agregar_lineas', ref: '1.1', lineas: [{ uds: 10 }] }, // 300 €
      {
        op: 'crear_partida',
        capitulo: '1',
        titulo: 'Fábrica de ladrillo perforado',
        ud: 'm²',
        precio: 90,
        lineas: [{ uds: 1 }], // 90 €
      },
      {
        op: 'crear_partida',
        capitulo: '1',
        titulo: 'Limpieza final',
        ud: 'ud',
        lineas: [{ uds: 1 }],
      },
    ]);
  });

  it('el resumen dice cuánto del presupuesto sale de cada fuente', () => {
    const r = ejecutar('resumen', { obra: fichero });
    expect(r.preciosPorFuente).toEqual([
      { fuente: 'base', nombre: 'De base', partidas: 1, importe: 300, pct: 76.9 },
      { fuente: 'mano', nombre: 'A mano', partidas: 1, importe: 90, pct: 23.1 },
      { fuente: 'sin-precio', nombre: 'Sin precio', partidas: 1, importe: 0, pct: 0 },
    ]);
    const arbol = ejecutar('arbol', { obra: fichero }).capitulos as {
      partidas: { fuente: string }[];
    }[];
    expect(arbol[0]!.partidas.map((p) => p.fuente)).toEqual(['base', 'mano', 'sin-precio']);
  });

  it('con bases, validar avisa del precio a mano que se sale de lo que valen las parecidas', () => {
    const sin = ejecutar('validar', { obra: fichero });
    expect((sin.cuantos as Record<string, number>)['precio/fuera-de-rango']).toBeUndefined();
    const v = ejecutar('validar', { obra: fichero, bases: [base] });
    expect(v.precios).toMatchObject({
      candidatas: 1,
      comparadas: 1,
      fueraDeRango: 1,
      truncado: false,
    });
    const aviso = (v.avisos as { codigo: string; mensaje: string; ref?: string }[]).find(
      (a) => a.codigo === 'precio/fuera-de-rango',
    )!;
    expect(aviso.ref).toBe('1.2');
    expect(aviso.mensaje).toContain('de 25,00 € a 32,00 €');
    expect(aviso.mensaje).toContain('FAB020');
    // Dentro de lo que valen (con un 10 % de holgura), no avisa.
    editar([{ op: 'set_precio', ref: '1.2', valor: 34, de: 'el técnico' }]);
    const bien = ejecutar('validar', { obra: fichero, bases: [base] });
    expect(bien.precios).toMatchObject({ comparadas: 1, fueraDeRango: 0 });
    // Una partida sin parecidas bastantes no se compara: no se puede decir nada.
    editar([{ op: 'set_precio', ref: '1.3', valor: 500, de: 'el técnico' }]);
    expect(ejecutar('validar', { obra: fichero, bases: [base] }).precios).toMatchObject({
      candidatas: 2,
      comparadas: 1,
      sinParecidas: 1,
    });
  });
});
