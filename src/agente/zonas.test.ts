/* Las zonas con nombre (v17), en el agente: se marcan con `zona`, se nombran
   en una consulta en vez de dar su rectángulo, reparten una medida en una
   línea por zona y `remedir` las repite. Con un DXF de verdad en disco. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describirConsulta } from '../core/cadConsulta';
import { origenCadLegible } from '../core/planoDatos';
import {
  apartarZonasIlegibles,
  leerZona,
  partesPorZona,
  resolverZona,
  type Zona,
} from '../core/zonas';
import { SCHEMA_VERSION, fromSerializable, toSerializable, useObraStore } from '../store';
import { dxf, inserto, linea, rectangulo, type EntidadPrueba } from '../test/dxfPrueba';
import { leerEntrada, repetirCadena } from './diario';
import { cargarEnStore, editarObra, nuevaObra } from './editar';
import { carpetaDiario, escribirObra, leerObra } from './fichero';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let fichero: string;
let plano: string;

/* Dos hojas. En la 1, dos viviendas: la A (x de 2 a 18) con tres enchufes y la
   B (x de 20 a 36) con dos; y uno en la leyenda (x 37). En la 2, uno más. */
const BASE: EntidadPrueba[] = [
  rectangulo('formato', 0, 0, 38.5, 28.3),
  rectangulo('formato', 50, 0, 88.5, 28.3),
  ...[4, 8, 12].map((x) => inserto('ELEC', 'ENCH16', x, 5)),
  ...[24, 30].map((x) => inserto('ELEC', 'ENCH16', x, 5)),
  inserto('ELEC', 'ENCH16', 37, 25),
  inserto('ELEC', 'ENCH16', 60, 5),
];
const BLOQUES = [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }];
const escribirPlano = (ents: EntidadPrueba[] = BASE) => writeFileSync(plano, dxf(ents, BLOQUES));

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-zonas-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'planos'));
  plano = join(carpeta, 'planos', 'proyecto.dxf');
  olvidarPlanos();
  escribirPlano();
  expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
  expect(
    editarObra(fichero, [
      { op: 'crear_capitulo', titulo: 'Electricidad' },
      { op: 'crear_partida', capitulo: '1', titulo: 'Base de enchufe', ud: 'ud' },
    ]).ok,
  ).toBe(true);
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const obra = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return l;
};
const zonas = () => obra().data.zonas ?? [];
const lineas = () =>
  Object.values(obra().data.partidas)
    .flat()
    .find((p) => p.pos === '1.1')!.med;
function editar(ops: unknown[]) {
  const r = editarObra(fichero, ops);
  if (!r.ok) throw new Error(r.mensaje);
  return r.recibos;
}
const marcar = () =>
  editar([
    { op: 'zona', nombre: 'Vivienda A', plano, caja: [18, 1, 2, 20] },
    { op: 'zona', nombre: 'Vivienda B', plano, caja: [20, 1, 36, 20] },
  ]);

