/* Lo que el visor le pide a un dibujo CAD para medir sin dibujar (C1): el imán a
   sus entidades, qué hay bajo un clic y la consulta que sale de ello. */
import { describe, expect, it } from 'vitest';
import { leerConsulta } from '../../core/cadConsulta';
import type { Punto } from '../../core/types';
import {
  arco,
  circulo,
  dxf,
  inserto,
  linea,
  rectangulo,
  sombreado,
  texto,
} from '../../test/dxfPrueba';
import { abrirCad } from './cadDoc';
import {
  consultaDe,
  desgloseDe,
  elegir,
  fijasPara,
  igualesInicial,
  queInicial,
  quesDe,
  textoMedida,
} from './igualesCad';

/* Una hoja A3 a 1:100, en metros. */
const K = (1000 * 72) / 25.4 / 100;
const pg = (x: number, y: number): Punto => [x * K, y * K];
const m = (p: Punto): [number, number] => [p[0] / K, p[1] / K];
/** Medio metro, en puntos de página: el radio del imán en estas pruebas. */
const R = 0.5 * K;

const HOJA = rectangulo('formato', 0, 0, 38.5, 28.3);
const ENCHUFE = { nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0), circulo('0', 0.15, 0, 0.1)] };

function doc(ents: Parameters<typeof dxf>[0], bloques: Parameters<typeof dxf>[1] = []) {
  return abrirCad(dxf([HOJA, ...ents], bloques).buffer as ArrayBuffer);
}

describe('el imán', () => {
  const d = doc([
    linea('TABIQUE', 2, 2, 12, 2),
    linea('TABIQUE', 7, 0.5, 7, 6),
    circulo('PILAR', 20, 10, 1),
    arco('PUERTA', 30, 10, 2, 0, 90),
    linea('OCULTA', 2, 20, 12, 20),
  ]);
  const en = (x: number, y: number, r = R) => {
    const e = d.iman(1, pg(x, y), r);
    return e ? { tipo: e.tipo, p: m(e.p).map((v) => Math.round(v * 1000) / 1000) } : null;
  };

  it('engancha al extremo de una línea', () => {
    expect(en(2.2, 2.15)).toEqual({ tipo: 'extremo', p: [2, 2] });
    expect(en(11.9, 1.8)).toEqual({ tipo: 'extremo', p: [12, 2] });
  });

  it('al cruce de dos trazos y al punto medio de una recta', () => {
    expect(en(7.1, 2.1)).toEqual({ tipo: 'cruce', p: [7, 2] });
    // El medio de la vertical (7, 3,25) queda lejos del cruce.
    expect(en(7.1, 3.3)).toEqual({ tipo: 'medio', p: [7, 3.25] });
  });

  it('al centro de un círculo y a sus cuadrantes; al medio de un arco', () => {
    expect(en(20.1, 10.1)).toEqual({ tipo: 'centro', p: [20, 10] });
    expect(en(21.1, 10.1)).toEqual({ tipo: 'extremo', p: [21, 10] });
    const medio = en(30 + 2 * Math.SQRT1_2, 10 + 2 * Math.SQRT1_2, 0.2 * K);
    expect(medio?.tipo).toBe('medio');
  });

  it('si no hay un punto mejor, al trazo más cercano; y lejos de todo, a nada', () => {
    expect(en(4.4, 2.2, 0.3 * K)).toEqual({ tipo: 'cerca', p: [4.4, 2] });
    expect(en(16, 16)).toBeNull();
    expect(d.iman(9, pg(2, 2), R)).toBeNull();
  });

  it('lo de una capa oculta no engancha', () => {
    expect(en(2.1, 20.1)).toEqual({ tipo: 'extremo', p: [2, 20] });
    d.ocultar(new Set(['OCULTA']));
    expect(en(2.1, 20.1)).toBeNull();
    expect(en(2.1, 2.1)?.tipo).toBe('extremo');
  });
});

