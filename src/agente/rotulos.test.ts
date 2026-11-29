/* [v18] Contar por el rótulo que lleva cada elemento al lado: las bases de
   enchufe por su circuito («C2», «C5»), como las mide el técnico. El reparto en
   `medir`, una línea por circuito con desglose: "rotulo", y `remedir` lo repite.
   Con un DXF de verdad en disco. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describirConsulta, leerConsulta } from '../core/cadConsulta';
import { origenCadLegible } from '../core/planoDatos';
import { SCHEMA_VERSION } from '../store';
import { dxf, inserto, linea, rectangulo, texto, type EntidadPrueba } from '../test/dxfPrueba';
import { editarObra, nuevaObra } from './editar';
import { leerObra } from './fichero';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let fichero: string;
let plano: string;

/* Una hoja con cinco bases: tres del C5 y una del C2, cada una con su etiqueta
   a 20 cm; otra sin etiqueta cerca. Y una «C10» suelta que no es de ninguna. */
const BASE: EntidadPrueba[] = [
  rectangulo('formato', 0, 0, 38.5, 28.3),
  ...[4, 8, 12].flatMap((x) => [
    inserto('ELEC', 'ENCH16', x, 5),
    texto('ELEC', x + 0.2, 5, 0.1, 'C5'),
  ]),
  inserto('ELEC', 'ENCH16', 20, 5),
  texto('ELEC', 20, 5.2, 0.1, 'C2'),
  inserto('ELEC', 'ENCH16', 30, 5),
  texto('ELEC', 30, 9, 0.1, 'C10'),
];
const BLOQUES = [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }];
const escribirPlano = (ents: EntidadPrueba[] = BASE) => writeFileSync(plano, dxf(ents, BLOQUES));

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-rotulos-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'planos'));
  plano = join(carpeta, 'planos', 'electricidad.dxf');
  olvidarPlanos();
  escribirPlano();
  expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
  expect(
    editarObra(fichero, [
      { op: 'crear_capitulo', titulo: 'Electricidad' },
      { op: 'crear_partida', capitulo: '1', titulo: 'Base de enchufe 16 A', ud: 'ud' },
    ]).ok,
  ).toBe(true);
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const lineas = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return Object.values(l.data.partidas).flat()[0]!.med;
};
const CONSULTA = { que: 'recuento', bloque: ['ENCH16'], rotulo: ['C?', 'C??'] };

describe('contar por rótulo', () => {
  it('sube el esquema a la 18; la consulta lo guarda y lo dice', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(18);
    const l = leerConsulta(CONSULTA);
    expect(l.ok && l.consulta.rotulo).toEqual(['C?', 'C??']);
    if (l.ok)
      expect(describirConsulta(l.consulta)).toBe('Recuento · bloque ENCH16 · por rótulo C?, C??');
  });

  it('medir da el reparto por el rótulo de cada uno, el más cercano a menos de 0,6 m', () => {
    const r = ejecutar('medir', { plano, ...CONSULTA }) as unknown as {
      cantidad: number;
      porRotulo: { nombre: string; cantidad: number }[];
      items: { rotulo: string }[];
    };
    expect(r.cantidad).toBe(5);
    expect(r.porRotulo).toEqual([
      { nombre: 'C5', cantidad: 3, elementos: 3 },
      { nombre: 'C2', cantidad: 1, elementos: 1 },
      { nombre: '', cantidad: 1, elementos: 1 },
    ]);
    expect(r.items.map((i) => i.rotulo)).toContain('');
  });

  it('desglose «rotulo»: una línea por circuito, en orden, y otra con lo que no lleva', () => {
    const recibos = editarObra(fichero, [
      { op: 'medir_en_plano', ref: '1.1', plano, consulta: CONSULTA, desglose: 'rotulo' },
    ]);
    if (!recibos.ok) throw new Error(recibos.mensaje);
    expect(recibos.recibos[0]!.detail).toContain(
      '1 elementos no llevan ningún rótulo de esos a menos de 0,6 m',
    );
    const ls = lineas();
    expect(ls.map((x) => [x.comment, x.uds])).toEqual([
      ['C2', 1],
      ['C5', 3],
      ['Sin rótulo', 1],
    ]);
    expect(ls.every((x) => origenCadLegible(x.origen))).toBe(true);
    expect(origenCadLegible(ls[0]!.origen) && ls[0]!.origen.parte).toEqual({
      por: 'rotulo',
      rotulo: 'C2',
    });
  });

  it('sin «rotulo» en la consulta, el desglose por rótulo no se hace', () => {
    const r = editarObra(fichero, [
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: ['ENCH16'] },
        desglose: 'rotulo',
      },
    ]);
    expect(!r.ok && r.mensaje).toContain('necesita «rotulo» en la consulta');
  });

  it('remedir lo repite por rótulo y dice qué cambió', () => {
    editarObra(fichero, [
      { op: 'medir_en_plano', ref: '1.1', plano, consulta: CONSULTA, desglose: 'rotulo' },
    ]);
    // Una base más en el C2.
    escribirPlano([...BASE, inserto('ELEC', 'ENCH16', 22, 5), texto('ELEC', 22, 5.2, 0.1, 'C2')]);
    const r = ejecutar('remedir', { obra: fichero }) as unknown as {
      mediciones: {
        estado: string;
        lineas: { comentario: string; antes: number; ahora: number }[];
      }[];
    };
    expect(r.mediciones[0]!.estado).toBe('cambia');
    expect(r.mediciones[0]!.lineas.map((l) => [l.comentario, l.antes, l.ahora])).toEqual([
      ['C2', 1, 2],
      ['C5', 3, 3],
      ['Sin rótulo', 1, 1],
    ]);
  });
});
