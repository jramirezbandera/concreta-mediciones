/* Los planos CAD del disco: leerlos con sus referencias externas, la caché, la lista de
   una carpeta y las cuatro órdenes del agente (planos, plano_inventario, plano_textos y
   medir). */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dxf, inserto, linea, rectangulo, texto } from '../test/dxfPrueba';
import { ejecutar } from './ordenes';
import { leerPlanoCad, olvidarPlanos, planosEnCarpeta } from './planosCad';

let carpeta: string;
const en = (n: string) => join(carpeta, n);

/** Un plano de una hoja con una referencia externa «BASE» y dos enchufes. */
function escribirPlano(enchufes = 2) {
  writeFileSync(
    en('I01-ELECTRICIDAD.dxf'),
    dxf(
      [
        inserto('0', 'BASE', 0, 0),
        texto('TXT', 30, 2, 0.4, 'ELECTRICIDAD'),
        ...Array.from({ length: enchufes }, (_, i) => inserto('ELEC', 'ENCH16', 5 + i, 5)),
      ],
      [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
    ),
  );
}
function escribirBase(largo = 10) {
  writeFileSync(
    en('base.DXF'),
    dxf([rectangulo('formato', 0, 0, 38.5, 28.3), linea('MUROS', 2, 2, 2 + largo, 2)]),
  );
}

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-cad-'));
  olvidarPlanos();
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

describe('leerPlanoCad', () => {
  it('carga la referencia externa de su carpeta, sin mirar mayúsculas', () => {
    escribirPlano();
    escribirBase();
    const l = leerPlanoCad(en('I01-ELECTRICIDAD.dxf'));
    expect(l.ok).toBe(true);
    if (!l.ok) return;
    expect(l.referencias).toEqual([en('base.DXF')]);
    expect(l.dibujo.xrefs).toEqual([{ nombre: 'BASE', cargada: true }]);
    // El marco viene de la referencia: hay una hoja y las unidades salen de él.
    expect(l.dibujo.hojas).toHaveLength(1);
    expect(l.dibujo.unidades).toMatchObject({ unidad: 'm', seguro: true });
    expect(l.dibujo.elementos.find((e) => e.capa === 'BASE|MUROS')!.longitud).toBe(10);
  });

  it('sin el fichero de la referencia, lee lo demás y avisa', () => {
    escribirPlano();
    const l = leerPlanoCad(en('I01-ELECTRICIDAD.dxf'));
    expect(l.ok && l.dibujo.avisos.join(' ')).toContain('Falta la referencia externa «BASE»');
    expect(l.ok && l.referencias).toEqual([]);
  });

  it('guarda lo leído mientras no cambien el plano ni sus referencias', () => {
    escribirPlano();
    escribirBase();
    const a = leerPlanoCad(en('I01-ELECTRICIDAD.dxf'));
    const b = leerPlanoCad(en('I01-ELECTRICIDAD.dxf'));
    expect(a.ok && b.ok && a.dibujo === b.dibujo).toBe(true);
    // Cambia la referencia: se vuelve a leer.
    escribirBase(25);
    utimesSync(en('base.DXF'), new Date(), new Date(Date.now() + 5000));
    const c = leerPlanoCad(en('I01-ELECTRICIDAD.dxf'));
    expect(c.ok && c.dibujo.elementos.find((e) => e.capa === 'BASE|MUROS')!.longitud).toBe(25);
  });

  it('lo que no es un plano, con su motivo', () => {
    expect(leerPlanoCad(en('no-esta.dwg'))).toMatchObject({ ok: false });
    writeFileSync(en('plano.pdf'), 'x');
    expect(leerPlanoCad(en('plano.pdf'))).toEqual({
      ok: false,
      mensaje: 'plano.pdf no es un .dwg ni un .dxf',
    });
    writeFileSync(en('roto.dxf'), 'esto no es un dxf');
    const r = leerPlanoCad(en('roto.dxf'));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.mensaje).toContain('roto.dxf no se puede leer');
  });

  it('una referencia que se llama como el plano no se carga a sí misma', () => {
    writeFileSync(en('BASE.dxf'), dxf([inserto('0', 'BASE', 0, 0), linea('T', 0, 0, 1, 0)]));
    const l = leerPlanoCad(en('BASE.dxf'));
    expect(l.ok && l.dibujo.xrefs).toEqual([{ nombre: 'BASE', cargada: false }]);
  });
});

