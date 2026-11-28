/* Contar grupos: dos bases juntas son una base doble. `agrupar` + `grupo` en la
   consulta cuentan los grupos de ese tamaño, cada uno como 1, y todo lo demás
   (por zona, por hoja, las líneas, el plan) sigue igual. Con un DXF en disco. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describirConsulta, leerConsulta } from '../core/cadConsulta';
import { loDeLaOficina } from '../core/diccionarioOficina';
import { dxf, inserto, linea, rectangulo, type EntidadPrueba } from '../test/dxfPrueba';
import { editarObra, nuevaObra } from './editar';
import { leerObra } from './fichero';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let fichero: string;
let plano: string;

/* Una hoja. En la vivienda A (x < 15), dos bases sueltas y una pareja; en la
   B (x > 15), una suelta, una pareja y un trío. */
const ENTIDADES: EntidadPrueba[] = [
  rectangulo('formato', 0, 0, 38.5, 28.3),
  inserto('ELEC', 'ENCH16', 2, 5),
  inserto('ELEC', 'ENCH16', 6, 5),
  inserto('ELEC', 'ENCH16', 10, 5),
  inserto('ELEC', 'ENCH16', 10.25, 5),
  inserto('ELEC', 'ENCH16', 18, 5),
  inserto('ELEC', 'ENCH16', 22, 5),
  inserto('ELEC', 'ENCH16', 22.25, 5),
  inserto('ELEC', 'ENCH16', 30, 5),
  inserto('ELEC', 'ENCH16', 30.25, 5),
  inserto('ELEC', 'ENCH16', 30.5, 5),
];
const BLOQUES = [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.1, 0)] }];

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-grupos-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'planos'));
  plano = join(carpeta, 'planos', 'proyecto.dxf');
  olvidarPlanos();
  writeFileSync(plano, dxf(ENTIDADES, BLOQUES));
  expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
  expect(
    editarObra(fichero, [
      { op: 'crear_capitulo', titulo: 'Electricidad' },
      { op: 'crear_partida', capitulo: '1', titulo: 'Base doble', ud: 'ud' },
      { op: 'crear_partida', capitulo: '1', titulo: 'Base triple', ud: 'ud' },
      { op: 'zona', nombre: 'Vivienda A', plano, caja: [1, 1, 15, 20] },
      { op: 'zona', nombre: 'Vivienda B', plano, caja: [15, 1, 37, 20] },
    ]).ok,
  ).toBe(true);
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const partida = (pos: string) =>
  (() => {
    const l = leerObra(fichero);
    if (!l.ok) throw new Error(l.mensaje);
    return Object.values(l.data.partidas)
      .flat()
      .find((p) => p.pos === pos)!;
  })();

type Medido = {
  ok: boolean;
  mensaje?: string;
  cantidad: number;
  elementos: number;
  grupos?: { de: number; grupos: number }[];
  items: { id: string; x: number; miembros?: string[] }[];
  porZona?: { zona: string; cantidad: number }[];
};
const medir = (extra: Record<string, unknown>) =>
  ejecutar('medir', {
    plano,
    obra: fichero,
    que: 'recuento',
    bloque: ['ENCH16'],
    ...extra,
  }) as unknown as Medido;

