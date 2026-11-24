/* El asistente busca en las bases de referencia (ai/referencia) y copia lo
   encontrado (copiar_referencia en el executor). La base se inyecta como fuente
   estática: tres partidas al estilo del BCCA. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../core/refdata', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/refdata')>();
  const BASE = {
    id: 'base-test',
    kind: 'base',
    name: 'BCCA de prueba',
    org: 'Test',
    chapters: [
      {
        id: 'u',
        code: '1',
        title: 'Precios Unitarios',
        children: [
          {
            id: 'u.1',
            code: '1.1',
            title: 'DEMOLICIONES',
            children: [{ id: 'u.1.1', code: '1.1.1', title: 'Huecos' }],
          },
        ],
      },
    ],
    partidas: {
      u: [
        {
          id: 'b1',
          sub: 'u.1.1',
          pos: '1.1.1.1',
          code: '01ALH00005',
          title: 'DEMOLICIÓN DE DOBLE TABIQUE A LA CAPUCHINA',
          ud: 'm2',
          precio: 13.25,
          desc: 'Demolición de doble tabique a la capuchina, con medios manuales, incluso limpieza y retirada de escombros.',
          items: [
            {
              code: 'TO02100',
              type: 'MO',
              cantidad: 0.5,
              desc: 'Peón ordinario',
              ud: 'h',
              precio: 20,
            },
          ],
        },
        {
          id: 'b2',
          sub: 'u.1.1',
          pos: '1.1.1.2',
          code: '01ALH00003',
          title: 'DEMOLICIÓN DE MURO DE L/H CON M. MANUALES',
          ud: 'm3',
          precio: 108.98,
          desc: 'Demolición de muro de ladrillo hueco.',
          items: [],
        },
        {
          id: 'b3',
          sub: 'u.1',
          pos: '1.1.2',
          code: '01EEE00001',
          title: 'DEMOLICIÓN CON EXPLOSIVOS',
          ud: 'm3',
          precio: 5,
          desc: '',
          items: [],
        },
      ],
    },
  };
  return { ...actual, REF_SOURCES: [BASE] };
});

import {
  buscarEnIndices,
  buscarReferencia,
  indexarFuente,
  olvidarFuentes,
  terminos,
  textoBusqueda,
} from './referencia';
import { REF_SOURCES } from '../core/refdata';
import { parseChatEnvelope } from './validate';
import { currentSeal, planTurn } from './executor';
import { blankObraData, useObraStore } from '../store';
import { useSessionStore } from '../persist';

const FUENTE = { id: 'base-test', name: 'BCCA de prueba', kind: 'base' as const, version: 'fija' };

beforeEach(() => {
  olvidarFuentes();
  useSessionStore.getState().setReadonly(false);
  useObraStore.setState({
    ...blankObraData(),
    chapters: [
      { id: 'c1', code: '1', title: 'Demoliciones', children: [] },
      { id: 'c2', code: '2', title: 'Albañilería', children: [] },
    ],
    partidas: { c1: [], c2: [] },
    active: 'c1',
  });
});

describe('terminos', () => {
  it('quita tildes, vacías y plurales', () => {
    expect(terminos('Demolición de los muros a la capuchina')).toEqual([
      'demolicion',
      'muro',
      'capuchina',
    ]);
  });
});

describe('buscarEnIndices', () => {
  const ix = () => [indexarFuente(FUENTE, REF_SOURCES[0]!)];

  it('casa sin tildes y con la ruta de la base', () => {
    const [a] = buscarEnIndices(ix(), 'capuchina');
    expect(a!.entrada.code).toBe('01ALH00005');
    expect(a!.entrada.ruta).toBe('Precios Unitarios › DEMOLICIONES › Huecos');
  });

  it('si ninguna casa con todas las palabras, da las que fallan en una', () => {
    // «muro» no sale en la de la capuchina, pero «demolición» y «capuchina» sí.
    const r = buscarEnIndices(ix(), 'demolición muro capuchina');
    expect(r.map((a) => a.entrada.code)).toContain('01ALH00005');
    expect(r[0]!.casan).toBe(2);
  });

  it('si alguna casa con todas, solo esas', () => {
    const r = buscarEnIndices(ix(), 'demolicion muro');
    expect(r.map((a) => a.entrada.code)).toEqual(['01ALH00003']);
  });
});

describe('buscarReferencia', () => {
  it('numera los resultados y no repite una partida entre consultas', async () => {
    const b = await buscarReferencia(['capuchina', 'doble tabique'], 5);
    expect(b.fuentes).toHaveLength(1);
    expect(b.resultados.map((r) => r.id)).toEqual(['R5']);
    expect(b.consultas[1]!.ids).toEqual(['R5']);
    expect(b.resultados[0]!.partida.items).toHaveLength(1); // la partida entera, para copiarla
    const txt = textoBusqueda(b);
    expect(txt).toContain(
      'R5 · BCCA de prueba · 01ALH00005 · DEMOLICIÓN DE DOBLE TABIQUE A LA CAPUCHINA · m2 · 13,25',
    );
    expect(txt).toContain('Precios Unitarios › DEMOLICIONES › Huecos');
  });

  it('una consulta sin aciertos lo dice', async () => {
    const b = await buscarReferencia(['alicatado'], 1);
    expect(b.resultados).toHaveLength(0);
    expect(textoBusqueda(b)).toContain('«alicatado»: sin resultados');
  });
});

describe('ops de referencia', () => {
  it('validate: buscar_referencia exige consulta; copiar_referencia, ref', () => {
    const env = parseChatEnvelope({
      reply: 'Busco',
      ops: [
        { op: 'buscar_referencia', consulta: 'capuchina' },
        { op: 'buscar_referencia', consulta: null },
        { op: 'copiar_referencia', ref: 'R1', capitulo: '2' },
      ],
    });
    expect(env.ops).toEqual([
      { op: 'buscar_referencia', consulta: 'capuchina' },
      { op: 'copiar_referencia', ref: 'R1', capitulo: '2' },
    ]);
    expect(env.discarded[0]!.reason).toMatch(/consulta/);
  });

  it('copiar_referencia copia la partida con su descompuesto y el chip BASE', async () => {
    const b = await buscarReferencia(['capuchina'], 1);
    const res = planTurn(
      [{ op: 'copiar_referencia', ref: 'r1', capitulo: '2' }],
      currentSeal(),
      new Map(b.resultados.map((r) => [r.id, r])),
    );
    expect(res.applied).toHaveLength(1);
    expect(res.applied[0]!.label).toMatch(/2\.1/);
    const [p] = useObraStore.getState().partidas.c2!;
    expect(p!.code).toBe('01ALH00005');
    expect(p!.precio).toBe(13.25);
    expect(p!.items.map((i) => i.code)).toEqual(['TO02100']);
    expect(p!.fromBase).toBe(true);
    expect(p!.baseSource).toBe('BCCA de prueba');
    expect(useObraStore.getState().recursos.TO02100).toBeTruthy();
  });

  it('copiar_referencia con un id que no hay → no encontrada, sin tocar la obra', () => {
    const res = planTurn([{ op: 'copiar_referencia', ref: 'R9' }], currentSeal());
    expect(res.notFound[0]!.reason).toMatch(/buscar_referencia/);
    expect(useObraStore.getState().partidas.c1).toHaveLength(0);
  });
});
