/* core/cadEjes y la consulta por el eje: los tabiques por su eje, con su
   espesor, sobre plantas escritas a mano. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import { dxf, linea, poli, rectangulo, texto } from '../test/dxfPrueba';
import { describirConsulta, leerConsulta, nombreConsulta } from './cadConsulta';
import { dibujoCad } from './cadDibujo';
import { ejesDeTabiques, type Cara } from './cadEjes';
import { medir } from './cadMedir';

let n = 0;
const cara = (...pts: number[]): Cara => ({
  id: `c${n++}`,
  hoja: 1,
  capa: 'T',
  pts,
  cerrada: false,
});
const OPC = { min: 0.03, max: 0.4 };
const total = (cs: Cara[], o = {}) => {
  const r = ejesDeTabiques(cs, { ...OPC, ...o });
  return Math.round(r.tabiques.reduce((s, t) => s + t.longitud, 0) * 1000) / 1000;
};

describe('ejesDeTabiques', () => {
  it('un tabique son sus dos caras, se dibujen en el sentido que se dibujen', () => {
    const r = ejesDeTabiques([cara(0, 0, 4, 0), cara(4, 0.1, 0, 0.1)], OPC);
    expect(r.tabiques).toHaveLength(1);
    expect(r.tabiques[0]!.longitud).toBeCloseTo(4, 6);
    expect(r.tabiques[0]!.espesor).toBeCloseTo(0.1, 6);
    // El eje va por en medio.
    expect(r.tabiques[0]!.tramos[0]![1]).toBeCloseTo(0.05, 6);
    expect(r.sinPareja).toBe(0);
  });

  it('en una esquina el eje llega al encuentro: no se pierde medio espesor', () => {
    // Una L de ejes 3 y 2 m, de 10 cm: las caras de fuera miden 3,05 y 2,05; las de dentro 2,95 y 1,95.
    const cs = [
      cara(-0.05, -0.05, 3, -0.05),
      cara(0.05, 0.05, 3, 0.05),
      cara(-0.05, -0.05, -0.05, 2),
      cara(0.05, 0.05, 0.05, 2),
    ];
    expect(total(cs)).toBeCloseTo(5, 3);
  });

  it('en una T el tabique que llega se alarga hasta el eje del otro', () => {
    // El pasante: 4 m en y = 0 (caras a ±0,05). El que llega: x = 2, de y = 0,05 a 2.
    const cs = [
      cara(0, -0.05, 4, -0.05),
      cara(0, 0.05, 1.95, 0.05),
      cara(2.05, 0.05, 4, 0.05),
      cara(1.95, 0.05, 1.95, 2),
      cara(2.05, 0.05, 2.05, 2),
    ];
    const r = ejesDeTabiques(cs, OPC);
    // El pasante sale en dos trozos (su cara de arriba está cortada por el otro), y el
    // que llega mide 2 m hasta el eje del pasante.
    expect(total(cs)).toBeCloseTo(4 + 2, 2);
    expect(r.tabiques.every((t) => Math.abs(t.espesor - 0.1) < 1e-9)).toBe(true);
  });

  it('una puerta corta el tabique; a cinta corrida, el hueco cuenta', () => {
    // 5 m con un hueco de 0,8 entre 2 y 2,8, rematado por las jambas.
    const cs = [
      cara(0, 0, 2, 0),
      cara(0, 0.1, 2, 0.1),
      cara(2, 0, 2, 0.1),
      cara(2.8, 0, 2.8, 0.1),
      cara(2.8, 0, 5, 0),
      cara(2.8, 0.1, 5, 0.1),
    ];
    expect(total(cs)).toBeCloseTo(4.2, 6);
    const r = ejesDeTabiques(cs, { ...OPC, hueco: 1.5 });
    expect(r.huecos).toEqual({ n: 1, longitud: expect.closeTo(0.8, 6) });
    expect(total(cs, { hueco: 1.5 })).toBeCloseTo(5, 6);
    // Un hueco más ancho que el tope no se cuenta.
    expect(total(cs, { hueco: 0.5 })).toBeCloseTo(4.2, 6);
  });

  it('dos caras de habitaciones distintas, enfrentadas, no son un tabique', () => {
    expect(ejesDeTabiques([cara(0, 0, 4, 0), cara(0, 3, 4, 3)], OPC).tabiques).toHaveLength(0);
  });

  it('tres paralelas son dos tabiques pegados (un tabique y su trasdosado)', () => {
    const r = ejesDeTabiques([cara(0, 0, 4, 0), cara(0, 0.1, 4, 0.1), cara(0, 0.15, 4, 0.15)], OPC);
    expect(r.tabiques.map((t) => Math.round(t.espesor * 100)).sort()).toEqual([10, 5]);
  });

  it('una línea pegada a una cara (un enlucido) tapa lo que hay detrás', () => {
    const r = ejesDeTabiques(
      [cara(0, 0, 4, 0), cara(0, 0.01, 4, 0.01), cara(0, 0.11, 4, 0.11)],
      OPC,
    );
    expect(r.tabiques).toHaveLength(1);
    expect(r.tabiques[0]!.espesor).toBeCloseTo(0.1, 6);
  });

  it('un tabique dibujado como un rectángulo cerrado', () => {
    const r = ejesDeTabiques(
      [{ id: 'r', hoja: 1, capa: 'T', pts: [0, 0, 3, 0, 3, 0.07, 0, 0.07], cerrada: true }],
      OPC,
    );
    expect(r.tabiques).toHaveLength(1);
    expect(r.tabiques[0]!.longitud).toBeCloseTo(3, 6);
    expect(r.tabiques[0]!.espesor).toBeCloseTo(0.07, 6);
  });

  it('lo que no tiene pareja se dice (los tramos largos)', () => {
    const r = ejesDeTabiques([cara(0, 0, 4, 0), cara(0, 0.1, 4, 0.1), cara(10, 0, 10, 5)], OPC);
    expect(r.sinPareja).toBeCloseTo(5, 6);
  });

  it('solo se emparejan caras de la misma hoja', () => {
    const otra: Cara = { ...cara(0, 0.1, 4, 0.1), hoja: 2 };
    expect(ejesDeTabiques([cara(0, 0, 4, 0), otra], OPC).tabiques).toHaveLength(0);
  });
});

describe('la consulta por el eje', () => {
  it('«eje», «espesor» y «cintaCorrida» se leen y se describen', () => {
    const r = leerConsulta({
      que: 'longitud',
      capa: 'TAB',
      eje: true,
      espesor: 0.1,
      cintaCorrida: true,
    });
    expect(r).toEqual({
      ok: true,
      consulta: {
        que: 'longitud',
        capa: ['TAB'],
        eje: true,
        espesor: [0.095, 0.105],
        cintaCorrida: true,
      },
    });
    if (!r.ok) return;
    expect(describirConsulta(r.consulta)).toBe(
      'Longitud · por el eje · espesor 10 cm · a cinta corrida · capa TAB',
    );
    expect(nombreConsulta(r.consulta)).toBe('TAB, 10 cm');
    const rango = leerConsulta({ que: 'longitud', eje: true, espesor: [0.13, 0.16] });
    expect(rango.ok && describirConsulta(rango.consulta)).toBe(
      'Longitud · por el eje · espesor de 13 a 16 cm',
    );
  });

  it.each([
    [{ que: 'area', eje: true }, 'solo vale para la longitud'],
    [{ que: 'longitud', eje: 'si' }, '«eje» es true'],
    [{ que: 'longitud', espesor: 0.1 }, 'va con «eje»'],
    [{ que: 'longitud', cintaCorrida: true }, 'va con «eje»'],
    [{ que: 'longitud', eje: true, espesor: [0.2, 0.1] }, '«espesor» es [mín, máx]'],
    [{ que: 'longitud', eje: true, espesor: [0.1] }, '«espesor» es [mín, máx]'],
    [{ que: 'longitud', eje: true, espesor: 3 }, '«espesor» es [mín, máx]'],
  ])('%j no vale', (raw, msg) => {
    const r = leerConsulta(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toContain(msg);
  });
});

/** Una hoja con una planta: tabiques de 10 cm y uno de 15, una puerta y un muro de una línea. */
function planta() {
  return dibujoCad(
    leerDxf(
      dxf([
        rectangulo('formato', 0, 0, 38.5, 28.3),
        texto('TXT', 30, 2, 0.4, 'PLANTA BAJA'),
        // Un tabique de 10 cm en L (ejes 4 y 3), con las caras como polilíneas.
        poli('TABIQUE', [
          [1.95, 5.05],
          [6, 5.05],
        ]),
        poli('TABIQUE', [
          [6, 4.95],
          [2.05, 4.95],
          [2.05, 2],
        ]),
        linea('TABIQUE', 1.95, 5.05, 1.95, 2),
        // Uno de 15 cm, de 5 m, con una puerta de 0,8 en medio.
        linea('TABIQUE', 10, 2, 12, 2),
        linea('TABIQUE', 10, 2.15, 12, 2.15),
        linea('TABIQUE', 12, 2, 12, 2.15),
        linea('TABIQUE', 12.8, 2, 12.8, 2.15),
        linea('TABIQUE', 12.8, 2, 15, 2),
        linea('TABIQUE', 12.8, 2.15, 15, 2.15),
        // Una línea suelta: no tiene pareja.
        linea('TABIQUE', 20, 10, 20, 16),
      ]),
    ),
  );
}

