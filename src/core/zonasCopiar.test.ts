/* core/zonasCopiar: lo que una planta se mueve de una hoja a otra, sacado de los
   marcos y del dibujo. Los dibujos se escriben a mano y pasan por el lector. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import { dxf, inserto, linea, rectangulo, type EntidadPrueba } from '../test/dxfPrueba';
import type { Caja } from './cadConsulta';
import { dibujoCad } from './cadDibujo';
import type { Zona } from './zonas';
import { copiarZonasAHoja, desplazamientoEntreHojas, moverCaja } from './zonasCopiar';

/** Una planta de 10 × 8 m con dos tabiques y una puerta, movida (dx, dy). */
const planta = (dx: number, dy: number, entera = true): EntidadPrueba[] => [
  linea('MURO', 5 + dx, 5 + dy, 15 + dx, 5 + dy),
  linea('MURO', 15 + dx, 5 + dy, 15 + dx, 13 + dy),
  linea('MURO', 15 + dx, 13 + dy, 5 + dx, 13 + dy),
  linea('MURO', 5 + dx, 13 + dy, 5 + dx, 5 + dy),
  linea('TABIQUE', 9 + dx, 5 + dy, 9 + dx, 10.5 + dy),
  ...(entera
    ? [
        linea('TABIQUE', 5 + dx, 9 + dy, 8.2 + dx, 9 + dy),
        inserto('CARP', 'PUERTA', 9 + dx, 7 + dy),
      ]
    : []),
];
const BLOQUES = [{ nombre: 'PUERTA', entidades: [linea('0', 0, 0, 0.8, 0)] }];
const marco = (x: number) => rectangulo('formato', x, 0, x + 38.5, 28.3);

/* Cuatro hojas: la 1 con la planta; la 2, con la planta en el mismo sitio; la 3,
   con la planta en otro sitio (y media planta más, al lado); la 4, con otra cosa. */
const D = dibujoCad(
  leerDxf(
    dxf(
      [
        marco(0),
        marco(50),
        marco(100),
        marco(150),
        ...planta(0, 0),
        ...planta(50, 0),
        ...planta(105, 2),
        ...planta(118, 2, false),
        linea('LEYENDA', 160, 5, 163.3, 5),
      ],
      BLOQUES,
    ),
  ),
);
const VIVIENDA: Caja = [4, 4, 16, 14];

describe('desplazamientoEntreHojas', () => {
  it('la planta en el mismo sitio de la hoja: el de los marcos, comprobado con el dibujo', () => {
    expect(D.hojas).toHaveLength(4);
    expect(desplazamientoEntreHojas(D, [VIVIENDA], 1, 2)).toEqual({
      ok: true,
      d: [50, 0],
      como: 'dibujo',
      otras: [],
    });
    // Y de vuelta.
    expect(desplazamientoEntreHojas(D, [moverCaja(VIVIENDA, [50, 0])], 2, 1)).toMatchObject({
      d: [-50, 0],
      como: 'dibujo',
    });
  });

  it('la planta en otro sitio de la hoja: el del dibujo, y dice dónde está otra vez', () => {
    expect(desplazamientoEntreHojas(D, [VIVIENDA], 1, 3)).toEqual({
      ok: true,
      d: [105, 2],
      como: 'dibujo',
      otras: [[118, 2]],
    });
  });

  it('una hoja que no se parece: el de los marcos, sin comprobar', () => {
    expect(desplazamientoEntreHojas(D, [VIVIENDA], 1, 4)).toEqual({
      ok: true,
      d: [150, 0],
      como: 'marco',
      otras: [],
    });
    // Una zona sin nada dentro tampoco dice nada.
    expect(desplazamientoEntreHojas(D, [[30, 20, 35, 25]], 1, 2)).toMatchObject({
      d: [50, 0],
      como: 'marco',
    });
  });

  it('las hojas tienen que existir y ser distintas', () => {
    expect(desplazamientoEntreHojas(D, [VIVIENDA], 1, 9).ok).toBe(false);
    expect(desplazamientoEntreHojas(D, [VIVIENDA], 1, 1).ok).toBe(false);
  });
});

describe('copiarZonasAHoja', () => {
  const zona = (nombre: string, caja: Caja): Zona => ({
    id: nombre,
    nombre,
    plano: { nombre: 'p.dxf', huella: 'h' },
    tipo: 'cad',
    hoja: 1,
    caja,
  });
  let n = 0;
  const id = () => `c${++n}`;

  it('cada copia lleva el nombre de la suya, la hoja de destino y un id nuevo', () => {
    const r = copiarZonasAHoja(D, [zona('A', [4, 4, 9, 14]), zona('B', [9, 4, 16, 14])], 1, 3, {
      id,
    });
    expect(r).toMatchObject({ ok: true, como: 'dibujo', d: [105, 2] });
    if (!r.ok) return;
    expect(r.copias.map((z) => [z.nombre, z.hoja, z.caja])).toEqual([
      ['A', 3, [109, 6, 114, 16]],
      ['B', 3, [114, 6, 121, 16]],
    ]);
    expect(new Set(r.copias.map((z) => z.id)).size).toBe(2);
  });

  it('con un desplazamiento dado no se calcula; con sufijo, cambia el nombre', () => {
    const r = copiarZonasAHoja(D, [zona('A', VIVIENDA)], 1, 3, {
      id,
      desplazamiento: [118, 2],
      sufijo: ' · saneamiento',
    });
    expect(r).toMatchObject({ ok: true, como: 'dado' });
    if (r.ok)
      expect(r.copias[0]).toMatchObject({ nombre: 'A · saneamiento', caja: [122, 6, 134, 16] });
    // Lo que cae fuera de la hoja de destino no se copia.
    const fuera = copiarZonasAHoja(D, [zona('A', VIVIENDA)], 1, 3, {
      id,
      desplazamiento: [500, 0],
    });
    expect(!fuera.ok && fuera.mensaje).toContain('cae fuera de la hoja 3');
  });
});
