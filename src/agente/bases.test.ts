/* Las bases de precios del agente: buscar en un .bc3 (o su .zip, o una carpeta)
   y copiar una partida a la obra con `copiar_de_base`, con su descompuesto, la
   colisión de recursos, la validación estricta y el diario. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findPartidaById } from '../core/tree';
import { buscarEnBases, olvidarBases, partidaDeBase } from './bases';
import { leerEntrada, repetirCadena } from './diario';
import { editarObra, nuevaObra } from './editar';
import { carpetaDiario, leerObra } from './fichero';
import { ejecutar } from './ordenes';

/** Un .bc3 pequeño: dos capítulos, cuatro partidas y dos recursos. */
const bc3 = (...recs: string[]): Uint8Array =>
  // ANSI, como dice el ~V: en latin1 (las tildes en un byte).
  Buffer.from(
    [String.raw`~V|prog|FIEBDC-3/2016|prog|||ANSI||2|||`, ...recs].join('\r\n') + '\r\n',
    'latin1',
  );
const BASE = bc3(
  String.raw`~C|R##||Base de prueba|0|010101|0|`,
  String.raw`~C|01#||Demoliciones|0|010101|0|`,
  String.raw`~C|02#||Fábricas|0|010101|0|`,
  String.raw`~D|R##|01#\1\1\02#\1\1\|`,
  String.raw`~C|DEM010|m2|Demolición de doble tabique a la capuchina|12,5|010101|0|`,
  String.raw`~T|DEM010|Demolición de doble tabique de ladrillo hueco a la capuchina, con medios manuales.|`,
  String.raw`~C|DEM020|m3|Demolición de muro de hormigón|80|010101|0|`,
  String.raw`~C|FAB010|m2|Fábrica de ladrillo perforado|30|010101|0|`,
  String.raw`~C|FAB020|m2|Muro de fábrica de bloque|25|010101|0|`,
  String.raw`~C|O01|h|Peón ordinario|20|010101|1|`,
  String.raw`~C|MAT1|u|Ladrillo perforado|0,2|010101|3|`,
  String.raw`~D|01#|DEM010\1\1\DEM020\1\1\|`,
  String.raw`~D|02#|FAB010\1\1\FAB020\1\1\|`,
  String.raw`~D|DEM010|O01\1\0,625\|`,
  String.raw`~D|FAB010|O01\1\0,5\MAT1\1\100\|`,
);
/** Otra base con el mismo peón a otro precio: colisión al copiar. */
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
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-bases-'));
  base = join(carpeta, 'bases', 'prueba.bc3');
  otra = join(carpeta, 'otra.bc3');
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'bases'));
  writeFileSync(base, BASE);
  writeFileSync(otra, OTRA);
  nuevaObra(fichero, 'Obra');
  const r = editarObra(fichero, [{ op: 'crear_capitulo', titulo: 'Demoliciones' }]);
  if (!r.ok) throw new Error(r.mensaje);
});
afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

const leer = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return l.data;
};

