/* Las mediciones derivadas del agente: `linea_derivada` escribe una línea que
   vale k veces la cantidad de otra partida, la obra la pone al día en cada
   lote, `partida` la enseña y `validar` avisa de las que no se pueden calcular. */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partidaCantidad } from '../core/medicion';
import type { Partida } from '../core/types';
import { SCHEMA_VERSION } from '../store';
import { leerEntrada, repetirCadena } from './diario';
import { editarObra, nuevaObra } from './editar';
import { carpetaDiario, leerObra } from './fichero';
import { ejecutar } from './ordenes';

let carpeta: string;
let fichero: string;

const leer = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return l.data;
};
function editar(ops: unknown[]) {
  const r = editarObra(fichero, ops);
  if (!r.ok) throw new Error(r.mensaje);
  return r.recibos;
}
const partida = (pos: string): Partida => {
  const p = Object.values(leer().partidas)
    .flat()
    .find((x) => x.pos === pos);
  if (!p) throw new Error(`no hay partida ${pos}`);
  return p;
};

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-derivadas-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  nuevaObra(fichero, 'Obra');
  editar([
    { op: 'crear_capitulo', titulo: 'Electricidad' },
    {
      op: 'crear_partida',
      capitulo: '1',
      titulo: 'Luminaria LED',
      ud: 'ud',
      lineas: [{ comentario: 'Planta baja', uds: 12 }],
    },
    { op: 'crear_partida', capitulo: '1', titulo: 'Cable 3×2,5', ud: 'm' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Tubo corrugado', ud: 'm' },
  ]);
});
afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

describe('linea_derivada', () => {
  it('sube el esquema a la 16', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(16);
  });

  it('escribe la línea con la cantidad de la otra partida y el factor, y lo dice', () => {
    const r = editar([{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 8 }]);
    const p = partida('1.2');
    expect(p.med).toHaveLength(1);
    expect(p.med[0]).toMatchObject({ uds: 12, largo: 8, comment: '8 m por ud de «Luminaria LED»' });
    expect(p.med[0]!.origen).toMatchObject({
      tipo: 'derivada',
      partida: partida('1.1').id,
      factor: 8,
    });
    expect(partidaCantidad(p)).toBe(96);
    expect(r[0]!.detail).toContain('12,00 ud de la partida 1.1 Luminaria LED × 8 = 96,00 m');
    expect(r[0]!.ref).toBe('1.2');
  });

  it('sigue a su partida en los lotes siguientes, también en cadena', () => {
    editar([
      {
        op: 'linea_derivada',
        ref: '1.2',
        partida: '1.1',
        factor: 8,
        comentario: 'Cable por luminaria',
      },
      { op: 'linea_derivada', ref: '1.3', partida: '1.2', factor: 1 },
    ]);
    expect(partidaCantidad(partida('1.3'))).toBe(96);
    editar([{ op: 'agregar_lineas', ref: '1.1', lineas: [{ comentario: 'Planta alta', uds: 6 }] }]);
    expect(partida('1.2').med[0]).toMatchObject({
      uds: 18,
      largo: 8,
      comment: 'Cable por luminaria',
    });
    expect(partidaCantidad(partida('1.2'))).toBe(144);
    // El tubo sale del cable (que se mide): el factor en Uds y la cantidad en la longitud.
    expect(partida('1.3').med[0]).toMatchObject({ uds: 1, largo: 144 });
  });

  it('no deja cerrar un círculo, ni salir de sí misma, ni de una partida que no está', () => {
    editar([{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 8 }]);
    const circulo = editarObra(fichero, [
      { op: 'linea_derivada', ref: '1.1', partida: '1.2', factor: 1 },
    ]);
    expect(circulo.ok).toBe(false);
    expect(JSON.stringify(circulo)).toContain('círculo');
    expect(
      editarObra(fichero, [{ op: 'linea_derivada', ref: '1.2', partida: '1.2', factor: 1 }]).ok,
    ).toBe(false);
    expect(
      editarObra(fichero, [{ op: 'linea_derivada', ref: '1.2', partida: '9.9', factor: 1 }]).ok,
    ).toBe(false);
    expect(
      editarObra(fichero, [{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 0 }]).ok,
    ).toBe(false);
    expect(partida('1.1').med).toHaveLength(1);
    expect(partida('1.2').med).toHaveLength(1);
  });

  it('editar_linea sobre el factor lo cambia; sobre la cantidad, la desvincula', () => {
    editar([{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 8 }]);
    editar([{ op: 'editar_linea', ref: '1.2', indice: 1, campo: 'largo', valor: 6 }]);
    expect(partida('1.2').med[0]!.origen).toMatchObject({ factor: 6 });
    expect(partidaCantidad(partida('1.2'))).toBe(72);
    const r = editar([{ op: 'editar_linea', ref: '1.2', indice: 1, campo: 'uds', valor: 20 }]);
    expect(partida('1.2').med[0]!.origen).toBeUndefined();
    expect(r[0]!.detail).toContain('ya no sigue');
    editar([{ op: 'agregar_lineas', ref: '1.1', lineas: [{ uds: 6 }] }]);
    expect(partidaCantidad(partida('1.2'))).toBe(120);
  });

  it('partida la enseña con de dónde sale; si se borra la otra, validar avisa', () => {
    editar([{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 8 }]);
    const d = ejecutar('partida', { obra: fichero, ref: '1.2' }) as unknown as {
      partida: { lineas: { derivada?: Record<string, unknown> }[] };
    };
    expect(d.partida.lineas[0]!.derivada).toEqual({
      partida: '1.1',
      titulo: 'Luminaria LED',
      cantidad: 12,
      ud: 'ud',
      factor: 8,
    });
    editar([{ op: 'borrar_partida', ref: '1.1' }]);
    // El cable pasa a ser la 1.1 y conserva sus números.
    expect(partidaCantidad(partida('1.1'))).toBe(96);
    const v = ejecutar('validar', { obra: fichero }) as unknown as {
      avisos: { codigo: string; ref?: string }[];
    };
    expect(v.avisos.find((a) => a.codigo === 'derivada/sin-partida')).toMatchObject({ ref: '1.1' });
    const d2 = ejecutar('partida', { obra: fichero, ref: '1.1' }) as unknown as typeof d;
    expect(d2.partida.lineas[0]!.derivada).toEqual({ factor: 8, estado: 'sin-partida' });
  });

  it('el diario la repite sobre otra versión de la obra: va a las mismas partidas', () => {
    const antes = leer();
    const r = editarObra(
      fichero,
      [{ op: 'linea_derivada', ref: '1.2', partida: '1.1', factor: 8 }],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok).toBe(true);
    const nombres = readdirSync(carpetaDiario(fichero)).sort();
    const e = leerEntrada(readFileSync(join(carpetaDiario(fichero), nombres.at(-1)!), 'utf8'));
    expect(e).not.toBeNull();
    const rep = repetirCadena(antes, [e!]);
    expect(rep.ok).toBe(true);
    if (!rep.ok) return;
    const cable = Object.values(rep.data.partidas)
      .flat()
      .find((p) => p.title === 'Cable 3×2,5')!;
    expect(cable.med).toEqual(partida('1.2').med);
  });
});