describe('planosEnCarpeta', () => {
  it('los DWG, DXF y PDF de la carpeta y de sus subcarpetas directas', () => {
    escribirPlano();
    writeFileSync(en('memoria.docx'), 'x');
    mkdirSync(en('planos'));
    writeFileSync(join(en('planos'), 'A01.pdf'), 'x');
    mkdirSync(join(en('planos'), 'viejos'));
    writeFileSync(join(en('planos'), 'viejos', 'A00.dwg'), 'x');
    mkdirSync(en('.mediciones'));
    writeFileSync(join(en('.mediciones'), 'x.dxf'), 'x');
    expect(planosEnCarpeta(carpeta).map((p) => [p.nombre, p.tipo])).toEqual([
      ['I01-ELECTRICIDAD.dxf', 'dxf'],
      ['A01.pdf', 'pdf'],
    ]);
  });
});

describe('las órdenes', () => {
  beforeEach(() => {
    escribirPlano(3);
    escribirBase();
  });
  const plano = () => en('I01-ELECTRICIDAD.dxf');

  it('planos: la lista, y el aviso si solo hay PDF', () => {
    const r = ejecutar('planos', { carpeta });
    expect(r.ok).toBe(true);
    expect((r.planos as { nombre: string }[]).map((p) => p.nombre)).toEqual([
      'base.DXF',
      'I01-ELECTRICIDAD.dxf',
    ]);
    expect(r.mensaje).toBeUndefined();
    const solo = mkdtempSync(join(tmpdir(), 'mediciones-pdf-'));
    writeFileSync(join(solo, 'A01.pdf'), 'x');
    expect(ejecutar('planos', { carpeta: solo }).mensaje).toContain('pídele al técnico el DWG');
    rmSync(solo, { recursive: true, force: true });
  });

  it('plano_inventario: hojas, capas, bloques y las referencias que cargó', () => {
    const r = ejecutar('plano_inventario', { plano: plano() });
    expect(r).toMatchObject({ ok: true, plano: plano(), referencias: [en('base.DXF')], textos: 1 });
    expect((r.hojas as { titulo: string[] }[])[0]!.titulo).toEqual(['ELECTRICIDAD']);
    expect((r.bloques as { bloque: string; n: number }[])[0]).toMatchObject({
      bloque: 'ENCH16',
      n: 3,
    });
  });

  it('medir: la cantidad y la consulta tal como se pidió', () => {
    const r = ejecutar('medir', { plano: plano(), que: 'recuento', bloque: 'ench*', hoja: [1] });
    expect(r).toMatchObject({
      ok: true,
      unidades: 'm',
      cantidad: 3,
      unidad: 'ud',
      consulta: { que: 'recuento', bloque: ['ench*'], hoja: [1] },
    });
    const l = ejecutar('medir', {
      plano: plano(),
      que: 'longitud',
      capa: ['MUROS'],
      dentro: [40, 30, 0, 0],
    });
    // «dentro» vale con las esquinas en cualquier orden, y «MUROS» casa con «BASE|MUROS».
    expect(l).toMatchObject({ ok: true, cantidad: 10, consulta: { dentro: [0, 0, 40, 30] } });
  });

  it('medir: «contenedores» con «*» es todos', () => {
    const r = ejecutar('medir', {
      plano: plano(),
      que: 'longitud',
      capa: ['ELEC'],
      contenedores: ['*'],
    });
    expect(r).toMatchObject({ ok: true, cantidad: 0.9, consulta: { contenedores: 'todos' } });
  });

  it('plano_textos: cerca de un punto', () => {
    const r = ejecutar('plano_textos', { plano: plano(), cerca: [30, 2], radio: 1 });
    expect(r.ok).toBe(true);
    expect((r.textos as { texto: string }[]).map((t) => t.texto)).toEqual(['ELECTRICIDAD']);
  });

  it('los argumentos mal dados, con su motivo', () => {
    expect(ejecutar('medir', { plano: plano(), que: 'volumen' })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
    expect(ejecutar('medir', { plano: plano(), que: 'area', dentro: [0, 0, 1] })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
    expect(ejecutar('medir', { plano: plano(), que: 'area', fuera: [[0, 0, 1]] })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
    expect(ejecutar('medir', { plano: plano(), que: 'area', hoja: [1.5] })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
    expect(ejecutar('medir', { plano: 'relativa.dwg', que: 'area' })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
    expect(ejecutar('plano_inventario', { plano: en('no-esta.dwg') })).toMatchObject({
      ok: false,
      motivo: 'plano',
    });
    expect(ejecutar('planos', { carpeta: en('no-esta') })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
  });
});