describe('buscar_base', () => {
  it('encuentra «demolición muro capuchina» aunque no diga «muro», con código, precio y ruta', () => {
    const r = buscarEnBases([base], ['demolición muro capuchina']);
    expect(r.fuentes).toEqual([{ base, nombre: 'Base de prueba', partidas: 4 }]);
    const c = r.consultas[0]!;
    expect(c.parcial).toBe(true);
    expect(c.resultados[0]).toMatchObject({
      base,
      fuente: 'Base de prueba',
      codigo: 'DEM010',
      titulo: 'Demolición de doble tabique a la capuchina',
      ud: 'm2',
      precio: 12.5,
      ruta: 'Demoliciones',
    });
    expect(c.resultados[0]!.descripcion).toContain('ladrillo hueco');
  });

  it('lee el .bc3 de un .zip y todas las bases de una carpeta', () => {
    const zip = join(carpeta, 'bases', 'oficial.zip');
    writeFileSync(zip, zipSync({ 'dentro/BASE.BC3': BASE }));
    const r = buscarEnBases([join(carpeta, 'bases')], ['fábrica ladrillo']);
    expect(r.fuentes.map((f) => f.base).sort()).toEqual([zip, base].sort());
    expect(r.consultas[0]!.resultados.map((x) => x.codigo)).toEqual(['FAB010', 'FAB010']);
  });

  it('por la orden: rutas absolutas, hasta 4 consultas, y dice qué no pudo leer', () => {
    const ok = ejecutar('buscar_base', {
      bases: [base, join(carpeta, 'no-esta.bc3')],
      consultas: ['muro bloque'],
    });
    expect(ok.ok).toBe(true);
    expect((ok.fallidas as unknown[]).length).toBe(1);
    const relativa = ejecutar('buscar_base', { bases: ['prueba.bc3'], consultas: ['muro'] });
    expect(relativa).toMatchObject({ ok: false, motivo: 'argumentos' });
    const muchas = ejecutar('buscar_base', {
      bases: [base],
      consultas: ['a1', 'b2', 'c3', 'd4', 'e5'],
    });
    expect(muchas).toMatchObject({ ok: false, motivo: 'argumentos' });
    const vacia = ejecutar('buscar_base', { bases: [base], consultas: ['de la'] });
    expect(vacia).toMatchObject({ ok: false, motivo: 'argumentos' });
    const ninguna = ejecutar('buscar_base', {
      bases: [otra.replace('.bc3', '.txt')],
      consultas: ['muro'],
    });
    expect(ninguna).toMatchObject({ ok: false, motivo: 'base' });
  });

  it('vuelve a leer la base si el fichero cambia', () => {
    expect(buscarEnBases([base], ['solado']).consultas[0]!.resultados).toEqual([]);
    writeFileSync(base, OTRA);
    expect(buscarEnBases([base], ['solado']).consultas[0]!.resultados[0]!.codigo).toBe('DEM030');
  });
});

