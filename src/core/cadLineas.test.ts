/* La consulta de un plano CAD y el paso de una medida a líneas: lo que no
   cubre la prueba de punta a punta (`agente/medirEnPlano.test.ts`). */
import { describe, expect, it } from 'vitest';
import { describirConsulta, leerConsulta, nombreConsulta } from './cadConsulta';
import { leerMedidaCad, prepararLineasCad, type MedidaCad } from './cadLineas';
import { lineParcial } from './medicion';
import { TOPES_CAD, origenCadLegible } from './planoDatos';
import { lineaRetocada } from './planoMedida';
import type { MedForma, MedLine, Partida } from './types';

const medida = (m: Partial<MedidaCad> = {}): MedidaCad => ({
  id: 'm1',
  at: '2026-11-27T10:00:00.000Z',
  plano: { nombre: 'p.dwg', ruta: 'planos/p.dwg', huella: 'a'.repeat(64) },
  unidades: 'm',
  que: 'longitud',
  cantidad: 12.5,
  elementos: 4,
  partes: [{ parte: { por: 'total' }, nombre: '', cantidad: 12.5, elementos: 4, ids: ['1A'] }],
  avisos: [],
  ...m,
});
const partida = (
  medForma: MedForma,
  med: MedLine[] = [],
): Pick<Partida, 'medForma' | 'ud' | 'med' | 'pos'> => ({
  medForma,
  ud: 'm²',
  med,
  pos: '2.1',
});

describe('leerConsulta', () => {
  it('lee lo que vale y ordena las esquinas', () => {
    const r = leerConsulta({
      que: 'area',
      capa: 'SUTIL',
      hoja: [4],
      dentro: [10, 8, 0, 0],
      fuera: [[5, 5, 1, 1]],
      contenedores: ['*'],
      areaMin: 2,
    });
    expect(r).toEqual({
      ok: true,
      consulta: {
        que: 'area',
        capa: ['SUTIL'],
        hoja: [4],
        dentro: [0, 0, 10, 8],
        fuera: [[1, 1, 5, 5]],
        contenedores: 'todos',
        areaMin: 2,
      },
    });
  });

  it.each([
    [{ que: 'volumen' }, '«que» es'],
    [{ que: 'area', bloque: ['X'] }, 'solo vale para el recuento'],
    [{ que: 'recuento', hoja: [1.5] }, '«hoja»'],
    [{ que: 'recuento', dentro: [0, 0, 1] }, '«dentro»'],
    [{ que: 'recuento', max: 5 }, '«max» no es un campo'],
    [{ que: 'area', areaMin: -1 }, '«areaMin»'],
    [{ que: 'recuento', capa: [] }, '«capa»'],
    ['recuento', 'tiene que ser un objeto'],
  ])('rechaza %j', (raw, parte) => {
    const r = leerConsulta(raw);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.mensaje).toContain(parte);
  });

  it('se describe en una línea', () => {
    expect(
      describirConsulta({
        que: 'area',
        capa: ['SUTIL'],
        hoja: [4],
        fuera: [[0, 0, 1, 1]],
        areaMin: 2,
      }),
    ).toBe('Superficie · capa SUTIL · hoja 4 · menos un rectángulo · desde 2 m²');
    expect(nombreConsulta({ que: 'recuento', bloque: ['LUM-*'], capa: ['E-ALUM'] })).toBe(
      'LUM-, E-ALUM',
    );
    expect(nombreConsulta({ que: 'longitud' })).toBe('Longitud');
  });
});