describe('marcar zonas', () => {
  it('sube el esquema a la 17; una zona es un rectángulo del dibujo con nombre, en su hoja', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(17);
    const r = marcar();
    expect(r[0]!.label).toBe('Zona «Vivienda A»');
    expect(r[0]!.detail).toContain('hoja 1 de proyecto.dxf');
    expect(zonas()).toEqual([
      {
        id: expect.stringMatching(/^z[0-9a-f]{8}$/),
        nombre: 'Vivienda A',
        plano: {
          nombre: 'proyecto.dxf',
          ruta: 'planos/proyecto.dxf',
          huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
        tipo: 'cad',
        hoja: 1,
        caja: [2, 1, 18, 20],
      },
      expect.objectContaining({ nombre: 'Vivienda B', hoja: 1, caja: [20, 1, 36, 20] }),
    ]);
  });

  it('con hoja y sin caja, la zona es la hoja entera', () => {
    editar([{ op: 'zona', nombre: 'Planta alta', plano, hoja: 2 }]);
    expect(zonas()[0]).toMatchObject({ hoja: 2, caja: [50, 0, 88.5, 28.3] });
    expect(editarObra(fichero, [{ op: 'zona', nombre: 'X', plano, hoja: 9 }]).ok).toBe(false);
    expect(editarObra(fichero, [{ op: 'zona', nombre: 'X', plano }]).ok).toBe(false);
  });

  it('el nombre no se repite en el mismo plano; se cambia por su nombre o su id; se quita', () => {
    marcar();
    const rep = editarObra(fichero, [
      { op: 'zona', nombre: 'vivienda a', plano, caja: [0, 0, 1, 1] },
    ]);
    expect(!rep.ok && rep.mensaje).toContain('ya hay una zona «Vivienda A»');
    const id = zonas()[0]!.id;
    editar([{ op: 'zona', zona: 'Vivienda A', nombre: 'Vivienda 1', plano, caja: [2, 1, 19, 20] }]);
    expect(zonas()[0]).toMatchObject({ id, nombre: 'Vivienda 1', caja: [2, 1, 19, 20] });
    editar([{ op: 'zona_borrar', zona: id }]);
    expect(zonas().map((z) => z.nombre)).toEqual(['Vivienda B']);
    expect(editarObra(fichero, [{ op: 'zona_borrar', zona: 'No existe' }]).ok).toBe(false);
  });

  it('el mismo nombre en otra hoja (la planta copiada en la hoja de cada oficio)', () => {
    marcar();
    editar([{ op: 'zona', nombre: 'Vivienda A', plano, caja: [52, 1, 68, 20] }]);
    expect(zonas().map((z) => [z.nombre, z.hoja])).toEqual([
      ['Vivienda A', 1],
      ['Vivienda B', 1],
      ['Vivienda A', 2],
    ]);
    // Con hoja, la de esa hoja; sin ella, no se elige.
    const m2 = ejecutar('medir', {
      plano,
      obra: fichero,
      que: 'recuento',
      bloque: ['ENCH16'],
      zona: 'Vivienda A',
      hoja: [2],
    }) as unknown as { cantidad: number };
    expect(m2.cantidad).toBe(1);
    const sin = ejecutar('medir', {
      plano,
      obra: fichero,
      que: 'recuento',
      bloque: ['ENCH16'],
      zona: 'Vivienda A',
    }) as unknown as { ok: boolean; mensaje: string };
    expect(sin.ok).toBe(false);
    expect(sin.mensaje).toContain('está en las hojas 1, 2: di cuál con «hoja»');
    // Por el nombre y la hoja se cambia la suya; por el nombre solo, no se quita.
    editar([{ op: 'zona', zona: 'Vivienda A', hoja: 2, nombre: 'Vivienda A', plano, caja: [52, 1, 70, 20] }]);
    expect(zonas()[2]!.caja).toEqual([52, 1, 70, 20]);
    const quitar = editarObra(fichero, [{ op: 'zona_borrar', zona: 'Vivienda A' }]);
    expect(!quitar.ok && quitar.mensaje).toContain('quítala por su id');
    expect(zonas()).toHaveLength(3);
  });

  it('la orden zonas las lista y avisa de las que se pisan', () => {
    marcar();
    editar([{ op: 'zona', nombre: 'Salón', plano, caja: [10, 2, 22, 8] }]);
    const r = ejecutar('zonas', { obra: fichero, plano }) as unknown as {
      zonas: { nombre: string; hoja: number }[];
      seSolapan: string[];
    };
    expect(r.zonas.map((z) => z.nombre)).toEqual(['Vivienda A', 'Vivienda B', 'Salón']);
    expect(r.seSolapan).toEqual(['«Vivienda A» y «Salón»', '«Vivienda B» y «Salón»']);
  });
});

