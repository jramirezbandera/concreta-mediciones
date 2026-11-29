/* Los sombreados (HATCH): sus contornos, su área con los huecos y cómo se miden.
   Los dibujos se escriben a mano (`test/dxfPrueba`) y pasan por el lector de verdad. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import { dxf, rectangulo, sombreado, texto, type EntidadPrueba } from '../test/dxfPrueba';
import { leerConsulta, describirConsulta } from './cadConsulta';
import { dibujoCad } from './cadDibujo';
import { inventario, medir } from './cadMedir';
import { areaSombreada, contornosSombreado, type Pt } from './cadSombreado';

const leer = (ents: EntidadPrueba[]) => dibujoCad(leerDxf(dxf(ents)));
const cuadrado = (x0: number, y0: number, l: number): number[][] => [
  [x0, y0],
  [x0 + l, y0],
  [x0 + l, y0 + l],
  [x0, y0 + l],
];
const sombreados = (ents: EntidadPrueba[]) =>
  leer(ents).elementos.filter((e) => e.clase === 'SOMBREADO');

describe('el área de un sombreado', () => {
  it('un contorno de polilínea, con arcos', () => {
    const [e] = sombreados([sombreado('FT', [{ poli: cuadrado(0, 0, 4) }])]);
    expect(e).toMatchObject({ clase: 'SOMBREADO', capa: 'FT', cerrada: true, caja: [0, 0, 4, 4] });
    expect(e!.area).toBeCloseTo(16, 9);
    expect(e!.longitud).toBeCloseTo(16, 9);
    // Un semicírculo de radio 1 bajo el lado de abajo de un cuadrado de 2: bulge 1 (antihorario), hacia fuera.
    const [m] = sombreados([
      sombreado('FT', [
        {
          poli: [
            [0, 0, 1],
            [2, 0],
            [2, 2],
            [0, 2],
          ],
        },
      ]),
    ]);
    expect(m!.area).toBeCloseTo(4 + Math.PI / 2, 3);
  });

  it('un contorno de aristas: líneas y un arco, en cualquier sentido', () => {
    // Un cuadrado de 2 con un cuarto de círculo de radio 2 encima de su lado derecho... en
    // aristas desordenadas de sentido: la tercera va al revés.
    const [e] = sombreados([
      sombreado('FT', [
        {
          aristas: [{ linea: [0, 0, 2, 0] }, { arco: [0, 0, 2, 0, 90] }, { linea: [0, 0, 0, 2] }],
        },
      ]),
    ]);
    expect(e!.area).toBeCloseTo(Math.PI, 3);
    // Un arco horario, como lo guarda AutoCAD (los ángulos cambiados de signo).
    const [h] = sombreados([
      sombreado('FT', [
        {
          aristas: [
            { linea: [0, 0, 0, 2] },
            { arco: [0, 0, 2, -90, 0], ccw: false },
            { linea: [2, 0, 0, 0] },
          ],
        },
      ]),
    ]);
    expect(h!.area).toBeCloseTo(Math.PI, 3);
  });

  it('una isla es un hueco, y una isla dentro del hueco vuelve a contar', () => {
    const tres = [
      { poli: cuadrado(0, 0, 10) },
      { poli: cuadrado(2, 2, 6) },
      { poli: cuadrado(4, 4, 2) },
    ];
    expect(sombreados([sombreado('FT', tres, 0)])[0]!.area).toBeCloseTo(100 - 36 + 4, 9);
    // «Exterior»: solo el de fuera y su hueco.
    expect(sombreados([sombreado('FT', tres, 1)])[0]!.area).toBeCloseTo(64, 9);
    // «Ignorar»: solo el de fuera.
    expect(sombreados([sombreado('FT', tres, 2)])[0]!.area).toBeCloseTo(100, 9);
    // Dos contornos separados suman.
    const dos: Pt[][] = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [
        [5, 0],
        [7, 0],
        [7, 2],
        [5, 2],
      ],
    ];
    expect(areaSombreada(dos, 0)).toBeCloseTo(5, 9);
  });

  it('lo que no se entiende queda como no leído', () => {
    const d = leer([
      {
        pares: [
          [0, 'HATCH'],
          [5, 'AA'],
          [8, 'FT'],
          [91, 1],
          [92, 1],
          [93, 1],
          [72, 9],
        ],
      },
    ]);
    expect(d.elementos).toHaveLength(0);
    expect(d.noLeido.HATCH).toBe(1);
    expect(d.avisos.join(' ')).toContain('1 sombreados sin contorno legible');
    expect(
      contornosSombreado({ tipo: 'HATCH', capa: '0', codigos: [10], valores: ['0'] } as never),
    ).toBeNull();
  });
});

describe('medir los sombreados', () => {
  /* Dos recintos de falso techo: el del vestíbulo, dibujado y sombreado; el del baño,
     solo sombreado. Y un sombreado de muros en otra capa. */
  const D = leer([
    rectangulo('FT', 0, 0, 4, 3),
    sombreado('FT', [{ poli: cuadrado(0, 0, 4).map(([x, y]) => [x!, y! * 0.75]) }]),
    sombreado('FT', [{ poli: cuadrado(10, 0, 2) }]),
    texto('TXT', 11, 1, 0.2, 'BAÑO'),
    sombreado('MUROS', [{ poli: cuadrado(20, 0, 1) }], 0, 'ANSI31'),
  ]);

  it('sin pedirlos no cuentan: lo que ya se medía no cambia', () => {
    const m = medir(D, { que: 'area', capa: ['FT'] });
    expect(m.cantidad).toBe(12);
    expect(m.elementos).toBe(1);
    expect(medir(D, { que: 'longitud', capa: ['FT'] }).cantidad).toBe(14);
  });

  it('«solo»: los sombreados; «tambien»: ellos y los recintos, sin contar dos veces', () => {
    const solo = medir(D, { que: 'area', capa: ['FT'], sombreados: 'solo' });
    expect(solo.cantidad).toBe(16);
    expect(solo.elementos).toBe(2);
    expect(solo.items.find((i) => i.valor === 4)).toMatchObject({ nombre: 'BAÑO' });
    const tambien = medir(D, { que: 'area', capa: ['FT'], sombreados: 'tambien' });
    expect(tambien.cantidad).toBe(16);
    expect(tambien.elementos).toBe(2);
    expect(tambien.avisos).toContain(
      '1 sombreados rellenan un recinto que ya cuenta: no se han contado otra vez.',
    );
    expect(medir(D, { que: 'perimetro', capa: ['FT'], sombreados: 'solo' }).cantidad).toBe(22);
    // En un recuento o una longitud no valen.
    expect(medir(D, { que: 'longitud', capa: ['FT'], sombreados: 'solo' }).avisos).toContain(
      '«sombreados» solo vale para el área y el perímetro: no se ha usado.',
    );
  });

  it('el inventario los cuenta aparte, por capa', () => {
    const inv = inventario(D);
    expect(inv.capas.find((c) => c.capa === 'FT')).toMatchObject({
      cerradas: 1,
      area: 12,
      sombreados: 2,
      areaSombreada: 16,
    });
    expect(inv.capas.find((c) => c.capa === 'MUROS')).toMatchObject({
      trazos: 0,
      sombreados: 1,
      areaSombreada: 1,
    });
  });

  it('la consulta lo guarda, lo valida y lo dice', () => {
    const l = leerConsulta({ que: 'area', capa: ['FT'], sombreados: 'solo' });
    expect(l).toEqual({ ok: true, consulta: { que: 'area', capa: ['FT'], sombreados: 'solo' } });
    if (l.ok) expect(describirConsulta(l.consulta)).toBe('Superficie · capa FT · sombreados');
    expect(describirConsulta({ que: 'area', sombreados: 'tambien' })).toBe(
      'Superficie · con los sombreados',
    );
    const mal = leerConsulta({ que: 'area', sombreados: 'todos' });
    expect(!mal.ok && mal.mensaje).toContain('"solo"');
    const recuento = leerConsulta({ que: 'recuento', sombreados: 'solo' });
    expect(!recuento.ok && recuento.mensaje).toContain('solo vale para el área y el perímetro');
  });
});
