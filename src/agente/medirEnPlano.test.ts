/* B2: `medir_en_plano` de punta a punta, con el fichero de la obra y un DXF de
   verdad en disco (carpeta temporal): la medida la pone el motor, la línea lleva
   su origen, el diario la repite sin el dibujo y `remedir` dice qué cambió. */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partidaCantidad } from '../core/medicion';
import { origenCadLegible } from '../core/planoDatos';
import type { MedLine, OrigenCad, Partida } from '../core/types';
import { dxf, inserto, linea, rectangulo, texto, type EntidadPrueba } from '../test/dxfPrueba';
import { leerEntrada, repetirCadena } from './diario';
import { editarObra, nuevaObra } from './editar';
import { carpetaDiario, leerObra } from './fichero';
import { remedirObra } from './medirEnPlano';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let fichero: string;
let plano: string;

/* El dibujo: una hoja, tres enchufes (y el de la leyenda, dentro de un bloque),
   dos tabiques de 10 y 5 m y dos estancias de 12 y 9 m². Las entidades se
   crean una vez: al volver a escribir el dibujo conservan su handle, como en
   una revisión de verdad. */
const MARCO = rectangulo('formato', 0, 0, 38.5, 28.3);
const ENCHUFES = [5, 6, 7].map((x) => inserto('ELEC', 'ENCH16', x, 5));
const LEYENDA = inserto('0', 'LEYENDA', 30, 20);
const TABIQUES = [linea('TABIQUE', 2, 2, 12, 2), linea('TABIQUE', 2, 2, 2, 7)];
const SALON = [
  rectangulo('SUP', 3, 10, 7, 13),
  texto('TXT', 4, 12, 0.3, 'SALON'),
  texto('TXT', 4, 11, 0.2, '12,00 m2'),
];
const COCINA = [rectangulo('SUP', 8, 10, 11, 13), texto('TXT', 9, 12, 0.3, 'COCINA')];
const BLOQUES = [
  { nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] },
  { nombre: 'LEYENDA', entidades: [inserto('0', 'ENCH16', 1, 1)] },
];
const BASE: EntidadPrueba[] = [MARCO, ...ENCHUFES, LEYENDA, ...TABIQUES, ...SALON, ...COCINA];

function escribirPlano(entidades: EntidadPrueba[] = BASE, donde = plano) {
  writeFileSync(donde, dxf(entidades, BLOQUES));
}

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-b2-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'planos'));
  plano = join(carpeta, 'planos', 'proyecto.dxf');
  olvidarPlanos();
  escribirPlano();
  expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
  const r = editarObra(fichero, [
    { op: 'crear_capitulo', titulo: 'Reforma' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Base de enchufe', ud: 'ud' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Tabique de placa', ud: 'm²' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Solado de gres', ud: 'm²' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Rodapié', ud: 'm' },
  ]);
  expect(r.ok).toBe(true);
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const partida = (pos: string): Partida => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  const p = Object.values(l.data.partidas)
    .flat()
    .find((x) => x.pos === pos);
  if (!p) throw new Error(`no está la partida ${pos}`);
  return p;
};
const origen = (l: MedLine): OrigenCad => {
  expect(origenCadLegible(l.origen)).toBe(true);
  return l.origen as OrigenCad;
};
const medirEn = (ref: string, consulta: object, resto: object = {}) =>
  editarObra(fichero, [{ op: 'medir_en_plano', ref, plano, consulta, ...resto }]);