describe('prepararLineasCad', () => {
  const consulta = { que: 'longitud' as const, capa: ['TABIQUE'] };

  it('una longitud en una partida de superficie directa lleva la altura como factor', () => {
    const sin = prepararLineasCad({ medida: medida(), consulta, partida: partida('area') });
    expect(!sin.ok && sin.mensaje).toContain('falta «factor»');
    const r = prepararLineasCad({
      medida: medida(),
      consulta,
      partida: partida('area'),
      factor: 2.7,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const l = r.lineas[0]!;
    expect(l).toMatchObject({ uds: 1, largo: 33.75, expr: { largo: '12,5×2,7' } });
    expect(l.origen).toMatchObject({ factor: 2.7, valores: { largo: 33.75 }, cantidad: 12.5 });
    expect(lineParcial(l)).toBe(33.75);
  });

  describe('la altura de cada planta («alturas»)', () => {
    const porHoja = medida({
      cantidad: 31.58 + 42.09,
      partes: [
        { parte: { por: 'hoja', hoja: 2 }, nombre: 'PLANTA SÓTANO', cantidad: 31.58, elementos: 22 },
        { parte: { por: 'hoja', hoja: 3 }, nombre: 'PLANTA BAJA', cantidad: 42.09, elementos: 31 },
      ],
    });

    it('cada línea lleva la de su hoja: como factor en superficie directa', () => {
      const r = prepararLineasCad({
        medida: porHoja,
        consulta,
        partida: partida('area'),
        alturas: { '2': 2.7, '3': 3.35 },
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.lineas.map((l) => l.expr?.largo)).toEqual(['31,58×2,7', '42,09×3,35']);
      expect(r.lineas.map((l) => l.origen.factor)).toEqual([2.7, 3.35]);
      expect(r.lineas.map(lineParcial)).toEqual([85.27, 141.0]);
    });

    it('y en la anchura en largo × ancho (la altura del paramento)', () => {
      const r = prepararLineasCad({
        medida: porHoja,
        consulta,
        partida: partida('sup'),
        alturas: { '2': 2.7, '3': 3.35 },
      });
      expect(r.ok && r.lineas.map((l) => [l.largo, l.ancho, l.origen.fijas])).toEqual([
        [31.58, 2.7, { ancho: 2.7 }],
        [42.09, 3.35, { ancho: 3.35 }],
      ]);
    });

    it('la que falta toma la general; si no hay, se dice cuál', () => {
      const una = prepararLineasCad({ medida: porHoja, consulta, partida: partida('area'), alturas: { '2': 2.7 } });
      expect(!una.ok && una.mensaje).toContain('falta la altura de la hoja 3');
      const con = prepararLineasCad({
        medida: porHoja,
        consulta,
        partida: partida('area'),
        alturas: { '2': 2.7 },
        factor: 3,
      });
      expect(con.ok && con.lineas.map((l) => l.origen.factor)).toEqual([2.7, 3]);
    });

    it('por zona, con el nombre de la zona', () => {
      const r = prepararLineasCad({
        medida: medida({
          partes: [{ parte: { por: 'zona', zona: 'z1' }, nombre: 'Vivienda A', cantidad: 10, elementos: 3 }],
        }),
        consulta,
        partida: partida('area'),
        alturas: { 'vivienda a': 2.5 },
      });
      expect(r.ok && r.lineas[0]!.origen.factor).toBe(2.5);
    });

    it.each([
      [{ alturas: { '5': 2.7 } }, 'area', '«5», que no sale en la medida'],
      [{}, 'lin', 'no multiplica la longitud por una altura'],
    ])('%j en %s no vale', (o, forma, msg) => {
      const r = prepararLineasCad({
        medida: porHoja,
        consulta,
        partida: partida(forma as MedForma),
        alturas: { '2': 2.7, '3': 3.35 },
        ...o,
      });
      expect(!r.ok && r.mensaje).toContain(msg);
    });

    it('sin desglose por hoja o por zona no sabe de qué planta es cada línea', () => {
      const r = prepararLineasCad({ medida: medida(), consulta, partida: partida('area'), alturas: { '2': 2.7 } });
      expect(!r.ok && r.mensaje).toContain('desglosa por hoja');
    });
  });

  it('en una partida de volumen pide las dos dimensiones que no da el plano', () => {
    const una = prepararLineasCad({
      medida: medida(),
      consulta,
      partida: partida('vol'),
      fijas: { ancho: 0.4 },
    });
    expect(!una.ok && una.mensaje).toContain('falta «alto»');
    const r = prepararLineasCad({
      medida: medida(),
      consulta,
      partida: partida('vol'),
      fijas: { ancho: 0.4, alto: 0.6 },
    });
    expect(r.ok && r.lineas[0]).toMatchObject({ uds: 1, largo: 12.5, ancho: 0.4, alto: 0.6 });
    const factor = prepararLineasCad({
      medida: medida(),
      consulta,
      partida: partida('vol'),
      fijas: { ancho: 0.4, alto: 0.6 },
      factor: 2,
    });
    expect(!factor.ok && factor.mensaje).toContain('«factor» no hace falta');
  });

  it('un recuento en una partida de metros pide la longitud de cada uno', () => {
    const m = medida({
      que: 'recuento',
      cantidad: 6,
      elementos: 6,
      partes: [
        { parte: { por: 'hoja', hoja: 3 }, nombre: 'PLANTA BAJA', cantidad: 6, elementos: 6 },
      ],
    });
    const c = { que: 'recuento' as const, bloque: ['BAJANTE'] };
    const sin = prepararLineasCad({ medida: m, consulta: c, partida: partida('lin') });
    expect(!sin.ok && sin.mensaje).toContain('falta «largo»');
    const r = prepararLineasCad({
      medida: m,
      consulta: c,
      partida: partida('lin'),
      fijas: { largo: 3 },
      comentario: 'Bajantes',
      restar: true,
    });
    expect(r.ok && r.lineas[0]).toMatchObject({
      comment: 'Bajantes · PLANTA BAJA',
      uds: -6,
      largo: 3,
    });
  });

  it('la línea que sale es legible y no está retocada; si se cambia una casilla, sí', () => {
    const r = prepararLineasCad({
      medida: medida(),
      consulta,
      partida: partida('sup'),
      fijas: { ancho: 2.7 },
    });
    if (!r.ok) throw new Error(r.mensaje);
    const l: MedLine = { ...r.lineas[0]!, id: 'l1' };
    expect(origenCadLegible(l.origen)).toBe(true);
    expect(lineaRetocada(l)).toBe(false);
    expect(lineaRetocada({ ...l, largo: 13 })).toBe(true);
    // La altura la dio el técnico, no el plano: cambiarla no es retocar la medida.
    expect(lineaRetocada({ ...l, ancho: 3 })).toBe(false);
    // Un origen de otra versión, o a medias, no se da por bueno.
    expect(origenCadLegible({ ...l.origen, tipo: 'bim' })).toBe(false);
    expect(origenCadLegible({ ...l.origen, parte: { por: 'zona' } })).toBe(false);
  });

  it('demasiadas líneas, o ninguna', () => {
    const muchas = medida({
      partes: Array.from({ length: TOPES_CAD.lineasPorMedicion + 1 }, (_, i) => ({
        parte: { por: 'elemento' as const, id: String(i) },
        nombre: '',
        cantidad: 1,
        elementos: 1,
      })),
    });
    const r = prepararLineasCad({ medida: muchas, consulta, partida: partida('lin') });
    expect(!r.ok && r.mensaje).toContain('el tope es');
    const nada = prepararLineasCad({
      medida: medida({ elementos: 0, cantidad: 0, partes: [] }),
      consulta,
      partida: partida('lin'),
    });
    expect(!nada.ok && nada.mensaje).toContain('no encuentra nada');
  });
});

describe('leerMedidaCad', () => {
  it('copia lo que vale, campo a campo', () => {
    const m = medida({ unidadesDadas: true, avisos: ['uno'] });
    expect(leerMedidaCad({ ...m, sobra: 1 })).toEqual(m);
  });

  it.each([
    ['sin plano', { plano: undefined }],
    ['huella que no es texto', { plano: { nombre: 'p.dwg', huella: 7 } }],
    ['unidades raras', { unidades: 'km' }],
    ['una magnitud que no existe', { que: 'volumen' }],
    ['cantidad negativa', { cantidad: -1 }],
    ['partes que no son una lista', { partes: 'muchas' }],
    [
      'una parte desconocida',
      { partes: [{ parte: { por: 'zona' }, nombre: '', cantidad: 1, elementos: 1 }] },
    ],
    [
      'demasiados ids',
      {
        partes: [
          {
            parte: { por: 'total' },
            nombre: '',
            cantidad: 1,
            elementos: 1,
            ids: Array.from({ length: TOPES_CAD.idsPorLinea + 1 }, () => 'a'),
          },
        ],
      },
    ],
  ])('rechaza una medida con %s', (_n, cambio) => {
    expect(leerMedidaCad({ ...medida(), ...cambio })).toBeNull();
  });
});
