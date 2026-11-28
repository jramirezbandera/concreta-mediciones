/* `plano_vista`: la imagen de un plano con lo medido marcado. Se comprueba el
   PNG (que es un PNG y mide lo que dice), que lo marcado sale en color donde
   toca, el encuadre y que el MCP la manda como imagen. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { toSerializable, useObraStore } from '../store';
import { dxf, inserto, linea, rectangulo, texto } from '../test/dxfPrueba';
import { cli } from './cli';
import { cargarEnStore, editarObra, nuevaObra } from './editar';
import { escribirObra, leerObra } from './fichero';
import { Lienzo, anchoTexto } from './lienzo';
import { servir } from './mcp';
import { CLAVE_IMAGEN, ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

/** Lee un PNG RGB de 8 bits sin filtro (el que escribe `Lienzo`). */
function leerPng(b: Buffer) {
  expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ancho = b.readUInt32BE(16);
  const alto = b.readUInt32BE(20);
  expect([b[24], b[25]]).toEqual([8, 2]);
  const idat: Buffer[] = [];
  for (let p = 8; p < b.length; ) {
    const n = b.readUInt32BE(p);
    if (b.toString('ascii', p + 4, p + 8) === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + n));
    p += 12 + n;
  }
  const crudo = inflateSync(Buffer.concat(idat));
  expect(crudo.length).toBe((ancho * 3 + 1) * alto);
  const px = (x: number, y: number) => {
    const i = y * (ancho * 3 + 1) + 1 + x * 3;
    return [crudo[i]!, crudo[i + 1]!, crudo[i + 2]!];
  };
  return { ancho, alto, px };
}

const esMarca = ([r, g, b]: number[]) => r! > 180 && g! < 120 && b! < 140;
const esBlanco = (c: number[]) => c.every((v) => v > 245);

describe('el lienzo', () => {
  it('escribe un PNG que se lee, con lo pintado en su sitio', () => {
    const l = new Lienzo(40, 20);
    l.linea(0, 10, 39, 10, [0, 0, 0]);
    l.disco(30, 4, 2, [255, 0, 0]);
    l.poligono([2, 12, 12, 12, 12, 18, 2, 18], [0, 0, 255], 1);
    const p = leerPng(l.png());
    expect([p.ancho, p.alto]).toEqual([40, 20]);
    expect(p.px(20, 10)).toEqual([0, 0, 0]);
    expect(p.px(30, 4)).toEqual([255, 0, 0]);
    expect(p.px(6, 15)).toEqual([0, 0, 255]);
    expect(esBlanco(p.px(20, 2))).toBe(true);
  });

  it('una línea que se sale del lienzo se recorta, y lo de fuera no rompe', () => {
    const l = new Lienzo(10, 10);
    l.linea(-1e9, 5, 1e9, 5, [0, 0, 0]);
    l.linea(NaN, 0, 5, 5, [0, 0, 0]);
    l.lineaGruesa(-50, -50, -10, -10, [0, 0, 0], 3);
    l.anillo(500, 500, 5, [0, 0, 0]);
    const p = leerPng(l.png());
    expect(p.px(0, 5)).toEqual([0, 0, 0]);
    expect(p.px(9, 5)).toEqual([0, 0, 0]);
    expect(esBlanco(p.px(5, 1))).toBe(true);
  });

  it('el texto va en mayúsculas y sin acentos', () => {
    const l = new Lienzo(40, 9);
    l.texto(1, 1, 'ñí', [0, 0, 0]);
    const p = leerPng(l.png());
    // La N: la columna de la izquierda, entera.
    for (let y = 1; y <= 7; y++) expect(p.px(1, y)).toEqual([0, 0, 0]);
    expect(anchoTexto('ABC', 2)).toBe(34);
    expect(anchoTexto('')).toBe(0);
  });
});