describe('copiar las zonas a otra hoja', () => {
  /** Una planta de 10 × 8 m con un tabique y un enchufe, movida (dx, dy). */
  const planta = (dx: number, dy: number): EntidadPrueba[] => [
    linea('MURO', 5 + dx, 5 + dy, 15 + dx, 5 + dy),
    linea('MURO', 15 + dx, 5 + dy, 15 + dx, 13 + dy),
    linea('MURO', 15 + dx, 13 + dy, 5 + dx, 13 + dy),
    linea('MURO', 5 + dx, 13 + dy, 5 + dx, 5 + dy),
    linea('TABIQUE', 9 + dx, 5 + dy, 9 + dx, 10.5 + dy),
    linea('TABIQUE', 5 + dx, 9 + dy, 8.2 + dx, 9 + dy),
  ];
  /* Tres hojas con la misma planta: en la 2, en el mismo sitio; en la 3, en otro.
     La hoja 2 es la de electricidad: un enchufe en cada vivienda. */
  const TRES: EntidadPrueba[] = [
    rectangulo('formato', 0, 0, 38.5, 28.3),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    rectangulo('formato', 100, 0, 138.5, 28.3),
    ...planta(0, 0),
    ...planta(50, 0),
    ...planta(105, 2),
    inserto('ELEC', 'ENCH16', 57, 7),
    inserto('ELEC', 'ENCH16', 62, 7),
  ];
  const marcarDos = () =>
    editar([
      { op: 'zona', nombre: 'Vivienda A', plano, caja: [4, 4, 9, 14] },
      { op: 'zona', nombre: 'Vivienda B', plano, caja: [9, 4, 16, 14] },
    ]);

  it('las de una hoja van a las otras, movidas lo que se mueve la planta', () => {
    escribirPlano(TRES);
    marcarDos();
    const [r] = editar([{ op: 'zonas_copiar', plano, de: 1, a: [2, 3] }]);
    expect(r).toMatchObject({ status: 'aplicada', label: 'Zonas de la hoja 1' });
    expect(r!.detail).toContain('hoja 2: «Vivienda A», «Vivienda B» · desplazamiento [50; 0], comprobado con el dibujo');
    expect(r!.detail).toContain('hoja 3: «Vivienda A», «Vivienda B» · desplazamiento [105; 2], comprobado con el dibujo');
    expect(zonas().map((z) => [z.nombre, z.hoja, z.caja])).toEqual([
      ['Vivienda A', 1, [4, 4, 9, 14]],
      ['Vivienda B', 1, [9, 4, 16, 14]],
      ['Vivienda A', 2, [54, 4, 59, 14]],
      ['Vivienda B', 2, [59, 4, 66, 14]],
      ['Vivienda A', 3, [109, 6, 114, 16]],
      ['Vivienda B', 3, [114, 6, 121, 16]],
    ]);
    expect(new Set(zonas().map((z) => z.id)).size).toBe(6);
    expect(zonas()[2]!.plano).toEqual(zonas()[0]!.plano);
    // Ya se mide en la copia.
    const m = ejecutar('medir', {
      plano,
      obra: fichero,
      que: 'recuento',
      bloque: 'ENCH16',
      zona: 'Vivienda B',
      hoja: [2],
    }) as unknown as { cantidad: number };
    expect(m.cantidad).toBe(1);
  });

  it('en el mismo lote que las marca; solo algunas; a una hoja suelta', () => {
    escribirPlano(TRES);
    editar([
      { op: 'zona', nombre: 'Vivienda A', plano, caja: [4, 4, 9, 14] },
      { op: 'zona', nombre: 'Vivienda B', plano, caja: [9, 4, 16, 14] },
      { op: 'zonas_copiar', plano, de: 1, a: 2, zonas: ['vivienda b'] },
    ]);
    expect(zonas().map((z) => [z.nombre, z.hoja])).toEqual([
      ['Vivienda A', 1],
      ['Vivienda B', 1],
      ['Vivienda B', 2],
    ]);
    const mal = editarObra(fichero, [{ op: 'zonas_copiar', plano, de: 1, a: 2, zonas: ['Nave'] }]);
    expect(!mal.ok && mal.mensaje).toContain('no hay zona «Nave» en la hoja 1: las suyas son «Vivienda A», «Vivienda B»');
  });

  it('la que ya está en la hoja de destino no se copia otra vez', () => {
    escribirPlano(TRES);
    marcarDos();
    editar([{ op: 'zonas_copiar', plano, de: 1, a: 2, zonas: ['Vivienda A'] }]);
    const [r] = editar([{ op: 'zonas_copiar', plano, de: 1, a: 2 }]);
    expect(r!.detail).toContain('hoja 2: «Vivienda B»');
    expect(r!.detail).toContain('ya estaban: «Vivienda A»');
    expect(zonas()).toHaveLength(4);
    const nada = editarObra(fichero, [{ op: 'zonas_copiar', plano, de: 1, a: 2 }]);
    expect(!nada.ok && nada.mensaje).toContain('no hay nada que copiar');
    expect(zonas()).toHaveLength(4);
  });

  it('si la otra hoja no se parece, van por los marcos y se dice que no está comprobado', () => {
    marcar(); // el dibujo de siempre: en la hoja 2 solo hay un enchufe
    const [r] = editar([{ op: 'zonas_copiar', plano, de: 1, a: [2] }]);
    expect(r!.detail).toContain('desplazamiento [50; 0], el de los marcos, SIN COMPROBAR');
    expect(zonas()[2]).toMatchObject({ nombre: 'Vivienda A', hoja: 2, caja: [52, 1, 68, 20] });
  });

  it('con un desplazamiento dado y un sufijo: la otra planta de la misma hoja', () => {
    escribirPlano(TRES);
    marcarDos();
    const [r] = editar([
      { op: 'zonas_copiar', plano, de: 1, a: 1, desplazamiento: [18, 0], sufijo: ' · saneamiento' },
    ]);
    expect(r!.detail).toContain('desplazamiento [18; 0], el dado');
    expect(zonas().slice(2).map((z) => [z.nombre, z.hoja, z.caja])).toEqual([
      ['Vivienda A · saneamiento', 1, [22, 4, 27, 14]],
      ['Vivienda B · saneamiento', 1, [27, 4, 34, 14]],
    ]);
    const forma = (op: object) => {
      const x = editarObra(fichero, [{ op: 'zonas_copiar', plano, ...op }]);
      return x.ok ? '' : `${x.mensaje} ${JSON.stringify('errores' in x ? x.errores : '')}`;
    };
    expect(forma({ de: 1, a: 1 })).toContain('para copiar dentro de la misma hoja, di el «desplazamiento»');
    expect(forma({ de: 1, a: [2, 3], desplazamiento: [1, 0] })).toContain('«a» es una sola hoja');
    expect(forma({ de: 1, a: 9 })).toContain('no tiene hoja 9');
    expect(forma({ de: 3, a: 2 })).toContain('la hoja 3 de proyecto.dxf no tiene zonas');
    expect(forma({ de: 1, a: 2, desplazamiento: [500, 0] })).toContain('cae fuera de la hoja 2');
  });

  it('el diario repite las copias con sus ids, sin el dibujo', () => {
    escribirPlano(TRES);
    marcarDos();
    const antes = obra().data;
    expect(editarObra(fichero, [{ op: 'zonas_copiar', plano, de: 1, a: [2, 3] }], { autor: { sesion: 's1' } }).ok).toBe(true);
    const nombres = readdirSync(carpetaDiario(fichero)).sort();
    const e = leerEntrada(readFileSync(join(carpetaDiario(fichero), nombres.at(-1)!), 'utf8'));
    rmSync(plano);
    const rep = repetirCadena(antes, [e!]);
    expect(rep.ok).toBe(true);
    if (rep.ok) expect(rep.data.zonas).toEqual(zonas());
  });
});