describe('medir_en_plano', () => {
  it('un recuento: la cantidad la pone el plano y la línea guarda la consulta', () => {
    const r = medirEn('1.1', { que: 'recuento', bloque: 'ENCH16' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // El recibo cuenta lo medido y lo que no se contó (el de la leyenda).
    expect(r.recibos[0]!.detail).toContain('3 ud en 3 elemento(s) de proyecto.dxf');
    expect(r.recibos[0]!.detail).toContain('AVISO: Hay 1 elementos más que casan');
    const p = partida('1.1');
    expect(p.med).toHaveLength(1);
    const l = p.med[0]!;
    expect(l).toMatchObject({ comment: 'ENCH16', uds: 3, largo: '', ancho: '', alto: '' });
    const o = origen(l);
    expect(o).toMatchObject({
      tipo: 'cad',
      plano: { nombre: 'proyecto.dxf', ruta: 'planos/proyecto.dxf' },
      consulta: { que: 'recuento', bloque: ['ENCH16'] },
      unidades: 'm',
      parte: { por: 'total' },
      magnitud: 'recuento',
      cantidad: 3,
      elementos: 3,
      slots: ['uds'],
      valores: { uds: 3 },
      propuesta: true,
    });
    expect(o.plano.huella).toMatch(/^[0-9a-f]{64}$/);
    expect(o.ids).toHaveLength(3);
    expect(partidaCantidad(p)).toBe(3);
  });

  it('una longitud en una partida de largo × ancho pide la altura', () => {
    const sin = medirEn('1.2', { que: 'longitud', capa: ['TABIQUE'] });
    expect(sin).toMatchObject({ ok: false, motivo: 'lote' });
    expect(!sin.ok && sin.mensaje).toContain('falta «ancho» en «fijas»');
    expect(partida('1.2').med).toHaveLength(0);

    const r = medirEn(
      '1.2',
      { que: 'longitud', capa: ['TABIQUE'] },
      { fijas: { ancho: 2.7 }, comentario: 'Planta baja' },
    );
    expect(r.ok).toBe(true);
    const p = partida('1.2');
    expect(p.med[0]).toMatchObject({ comment: 'Planta baja', uds: 1, largo: 15, ancho: 2.7 });
    expect(origen(p.med[0]!)).toMatchObject({ slots: ['largo'], fijas: { ancho: 2.7 } });
    expect(partidaCantidad(p)).toBe(40.5);
  });

  it('las superficies, una línea por estancia, y la partida pasa a superficie directa', () => {
    const r = medirEn('1.3', { que: 'area', capa: ['SUP'] }, { desglose: 'elemento' });
    expect(r.ok).toBe(true);
    const p = partida('1.3');
    expect(p.medForma).toBe('area');
    expect(p.med.map((l) => [l.comment, l.uds, l.largo, l.ancho])).toEqual([
      ['SALON', 1, 12, ''],
      ['COCINA', 1, 9, ''],
    ]);
    expect(p.med.map((l) => origen(l).parte.por)).toEqual(['elemento', 'elemento']);
    // Las dos líneas son de la misma medición.
    expect(new Set(p.med.map((l) => origen(l).medicionId)).size).toBe(1);
    expect(partidaCantidad(p)).toBe(21);
    // Restar: el signo va en uds.
    const resta = medirEn(
      '1.3',
      { que: 'area', capa: ['SUP'], areaMax: 10 },
      { restar: true, comentario: 'A descontar' },
    );
    expect(resta.ok).toBe(true);
    expect(partida('1.3').med[2]).toMatchObject({ comment: 'A descontar', uds: -1, largo: 9 });
    expect(partidaCantidad(partida('1.3'))).toBe(12);
  });

  it('una superficie en una partida de largo × ancho con líneas: hay que decirlo', () => {
    expect(
      editarObra(fichero, [
        {
          op: 'agregar_lineas',
          ref: '1.3',
          lineas: [{ comentario: 'A mano', largo: 2, ancho: 3 }],
        },
      ]).ok,
    ).toBe(true);
    const r = medirEn('1.3', { que: 'area', capa: ['SUP'] });
    expect(!r.ok && r.mensaje).toContain('superficieDirecta: true');
    const s = medirEn('1.3', { que: 'area', capa: ['SUP'] }, { superficieDirecta: true });
    expect(s.ok).toBe(true);
    const p = partida('1.3');
    expect(p.medForma).toBe('area');
    // La línea de antes conserva sus números: 2 × 3 + 21.
    expect(partidaCantidad(p)).toBe(27);
  });

  it('lo que no encaja en la partida no se escribe, y dice por qué', () => {
    const r = medirEn('1.1', { que: 'longitud', capa: ['TABIQUE'] });
    expect(!r.ok && r.mensaje).toContain('se mide por unidades');
    const a = medirEn('1.4', { que: 'area', capa: ['SUP'] });
    expect(!a.ok && a.mensaje).toContain('pide «perimetro»');
    const p = medirEn('1.4', { que: 'perimetro', capa: ['SUP'] });
    expect(p.ok).toBe(true);
    expect(partida('1.4').med[0]).toMatchObject({ uds: 1, largo: 26 });
    const nada = medirEn('1.1', { que: 'recuento', bloque: ['NO-HAY'] });
    expect(!nada.ok && nada.mensaje).toContain('no encuentra nada');
    const sobra = medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] }, { fijas: { alto: 2 } });
    expect(!sobra.ok && sobra.mensaje).toContain('«alto» no hace falta');
  });

  it('con las unidades dudosas no se escribe una longitud hasta que el técnico las dice', () => {
    const suelto = join(carpeta, 'planos', 'suelto.dxf');
    escribirPlano([linea('TABIQUE', 0, 0, 1000, 0)], suelto);
    const op = { op: 'medir_en_plano', ref: '1.4', plano: suelto, consulta: { que: 'longitud' } };
    const r = editarObra(fichero, [op]);
    expect(r).toMatchObject({ ok: false, motivo: 'plano' });
    expect(!r.ok && r.mensaje).toContain('unidades: "m", "cm" o "mm"');
    expect(editarObra(fichero, [{ ...op, unidades: 'cm' }]).ok).toBe(true);
    const l = partida('1.4').med[0]!;
    expect(l.largo).toBe(10);
    expect(origen(l)).toMatchObject({ unidades: 'cm', unidadesDadas: true });
  });

  it('el agente no puede dar la medida, ni una consulta mal escrita', () => {
    const r = medirEn('1.1', { que: 'recuento' }, { medida: { cantidad: 99 } });
    expect(r).toMatchObject({ ok: false, motivo: 'forma' });
    expect(!r.ok && r.errores?.[0]?.mensaje).toContain('«medida» no es un campo');
    const c = medirEn('1.1', { que: 'recuento', capas: ['ELEC'] });
    expect(!c.ok && c.errores?.[0]?.mensaje).toContain('«capas» no es un campo de la consulta');
    const p = editarObra(fichero, [
      { op: 'medir_en_plano', ref: '1.1', plano: 'relativa.dxf', consulta: { que: 'recuento' } },
    ]);
    expect(!p.ok && p.errores?.[0]?.mensaje).toContain('ruta absoluta');
    expect(partida('1.1').med).toHaveLength(0);
  });

  it('una partida certificada no se toca sin forzar', () => {
    expect(medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] }).ok).toBe(true);
    expect(
      editarObra(fichero, [
        { op: 'set_precio', ref: '1.1', valor: 10 },
        { op: 'crear_certificacion' },
        { op: 'certificar', ref: '1.1', valor: 1, modo: 'origen' },
      ]).ok,
    ).toBe(true);
    const r = medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] });
    expect(!r.ok && r.mensaje).toContain('forzar: true');
  });
});

