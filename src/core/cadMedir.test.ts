/* core/cadMedir: el inventario, las consultas y los textos, sobre un plano de dos
   hojas escrito a mano. */
import { describe, expect, it } from 'vitest';
import { leerDxf } from '../vendor/cad/dxf/lector';
import { dxf, inserto, linea, poli, rectangulo, texto, type BloquePrueba } from '../test/dxfPrueba';
import { dibujoCad } from './cadDibujo';
import { buscarTextos, inventario, medir, patron, sinNombre } from './cadMedir';

const ENCH: BloquePrueba = {
  nombre: 'ENCH16',
  entidades: [linea('0', 0, 0, 0.3, 0), linea('0', 0.15, 0, 0.15, 0.2)],
};
const PEGADO: BloquePrueba = { nombre: 'A$C12AB', entidades: [linea('0', 0, 0, 0.2, 0)] };
const LEYENDA: BloquePrueba = {
  nombre: 'LEYENDA',
  entidades: [inserto('0', 'ENCH16', 0, 0), texto('0', 1, 0, 0.15, 'Base de enchufe 16 A')],
};

/**
 * Hoja 1 (0…38,5): planta baja con 4 enchufes (dos juntos), un bloque pegado, la
 * leyenda, dos estancias y tabiques. Hoja 2 (50…88,5): planta alta con 1 enchufe y
 * la misma estancia copiada.
 */
function plano() {
  return dibujoCad(
    leerDxf(
      dxf(
        [
          rectangulo('formato', 0, 0, 38.5, 28.3),
          rectangulo('formato', 50, 0, 88.5, 28.3),
          texto('TXT', 30, 2, 0.4, 'PLANTA BAJA'),
          texto('TXT', 80, 2, 0.4, 'PLANTA ALTA'),
          // Enchufes: dos a 20 cm, uno suelto y uno lejos.
          inserto('ELEC', 'ENCH16', 5, 5),
          inserto('ELEC', 'ENCH16', 5.2, 5),
          inserto('ELEC', 'ENCH16', 9, 5),
          inserto('ELEC', 'ENCH16', 15, 12),
          inserto('ELEC', 'A$C12AB', 16, 12),
          inserto('ELEC', 'LEYENDA', 30, 20),
          inserto('ELEC', 'ENCH16', 55, 5),
          // Estancias.
          rectangulo('SUTIL', 2, 8, 6, 11),
          texto('TXT', 3, 9.5, 0.2, 'DORMITORIO 1'),
          texto('TXT', 3, 9, 0.12, '12,00 m2'),
          poli(
            'SUTIL',
            [
              [8, 8],
              [10, 8, 1],
              [10, 10],
              [8, 10],
            ],
            true,
          ),
          texto('TXT', 8.5, 9, 0.2, 'BAÑO'),
          texto('TXT', 8.5, 8.6, 0.12, '9,99 m2'),
          rectangulo('SUTIL', 30.5, 24, 31.5, 25), // la muestra de la leyenda
          rectangulo('SUTIL', 52, 8, 56, 11),
          // Tabiques.
          linea('TABIQUE', 2, 8, 6, 8),
          poli('TABIQUE', [
            [6, 8],
            [6, 11],
            [2, 11],
          ]),
          linea('TABIQUE', 52, 8, 56, 8),
        ],
        [ENCH, PEGADO, LEYENDA],
      ),
    ),
  );
}

describe('patrones', () => {
  it('con «*», sin distinguir mayúsculas, y a través de una referencia externa', () => {
    expect(patron('tabique*')('TABIQUE-PYL')).toBe(true);
    expect(patron('TABIQUE')('TABIQUE-PYL')).toBe(false);
    expect(patron('formato')('00-BASES|formato')).toBe(true);
    expect(patron('A$C*')('A$C12AB')).toBe(true);
    expect(patron('FALSO TECHO 2.5')('FALSO TECHO 2X5')).toBe(false);
  });

  it('los nombres que no dicen qué es el bloque', () => {
    expect(sinNombre('A$C12AB')).toBe(true);
    expect(sinNombre('*U12')).toBe(true);
    expect(sinNombre('ENCH16')).toBe(false);
  });
});

