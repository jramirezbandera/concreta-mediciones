/* La línea derivada: las casillas que le tocan, la cadena, los ciclos y lo que
   pasa cuando su partida ya no está. Y el store, que la pone al día solo. */
import { beforeEach, describe, expect, it } from 'vitest';
import { useObraStore } from '../store';
import {
  estadoDerivada,
  origenDerivadaLegible,
  prepararDerivada,
  sincronizarDerivadas,
  type OrigenDerivada,
} from './medDerivada';
import { lineParcial, partidaCantidad } from './medicion';
import type { MedLine, Partida, PartidasMap } from './types';

const partida = (
  id: string,
  ud: string,
  med: Partial<MedLine>[] = [],
  mas: Partial<Partida> = {},
) =>
  ({
    id,
    pos: `1.${id}`,
    code: id.toUpperCase(),
    title: `Partida ${id}`,
    ud,
    precio: 1,
    desc: '',
    items: [],
    med: med.map((l, i) => ({
      id: `${id}-l${i}`,
      comment: '',
      uds: '',
      largo: '',
      ancho: '',
      alto: '',
      ...l,
    })),
    ...mas,
  }) as Partida;

const derivada = (o: Partial<OrigenDerivada> & { partida: string }): Partial<MedLine> => ({
  origen: { tipo: 'derivada', factor: 1, slot: 'uds', ...o },
});

describe('prepararDerivada', () => {
  const partidas: PartidasMap = {
    c1: [
      partida('lum', 'ud', [{ uds: 12 }]),
      partida('cable', 'm'),
      partida('mec', 'ud'),
      partida('tab', 'm²', [{ uds: 1, largo: 50, ancho: 2.7 }]),
      partida('pint', 'm²'),
    ],
  };
  const preparar = (destinoId: string, fuenteId: string, factor: number) =>
    prepararDerivada({ partidas, destinoId, fuenteId, factor });

  it('de una partida que se cuenta: la cantidad en Uds y el factor en la longitud', () => {
    const r = preparar('cable', 'lum', 8);
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.linea).toMatchObject({ uds: 12, largo: 8, ancho: '', alto: '' });
    expect(r.linea.origen).toEqual({
      tipo: 'derivada',
      partida: 'lum',
      factor: 8,
      slot: 'uds',
      slotFactor: 'largo',
    });
    expect(r.linea.comment).toBe('8 m por ud de «Partida lum»');
    expect(lineParcial(r.linea)).toBe(96);
  });

  it('de una que se mide: el factor en Uds y la cantidad en la longitud', () => {
    const r = preparar('pint', 'tab', 2);
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.linea).toMatchObject({ uds: 2, largo: 135 });
    expect(r.linea.origen).toMatchObject({ slot: 'largo', slotFactor: 'uds' });
  });

  it('en una partida de una sola columna van multiplicados en Uds, con su operación', () => {
    const r = preparar('mec', 'lum', 2);
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.linea).toMatchObject({ uds: 24, largo: '', expr: { uds: '12×2' } });
    expect(r.linea.origen.slotFactor).toBeUndefined();
  });

  it('no deja salir de sí misma, ni cerrar un círculo, ni un factor 0', () => {
    expect(preparar('lum', 'lum', 2)).toMatchObject({ ok: false });
    expect(preparar('cable', 'lum', 0)).toMatchObject({ ok: false });
    expect(preparar('cable', 'nada', 1)).toMatchObject({ ok: false });
    const conCable: PartidasMap = {
      c1: [
        partida('lum', 'ud', [{ uds: 12 }]),
        partida('cable', 'm', [derivada({ partida: 'lum', slotFactor: 'largo', factor: 8 })]),
        partida('tubo', 'm', [derivada({ partida: 'cable', slot: 'largo', slotFactor: 'uds' })]),
      ],
    };
    const r = prepararDerivada({
      partidas: conCable,
      destinoId: 'lum',
      fuenteId: 'tubo',
      factor: 1,
    });
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.mensaje).toContain('círculo');
  });
});

