/* De dónde sale el precio de una partida: lo guardado, lo que se deduce y lo
   que pesa cada fuente en el presupuesto. */
import { describe, expect, it } from 'vitest';
import {
  fuenteDePrecio,
  fuenteTrasRecalcular,
  leerFuentePrecio,
  repartoPorFuente,
  sinFuente,
  textoFuente,
} from './precioFuente';
import type { Banco, Partida } from './types';

const banco: Banco = { O01: { type: 'MO', desc: 'Peón', ud: 'h', precio: 20 } };
const partida = (p: Partial<Partida>): Partida => ({
  id: 'p',
  pos: '1.1',
  code: 'P001',
  title: 'Partida',
  ud: 'm²',
  precio: 10,
  desc: '',
  med: [],
  items: [],
  ...p,
});
const peon = [{ code: 'O01', type: 'MO' as const, cantidad: 0.5 }];

describe('fuenteDePrecio', () => {
  it('lo guardado manda', () => {
    const p = partida({ precioFuente: { tipo: 'oferta', de: 'Pladur SL' }, items: peon });
    expect(fuenteDePrecio(p, banco)).toEqual({ tipo: 'oferta', de: 'Pladur SL' });
  });

  it('sin nada guardado se deduce: descompuesto propio, a mano o de base', () => {
    expect(fuenteDePrecio(partida({ items: peon }), banco)).toEqual({ tipo: 'descompuesto' });
    expect(fuenteDePrecio(partida({ items: peon, precio: 12 }), banco)).toEqual({ tipo: 'mano' });
    expect(fuenteDePrecio(partida({}), banco)).toEqual({ tipo: 'mano' });
    // Una partida de antes de la v15 copiada de una base.
    expect(fuenteDePrecio(partida({ baseSource: 'BCCA 2023' }), banco)).toEqual({
      tipo: 'base',
      de: 'BCCA 2023',
    });
  });

  it('sin precio no hay fuente que valga', () => {
    const p = partida({ precio: 0, precioFuente: { tipo: 'base', de: 'BCCA' } });
    expect(fuenteDePrecio(p, banco)).toEqual({ tipo: 'sin-precio' });
  });

  it('lo guardado que no se entiende es como si no estuviera', () => {
    expect(leerFuentePrecio({ tipo: 'descompuesto' })).toBeNull();
    expect(leerFuentePrecio('base')).toBeNull();
    expect(leerFuentePrecio({ tipo: 'mano', de: '  ' })).toEqual({ tipo: 'mano' });
    expect(leerFuentePrecio({ tipo: 'mano', de: 7 })).toEqual({ tipo: 'mano' });
    const rara = partida({ precioFuente: { tipo: 'inventada' } as never });
    expect(fuenteDePrecio(rara, banco)).toEqual({ tipo: 'mano' });
  });

  it('a mano o de oferta sin decir de dónde: sin fuente', () => {
    expect(sinFuente({ tipo: 'mano' })).toBe(true);
    expect(sinFuente({ tipo: 'oferta' })).toBe(true);
    expect(sinFuente({ tipo: 'mano', de: 'el promotor' })).toBe(false);
    expect(sinFuente({ tipo: 'base' })).toBe(false);
    expect(textoFuente({ tipo: 'mano' })).toBe('A mano, sin decir de dónde');
    expect(textoFuente({ tipo: 'adaptada', de: 'BCCA 2023' })).toBe(
      'Adaptada de una base · BCCA 2023',
    );
  });
});

describe('fuenteTrasRecalcular', () => {
  it('lo que vino de una base pasa a adaptada, y conserva de cuál', () => {
    const p = partida({ precioFuente: { tipo: 'base', de: 'BCCA 2023' } });
    fuenteTrasRecalcular(p);
    expect(p.precioFuente).toEqual({ tipo: 'adaptada', de: 'BCCA 2023' });
    const vieja = partida({ baseSource: 'Extremadura' });
    fuenteTrasRecalcular(vieja);
    expect(vieja.precioFuente).toEqual({ tipo: 'adaptada', de: 'Extremadura' });
    // De base, con un precio de oferta encima, y ahora sale de su descompuesto.
    const oferta = partida({
      baseSource: 'BCCA 2023',
      precioFuente: { tipo: 'oferta', de: 'Ruiz' },
    });
    fuenteTrasRecalcular(oferta);
    expect(oferta.precioFuente).toEqual({ tipo: 'adaptada', de: 'BCCA 2023' });
  });

  it('lo que era a mano y ahora sale de su descompuesto deja de serlo', () => {
    const p = partida({ precioFuente: { tipo: 'mano', de: 'el promotor' } });
    fuenteTrasRecalcular(p);
    expect(p.precioFuente).toBeUndefined();
  });
});

describe('repartoPorFuente', () => {
  it('suma el importe de las partidas de cada fuente y da su parte', () => {
    const chapters = [{ id: 'c1', code: '1', title: 'Uno' }];
    const partidas = {
      c1: [
        partida({ id: 'a', precio: 10, cantidad: 30, precioFuente: { tipo: 'base', de: 'BCCA' } }),
        partida({ id: 'b', precio: 10, cantidad: 10, items: peon }),
        partida({ id: 'c', precio: 0, cantidad: 5 }),
      ],
      // Una lista sin capítulo no cuenta: tampoco cuenta en el presupuesto.
      huerfana: [partida({ id: 'd', precio: 100, cantidad: 100 })],
    };
    expect(repartoPorFuente(chapters, partidas, banco, 1)).toEqual([
      { tipo: 'base', partidas: 1, importe: 30000, pct: 75 },
      { tipo: 'descompuesto', partidas: 1, importe: 10000, pct: 25 },
      { tipo: 'sin-precio', partidas: 1, importe: 0, pct: 0 },
    ]);
  });
});
