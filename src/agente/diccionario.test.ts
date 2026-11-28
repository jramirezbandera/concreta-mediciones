/* El diccionario de la oficina, de punta a punta: se aprende del plan aprobado
   de una obra, se guarda en su fichero y, en la obra siguiente, propone las
   filas que casan con su plano. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  aprenderDeObra,
  diccionarioVacio,
  idEntrada,
  leerDiccionario,
  loDeLaOficina,
} from '../core/diccionarioOficina';
import { toSerializable, useObraStore } from '../store';
import { dxf, inserto, linea, rectangulo, type EntidadPrueba } from '../test/dxfPrueba';
import { cargarEnStore, editarObra, nuevaObra } from './editar';
import { escribirObra, leerObra } from './fichero';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let dic: string;

const MARCO = rectangulo('formato', 0, 0, 38.5, 28.3);
const BLOQUES = [
  { nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] },
  { nombre: 'LUM60', entidades: [linea('0', 0, 0, 0.6, 0)] },
];
const enchufes = (xs: number[]) => xs.map((x) => inserto('ELEC', 'ENCH16', x, 5));
const estancia = (x: number) => rectangulo('SUP', x, 10, x + 3, 13);

/** Una obra en su carpeta, con su plano y dos partidas. */
function obraCon(nombre: string, ents: EntidadPrueba[]) {
  const dir = join(carpeta, nombre);
  mkdirSync(join(dir, 'planos'), { recursive: true });
  const fichero = join(dir, `${nombre}.mediciones.json`);
  const plano = join(dir, 'planos', 'proyecto.dxf');
  writeFileSync(plano, dxf([MARCO, ...ents], BLOQUES));
  expect(nuevaObra(fichero, nombre).ok).toBe(true);
  const r = editarObra(fichero, [
    { op: 'crear_capitulo', titulo: 'Reforma' },
    { op: 'crear_partida', capitulo: '1', codigo: 'IEL010', titulo: 'Base de enchufe', ud: 'ud' },
    { op: 'crear_partida', capitulo: '1', codigo: 'RSG020', titulo: 'Solado de gres', ud: 'm²' },
  ]);
  expect(r.ok).toBe(true);
  return { fichero, plano };
}

/** El técnico aprueba en la app: aquí, por el store y de vuelta al fichero. */
function aprobar(fichero: string, cuantas?: number): void {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  cargarEnStore(l.data);
  const st = useObraStore.getState();
  const ids = (st.planMedicion?.filas ?? []).map((f) => f.id).slice(0, cuantas);
  st.aprobarFilasPlan({ ids, aprobada: true, expect: { docToken: st.docToken } });
  expect(escribirObra(fichero, toSerializable(useObraStore.getState()), l.sello).ok).toBe(true);
}

type Salida = Record<string, unknown> & { ok: boolean };
const orden = (nombre: string, args: Record<string, unknown>) =>
  ejecutar(nombre, args) as unknown as Salida & {
    entradas: number;
    lista: { entrada: string; que: string; partida: { codigo: string }; veces: number }[];
    aprendidas: { entrada: string; nueva: boolean; cambia?: string }[];
    saltadas: { que: string; motivo: string }[];
    propuestas: {
      entrada: string;
      que: string;
      aprox: number;
      enObra?: string;
      plan_fila: Record<string, unknown>;
    }[];
    sinCasar: number;
    sinEntrada: { bloques: { bloque: string; n: number }[]; capas: { capa: string }[] };
  };

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-dic-'));
  dic = join(carpeta, 'bases', 'diccionario.json');
  olvidarPlanos();
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