describe('medir con zonas', () => {
  it('medir con obra y zona acota a la zona, y da el reparto por zona', () => {
    marcar();
    const r = ejecutar('medir', {
      plano,
      obra: fichero,
      que: 'recuento',
      bloque: 'ENCH16',
      zona: 'vivienda b',
    }) as unknown as {
      cantidad: number;
      consulta: Record<string, unknown>;
      porZona: { zona: string; cantidad: number }[];
    };
    expect(r.cantidad).toBe(2);
    expect(r.consulta).toMatchObject({ zona: 'Vivienda B', dentro: [20, 1, 36, 20], hoja: [1] });
    expect(r.porZona).toEqual([{ zona: 'Vivienda B', cantidad: 2, elementos: 2 }]);
    const todo = ejecutar('medir', {
      plano,
      obra: fichero,
      que: 'recuento',
      bloque: 'ENCH16',
    }) as unknown as typeof r;
    expect(todo.porZona).toEqual([
      { zona: 'Vivienda A', cantidad: 3, elementos: 3 },
      { zona: 'Vivienda B', cantidad: 2, elementos: 2 },
      { zona: 'Fuera de las zonas', cantidad: 2, elementos: 2 },
    ]);
    // Sin obra no sabe qué zonas hay; con una que no existe, dice cuáles hay.
    expect(ejecutar('medir', { plano, que: 'recuento', zona: 'Vivienda A' }).ok).toBe(false);
    const mal = ejecutar('medir', { plano, obra: fichero, que: 'recuento', zona: 'Nave' });
    expect(mal.mensaje).toContain('las de este plano son: «Vivienda A», «Vivienda B»');
  });

  it('medir_en_plano con zona guarda su rectángulo y su nombre en la línea', () => {
    marcar();
    const r = editar([
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16', zona: 'Vivienda A' },
      },
    ]);
    expect(r[0]!.detail).toContain('en «Vivienda A»');
    const o = lineas()[0]!.origen;
    expect(origenCadLegible(o) && o.consulta).toEqual({
      que: 'recuento',
      bloque: ['ENCH16'],
      zona: 'Vivienda A',
      dentro: [2, 1, 18, 20],
      hoja: [1],
    });
    expect(lineas()[0]!.uds).toBe(3);
  });

  it('una zona marcada en el mismo lote ya se puede nombrar', () => {
    editar([
      { op: 'zona', nombre: 'Vivienda B', plano, caja: [20, 1, 36, 20] },
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16', zona: 'Vivienda B' },
      },
    ]);
    expect(lineas()[0]!.uds).toBe(2);
  });

  it('desglose por zona: una línea por zona, y lo de fuera aparte', () => {
    marcar();
    editar([
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16', hoja: [1] },
        desglose: 'zona',
      },
    ]);
    expect(lineas().map((l) => [l.comment, l.uds])).toEqual([
      ['Vivienda A', 3],
      ['Vivienda B', 2],
      ['Fuera de las zonas', 1],
    ]);
    const [a, , fuera] = lineas().map((l) => l.origen);
    expect(origenCadLegible(a) && a.parte).toEqual({ por: 'zona', zona: zonas()[0]!.id });
    expect(origenCadLegible(fuera) && fuera.parte).toEqual({ por: 'zona', zona: '' });
    // Sin zonas en el dibujo, no se puede.
    editar([
      { op: 'zona_borrar', zona: 'Vivienda A' },
      { op: 'zona_borrar', zona: 'Vivienda B' },
    ]);
    const sin = editarObra(fichero, [
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16' },
        desglose: 'zona',
      },
    ]);
    expect(!sin.ok && sin.mensaje).toContain('no tiene zonas');
  });

  it('remedir repite el reparto con las zonas de ahora y dice qué cambió', () => {
    marcar();
    editar([
      {
        op: 'medir_en_plano',
        ref: '1.1',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16', hoja: [1] },
        desglose: 'zona',
      },
    ]);
    // Un enchufe más en la vivienda B.
    escribirPlano([...BASE, inserto('ELEC', 'ENCH16', 33, 5)]);
    const r = ejecutar('remedir', { obra: fichero }) as unknown as {
      mediciones: {
        estado: string;
        lineas: { comentario: string; antes: number; ahora: number; cambia: boolean }[];
      }[];
    };
    expect(r.mediciones[0]!.estado).toBe('cambia');
    expect(r.mediciones[0]!.lineas.map((l) => [l.comentario, l.antes, l.ahora])).toEqual([
      ['Vivienda A', 3, 3],
      ['Vivienda B', 2, 3],
      ['Fuera de las zonas', 1, 1],
    ]);
  });

  it('plan_fila con zona y desglose por zona; medir_fila lo respeta', () => {
    marcar();
    editar([
      {
        op: 'plan_fila',
        que: 'Enchufes de la A',
        plano,
        consulta: { que: 'recuento', bloque: 'ENCH16', zona: 'Vivienda A' },
        partida: '1.1',
      },
    ]);
    const f = obra().data.planMedicion!.filas[0]!;
    expect(f.consulta).toMatchObject({ zona: 'Vivienda A', dentro: [2, 1, 18, 20] });
    expect(describirConsulta(f.consulta)).toBe(
      'Recuento · bloque ENCH16 · hoja 1 · en «Vivienda A»',
    );
    const l = obra();
    cargarEnStore(l.data);
    const st = useObraStore.getState();
    st.aprobarFilasPlan({ ids: [f.id], aprobada: true, expect: { docToken: st.docToken } });
    expect(escribirObra(fichero, toSerializable(useObraStore.getState()), l.sello).ok).toBe(true);
    editar([{ op: 'medir_fila', fila: f.id }]);
    expect(lineas().map((x) => x.uds)).toEqual([3]);
  });
});