describe('contar grupos', () => {
  it('agrupar solo informa; con grupo, cada grupo de ese tamaño cuenta 1, en su centro', () => {
    const todo = medir({ agrupar: 0.3 });
    expect(todo.cantidad).toBe(10);
    expect(todo.grupos).toEqual([
      { de: 1, grupos: 3 },
      { de: 2, grupos: 2 },
      { de: 3, grupos: 1 },
    ]);
    const dobles = medir({ agrupar: 0.3, grupo: 2 });
    expect(dobles.cantidad).toBe(2);
    expect(dobles.elementos).toBe(2);
    expect(dobles.items.map((i) => [i.x, i.miembros?.length])).toEqual([
      // El centro de cada bloque es el de su dibujo (+0,05): el del grupo, entre los dos.
      [10.18, 2],
      [22.18, 2],
    ]);
    // El reparto por zona cuenta grupos, no bloques.
    expect(dobles.porZona).toEqual([
      { zona: 'Vivienda A', cantidad: 1, elementos: 1 },
      { zona: 'Vivienda B', cantidad: 1, elementos: 1 },
    ]);
    expect(medir({ agrupar: 0.3, grupo: 1 }).cantidad).toBe(3);
    expect(medir({ agrupar: 0.3, grupo: 3 }).cantidad).toBe(1);
    expect(medir({ agrupar: 0.3, grupo: 4 }).cantidad).toBe(0);
    // Más lejos, se juntan más: la distancia la decide quien mide.
    expect(medir({ agrupar: 4.5, grupo: 4 }).cantidad).toBe(1); // los cuatro de A, encadenados
  });

  it('grupo sin agrupar, o fuera de un recuento, se dice', () => {
    const sin = medir({ grupo: 2 });
    expect(sin.ok).toBe(false);
    expect(sin.mensaje).toContain('«grupo» necesita «agrupar»');
    expect(leerConsulta({ que: 'recuento', agrupar: 0.3 })).toEqual({
      ok: false,
      mensaje: expect.stringContaining('«agrupar» solo no mide nada'),
    });
    expect(leerConsulta({ que: 'area', capa: 'X', agrupar: 0.3, grupo: 2 }).ok).toBe(false);
    expect(leerConsulta({ que: 'recuento', agrupar: 9, grupo: 2 }).ok).toBe(false);
    expect(leerConsulta({ que: 'recuento', agrupar: 0.3, grupo: 2.5 }).ok).toBe(false);
    const ok = leerConsulta({ que: 'recuento', bloque: 'ENCH16', agrupar: 0.3, grupo: 2 });
    expect(ok).toEqual({
      ok: true,
      consulta: { que: 'recuento', bloque: ['ENCH16'], agrupar: 0.3, grupo: 2 },
    });
    expect(describirConsulta(ok.ok ? ok.consulta : { que: 'recuento' })).toBe(
      'Recuento · bloque ENCH16 · en grupos de 2 (a menos de 0,3 m)',
    );
  });

  it('medir_en_plano con grupo y desglose por zona: una línea por vivienda, que marca los dos bloques', () => {
    const r = editarObra(fichero, [
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: ['ENCH16'], agrupar: 0.3, grupo: 2 },
        desglose: 'zona',
      },
    ]);
    expect(r.ok).toBe(true);
    const med = partida('1.1').med;
    expect(med.map((l) => [l.comment, l.uds])).toEqual([
      ['Vivienda A', 1],
      ['Vivienda B', 1],
    ]);
    const o = med[0]!.origen as { ids?: string[]; elementos: number; consulta: { grupo?: number } };
    expect(o.ids).toHaveLength(2);
    expect(o.elementos).toBe(1);
    expect(o.consulta.grupo).toBe(2);
  });

  it('en el plan: la fila guarda el grupo, se mide y remedir lo repite igual', () => {
    const r = editarObra(fichero, [
      {
        op: 'plan_fila',
        que: 'Bases triples',
        plano,
        consulta: { que: 'recuento', bloque: ['ENCH16'], agrupar: 0.3, grupo: 3 },
        partida: '1.2',
        aprox: 1,
      },
    ]);
    expect(r.ok).toBe(true);
    const l = leerObra(fichero);
    if (!l.ok) throw new Error(l.mensaje);
    const fila = l.data.planMedicion!.filas[0]!;
    expect(fila.consulta).toMatchObject({ agrupar: 0.3, grupo: 3 });
    // La aprueba el técnico (aquí, a mano en el fichero) y se mide.
    fila.aprobada = true;
    writeFileSync(
      fichero,
      JSON.stringify({ ...JSON.parse(readFileSync(fichero, 'utf8')), data: l.data }),
    );
    const m = editarObra(fichero, [{ op: 'medir_fila', fila: fila.id }]);
    expect(m.ok).toBe(true);
    expect(partida('1.2').med.map((x) => x.uds)).toEqual([1]);
    const re = ejecutar('remedir', { obra: fichero, ref: '1.2' }) as unknown as {
      mediciones: { estado: string; consulta: string }[];
    };
    expect(re.mediciones).toEqual([
      expect.objectContaining({
        estado: 'igual',
        consulta: 'Recuento · bloque ENCH16 · en grupos de 3 (a menos de 0,3 m)',
      }),
    ]);
  });

  it('plano_vista marca los dos bloques de cada pareja y cuenta parejas', () => {
    const v = ejecutar('plano_vista', {
      plano,
      que: 'recuento',
      bloque: ['ENCH16'],
      agrupar: 0.3,
      grupo: 2,
      ancho: 400,
    }) as unknown as {
      ok: boolean;
      medido: { cantidad: number; elementos: number; enLaVista: number; fueraDeLaVista: number };
    };
    expect(v.ok).toBe(true);
    expect(v.medido).toMatchObject({ cantidad: 2, elementos: 2, enLaVista: 2, fueraDeLaVista: 0 });
  });

  it('el diccionario de la oficina se queda con cómo agrupa', () => {
    expect(
      loDeLaOficina({ que: 'recuento', bloque: ['ENCH16'], hoja: [12], agrupar: 0.3, grupo: 2 }),
    ).toEqual({ que: 'recuento', bloque: ['ENCH16'], agrupar: 0.3, grupo: 2 });
  });
});