describe('lo que es de la oficina', () => {
  it('de la consulta se queda con los bloques y las capas, no con las hojas ni las zonas', () => {
    const m = loDeLaOficina({
      que: 'recuento',
      bloque: ['ENCH16'],
      hoja: [7],
      dentro: [0, 0, 10, 10],
      fuera: [[1, 1, 2, 2]],
    });
    expect(m).toEqual({ que: 'recuento', bloque: ['ENCH16'] });
    expect(loDeLaOficina({ que: 'area', dentro: [0, 0, 1, 1] })).toBeNull();
    // La misma entrada, se escriba como se escriba.
    expect(idEntrada({ que: 'recuento', bloque: ['a', 'B'] })).toBe(
      idEntrada({ que: 'recuento', bloque: ['b', 'A'] }),
    );
    expect(idEntrada({ que: 'recuento', bloque: ['a'] })).not.toBe(
      idEntrada({ que: 'recuento', capa: ['a'] }),
    );
  });

  it('un fichero que no es un diccionario no se lee, y una entrada rota se salta', () => {
    expect(leerDiccionario({ formato: 'otra cosa' }).ok).toBe(false);
    const l = leerDiccionario({
      ...diccionarioVacio(),
      entradas: [
        { que: 'x', mide: { que: 'recuento' }, partida: { codigo: 'A', titulo: 'a', ud: 'ud' } },
        {
          que: 'Enchufes',
          mide: { que: 'recuento', bloque: ['ENCH16'] },
          partida: { codigo: 'A', titulo: 'a', ud: 'ud' },
        },
      ],
    });
    expect(l).toMatchObject({ ok: true, ilegibles: 1 });
    expect(l.ok && l.diccionario.entradas).toHaveLength(1);
  });

  it('la misma obra aprendida dos veces no cuenta dos veces', () => {
    const fila = {
      id: 'f1',
      que: 'Enchufes',
      plano: { nombre: 'p.dxf' },
      consulta: { que: 'recuento' as const, bloque: ['ENCH16'] },
      partidaId: 'p1',
      aprobada: true as const,
    };
    const partidas = {
      c: [
        {
          id: 'p1',
          pos: '1.1',
          code: 'IEL010',
          title: 'Base',
          ud: 'ud',
          precio: 1,
          desc: '',
          med: [],
          items: [],
        },
      ],
    };
    const a = { plan: { filas: [fila] }, partidas, obra: 'Obra A', at: '2026-11-28' };
    const uno = aprenderDeObra(diccionarioVacio(), a);
    const dos = aprenderDeObra(uno.diccionario, a);
    expect(dos.diccionario.entradas[0]).toMatchObject({ veces: 1, obras: ['Obra A'] });
    const tres = aprenderDeObra(dos.diccionario, { ...a, obra: 'Obra B' });
    expect(tres.diccionario.entradas[0]).toMatchObject({ veces: 2, obras: ['Obra A', 'Obra B'] });
  });
});