describe('las zonas en la obra', () => {
  it('una obra de la versión anterior se abre sin zonas; lo que no se entiende se aparta', () => {
    marcar();
    const d = obra().data;
    expect(d.schemaVersion).toBeGreaterThanOrEqual(17);
    expect(fromSerializable({ ...d, schemaVersion: 16, zonas: undefined }).zonas).toBeUndefined();
    const rota = {
      ...d,
      zonas: [...d.zonas!, { id: 'x', nombre: 'Mal', tipo: 'cad', hoja: 1, caja: [0, 0, 0, 0] }],
    };
    const limpia = apartarZonasIlegibles(rota as typeof d);
    expect(limpia.zonas).toHaveLength(2);
    expect(limpia._ilegible?.at(-1)).toMatchObject({ donde: 'zonas/2' });
    expect(leerZona({ ...d.zonas![0]!, tipo: 'pdf', hoja: 0 })).toBeNull();
  });

  it('el diario la repite con el mismo id, y una medida nombrada sigue a su rectángulo', () => {
    const antes = obra().data;
    const r = editarObra(
      fichero,
      [
        { op: 'zona', nombre: 'Vivienda A', plano, caja: [2, 1, 18, 20] },
        {
          op: 'medir_en_plano',
          ref: '1.1',
          plano,
          consulta: { que: 'recuento', bloque: 'ENCH16', zona: 'Vivienda A' },
        },
      ],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok).toBe(true);
    const nombres = readdirSync(carpetaDiario(fichero)).sort();
    const e = leerEntrada(readFileSync(join(carpetaDiario(fichero), nombres.at(-1)!), 'utf8'));
    rmSync(plano); // la app repite sin el dibujo
    const rep = repetirCadena(antes, [e!]);
    expect(rep.ok).toBe(true);
    if (!rep.ok) return;
    expect(rep.data.zonas).toEqual(zonas());
    expect(Object.values(rep.data.partidas).flat()[0]!.med[0]!.uds).toBe(3);
  });
});