describe('el diario', () => {
  it('repite la medida sin el dibujo, con las mismas líneas y los mismos ids', () => {
    const antes = leerObra(fichero);
    if (!antes.ok) throw new Error(antes.mensaje);
    const r = editarObra(
      fichero,
      [
        {
          op: 'medir_en_plano',
          ref: '1.3',
          plano,
          consulta: { que: 'area', capa: ['SUP'] },
          desglose: 'elemento',
        },
      ],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok && r.diario).toBe(true);
    // El dibujo desaparece: la app no lo tiene.
    rmSync(plano);
    olvidarPlanos();
    const dir = carpetaDiario(fichero);
    const entrada = leerEntrada(readFileSync(join(dir, readdirSync(dir).sort().at(-1)!), 'utf8'));
    expect(entrada).not.toBeNull();
    const paso = entrada!.pasos[0]!.op;
    expect(paso.op === 'medir_en_plano' && paso.medida?.partes).toHaveLength(2);
    const rep = repetirCadena(antes.data, [entrada!]);
    expect(rep.ok).toBe(true);
    const escrito = leerObra(fichero);
    if (!rep.ok || !escrito.ok) return;
    expect(rep.data.partidas).toEqual(escrito.data.partidas);
  });

  it('una medida del diario mal formada no se repite', () => {
    const r = medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] });
    expect(r.ok).toBe(true);
    const mala = {
      version: 1,
      fichero: 'Obra.mediciones.json',
      fecha: new Date().toISOString(),
      autor: { sesion: 's1' },
      antes: 'a',
      despues: 'b',
      pasos: [
        {
          op: {
            op: 'medir_en_plano',
            ref: 'x',
            plano,
            consulta: { que: 'recuento' },
            medida: { id: 'm', at: 'hoy', plano: { nombre: 'p.dxf' }, partes: 'muchas' },
          },
          ids: [],
        },
      ],
    };
    expect(leerEntrada(JSON.stringify(mala))).toBeNull();
  });
});