describe('medir · recuento', () => {
  it('por bloque y hoja; lo de dentro de la leyenda va aparte y no cuenta', () => {
    const r = medir(plano(), { que: 'recuento', bloque: ['ENCH16'], hoja: [1] });
    expect(r).toMatchObject({ unidad: 'ud', cantidad: 4, elementos: 4 });
    expect(r.porHoja).toEqual([{ hoja: 1, titulo: 'PLANTA BAJA', cantidad: 4, elementos: 4 }]);
    expect(r.enBloques).toEqual([{ nombre: 'LEYENDA', cantidad: 1, elementos: 1 }]);
    expect(r.avisos.join(' ')).toContain('no están contados');
    expect(r.items[0]).toMatchObject({ bloque: 'ENCH16', capa: 'ELEC', hoja: 1, valor: 1 });
  });

  it('sin hoja cuenta todas las copias', () => {
    const r = medir(plano(), { que: 'recuento', bloque: ['ENCH16'] });
    expect(r.cantidad).toBe(5);
    expect(r.porHoja.map((h) => [h.hoja, h.cantidad])).toEqual([
      [1, 4],
      [2, 1],
    ]);
  });

  it('con «contenedores» entra lo de dentro de ese bloque', () => {
    expect(
      medir(plano(), { que: 'recuento', bloque: ['ENCH16'], hoja: [1], contenedores: ['LEYENDA'] })
        .cantidad,
    ).toBe(5);
    expect(
      medir(plano(), { que: 'recuento', bloque: ['ENCH16'], hoja: [1], contenedores: 'todos' })
        .enBloques,
    ).toEqual([]);
  });

  it('por capa, reparte por bloque', () => {
    const r = medir(plano(), { que: 'recuento', capa: ['ELEC'], hoja: [1] });
    expect(r.reparto).toEqual([
      { nombre: 'ENCH16', cantidad: 4, elementos: 4 },
      { nombre: 'A$C12AB', cantidad: 1, elementos: 1 },
      { nombre: 'LEYENDA', cantidad: 1, elementos: 1 },
    ]);
  });

  it('«agrupar»: los que están a menos de la distancia forman un grupo', () => {
    const r = medir(plano(), { que: 'recuento', bloque: ['ENCH16'], hoja: [1], agrupar: 0.3 });
    expect(r.grupos).toEqual([
      { de: 1, grupos: 2 },
      { de: 2, grupos: 1 },
    ]);
  });

  it('«dentro» y «fuera» acotan por zona', () => {
    expect(
      medir(plano(), { que: 'recuento', bloque: ['ENCH16'], dentro: [0, 0, 10, 10] }).cantidad,
    ).toBe(3);
    expect(
      medir(plano(), { que: 'recuento', bloque: ['ENCH16'], hoja: [1], fuera: [[4, 4, 6, 6]] })
        .cantidad,
    ).toBe(2);
  });
});

describe('medir · superficies y longitudes', () => {
  it('el área de cada estancia, con su nombre y lo escrito dentro', () => {
    const r = medir(plano(), { que: 'area', capa: ['SUTIL'], hoja: [1], areaMin: 1.5 });
    expect(r.unidad).toBe('m2');
    expect(r.elementos).toBe(2);
    const [dorm, bano] = [...r.items].sort((a, b) => b.valor - a.valor);
    expect(dorm).toMatchObject({ valor: 12, nombre: 'DORMITORIO 1', escrito: 12 });
    expect(dorm!.noCuadra).toBeUndefined();
    // 2 × 2 más un semicírculo de radio 1: 5,57 m². Lo escrito dentro dice otra cosa.
    expect(bano).toMatchObject({ valor: 5.57, nombre: 'BAÑO', escrito: 9.99, noCuadra: true });
    expect(r.cantidad).toBe(17.57);
    expect(r.avisos.join(' ')).toContain('no cuadra');
  });

  it('la muestra de la leyenda es un recinto más si no se quita', () => {
    const todo = medir(plano(), { que: 'area', capa: ['SUTIL'], hoja: [1] });
    expect(todo.elementos).toBe(3);
    expect(todo.items.find((i) => i.valor === 1)!.nombre).toBeUndefined();
  });

  it('el perímetro', () => {
    const r = medir(plano(), { que: 'perimetro', capa: ['SUTIL'], hoja: [2] });
    expect(r).toMatchObject({ unidad: 'm', cantidad: 14, elementos: 1 });
  });

  it('la longitud de una capa: líneas y polilíneas, sin el dibujo de los símbolos', () => {
    const r = medir(plano(), { que: 'longitud', capa: ['TABIQUE'], hoja: [1] });
    expect(r).toMatchObject({ unidad: 'm', cantidad: 11, elementos: 2 });
    // Las líneas de los enchufes están en ELEC por herencia, pero dentro de su bloque.
    const elec = medir(plano(), { que: 'longitud', capa: ['ELEC'], hoja: [1] });
    expect(elec.cantidad).toBe(0);
    expect(elec.enBloques.map((b) => b.nombre)).toContain('ENCH16');
  });

  it('en centímetros, las cantidades salen en metros', () => {
    const d = dibujoCad(
      leerDxf(
        dxf([
          rectangulo('formato', 0, 0, 3850, 2830),
          rectangulo('SUTIL', 100, 100, 500, 400),
          linea('T', 0, 0, 250, 0),
        ]),
      ),
    );
    expect(d.unidades.unidad).toBe('cm');
    expect(medir(d, { que: 'area', capa: ['SUTIL'] }).cantidad).toBe(12);
    expect(medir(d, { que: 'longitud', capa: ['T'] }).cantidad).toBe(2.5);
  });

  it('con unidades supuestas, lo avisa', () => {
    const d = dibujoCad(leerDxf(dxf([linea('T', 0, 0, 30, 0)])));
    expect(medir(d, { que: 'longitud' }).avisos.join(' ')).toContain('confírmalas con el técnico');
  });

  it('el total es la suma de lo redondeado', () => {
    const d = dibujoCad(
      leerDxf(
        dxf([
          rectangulo('formato', 0, 0, 38.5, 28.3),
          linea('T', 0, 1, 1.004, 1),
          linea('T', 0, 2, 1.004, 2),
          linea('T', 0, 3, 1.004, 3),
        ]),
      ),
    );
    // 3 × 1,004 = 3,012 → 3,01; pero cada línea se escribe como 1,00: el total es 3,00.
    expect(medir(d, { que: 'longitud', capa: ['T'] }).cantidad).toBe(3);
  });
});