describe('lo que hay bajo un clic', () => {
  const PLANTA = {
    nombre: 'PLANTA',
    entidades: [linea('MUROS', 0, 0, 12, 0), inserto('ELEC', 'ENCH16', 3, 3)],
  };
  const d = doc(
    [
      linea('TABIQUE', 2, 2, 12, 2),
      // El muro en el que están los enchufes: pasa por en medio de ellos.
      linea('MUROS', 4, 5, 10, 5),
      rectangulo('SUP', 3, 10, 7, 13),
      inserto('ELEC', 'ENCH16', 5, 5),
      inserto('ELEC', 'ENCH16', 6, 5),
      inserto('FONT', 'ENCH16', 9, 5),
      // Una planta entera pegada como bloque, con sus muros y un enchufe.
      inserto('0', 'PLANTA', 20, 15),
    ],
    [ENCHUFE, PLANTA],
  );

  it('un símbolo es su bloque, aunque se pinche una de sus líneas o el muro que lo cruza', () => {
    const enchufe = { clase: 'bloque', bloque: 'ENCH16', capa: 'ELEC', contenedor: '' };
    expect(d.elementoEn(1, pg(5.2, 5.02), R)).toMatchObject(enchufe);
    // De cerca (un radio de 2 cm), justo sobre el muro, dentro del símbolo.
    expect(d.elementoEn(1, pg(5.15, 5), 0.02 * K)).toMatchObject(enchufe);
    // El muro, en un tramo sin símbolo; de cerca, tampoco vale pinchar al lado del símbolo.
    expect(d.elementoEn(1, pg(7.5, 5), 0.02 * K)).toMatchObject({ clase: 'trazo', capa: 'MUROS' });
    expect(d.elementoEn(1, pg(5.15, 5.2), 0.02 * K)).toBeNull();
  });

  it('una línea es un trazo de su capa; un rectángulo, uno que cierra', () => {
    expect(d.elementoEn(1, pg(8, 2.1), R)).toMatchObject({ clase: 'trazo', capa: 'TABIQUE', cerrada: false });
    expect(d.elementoEn(1, pg(3.05, 11), R)).toMatchObject({ clase: 'trazo', capa: 'SUP', cerrada: true });
    expect(d.elementoEn(1, pg(30, 25), R)).toBeNull();
  });

  it('lo de dentro de una planta pegada como bloque lleva su contenedor', () => {
    // El muro de la planta: una línea, no el bloque entero.
    expect(d.elementoEn(1, pg(26, 15.1), R)).toMatchObject({
      clase: 'trazo',
      capa: 'MUROS',
      contenedor: 'PLANTA',
    });
    // Y su enchufe, el símbolo.
    expect(d.elementoEn(1, pg(23.1, 18), R)).toMatchObject({
      clase: 'bloque',
      bloque: 'ENCH16',
      contenedor: 'PLANTA',
    });
  });

  it('contar iguales: todos los del bloque, o solo los de su capa, en la hoja o en una zona', () => {
    const el = d.elementoEn(1, pg(5.2, 5), R)!;
    const e0 = elegir(igualesInicial(true), el, 'ud');
    expect(e0.op.que).toBe('recuento');
    expect(e0.texto).toBe('ENCH16');
    const consulta = (op = e0.op, dentro: Parameters<typeof consultaDe>[3] = null) => {
      const l = leerConsulta(consultaDe(el, op, d.hoja(1), dentro));
      if (!l.ok) throw new Error(l.mensaje);
      return l.consulta;
    };
    expect(consulta()).toEqual({ que: 'recuento', bloque: ['ENCH16'], hoja: [1] });
    const todos = d.medir(consulta(), desgloseDe(e0.op, true));
    // Los tres sueltos; el de dentro de la planta no se cuenta, y se dice.
    expect(todos).toMatchObject({ que: 'recuento', cantidad: 3, elementos: 3, desglose: 'total' });
    expect(todos.ids).toHaveLength(3);
    expect(todos.enBloques).toEqual({ elementos: 1, nombres: ['PLANTA'] });
    expect(textoMedida(todos, el)).toBe('3 × ENCH16');

    const capa = { ...e0.op, soloCapa: true };
    expect(d.medir(consulta(capa), 'total').cantidad).toBe(2);
    const zona = { ...e0.op, ambito: 'zona' as const };
    const dentro = d.cajaDibujo(1, pg(5.5, 4), pg(10, 6));
    expect(dentro.map((v) => Math.round(v * 100) / 100)).toEqual([5.5, 4, 10, 6]);
    expect(d.medir(consulta(zona, dentro), 'total').cantidad).toBe(2);
    // Pinchado dentro de la planta, cuentan también los de dentro de ella.
    const dentroPlanta = d.elementoEn(1, pg(23.1, 18), R)!;
    const q = leerConsulta(consultaDe(dentroPlanta, e0.op, 1, null));
    expect(q.ok && q.consulta.contenedores).toEqual(['PLANTA']);
    expect(q.ok && d.medir(q.consulta, 'total').cantidad).toBe(4);
  });

  it('longitud por selección: lo que miden las líneas de la capa', () => {
    const el = d.elementoEn(1, pg(8, 2.1), R)!;
    expect(quesDe(el)).toEqual(['longitud']);
    const e0 = elegir(igualesInicial(true), el, 'lin');
    expect(e0.op.que).toBe('longitud');
    const l = leerConsulta(consultaDe(el, e0.op, 1, null));
    expect(l.ok && l.consulta).toEqual({ que: 'longitud', capa: ['TABIQUE'], hoja: [1] });
    const med = d.medir((l as { consulta: Parameters<typeof d.medir>[0] }).consulta, 'total');
    expect(med).toMatchObject({ cantidad: 10, elementos: 1, unidades: 'm' });
    expect(textoMedida(med, el)).toBe('10,00 m · 1 tramo de TABIQUE');
  });

  it('un recinto: su superficie si la partida la admite, una línea por recinto', () => {
    const el = d.elementoEn(1, pg(3.05, 11), R)!;
    expect(quesDe(el)).toEqual(['longitud', 'area', 'perimetro']);
    expect(queInicial(el, 'area')).toBe('area');
    expect(queInicial(el, 'sup')).toBe('area');
    expect(queInicial(el, 'lin')).toBe('area'); // en metros, sería su contorno: lo dice al preparar
    expect(queInicial(el, 'ud')).toBe('longitud');
    const op = { ...igualesInicial(true).op, que: 'area' as const };
    expect(desgloseDe(op, true)).toBe('elemento');
    expect(desgloseDe({ ...op, porElemento: false }, true)).toBe('total');
    expect(desgloseDe({ ...op, que: 'longitud', ambito: 'todo' }, true)).toBe('hoja');
    expect(desgloseDe({ ...op, que: 'longitud', ambito: 'todo' }, false)).toBe('total');
    const l = leerConsulta(consultaDe(el, op, 1, null));
    const med = d.medir((l as { consulta: Parameters<typeof d.medir>[0] }).consulta, 'elemento');
    expect(med).toMatchObject({ que: 'area', cantidad: 12, elementos: 1, desglose: 'elemento' });
    expect(med.partes[0]).toMatchObject({ parte: { por: 'elemento' }, cantidad: 12 });
  });

  it('un sombreado: se pincha por dentro y cuenta con los recintos de su capa', () => {
    // Un recinto de falso techo dibujado y sombreado, y un baño solo sombreado.
    const t = doc([
      rectangulo('FT', 2, 2, 6, 5),
      sombreado('FT', [{ poli: [[2, 2], [6, 2], [6, 5], [2, 5]] }]),
      sombreado('FT', [{ poli: [[10, 2], [12, 2], [12, 4], [10, 4]] }]),
    ]);
    // En el borde común gana el recinto; dentro del baño, lejos de toda línea, el sombreado.
    expect(t.elementoEn(1, pg(4, 2.05), R)).toMatchObject({ clase: 'trazo', capaConSombreados: true });
    expect(t.elementoEn(1, pg(4, 2.05), R)!.sombreado).toBeUndefined();
    const el = t.elementoEn(1, pg(11, 3), R)!;
    expect(el).toMatchObject({ clase: 'trazo', capa: 'FT', cerrada: true, sombreado: true });
    expect(quesDe(el)).toEqual(['area', 'perimetro']);
    const e0 = elegir(igualesInicial(true), el, 'sup');
    expect(e0.op).toMatchObject({ que: 'area', sombreados: true });
    const l = leerConsulta(consultaDe(el, e0.op, 1, null));
    expect(l.ok && l.consulta).toEqual({
      que: 'area',
      capa: ['FT'],
      sombreados: 'tambien',
      patron: ['SOLID'],
      hoja: [1],
    });
    const med = t.medir((l as { consulta: Parameters<typeof t.medir>[0] }).consulta, 'total');
    expect(med).toMatchObject({ cantidad: 16, elementos: 2 });
    // Pinchado el recinto, también cuentan (su capa tiene sombreados); sin la casilla, no.
    const rec = t.elementoEn(1, pg(4, 2.05), R)!;
    const op = elegir(igualesInicial(true), rec, 'sup').op;
    expect(op.sombreados).toBe(true);
    const sin = leerConsulta(consultaDe(rec, { ...op, sombreados: false }, 1, null));
    expect(sin.ok && t.medir(sin.consulta, 'total').cantidad).toBe(12);
    // Lo pinchado, si es un sombreado, cuenta siempre.
    const siempre = leerConsulta(consultaDe(el, { ...e0.op, sombreados: false }, 1, null));
    expect(siempre.ok && siempre.consulta.sombreados).toBe('tambien');
  });

  it('lo contado por rótulo sale marcado en su punto', () => {
    const t = doc([texto('CARP', 4, 6, 0.2, 'P2'), texto('CARP', 8, 6, 0.2, 'P2'), texto('CARP', 8, 9, 0.2, 'P3')]);
    const med = t.medir({ que: 'recuento', texto: ['P2'], hoja: [1] }, 'total');
    expect(med).toMatchObject({ cantidad: 2, elementos: 2 });
    const [marca] = t.marcas(med.ids);
    expect(marca!.pagina).toBe(1);
    expect(marca!.puntos.map(m).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
      [4, 6],
      [8, 6],
    ]);
  });

  it('lo de una capa oculta no se pincha', () => {
    d.ocultar(new Set(['TABIQUE']));
    expect(d.elementoEn(1, pg(8, 2.1), R)).toBeNull();
    d.ocultar(new Set());
    expect(d.elementoEn(1, pg(8, 2.1), R)).not.toBeNull();
  });
});

