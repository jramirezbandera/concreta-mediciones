/* core/cadDibujo: de un DXF a un dibujo listo para medir. Los dibujos se escriben a
   mano (`test/dxfPrueba`) y pasan por el lector de verdad. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import {
  arco,
  circulo,
  cota,
  dxf,
  inserto,
  linea,
  poli,
  rectangulo,
  texto,
  type BloquePrueba,
  type EntidadPrueba,
} from '../test/dxfPrueba';
import {
  bloquesQueFaltan,
  detectarHojas,
  dibujoCad,
  fundirXrefs,
  type ElementoCad,
} from './cadDibujo';

const leer = (ents: EntidadPrueba[], bloques: BloquePrueba[] = []) =>
  dibujoCad(leerDxf(dxf(ents, bloques)));
const de = (els: readonly ElementoCad[], capa: string) => els.filter((e) => e.capa === capa);

/** Dos hojas A3 a 1:100 (38,5 × 28,3 m), la primera con la tira del cajetín. */
const MARCOS = [
  rectangulo('formato', 0, 0, 38.5, 28.3),
  rectangulo('formato', 38.5, 0, 40.27, 28.3),
  rectangulo('formato', 50, 0, 88.5, 28.3),
];

describe('longitudes y áreas', () => {
  it('una línea, una polilínea abierta y un arco', () => {
    const d = leer([
      linea('T', 0, 0, 3, 4),
      poli('T', [
        [0, 0],
        [3, 0],
        [3, 4],
      ]),
      arco('T', 0, 0, 2, 0, 90),
    ]);
    const [l, p, a] = de(d.elementos, 'T');
    expect(l!.longitud).toBeCloseTo(5, 9);
    expect(p!.longitud).toBeCloseTo(7, 9);
    expect(p!.cerrada).toBe(false);
    expect(a!.longitud).toBeCloseTo(Math.PI, 9);
  });

  it('un arco que cruza los 0°: de 350° a 10° son 20°', () => {
    const d = leer([arco('T', 0, 0, 1, 350, 10)]);
    expect(d.elementos[0]!.longitud).toBeCloseTo((20 * Math.PI) / 180, 9);
  });

  it('un recinto rectangular: área, perímetro y que es un rectángulo', () => {
    const d = leer([rectangulo('SUTIL', 1, 1, 5, 4)]);
    const r = d.elementos[0]!;
    expect(r).toMatchObject({ clase: 'POLILINEA', cerrada: true, rect: true });
    expect(r.area).toBeCloseTo(12, 9);
    expect(r.longitud).toBeCloseTo(14, 9);
    expect([r.x, r.y]).toEqual([3, 2.5]);
  });

  it('un recinto con un lado en arco: el área y el perímetro exactos', () => {
    // Un cuadrado de 2 × 2 con un semicírculo de radio 1 por fuera del lado derecho.
    const d = leer([
      poli(
        'SUTIL',
        [
          [0, 0],
          [2, 0, 1],
          [2, 2],
          [0, 2],
        ],
        true,
      ),
    ]);
    const r = d.elementos[0]!;
    expect(r.area).toBeCloseTo(4 + Math.PI / 2, 9);
    expect(r.longitud).toBeCloseTo(6 + Math.PI, 9);
    expect(r.rect).toBe(false);
    // La caja incluye la panza del arco.
    expect(r.caja[2]).toBeCloseTo(3, 6);
  });

  it('el arco hacia dentro resta', () => {
    const d = leer([
      poli(
        'SUTIL',
        [
          [0, 0],
          [2, 0, -1],
          [2, 2],
          [0, 2],
        ],
        true,
      ),
    ]);
    expect(d.elementos[0]!.area).toBeCloseTo(4 - Math.PI / 2, 9);
  });

  it('un círculo cierra: tiene área', () => {
    const d = leer([circulo('PILAR', 5, 5, 0.25)]);
    expect(d.elementos[0]).toMatchObject({ clase: 'CIRCLE', cerrada: true });
    expect(d.elementos[0]!.area).toBeCloseTo(Math.PI * 0.0625, 9);
    expect(d.elementos[0]!.longitud).toBeCloseTo(Math.PI * 0.5, 9);
  });

  it('lo que no se mide se cuenta por tipo, y los sombreados sin contorno se avisan', () => {
    const d = leer([
      {
        pares: [
          [0, 'HATCH'],
          [5, 'AA'],
          [8, 'S'],
        ],
      },
      {
        pares: [
          [0, 'SPLINE'],
          [5, 'AB'],
          [8, 'S'],
        ],
      },
      linea('T', 0, 0, 1, 0),
    ]);
    expect(d.noLeido).toEqual({ HATCH: 1, SPLINE: 1 });
    expect(d.avisos.join(' ')).toContain('1 sombreados sin contorno legible');
  });
});