describe('plano_vista', () => {
  let carpeta: string;
  let plano: string;
  let fichero: string;

  /* Una hoja de 38,5 × 28,3 con tres enchufes, una estancia y su rótulo; y otra
     hoja a su derecha con un enchufe más. */
  beforeEach(() => {
    carpeta = mkdtempSync(join(tmpdir(), 'mediciones-vista-'));
    mkdirSync(join(carpeta, 'planos'));
    plano = join(carpeta, 'planos', 'proyecto.dxf');
    fichero = join(carpeta, 'Obra.mediciones.json');
    olvidarPlanos();
    writeFileSync(
      plano,
      dxf(
        [
          rectangulo('formato', 0, 0, 38.5, 28.3),
          rectangulo('formato', 50, 0, 88.5, 28.3),
          ...[5, 6, 7].map((x) => inserto('ELEC', 'ENCH16', x, 5)),
          inserto('ELEC', 'ENCH16', 60, 5),
          rectangulo('SUP', 10, 10, 20, 18),
          texto('TXT', 12, 14, 0.6, 'SALON'),
          linea('TABIQUE', 25, 10, 25, 20),
        ],
        [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
      ),
    );
  });
  afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

  type Salida = Record<string, unknown> & {
    ok: boolean;
    ancho: number;
    alto: number;
    hoja?: number;
    caja: number[];
    pxPorUnidad: number;
    medido?: { cantidad: number; elementos: number; enLaVista: number; fueraDeLaVista: number };
    avisos: string[];
  };
  const vista = (args: Record<string, unknown>) => {
    const r = ejecutar('plano_vista', { plano, ...args }) as unknown as Salida;
    const img = r[CLAVE_IMAGEN] as { mime: string; base64: string } | undefined;
    return { r, png: img ? leerPng(Buffer.from(img.base64, 'base64')) : null };
  };
  /** El píxel de un punto del dibujo. */
  const en = (r: Salida, x: number, y: number): [number, number] => [
    Math.round((x - r.caja[0]!) * r.pxPorUnidad),
    Math.round((r.caja[3]! - y) * r.pxPorUnidad),
  ];

  it('sin consulta enseña la primera hoja, y dice que hay más', () => {
    const { r, png } = vista({ ancho: 800 });
    expect(r).toMatchObject({ ok: true, hoja: 1, ancho: 800 });
    expect(r.medido).toBeUndefined();
    expect(r.avisos.join(' ')).toContain('2 hojas');
    expect([png!.ancho, png!.alto]).toEqual([r.ancho, r.alto]);
    // El tabique está pintado, y en gris: no es una marca.
    const [x, y] = en(r, 25, 15);
    expect(esBlanco(png!.px(x, y))).toBe(false);
    expect(esMarca(png!.px(x, y))).toBe(false);
  });

  it('un recuento marca cada símbolo con su anillo, en la hoja donde están', () => {
    const { r, png } = vista({ que: 'recuento', bloque: 'ENCH16', hoja: [1], ancho: 1000 });
    expect(r).toMatchObject({ hoja: 1, medido: { cantidad: 3, enLaVista: 3, fueraDeLaVista: 0 } });
    // El anillo va en el centro del símbolo, que mide 0,3 de ancho.
    for (const x of [5, 6, 7]) {
      const [px, py] = en(r, x + 0.15, 5);
      expect(esMarca(png!.px(px, py))).toBe(true);
    }
    const [lx, ly] = en(r, 30, 24);
    expect(esBlanco(png!.px(lx, ly))).toBe(true);
  });

  it('una superficie rellena el recinto; una longitud pinta el trazo en grueso', () => {
    const a = vista({ que: 'area', capa: 'SUP', ancho: 1000 });
    expect(a.r.medido).toMatchObject({ cantidad: 80, elementos: 1 });
    const [cx, cy] = en(a.r, 17, 12);
    const [r, g, b] = a.png!.px(cx, cy);
    // El relleno es translúcido: rosado, ni blanco ni el color entero.
    expect(r! > g! && r! > b! && g! > 150 && g! < 250).toBe(true);
    const [bx, by] = en(a.r, 10, 14);
    expect(esMarca(a.png!.px(bx, by))).toBe(true);

    const l = vista({ que: 'longitud', capa: 'TABIQUE', ancho: 1000 });
    expect(l.r.medido).toMatchObject({ cantidad: 10 });
    const [tx, ty] = en(l.r, 25, 15);
    expect(esMarca(l.png!.px(tx, ty))).toBe(true);
    expect(esMarca(l.png!.px(tx + 1, ty))).toBe(true);
  });

  it('lo marcado en dos hojas las coge las dos, y lo avisa; verHoja y verZona encuadran', () => {
    const dos = vista({ que: 'recuento', bloque: 'ENCH16', ancho: 800 });
    expect(dos.r.hoja).toBeUndefined();
    expect(dos.r.medido).toMatchObject({ cantidad: 4, enLaVista: 4 });
    expect(dos.r.avisos.join(' ')).toContain('2 hojas');

    const h2 = vista({ que: 'recuento', bloque: 'ENCH16', verHoja: 2, ancho: 800 });
    expect(h2.r).toMatchObject({
      hoja: 2,
      medido: { cantidad: 4, enLaVista: 1, fueraDeLaVista: 3 },
    });

    const zona = vista({ verZona: [8, 20, 4, 3], ancho: 400 });
    expect(zona.r.caja).toEqual([4, 3, 8, 20]);
    expect(zona.r.alto).toBeGreaterThan(zona.r.ancho);
    expect(vista({ verHoja: 9 }).r).toMatchObject({ ok: false });
  });

  it('con obra y fila marca lo de esa fila del plan', () => {
    expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
    expect(
      editarObra(fichero, [
        { op: 'crear_capitulo', titulo: 'Reforma' },
        { op: 'crear_partida', capitulo: '1', titulo: 'Base de enchufe', ud: 'ud' },
        {
          op: 'plan_fila',
          que: 'Enchufes',
          plano,
          consulta: { que: 'recuento', bloque: 'ENCH16', hoja: [1] },
          partida: '1.1',
        },
      ]).ok,
    ).toBe(true);
    const l = leerObra(fichero);
    if (!l.ok) throw new Error(l.mensaje);
    cargarEnStore(l.data);
    const fila = useObraStore.getState().planMedicion!.filas[0]!.id;
    expect(escribirObra(fichero, toSerializable(useObraStore.getState()), l.sello).ok).toBe(true);
    const r = ejecutar('plano_vista', { obra: fichero, fila }) as unknown as Salida;
    expect(r).toMatchObject({ ok: true, fila, hoja: 1, medido: { cantidad: 3 } });
    expect(ejecutar('plano_vista', { obra: fichero, fila: 'noexiste' }).ok).toBe(false);
  });

  it('guardar deja el PNG en su ruta; la CLI no escribe la imagen en la terminal', () => {
    const png = join(carpeta, 'vistas', 'enchufes.png');
    const r = ejecutar('plano_vista', { plano, que: 'recuento', bloque: 'ENCH16', guardar: png });
    expect(r).toMatchObject({ ok: true, guardada: png });
    expect(existsSync(png)).toBe(true);
    expect(leerPng(readFileSync(png)).ancho).toBe(r.ancho);
    expect(ejecutar('plano_vista', { plano, guardar: join(carpeta, 'x.jpg') }).ok).toBe(false);
    const c = cli(['plano_vista', '--plano', plano], '0.0.0');
    expect(c.codigo).toBe(0);
    expect(c.salida).not.toContain(CLAVE_IMAGEN);
    expect(JSON.parse(c.salida)).toMatchObject({ ok: true, hoja: 1 });
  });

  it('por MCP llega el JSON y, detrás, la imagen', async () => {
    const [c, s] = InMemoryTransport.createLinkedPair();
    await servir('0.0.0', s);
    const cliente = new Client({ name: 'prueba', version: '1' });
    await cliente.connect(c);
    const r = await cliente.callTool({
      name: 'plano_vista',
      arguments: { plano, que: 'recuento', bloque: ['ENCH16'], hoja: [1], ancho: 600 },
    });
    const contenido = r.content as {
      type: string;
      text?: string;
      data?: string;
      mimeType?: string;
    }[];
    expect(contenido.map((x) => x.type)).toEqual(['text', 'image']);
    expect(JSON.parse(contenido[0]!.text!)).toMatchObject({ ok: true, medido: { cantidad: 3 } });
    expect(contenido[0]!.text).not.toContain(CLAVE_IMAGEN);
    expect(contenido[1]!.mimeType).toBe('image/png');
    expect(leerPng(Buffer.from(contenido[1]!.data!, 'base64')).ancho).toBe(600);
    await cliente.close();
  });
});