describe('las unidades y las dimensiones fijas', () => {
  it('sin unidades seguras, salen de la escala de la página', () => {
    // Sin marcos ni cotas: 10 000 unidades que podrían ser milímetros.
    const d = abrirCad(dxf([linea('A', 0, 0, 10000, 0), linea('A', 0, 0, 0, 5000)]).buffer as ArrayBuffer);
    expect(d.unidades().seguro).toBe(false);
    expect(d.hoja(1)).toBeNull();
    // Con la página calibrada a mano, el visor le dice en qué unidades medir.
    const medida = (unidad: 'mm' | 'cm') =>
      d.medir({ que: 'longitud', capa: ['A'] }, 'total', unidad).cantidad;
    expect(medida('mm')).toBe(15);
    expect(medida('cm')).toBe(150);
  });

  it('la unidad que da una escala: metros, centímetros o milímetros, o ninguna', () => {
    const d = doc([texto('TXT', 30, 2, 0.5, 'PLANTA')]);
    const mPorPunto = 100 / (72 / 0.0254); // a 1:100, en metros
    expect(d.unidadDe(1, mPorPunto)).toBe('m');
    expect(d.unidadDe(1, mPorPunto * 1.01)).toBe('m');
    expect(d.unidadDe(1, mPorPunto / 100)).toBe('cm');
    expect(d.unidadDe(1, mPorPunto / 1000)).toBe('mm');
    expect(d.unidadDe(1, mPorPunto * 0.5)).toBeNull();
  });

  it('de las fijas tecleadas, solo las que usa la medida en esa partida', () => {
    const fijas = { largo: { value: 2.5 }, ancho: { value: 0.1 }, alto: { value: 3 } };
    const p = (ud: string, medForma?: 'area' | 'vol') => ({ ud, med: [], ...(medForma ? { medForma } : {}) });
    // Recuento en metros: unidades × largo.
    expect(fijasPara('recuento', p('m'), fijas, 2.7)).toEqual({ fijas: { largo: 2.5 } });
    // Longitud en superficie directa: la altura multiplica.
    expect(fijasPara('longitud', p('m²', 'area'), fijas, 2.7)).toEqual({ fijas: {}, factor: 2.7 });
    // Longitud en volumen: ancho y alto.
    expect(fijasPara('longitud', p('m³', 'vol'), fijas, 2.7)).toEqual({ fijas: { ancho: 0.1, alto: 3 } });
    // Superficie en metros cuadrados por largo × ancho: pasa a superficie directa, sin fijas.
    expect(fijasPara('area', p('m²'), fijas, undefined)).toEqual({ fijas: {} });
    // Lo que no encaja: nada.
    expect(fijasPara('longitud', p('ud'), fijas, undefined)).toEqual({ fijas: {} });
  });
});