describe('bloques', () => {
  const ENCH: BloquePrueba = {
    nombre: 'ENCH',
    entidades: [linea('0', 0, 0, 0.4, 0), linea('0', 0.2, 0, 0.2, 0.3)],
  };

  it('cada inserción es un elemento, con la capa de la inserción para lo que va en la «0»', () => {
    const d = leer([inserto('ELEC', 'ENCH', 10, 10), inserto('ELEC', 'ENCH', 20, 10)], [ENCH]);
    const ins = d.elementos.filter((e) => e.clase === 'INSERT');
    expect(ins.map((e) => e.bloque)).toEqual(['ENCH', 'ENCH']);
    expect(ins[0]).toMatchObject({ capa: 'ELEC', nivel: 0, contenedor: '' });
    // Su dibujo, dentro: nivel 1, contenedor ENCH y la capa heredada.
    const dentro = d.elementos.filter((e) => e.clase === 'LINE');
    expect(dentro).toHaveLength(4);
    expect(dentro[0]).toMatchObject({ capa: 'ELEC', nivel: 1, contenedor: 'ENCH' });
    expect(dentro[0]!.id).toBe(`${ins[0]!.id}/${dentro[0]!.id.split('/')[1]}`);
  });

  it('se sitúa por el centro de su dibujo, no por su punto de inserción', () => {
    // Un bloque dibujado a 1 km de su punto base, insertado a −1 km: cae en (10, 10).
    const lejos: BloquePrueba = {
      nombre: 'LEJOS',
      entidades: [rectangulo('0', 1000, 1000, 1001, 1001)],
    };
    const d = leer([inserto('ELEC', 'LEJOS', -990.5, -990.5)], [lejos]);
    const ins = d.elementos.find((e) => e.clase === 'INSERT')!;
    expect([ins.x, ins.y]).toEqual([10, 10]);
  });

  it('con giro, escala y espejo', () => {
    const b: BloquePrueba = { nombre: 'B', entidades: [linea('0', 0, 0, 1, 0)] };
    const d = leer(
      [
        inserto('X', 'B', 0, 0, { sx: 2, sy: 2, giro: 90 }),
        inserto('X', 'B', 5, 0, { sx: -1 }),
        inserto('X', 'B', 5, 0, { espejo: true }),
      ],
      [b],
    );
    const [l1, l2, l3] = d.elementos.filter((e) => e.clase === 'LINE');
    // Girado 90° y al doble: de (0,0) a (0,2).
    expect(l1!.longitud).toBeCloseTo(2, 9);
    expect(l1!.caja.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 0, 2]);
    // Escala X −1 en (5,0): de (5,0) a (4,0).
    expect(l2!.caja).toEqual([4, 0, 5, 0]);
    // Extrusión −Z: el 10 está en el OCS, donde X va al revés. (5,0) es (−5,0) y la línea va hacia −X.
    expect(l3!.caja).toEqual([-6, 0, -5, 0]);
  });

  it('con escala distinta en X y en Y, un círculo se mide por tramos', () => {
    const b: BloquePrueba = { nombre: 'C', entidades: [circulo('0', 0, 0, 1)] };
    const d = leer([inserto('X', 'C', 0, 0, { sx: 2, sy: 1 })], [b]);
    const c = d.elementos.find((e) => e.clase === 'CIRCLE')!;
    expect(c.area).toBeCloseTo(2 * Math.PI, 3);
    // El perímetro de una elipse de semiejes 2 y 1 (Ramanujan): 9,6884.
    expect(c.longitud).toBeCloseTo(9.6884, 3);
  });

  it('anidados: el contenedor es el bloque más exterior', () => {
    const leyenda: BloquePrueba = { nombre: 'LEYENDA', entidades: [inserto('0', 'ENCH', 1, 1)] };
    const d = leer([inserto('ELEC', 'LEYENDA', 0, 0)], [ENCH, leyenda]);
    const ench = d.elementos.find((e) => e.bloque === 'ENCH')!;
    expect(ench).toMatchObject({ nivel: 1, contenedor: 'LEYENDA', capa: 'ELEC' });
    expect(d.elementos.find((e) => e.clase === 'LINE')).toMatchObject({
      nivel: 2,
      contenedor: 'LEYENDA',
    });
  });

  it('un bloque que se inserta a sí mismo se corta con un aviso', () => {
    const b: BloquePrueba = {
      nombre: 'BUCLE',
      entidades: [linea('0', 0, 0, 1, 0), inserto('0', 'BUCLE', 1, 0)],
    };
    const d = leer([inserto('X', 'BUCLE', 0, 0)], [b]);
    expect(d.avisos.join(' ')).toContain('se inserta a sí mismo');
    expect(d.elementos.filter((e) => e.clase === 'LINE')).toHaveLength(1);
  });

  it('los bloques dinámicos se avisan', () => {
    const d = leer(
      [inserto('X', '*U12', 0, 0)],
      [{ nombre: '*U12', entidades: [linea('0', 0, 0, 1, 0)] }],
    );
    expect(d.avisos.join(' ')).toContain('bloques dinámicos');
  });
});