describe('medir por el eje', () => {
  it('cada tabique cuenta una vez, por su eje, con el reparto por espesor', () => {
    const d = planta();
    const bruto = medir(d, { que: 'longitud', capa: ['TABIQUE'] });
    const m = medir(d, { que: 'longitud', capa: ['TABIQUE'], eje: true });
    expect(m.cantidad).toBeCloseTo(7 + 4.2, 2);
    expect(m.cantidad).toBeLessThan(bruto.cantidad / 2);
    expect(m.porEspesor?.map((g) => [g.nombre, g.cantidad])).toEqual([
      ['10 cm', 7],
      ['15 cm', 4.2],
    ]);
    // Cada tabique lleva sus dos caras, para marcarlas en el plano, y su espesor.
    expect(m.items.every((i) => i.miembros?.length === 2 && i.espesor !== undefined)).toBe(true);
    expect(m.avisos.some((a) => a.includes('2 espesores'))).toBe(true);
    expect(m.avisos.some((a) => a.includes('6 m de líneas no tienen una paralela'))).toBe(true);
  });

  it('«espesor» coge los de un tipo, y a cinta corrida cuenta la puerta', () => {
    const d = planta();
    const diez = medir(d, {
      que: 'longitud',
      capa: ['TABIQUE'],
      eje: true,
      espesor: [0.095, 0.105],
    });
    expect(diez.cantidad).toBeCloseTo(7, 2);
    expect(diez.items.every((i) => i.espesor === 0.1)).toBe(true);
    // El reparto sigue diciendo lo que hay, para elegir.
    expect(diez.porEspesor).toHaveLength(2);
    const quince = medir(d, {
      que: 'longitud',
      capa: ['TABIQUE'],
      eje: true,
      espesor: [0.145, 0.155],
      cintaCorrida: true,
    });
    expect(quince.cantidad).toBeCloseTo(5, 2);
    expect(quince.avisos.some((a) => a.startsWith('A cinta corrida: 1 huecos'))).toBe(true);
  });
});