describe('copiar_de_base', () => {
  it('copia la partida con su descompuesto, el precio de la base y el chip BASE', () => {
    const r = editarObra(fichero, [
      { op: 'copiar_de_base', base, partida: 'DEM010', capitulo: '1' },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.recibos[0]).toMatchObject({ status: 'aplicada', ref: '1.1' });
    const d = leer();
    const p = findPartidaById(d.partidas, r.recibos[0]!.id!)!.partida;
    expect(p).toMatchObject({
      code: 'DEM010',
      title: 'Demolición de doble tabique a la capuchina',
      ud: 'm2',
      precio: 12.5,
      fromBase: true,
      baseSource: 'Base de prueba',
    });
    expect(p.desc).toContain('ladrillo hueco');
    expect(p.items.map((i) => [i.code, i.cantidad])).toEqual([['O01', 0.625]]);
    expect(d.recursos.O01).toMatchObject({ precio: 20, ud: 'h' });
  });

  it('validación estricta: sin `copia` de fuera, ruta absoluta y la partida tiene que estar', () => {
    const copia = editarObra(fichero, [
      {
        op: 'copiar_de_base',
        base,
        partida: 'DEM010',
        capitulo: '1',
        copia: {
          sourceName: 'x',
          partida: { id: 'a', code: 'X', title: 'X', ud: 'u', precio: 1, items: [] },
        },
      },
    ]);
    expect(copia).toMatchObject({ ok: false, motivo: 'forma' });
    const relativa = editarObra(fichero, [
      { op: 'copiar_de_base', base: 'prueba.bc3', partida: 'DEM010', capitulo: '1' },
    ]);
    expect(relativa).toMatchObject({ ok: false, motivo: 'forma' });
    const colision = editarObra(fichero, [
      { op: 'copiar_de_base', base, partida: 'DEM010', capitulo: '1', colision: 'pisar' },
    ]);
    expect(colision).toMatchObject({ ok: false, motivo: 'forma' });
    const antes = readFileSync(fichero, 'utf8');
    const falta = editarObra(fichero, [
      { op: 'crear_capitulo', titulo: 'Otro' },
      { op: 'copiar_de_base', base, partida: 'NOESTA', capitulo: '1' },
    ]);
    expect(falta).toMatchObject({ ok: false, motivo: 'base' });
    if (!falta.ok) expect(falta.mensaje).toContain('NOESTA');
    const sinCapitulo = editarObra(fichero, [
      { op: 'copiar_de_base', base, partida: 'DEM010', capitulo: '9' },
    ]);
    expect(sinCapitulo).toMatchObject({ ok: false, motivo: 'lote' });
    expect(readFileSync(fichero, 'utf8')).toBe(antes);
  });

  it('un recurso que ya está a otro precio: se para y dice cuál; con colision, se elige', () => {
    expect(
      editarObra(fichero, [{ op: 'copiar_de_base', base, partida: 'DEM010', capitulo: '1' }]).ok,
    ).toBe(true);
    const parada = editarObra(fichero, [
      { op: 'copiar_de_base', base: otra, partida: 'DEM030', capitulo: '1' },
    ]);
    expect(parada).toMatchObject({ ok: false, motivo: 'lote' });
    if (!parada.ok) {
      expect(parada.mensaje).toContain('O01');
      expect(parada.mensaje).toContain('colision');
    }
    const aparte = editarObra(fichero, [
      { op: 'copiar_de_base', base: otra, partida: 'DEM030', capitulo: '1', colision: 'aparte' },
    ]);
    expect(aparte.ok).toBe(true);
    let d = leer();
    expect(d.recursos.O01!.precio).toBe(20);
    expect(d.recursos['O01~2']!.precio).toBe(22);
    const fusionar = editarObra(fichero, [
      { op: 'copiar_de_base', base: otra, partida: 'DEM030', capitulo: '1', colision: 'fusionar' },
    ]);
    expect(fusionar.ok).toBe(true);
    d = leer();
    const ultima = d.partidas[d.chapters[0]!.id]!.at(-1)!;
    expect(ultima.items[0]!.code).toBe('O01');
    expect(ultima.precio).toBe(11); // el precio de la base manda
  });

  it('el diario lleva la partida copiada: la app la repite sin ver la base', () => {
    const antes = leer();
    const r = editarObra(
      fichero,
      [{ op: 'copiar_de_base', base, partida: 'dem010', capitulo: '1' }],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok).toBe(true);
    const nombres = readdirSync(carpetaDiario(fichero));
    expect(nombres.length).toBe(1);
    const e = leerEntrada(readFileSync(join(carpetaDiario(fichero), nombres[0]!), 'utf8'));
    expect(e).not.toBeNull();
    const op = e!.pasos[0]!.op;
    expect(op.op === 'copiar_de_base' && op.copia?.partida.code).toBe('DEM010');
    rmSync(base); // la app no tiene la base
    const rep = repetirCadena(antes, [e!]);
    expect(rep.ok).toBe(true);
    if (!rep.ok || !r.ok) return;
    const p = findPartidaById(rep.data.partidas, r.recibos[0]!.id!)!.partida;
    expect(p).toMatchObject({ code: 'DEM010', precio: 12.5 });
  });

  it('un código repetido con partidas distintas se pide por su id', () => {
    const obraBase = join(carpeta, 'Referencia.mediciones.json');
    nuevaObra(obraBase, 'Referencia');
    const r = editarObra(obraBase, [
      { op: 'crear_capitulo', titulo: 'A' },
      {
        op: 'crear_partida',
        capitulo: '1',
        codigo: 'P001',
        titulo: 'Muro uno',
        ud: 'm2',
        precio: 10,
      },
      {
        op: 'crear_partida',
        capitulo: '1',
        codigo: 'P001',
        titulo: 'Muro dos',
        ud: 'm2',
        precio: 12,
      },
    ]);
    if (!r.ok) throw new Error(r.mensaje);
    const b = buscarEnBases([obraBase], ['muro']);
    const ids = b.consultas[0]!.resultados.map((x) => x.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(partidaDeBase(obraBase, 'P001')).toMatchObject({ ok: false });
    const dos = partidaDeBase(obraBase, r.recibos[2]!.id!);
    expect(dos.ok && dos.copia.partida.title).toBe('Muro dos');
  });
});

/* La base de verdad, si está en el ordenador (no va en el repositorio). */
const BCCA = resolve('docs/spike/samples/BCCA2023_V02.bc3');
describe.skipIf(!existsSync(BCCA))('el BCCA de verdad', () => {
  it('«demolición muro capuchina» da la del tabique a la capuchina, y se copia', () => {
    const r = buscarEnBases([BCCA], ['demolición muro capuchina']);
    const primero = r.consultas[0]!.resultados[0]!;
    expect(primero.titulo.toLowerCase()).toContain('capuchina');
    expect(primero.precio).toBeGreaterThan(0);
    const e = editarObra(fichero, [
      { op: 'copiar_de_base', base: BCCA, partida: primero.codigo, capitulo: '1' },
    ]);
    expect(e.ok).toBe(true);
    const p = leer().partidas[leer().chapters[0]!.id]![0]!;
    expect(p).toMatchObject({ code: primero.codigo, precio: primero.precio });
    expect(p.items.length).toBeGreaterThan(0);
  }, 30_000);
});