describe('hojas', () => {
  it('los marcos de la capa «formato», con su tira de cajetín y su título', () => {
    const d = leer([
      ...MARCOS,
      texto('TXT', 39, 5, 0.3, 'PLANTA BAJA'),
      texto('TXT', 39, 4, 0.15, 'Proyecto de ejecución'),
      texto('TXT', 80, 5, 0.3, 'PLANTA ALTA'),
      linea('T', 10, 10, 12, 10),
      linea('T', 60, 10, 62, 10),
      linea('T', 200, 10, 202, 10),
    ]);
    expect(d.hojas).toHaveLength(2);
    // La tira del cajetín (de 38,5 a 40,27) es de la primera hoja.
    expect(d.hojas[0]!.caja).toEqual([0, 0, 40.27, 28.3]);
    expect(d.hojas[0]!.titulo[0]).toBe('PLANTA BAJA');
    expect(d.hojas[1]!.titulo).toEqual(['PLANTA ALTA']);
    expect(de(d.elementos, 'T').map((e) => e.hoja)).toEqual([1, 2, 0]);
    expect(d.textos.find((t) => t.texto === 'PLANTA BAJA')!.hoja).toBe(1);
  });

  it('sin capa de marcos, los rectángulos con proporción de papel que no están dentro de otro', () => {
    const d = leer([
      rectangulo('0', 0, 0, 39.1, 28.1),
      rectangulo('0', 40, 0, 79.1, 28.1),
      rectangulo('0', 5, 5, 9.2, 8), // una habitación con proporción de papel, dentro de la hoja
      rectangulo('MUROS', -10, -10, 500, 60), // el contorno de todo: no es papel
    ]);
    expect(d.hojas.map((h) => h.caja)).toEqual([
      [0, 0, 39.1, 28.1],
      [40, 0, 79.1, 28.1],
    ]);
  });

  it('una habitación suelta no es una hoja: no llega al 10 % de la mayor', () => {
    const hojas = detectarHojas(
      leer([rectangulo('0', 0, 0, 39.1, 28.1), rectangulo('0', 100, 0, 104.2, 3)]).elementos,
    );
    expect(hojas).toHaveLength(1);
  });

  it('sin marcos, se avisa', () => {
    expect(leer([linea('T', 0, 0, 1, 0)]).avisos.join(' ')).toContain(
      'No se han encontrado los marcos',
    );
  });
});