describe('sincronizarDerivadas', () => {
  it('sin derivadas, o con todo al día, devuelve el mismo mapa', () => {
    const sin: PartidasMap = { c1: [partida('a', 'ud', [{ uds: 3 }])] };
    expect(sincronizarDerivadas(sin)).toBe(sin);
    const alDia: PartidasMap = {
      c1: [
        partida('a', 'ud', [{ uds: 3 }]),
        partida('b', 'm', [
          { uds: 3, largo: 8, ...derivada({ partida: 'a', factor: 8, slotFactor: 'largo' }) },
        ]),
      ],
    };
    expect(sincronizarDerivadas(alDia)).toBe(alDia);
  });

  it('pone la cantidad nueva y comparte lo que no cambia', () => {
    const a = partida('a', 'ud', [{ uds: 5 }]);
    const otra = partida('z', 'ud', [{ uds: 1 }]);
    const antes: PartidasMap = {
      c1: [
        a,
        partida('b', 'm', [
          { uds: 3, largo: 8, ...derivada({ partida: 'a', factor: 8, slotFactor: 'largo' }) },
          { uds: 1, largo: 4 },
        ]),
      ],
      c2: [otra],
    };
    const tras = sincronizarDerivadas(antes);
    expect(tras).not.toBe(antes);
    expect(tras.c2).toBe(antes.c2);
    expect(tras.c1![0]).toBe(a);
    expect(tras.c1![1]!.med[0]).toMatchObject({ uds: 5, largo: 8 });
    expect(tras.c1![1]!.med[1]).toBe(antes.c1![1]!.med[1]);
    expect(partidaCantidad(tras.c1![1]!)).toBe(44);
  });

  it('en cadena, primero lo de abajo, esté donde esté', () => {
    const tras = sincronizarDerivadas({
      // La que depende de las otras va delante, y en otro capítulo.
      c0: [
        partida('c', 'm', [
          derivada({ partida: 'b', slot: 'largo', slotFactor: 'uds', factor: 2 }),
        ]),
      ],
      c1: [
        partida('b', 'm', [derivada({ partida: 'a', factor: 8, slotFactor: 'largo' })]),
        partida('a', 'ud', [{ uds: 3 }]),
      ],
    });
    expect(partidaCantidad(tras.c1![0]!)).toBe(24);
    expect(tras.c0![0]!.med[0]).toMatchObject({ uds: 2, largo: 24 });
  });

  it('una sola columna: rehace la operación', () => {
    const tras = sincronizarDerivadas({
      c1: [
        partida('a', 'ud', [{ uds: 7 }]),
        partida('b', 'ud', [
          { uds: 24, expr: { uds: '12×2' }, ...derivada({ partida: 'a', factor: 2 }) },
        ]),
      ],
    });
    expect(tras.c1![1]!.med[0]).toMatchObject({ uds: 14, expr: { uds: '7×2' } });
  });

  it('sin su partida, o en un círculo, la línea se queda con sus números', () => {
    const huerfana = {
      uds: 4,
      largo: 2,
      ...derivada({ partida: 'nada', slotFactor: 'largo', factor: 2 }),
    };
    const partidas: PartidasMap = {
      c1: [
        partida('x', 'm', [huerfana]),
        partida('a', 'm', [
          { uds: 9, largo: 1, ...derivada({ partida: 'b', slotFactor: 'largo' }) },
        ]),
        partida('b', 'm', [
          { uds: 5, largo: 1, ...derivada({ partida: 'a', slotFactor: 'largo' }) },
        ]),
      ],
    };
    expect(sincronizarDerivadas(partidas)).toBe(partidas);
    const l = (i: number) => partidas.c1![i]!.med[0] as MedLine & { origen: OrigenDerivada };
    expect(estadoDerivada(partidas, 'x', l(0))).toBe('sin-partida');
    expect(estadoDerivada(partidas, 'a', l(1))).toBe('ciclo');
  });

  it('lo que no se entiende no es una línea derivada', () => {
    expect(origenDerivadaLegible({ tipo: 'derivada', partida: 'a', factor: 0, slot: 'uds' })).toBe(
      false,
    );
    expect(
      origenDerivadaLegible({
        tipo: 'derivada',
        partida: 'a',
        factor: 2,
        slot: 'uds',
        slotFactor: 'uds',
      }),
    ).toBe(false);
    expect(origenDerivadaLegible({ tipo: 'derivada', partida: '', factor: 2, slot: 'uds' })).toBe(
      false,
    );
    expect(origenDerivadaLegible({ tipo: 'cad', partida: 'a', factor: 2, slot: 'uds' })).toBe(
      false,
    );
  });
});