describe('inventario', () => {
  it('hojas, capas y bloques', () => {
    const inv = inventario(plano());
    expect(inv.unidades.unidad).toBe('m');
    expect(inv.hojas.map((h) => [h.n, h.titulo[0]])).toEqual([
      [1, 'PLANTA BAJA'],
      [2, 'PLANTA ALTA'],
    ]);
    const ench = inv.bloques.find((b) => b.bloque === 'ENCH16')!;
    expect(ench).toMatchObject({
      n: 5,
      enBloques: 1,
      capas: ['ELEC'],
      porHoja: { 1: 4, 2: 1 },
      tamano: [0.3, 0.2],
    });
    expect(inv.bloques.find((b) => b.bloque === 'A$C12AB')!.sinNombre).toBe(true);
    const sutil = inv.capas.find((c) => c.capa === 'SUTIL')!;
    expect(sutil).toMatchObject({ trazos: 4, cerradas: 4 });
    expect(sutil.area).toBeCloseTo(12 + 5.57 + 1 + 12, 2);
    // El dibujo de los símbolos no engorda la capa: ELEC solo tiene inserciones.
    expect(inv.capas.find((c) => c.capa === 'ELEC')).toMatchObject({
      trazos: 0,
      longitud: 0,
      inserciones: 7,
    });
  });

  it('de una sola hoja', () => {
    const inv = inventario(plano(), { hoja: 2 });
    expect(inv.hojas).toHaveLength(1);
    expect(inv.bloques.find((b) => b.bloque === 'ENCH16')).toMatchObject({
      n: 1,
      porHoja: { 2: 1 },
    });
    expect(inv.capas.find((c) => c.capa === 'SUTIL')!.cerradas).toBe(1);
  });

  it('con tope, dice cuántos se quedan fuera', () => {
    const inv = inventario(plano(), { max: 2 });
    expect(inv.capas).toHaveLength(2);
    expect(inv.capasSinListar).toBeGreaterThan(0);
  });
});

describe('textos', () => {
  it('por lo que contienen, sin acentos ni mayúsculas', () => {
    const r = buscarTextos(plano(), { buscar: 'bano' });
    expect(r.textos.map((t) => t.texto)).toEqual(['BAÑO']);
    expect(r.textos[0]).toMatchObject({ hoja: 1, capa: 'TXT', altura: 0.2 });
  });

  it('los más cercanos a un punto: el rótulo de la leyenda', () => {
    const r = buscarTextos(plano(), { cerca: [30, 20], radio: 2 });
    expect(r.textos[0]).toMatchObject({ texto: 'Base de enchufe 16 A', distancia: 1 });
  });

  it('por hoja y con tope', () => {
    const r = buscarTextos(plano(), { hoja: [1], max: 2 });
    expect(r.textos).toHaveLength(2);
    expect(r.sinListar).toBe(4);
  });
});