describe('el diccionario en su fichero', () => {
  it('sin fichero está vacío y lo dice', () => {
    const r = orden('diccionario', { diccionario: dic });
    expect(r).toMatchObject({ ok: true, existe: false, entradas: 0 });
    expect(String(r.mensaje)).toContain('diccionario_aprender');
  });

  it('aprende de las filas aprobadas con partida, y dice las que no entran', () => {
    const a = obraCon('Obra A', [...enchufes([5, 6, 7]), estancia(3), estancia(8)]);
    expect(
      editarObra(a.fichero, [
        {
          op: 'plan_fila',
          que: 'Bases de enchufe',
          plano: a.plano,
          consulta: { que: 'recuento', bloque: 'ENCH16', hoja: [1] },
          partida: '1.1',
          criterio: 'Las dobles cuentan dos',
        },
        {
          op: 'plan_fila',
          que: 'Solado',
          plano: a.plano,
          consulta: { que: 'area', capa: 'SUP' },
          desglose: 'elemento',
          partida: '1.2',
        },
        {
          op: 'plan_fila',
          que: 'Sin partida',
          plano: a.plano,
          consulta: { que: 'longitud', capa: 'ELEC' },
        },
      ]).ok,
    ).toBe(true);

    // Sin aprobar no se aprende nada, ni se crea el fichero.
    const antes = orden('diccionario_aprender', { diccionario: dic, obra: a.fichero });
    expect(antes.aprendidas).toHaveLength(0);
    expect(antes.saltadas).toHaveLength(3);
    expect(existsSync(dic)).toBe(false);

    aprobar(a.fichero);
    const r = orden('diccionario_aprender', { diccionario: dic, obra: a.fichero });
    expect(r).toMatchObject({ ok: true, entradas: 2 });
    expect(r.aprendidas.map((x) => x.nueva)).toEqual([true, true]);
    expect(r.saltadas).toEqual([
      expect.objectContaining({ que: 'Sin partida', motivo: 'no tiene partida' }),
    ]);

    const escrito = JSON.parse(readFileSync(dic, 'utf8'));
    expect(escrito.formato).toBe('concreta-mediciones/diccionario');
    const lista = orden('diccionario', { diccionario: dic }).lista;
    const ench = lista.find((e) => e.que === 'Bases de enchufe')!;
    expect(ench).toMatchObject({
      consulta: { que: 'recuento', bloque: ['ENCH16'] },
      partida: { codigo: 'IEL010', titulo: 'Base de enchufe', ud: 'ud' },
      criterio: 'Las dobles cuentan dos',
      veces: 1,
      obras: ['Obra A'],
    });
  });

  it('en la obra siguiente propone las filas que casan con su plano, listas para el plan', () => {
    const a = obraCon('Obra A', [...enchufes([5, 6, 7]), estancia(3)]);
    editarObra(a.fichero, [
      {
        op: 'plan_fila',
        que: 'Bases de enchufe',
        plano: a.plano,
        consulta: { que: 'recuento', bloque: 'ENCH16' },
        partida: '1.1',
      },
      {
        op: 'plan_fila',
        que: 'Solado',
        plano: a.plano,
        consulta: { que: 'area', capa: 'SUP' },
        partida: '1.2',
      },
    ]);
    aprobar(a.fichero);
    orden('diccionario_aprender', { diccionario: dic, obra: a.fichero });

    // Otra obra: cinco enchufes, una luminaria que el diccionario no conoce, y sin estancias.
    const b = obraCon('Obra B', [...enchufes([4, 5, 6, 7, 8]), inserto('ELEC', 'LUM60', 10, 5)]);
    const r = orden('diccionario', { diccionario: dic, plano: b.plano, obra: b.fichero });
    expect(r.propuestas).toHaveLength(1);
    expect(r.sinCasar).toBe(1);
    const p = r.propuestas[0]!;
    expect(p).toMatchObject({ que: 'Bases de enchufe', aprox: 5, enObra: '1.1' });
    expect(p.plan_fila).toEqual({
      op: 'plan_fila',
      que: 'Bases de enchufe',
      consulta: { que: 'recuento', bloque: ['ENCH16'] },
      plano: b.plano,
      partida: '1.1',
      aprox: 5,
    });
    expect(r.sinEntrada.bloques).toEqual([{ bloque: 'LUM60', n: 1 }]);

    // La operación que da se aplica tal cual, y queda por aprobar.
    expect(editarObra(b.fichero, [p.plan_fila]).ok).toBe(true);
    const plan = ejecutar('plan_medicion', { obra: b.fichero }) as unknown as {
      filas: { que: string; estado: string; aprox: number }[];
    };
    expect(plan.filas).toEqual([
      expect.objectContaining({ que: 'Bases de enchufe', estado: 'sin-aprobar', aprox: 5 }),
    ]);

    // Sin la obra, no sabe si la partida está: no la pone en la fila.
    const sinObra = orden('diccionario', { diccionario: dic, plano: b.plano });
    expect(sinObra.propuestas[0]!.enObra).toBeUndefined();
    expect(sinObra.propuestas[0]!.plan_fila.partida).toBeUndefined();
  });

  it('otra obra pone al día la entrada, y olvidar la quita', () => {
    const a = obraCon('Obra A', enchufes([5]));
    editarObra(a.fichero, [
      {
        op: 'plan_fila',
        que: 'Bases de enchufe',
        plano: a.plano,
        consulta: { que: 'recuento', bloque: 'ENCH16' },
        partida: '1.1',
      },
    ]);
    aprobar(a.fichero);
    orden('diccionario_aprender', { diccionario: dic, obra: a.fichero });

    const b = obraCon('Obra B', enchufes([5]));
    editarObra(b.fichero, [
      { op: 'editar_partida', ref: '1.1', campo: 'codigo', valor: 'IEL099' },
      {
        op: 'plan_fila',
        que: 'Bases de enchufe',
        plano: b.plano,
        consulta: { que: 'recuento', bloque: 'ench16' },
        partida: '1.1',
      },
    ]);
    aprobar(b.fichero);
    const r = orden('diccionario_aprender', { diccionario: dic, obra: b.fichero });
    expect(r.entradas).toBe(1);
    expect(r.aprendidas[0]).toMatchObject({ nueva: false, cambia: 'IEL010 Base de enchufe' });
    const [e] = orden('diccionario', { diccionario: dic }).lista;
    expect(e).toMatchObject({ partida: { codigo: 'IEL099' }, veces: 2 });

    const o = orden('diccionario_olvidar', {
      diccionario: dic,
      entradas: [e!.entrada, 'dnoexiste'],
    });
    expect(o).toMatchObject({ ok: true, entradas: 0, noEstaban: ['dnoexiste'] });
    expect(orden('diccionario', { diccionario: dic }).lista).toHaveLength(0);
  });

  it('no pisa un fichero que no es un diccionario', () => {
    const a = obraCon('Obra A', enchufes([5]));
    mkdirSync(join(carpeta, 'bases'), { recursive: true });
    writeFileSync(dic, JSON.stringify({ otra: 'cosa' }));
    const r = ejecutar('diccionario_aprender', { diccionario: dic, obra: a.fichero });
    expect(r.ok).toBe(false);
    expect(JSON.parse(readFileSync(dic, 'utf8'))).toEqual({ otra: 'cosa' });
  });
});