describe('remedir', () => {
  const remedir = (extra: object = {}) =>
    ejecutar('remedir', { obra: fichero, ...extra }) as unknown as {
      ok: boolean;
      mediciones: {
        partida: string;
        estado: string;
        planoCambiado?: boolean;
        lineas: { n: number; antes: number; ahora: number; cambia: boolean; propuesta?: boolean }[];
        nuevas?: { nombre: string; cantidad: number }[];
      }[];
      cuantas: Record<string, number>;
      mensaje?: string;
    };

  it('sin líneas medidas en un plano, lo dice', () => {
    expect(remedir()).toMatchObject({ ok: true, mediciones: [] });
    expect(remedir().mensaje).toContain('no hay ninguna línea medida');
  });

  it('con el mismo dibujo, todo igual; con el dibujo cambiado, qué cambió', () => {
    expect(medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] }).ok).toBe(true);
    expect(medirEn('1.3', { que: 'area', capa: ['SUP'] }, { desglose: 'elemento' }).ok).toBe(true);
    const igual = remedir();
    expect(igual.cuantas).toEqual({ mediciones: 2, iguales: 2, cambian: 0, sinPlano: 0 });
    expect(igual.mediciones[0]!.lineas[0]).toMatchObject({ antes: 3, ahora: 3, propuesta: true });

    // La revisión: un enchufe más, el salón crece y aparece un baño.
    const salon = [rectangulo('SUP', 3, 10, 8, 13), ...SALON.slice(1)];
    const banio = [rectangulo('SUP', 12, 10, 14, 12), texto('TXT', 12.5, 11, 0.3, 'BAÑO')];
    escribirPlano([
      MARCO,
      ...ENCHUFES,
      inserto('ELEC', 'ENCH16', 9, 5),
      LEYENDA,
      ...TABIQUES,
      ...salon,
      ...COCINA,
      ...banio,
    ]);
    olvidarPlanos();
    const r = remedir();
    expect(r.cuantas).toMatchObject({ iguales: 0, cambian: 2 });
    const [ench, sol] = r.mediciones;
    expect(ench).toMatchObject({ partida: '1.1', estado: 'cambia', planoCambiado: true });
    expect(ench!.lineas[0]).toMatchObject({ antes: 3, ahora: 4, cambia: true });
    // El salón de antes ya no está (es otra polilínea) y la cocina sigue igual.
    expect(sol!.lineas.map((l) => [l.antes, l.ahora, l.cambia])).toEqual([
      [12, 0, true],
      [9, 9, false],
    ]);
    expect(sol!.nuevas?.map((n) => [n.nombre, n.cantidad]).sort()).toEqual([
      ['BAÑO', 4],
      ['SALON', 15],
    ]);
    // Solo una partida.
    expect(remedir({ ref: '1.1' }).mediciones).toHaveLength(1);
    expect(remedir({ ref: '9.9' })).toMatchObject({ ok: false, motivo: 'argumentos' });
  });

  it('sobre otro dibujo (la revisión), y sin el suyo', () => {
    expect(medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] }).ok).toBe(true);
    const revB = join(carpeta, 'planos', 'proyecto-revB.dxf');
    escribirPlano([MARCO, ENCHUFES[0]!, LEYENDA], revB);
    const r = remedir({ plano: revB });
    expect(r.mediciones[0]).toMatchObject({ estado: 'cambia', planoCambiado: true });
    expect(r.mediciones[0]!.lineas[0]).toMatchObject({ antes: 3, ahora: 1 });
    rmSync(plano);
    olvidarPlanos();
    expect(remedir().mediciones[0]).toMatchObject({ estado: 'sin-plano' });
    expect(remedir().cuantas.sinPlano).toBe(1);
  });
});

