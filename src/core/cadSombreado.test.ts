/* Los sombreados (HATCH): sus contornos, su área con los huecos y cómo se miden.
   Los dibujos se escriben a mano (`test/dxfPrueba`) y pasan por el lector de verdad. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import { dxf, rectangulo, sombreado, texto, type EntidadPrueba } from '../test/dxfPrueba';
import { leerConsulta, describirConsulta } from './cadConsulta';
import { dibujoCad } from './cadDibujo';
import { elementosDeIds, inventario, medir } from './cadMedir';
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
    // Una isla repetida (con el punto de cierre y sin él) es un solo hueco.
    const isla: Pt[] = [
      [2, 2],
      [4, 2],
      [4, 4],
      [2, 4],
    ];
    const conRepetida: Pt[][] = [cuadrado(0, 0, 10) as Pt[], isla, [...isla, [2, 2]]];
    expect(areaSombreada(conRepetida, 1)).toBeCloseTo(96, 9);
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

  it('en una misma capa, cada solado por su patrón', () => {
    const P = leer([
      sombreado('SOLADOS', [{ poli: cuadrado(0, 0, 10) }], 0, 'AR-HBONE'),
      sombreado('SOLADOS', [{ poli: cuadrado(20, 0, 2) }], 0, 'ASPHALT'),
      sombreado('SOLADOS', [{ poli: cuadrado(30, 0, 1) }], 0, 'AR-HBONE'),
    ]);
    const de = (patron: string[]) =>
      medir(P, { que: 'area', capa: ['SOLADOS'], sombreados: 'solo', patron }).cantidad;
    expect(de(['AR-HBONE'])).toBe(101);
    expect(de(['asphalt'])).toBe(4);
    expect(de(['AR-*'])).toBe(101);
    expect(inventario(P).capas[0]!.patrones).toEqual([
      { patron: 'AR-HBONE', sombreados: 2, area: 101 },
      { patron: 'ASPHALT', sombreados: 1, area: 4 },
    ]);
    const l = leerConsulta({ que: 'area', sombreados: 'solo', patron: 'AR-HBONE' });
    expect(l.ok && l.consulta.patron).toEqual(['AR-HBONE']);
    if (l.ok) expect(describirConsulta(l.consulta)).toBe('Superficie · sombreados AR-HBONE');
    const sin = leerConsulta({ que: 'area', patron: ['AR-HBONE'] });
    expect(!sin.ok && sin.mensaje).toContain('va con «sombreados»');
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

describe('el recuento de rótulos', () => {
  // La carpintería: cada puerta lleva su tipo escrito; la leyenda no cuenta si se deja fuera.
  const D = leer([
    rectangulo('formato', 0, 0, 38.5, 28.3),
    ...[2, 5, 8, 11, 14].map((x) => texto('CARP', x, 5, 0.2, 'P2')),
    ...[2, 5, 8].map((x) => texto('CARP', x, 9, 0.2, ' P3 ')),
    texto('CARP', 30, 20, 0.2, 'P2'),
    texto('TXT', 20, 5, 0.2, 'P2 y P3'),
  ]);

  it('cuenta los textos que son eso, enteros', () => {
    const m = medir(D, { que: 'recuento', texto: ['P2'], fuera: [[29, 19, 31, 21]] });
    expect(m.cantidad).toBe(5);
    expect(m.reparto).toEqual([{ nombre: 'P2', cantidad: 5, elementos: 5 }]);
    // Su id es su posición: sigue valiendo aunque cambie el orden de los textos.
    expect(m.items.map((i) => i.id)).toContain('texto:2.000,5.000');
    const marcados = elementosDeIds(D, new Set(['texto:2.000,5.000', 'texto:99.000,99.000']));
    expect(marcados.map((e) => [e.x, e.y, e.hoja, e.bloque])).toEqual([
      [2, 5, 1, 'P2'],
      [99, 99, 0, ''],
    ]);
    const todos = medir(D, { que: 'recuento', texto: ['P?'], fuera: [[29, 19, 31, 21]] });
    expect(todos.reparto).toEqual([
      { nombre: 'P2', cantidad: 5, elementos: 5 },
      { nombre: 'P3', cantidad: 3, elementos: 3 },
    ]);
  });

  it('la consulta lo valida y lo dice', () => {
    const l = leerConsulta({ que: 'recuento', texto: 'P2', hoja: 1 });
    expect(l.ok && l.consulta).toEqual({ que: 'recuento', texto: ['P2'], hoja: [1] });
    if (l.ok) expect(describirConsulta(l.consulta)).toBe('Recuento · rótulo P2 · hoja 1');
    const area = leerConsulta({ que: 'area', texto: ['P2'] });
    expect(!area.ok && area.mensaje).toContain('solo vale para el recuento');
    const dos = leerConsulta({ que: 'recuento', texto: ['P2'], bloque: ['PUERTA'] });
    expect(!dos.ok && dos.mensaje).toContain('uno de los dos');
  });
});