describe('unidades', () => {
  it('por los marcos: 38,5 unidades de ancho solo cuadra en metros', () => {
    expect(leer(MARCOS).unidades).toMatchObject({ unidad: 'm', aMetros: 1, seguro: true });
  });

  it('por los marcos: 3850 unidades es un A3 a 1:100 en centímetros', () => {
    expect(leer([rectangulo('formato', 0, 0, 3850, 2830)]).unidades).toMatchObject({
      unidad: 'cm',
      aMetros: 0.01,
      seguro: true,
    });
  });

  it('sin marcos, por las cotas: una mediana de 1,40 son metros', () => {
    const d = leer([1.2, 1.4, 0.9, 3.5, 2.1].map((m, i) => cota('COTAS', i, 0, m)));
    expect(d.unidades).toMatchObject({ unidad: 'm', seguro: true });
    expect(d.cotas).toHaveLength(5);
  });

  it('por las cotas, 1400 pueden ser milímetros o centímetros: milímetros, y sin seguridad', () => {
    const d = leer([1200, 1400, 900, 3500, 2100].map((m, i) => cota('COTAS', i, 0, m)));
    expect(d.unidades).toMatchObject({ unidad: 'mm', seguro: false });
  });

  it('sin marcos ni cotas, es una suposición', () => {
    expect(leer([linea('T', 0, 0, 30, 0)]).unidades).toMatchObject({ unidad: 'm', seguro: false });
  });
});

describe('referencias externas', () => {
  const principal = () => leerDxf(dxf([inserto('0', 'BASE', 100, 0), linea('T', 0, 0, 1, 0)]));
  const base = () =>
    leerDxf(
      dxf(
        [linea('MUROS', 0, 0, 10, 0), linea('0', 0, 0, 0, 3), inserto('CARP', 'PUERTA', 2, 0)],
        [{ nombre: 'PUERTA', entidades: [linea('0', 0, 0, 0.8, 0)] }],
      ),
    );

  it('el bloque que falta es la referencia', () => {
    expect(bloquesQueFaltan(principal())).toEqual(['BASE']);
  });

  it('fundida: su dibujo es parte del plano, con su nombre delante de capas y bloques', () => {
    const f = fundirXrefs(principal(), (n) => (n === 'BASE' ? base() : null));
    expect(f.xrefs).toEqual([{ nombre: 'BASE', cargada: true }]);
    const d = dibujoCad(f.dxf, f.xrefs);
    const muro = d.elementos.find((e) => e.capa === 'BASE|MUROS')!;
    // Desplazado 100 y sin contar como bloque: nivel 0, sin contenedor.
    expect(muro).toMatchObject({ nivel: 0, contenedor: '', longitud: 10 });
    expect(muro.caja).toEqual([100, 0, 110, 0]);
    const puerta = d.elementos.find((e) => e.clase === 'INSERT')!;
    expect(puerta).toMatchObject({
      bloque: 'BASE|PUERTA',
      capa: 'BASE|CARP',
      nivel: 0,
      contenedor: '',
    });
    // La referencia en sí no es un bloque que contar.
    expect(d.elementos.some((e) => e.bloque === 'BASE')).toBe(false);
    // Lo de la capa «0» de la referencia toma la capa de su inserción.
    expect(d.elementos.filter((e) => e.capa === '0' && e.clase === 'LINE')).toHaveLength(1);
    expect(d.avisos.join(' ')).not.toContain('Falta la referencia');
  });

  it('si no está su fichero, se avisa y el resto se lee', () => {
    const f = fundirXrefs(principal(), () => null);
    const d = dibujoCad(f.dxf, f.xrefs);
    expect(d.xrefs).toEqual([{ nombre: 'BASE', cargada: false }]);
    expect(d.avisos.join(' ')).toContain('Falta la referencia externa «BASE»');
    expect(de(d.elementos, 'T')).toHaveLength(1);
  });
});