describe('lo que ve el agente', () => {
  it('validar avisa de las propuestas y de las retocadas, y partida enseña el origen', () => {
    expect(medirEn('1.1', { que: 'recuento', bloque: ['ENCH16'] }).ok).toBe(true);
    const v = ejecutar('validar', { obra: fichero }) as unknown as {
      avisos: { codigo: string; ref?: string }[];
    };
    expect(v.avisos.filter((a) => a.codigo.startsWith('medicion/'))).toEqual([
      expect.objectContaining({ codigo: 'medicion/propuesta', ref: '1.1' }),
    ]);
    const p = ejecutar('partida', { obra: fichero, ref: '1.1' }) as unknown as {
      partida: {
        formaDeMedir: { nombre: string; casillas: string[] };
        lineas: { plano?: Record<string, unknown> }[];
      };
    };
    expect(p.partida.formaDeMedir).toEqual({ nombre: 'Unidades', casillas: ['uds: Uds'] });
    expect(p.partida.lineas[0]!.plano).toMatchObject({
      cad: 'planos/proyecto.dxf',
      consulta: 'Recuento · bloque ENCH16',
      medido: 3,
      propuesta: true,
    });
    expect(p.partida.lineas[0]!.plano!.retocada).toBeUndefined();

    expect(
      editarObra(fichero, [{ op: 'editar_linea', ref: '1.1', indice: 1, campo: 'uds', valor: 5 }])
        .ok,
    ).toBe(true);
    const v2 = ejecutar('validar', { obra: fichero }) as unknown as {
      avisos: { codigo: string }[];
    };
    expect(v2.avisos.map((a) => a.codigo)).toContain('medicion/retocada');
  });

  it('medir admite las unidades que diga el técnico', () => {
    const suelto = join(carpeta, 'planos', 'suelto.dxf');
    escribirPlano([linea('TABIQUE', 0, 0, 1000, 0)], suelto);
    expect(ejecutar('medir', { plano: suelto, que: 'longitud', unidades: 'mm' })).toMatchObject({
      ok: true,
      unidades: 'mm',
      cantidad: 1,
    });
    expect(ejecutar('medir', { plano: suelto, que: 'longitud', unidades: 'km' })).toMatchObject({
      ok: false,
      motivo: 'argumentos',
    });
  });
});

describe('una línea medida en el visor de la app', () => {
  it('no lleva ruta: `remedir` encuentra su dibujo en la carpeta de la obra, por su huella', () => {
    const r = editarObra(fichero, [
      { op: 'medir_en_plano', ref: '1.1', plano, consulta: { que: 'recuento', bloque: 'ENCH16' } },
    ]);
    expect(r.ok).toBe(true);
    const l = leerObra(fichero);
    if (!l.ok) throw new Error(l.mensaje);
    // Como la deja el visor: sin ruta, y el dibujo guardado con su huella por nombre.
    const o = origen(partida('1.1').med[0]!);
    const partidas = structuredClone(l.data.partidas);
    for (const ps of Object.values(partidas))
      for (const p of ps)
        for (const x of p.med)
          if (origenCadLegible(x.origen)) delete x.origen.plano.ruta;
    expect('error' in remedirObra(fichero, { partidas })).toBe(false);
    const sin = remedirObra(fichero, { partidas });
    expect('mediciones' in sin && sin.mediciones[0]!.estado).toBe('sin-plano');

    renameSync(plano, join(carpeta, 'planos', `${o.plano.huella}.dxf`));
    olvidarPlanos();
    const con = remedirObra(fichero, { partidas });
    expect('mediciones' in con && con.mediciones[0]).toMatchObject({ estado: 'igual' });
    expect('mediciones' in con && con.mediciones[0]!.lineas[0]).toMatchObject({ antes: 3, ahora: 3 });
  });
});