describe('core/zonas', () => {
  const z = (id: string, caja: [number, number, number, number], hoja = 1): Zona => ({
    id,
    nombre: id,
    plano: { nombre: 'p.dwg', huella: 'h' },
    tipo: 'cad',
    hoja,
    caja,
  });

  it('resolverZona: pone su rectángulo y su hoja; una ya resuelta se deja', () => {
    const zs = [z('A', [0, 0, 10, 10], 3)];
    expect(resolverZona({ que: 'recuento', zona: 'a' }, zs)).toEqual({
      ok: true,
      zona: zs[0],
      consulta: { que: 'recuento', zona: 'A', dentro: [0, 0, 10, 10], hoja: [3] },
    });
    // Una zona de otra hoja no vale: lo dice y dónde está.
    const r = resolverZona({ que: 'recuento', zona: 'A', hoja: [1] }, zs);
    expect(!r.ok && r.mensaje).toBe('no hay zona «A» en la hoja 1: está en la hoja 3');
    // Una de hoja 0 vale en cualquiera, y la consulta conserva su hoja.
    const r0 = resolverZona({ que: 'recuento', zona: 'C', hoja: [1] }, [z('C', [0, 0, 1, 1], 0)]);
    expect(r0.ok && r0.consulta.hoja).toEqual([1]);
    const ya = {
      que: 'recuento' as const,
      zona: 'Borrada',
      dentro: [1, 1, 2, 2] as [number, number, number, number],
    };
    expect(resolverZona(ya, zs)).toEqual({ ok: true, consulta: ya });
    expect(resolverZona({ que: 'recuento', zona: 'B' }, zs).ok).toBe(false);
  });

  it('partesPorZona: lo que cae en dos va a la primera; la hoja cuenta', () => {
    const m = {
      items: [
        { id: '1', hoja: 1, x: 5, y: 5, capa: 'c', valor: 1 },
        { id: '2', hoja: 1, x: 15, y: 5, capa: 'c', valor: 1 },
        { id: '3', hoja: 2, x: 5, y: 5, capa: 'c', valor: 1 },
      ],
    } as Parameters<typeof partesPorZona>[0];
    const partes = partesPorZona(m, [z('A', [0, 0, 10, 10]), z('B', [4, 0, 20, 10])]);
    expect(partes.map((p) => [p.nombre, p.cantidad, p.ids])).toEqual([
      ['A', 1, ['1']],
      ['B', 1, ['2']],
      ['Fuera de las zonas', 1, ['3']],
    ]);
    // El mismo nombre en dos hojas medidas a la vez: cada línea dice su hoja.
    const dos = partesPorZona(m, [z('A', [0, 0, 10, 10]), { ...z('A', [0, 0, 10, 10], 2), id: 'A2' }]);
    expect(dos.map((p) => p.nombre)).toEqual(['A (hoja 1)', 'A (hoja 2)', 'Fuera de las zonas']);
  });
});