describe('el store las pone al día', () => {
  const st = () => useObraStore.getState();
  const p = (id: string) =>
    Object.values(st().partidas)
      .flat()
      .find((x) => x.id === id)!;
  let lum = '';
  let cable = '';

  beforeEach(() => {
    st().reset();
    lum = st().createPartida('01', null);
    st().editPartidaField('01', lum, 'ud', 'ud');
    st().editPartidaField('01', lum, 'title', 'Luminaria');
    st().addMedLines('01', lum, [{ uds: 12 }]);
    cable = st().createPartida('01', null);
    st().editPartidaField('01', cable, 'ud', 'm');
    const r = st().addDerivadaLine('01', cable, { partida: lum, factor: 8 });
    if (!r.ok) throw new Error(r.mensaje);
  });

  it('cambiar la partida fuente mueve la derivada, en el mismo cambio', () => {
    expect(partidaCantidad(p(cable))).toBe(96);
    st().addMedLines('01', lum, [{ uds: 3 }]);
    expect(p(cable).med[0]).toMatchObject({ uds: 15, largo: 8 });
    expect(partidaCantidad(p(cable))).toBe(120);
    st().editMedLine('01', lum, 0, 'uds', 10);
    expect(partidaCantidad(p(cable))).toBe(104);
    st().deleteMedLine('01', lum, 1);
    expect(partidaCantidad(p(cable))).toBe(80);
  });

  it('escribir el factor en su casilla lo cambia; escribir la cantidad la desvincula', () => {
    st().editMedLine('01', cable, 0, 'largo', 6);
    expect(p(cable).med[0]!.origen).toMatchObject({ factor: 6 });
    st().addMedLines('01', lum, [{ uds: 1 }]);
    expect(partidaCantidad(p(cable))).toBe(78);
    // Un comentario o una casilla suya no la tocan.
    st().editMedLine('01', cable, 0, 'comment', 'Cable por luminaria');
    expect(p(cable).med[0]!.origen).toBeDefined();
    st().editMedLine('01', cable, 0, 'uds', 20);
    expect(p(cable).med[0]!.origen).toBeUndefined();
    expect(p(cable).med[0]).toMatchObject({ uds: 20, largo: 6 });
    st().addMedLines('01', lum, [{ uds: 5 }]);
    expect(partidaCantidad(p(cable))).toBe(120);
  });

  it('borrar la partida fuente deja la línea con sus números', () => {
    st().deletePartida('01', lum);
    expect(p(cable).med[0]).toMatchObject({ uds: 12, largo: 8 });
    const l = p(cable).med[0] as MedLine & { origen: OrigenDerivada };
    expect(estadoDerivada(st().partidas, cable, l)).toBe('sin-partida');
  });

  it('no deja cerrar un círculo', () => {
    const r = st().addDerivadaLine('01', lum, { partida: cable, factor: 1 });
    expect(r.ok).toBe(false);
    expect(p(lum).med).toHaveLength(1);
  });

  it('duplicar la partida se lleva la línea derivada, que sigue a la misma fuente', () => {
    const copia = st().duplicarPartida('01', cable);
    st().addMedLines('01', lum, [{ uds: 1 }]);
    expect(partidaCantidad(p(copia))).toBe(104);
    expect(partidaCantidad(p(cable))).toBe(104);
  });
});