describe('los tabiques por tipo: por el eje, por espesor y con la altura de cada planta', () => {
  /** Dos hojas (sótano y planta baja), cada una con un tabique de 10 cm y otro de 15. */
  const PLANTAS = [
    rectangulo('formato', 0, 0, 38.5, 28.3),
    texto('TXT', 30, 2, 0.4, 'PLANTA SOTANO'),
    linea('TABIQUE', 2, 2, 6, 2),
    linea('TABIQUE', 6, 2.1, 2, 2.1),
    linea('TABIQUE', 2, 5, 5, 5),
    linea('TABIQUE', 2, 5.15, 5, 5.15),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    texto('TXT', 80, 2, 0.4, 'PLANTA BAJA'),
    linea('TABIQUE', 52, 2, 58, 2),
    linea('TABIQUE', 52, 2.1, 58, 2.1),
    linea('TABIQUE', 52, 5, 54, 5),
    linea('TABIQUE', 52, 5.15, 54, 5.15),
  ];

  it('una línea por planta, con su altura, solo los de 10 cm; el diario la repite', () => {
    escribirPlano(PLANTAS);
    olvidarPlanos();
    const antes = leerObra(fichero);
    if (!antes.ok) throw new Error(antes.mensaje);
    const r = editarObra(
      fichero,
      [
        {
          op: 'medir_en_plano',
          ref: '1.2',
          plano,
          consulta: { que: 'longitud', capa: ['TABIQUE'], eje: true, espesor: 0.1 },
          desglose: 'hoja',
          alturas: { '1': 2.7, '2': 3.35 },
        },
      ],
      { autor: { sesion: 's1' } },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.recibos[0]!.detail).toContain('por el eje · espesor 10 cm');
    const p = partida('1.2');
    expect(p.med.map((l) => [l.largo, l.ancho])).toEqual([
      [4, 2.7],
      [6, 3.35],
    ]);
    expect(p.med.map((l) => origen(l).fijas)).toEqual([{ ancho: 2.7 }, { ancho: 3.35 }]);
    expect(partidaCantidad(p)).toBeCloseTo(4 * 2.7 + 6 * 3.35, 6);
    // Las dos caras de cada tabique, para marcarlas en el plano.
    expect(origen(p.med[0]!).ids).toHaveLength(2);

    // El diario la repite sin el dibujo, con las alturas.
    rmSync(plano);
    olvidarPlanos();
    const dir = carpetaDiario(fichero);
    const entrada = leerEntrada(readFileSync(join(dir, readdirSync(dir).sort().at(-1)!), 'utf8'));
    const rep = repetirCadena(antes.data, [entrada!]);
    const escrito = leerObra(fichero);
    expect(rep.ok && escrito.ok).toBe(true);
    if (rep.ok && escrito.ok) expect(rep.data.partidas).toEqual(escrito.data.partidas);
  });

  it('medir da el reparto por espesor para elegir, y remedir repite la consulta', () => {
    escribirPlano(PLANTAS);
    olvidarPlanos();
    const m = ejecutar('medir', { plano, que: 'longitud', capa: ['TABIQUE'], eje: true }) as unknown as {
      cantidad: number;
      porEspesor: { nombre: string; cantidad: number }[];
    };
    expect(m.cantidad).toBe(15);
    expect(m.porEspesor.map((g) => [g.nombre, g.cantidad])).toEqual([
      ['10 cm', 10],
      ['15 cm', 5],
    ]);
    const mal = ejecutar('medir', { plano, que: 'longitud', espesor: 0.1 });
    expect(mal).toMatchObject({ ok: false, motivo: 'argumentos' });
    expect(!mal.ok && mal.mensaje).toContain('va con «eje»');
    expect(
      medirEn(
        '1.2',
        { que: 'longitud', capa: ['TABIQUE'], eje: true, espesor: [0.14, 0.16] },
        { desglose: 'hoja', alturas: { '1': 2.7, '2': 3.35 } },
      ).ok,
    ).toBe(true);
    const rr = remedirObra(fichero, (() => {
      const l = leerObra(fichero);
      if (!l.ok) throw new Error(l.mensaje);
      return l.data;
    })());
    expect('mediciones' in rr && rr.mediciones[0]!.estado).toBe('igual');
    expect('mediciones' in rr && rr.mediciones[0]!.lineas.map((x) => x.ahora)).toEqual([3, 2]);
  });
});
