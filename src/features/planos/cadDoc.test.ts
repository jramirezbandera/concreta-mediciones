/* Un dibujo CAD como documento del visor (C1): cada hoja es una página en puntos
   de papel con su escala, se pinta por regiones sin las capas ocultas, da sus
   textos y sabe dónde está cada elemento, para marcar lo que midió el agente. */
import { describe, expect, it } from 'vitest';
import { escalaDeHoja, escalasEscritas, mPorPunto } from '../../core/cadPagina';
import { escalaN } from '../../core/planoGeom';
import { tipoDeBytes } from '../../core/planoTipo';
import { dxf, inserto, linea, rectangulo, texto } from '../../test/dxfPrueba';
import { pdfMinimo } from '../../test/pdfMinimo';
import { abrirCad } from './cadDoc';
import { esDocCad } from './cadTipos';
import { motorCad, motorDe } from './motor';
import { ErrorPdf } from './pdfTipos';

/* Dos hojas A3 a 1:100 (marcos de 38,5 × 28,3 m), una al lado de la otra. En la
   primera, un tabique de 10 m, una estancia y dos enchufes; en la segunda, otro
   tabique. Todo en metros. */
const TABIQUE = linea('TABIQUE', 2, 2, 12, 2);
const ESTANCIA = rectangulo('SUP', 3, 10, 7, 13);
const ENCHUFES = [inserto('ELEC', 'ENCH16', 5, 5), inserto('ELEC', 'ENCH16', 6, 5)];
const OTRO = linea('TABIQUE', 52, 2, 57, 2);
const DIBUJO = dxf(
  [
    rectangulo('formato', 0, 0, 38.5, 28.3),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    TABIQUE,
    ESTANCIA,
    ...ENCHUFES,
    OTRO,
    texto('TXT', 30, 2, 0.5, 'PLANTA BAJA'),
    texto('TXT', 80, 2, 0.5, 'PLANTA ALTA'),
    texto('TXT', 4, 12, 0.2, 'SALON'),
  ],
  [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
);
const bytes = () => DIBUJO.slice().buffer as ArrayBuffer;
const idDe = (e: { pares: [number, string | number][] }) =>
  String(e.pares.find(([c]) => c === 5)![1]);

/** Un lienzo de mentira que cuenta lo que se le pinta. */
function lienzoFalso() {
  const n = { tramos: 0, textos: [] as string[], fondo: 0 };
  const ctx = {
    fillRect: () => n.fondo++,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => n.tramos++,
    stroke: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    fillText: (s: string) => n.textos.push(s),
  };
  const lienzo = { width: 0, height: 0, getContext: () => ctx };
  return { lienzo: lienzo as unknown as HTMLCanvasElement, n };
}
const sinAbortar = new AbortController().signal;

describe('el fichero', () => {
  it('se reconoce por sus bytes: PDF, DWG y DXF', () => {
    expect(tipoDeBytes(DIBUJO)).toBe('dxf');
    expect(tipoDeBytes(pdfMinimo([{ mediaBox: [0, 0, 10, 10] }]))).toBe('pdf');
    expect(tipoDeBytes(new TextEncoder().encode('AC1027\0\0\0\0\0\0'))).toBe('dwg');
    expect(tipoDeBytes(new TextEncoder().encode('999\ncomentario\n  0\nSECTION\n'))).toBe('dxf');
    expect(tipoDeBytes(new TextEncoder().encode('esto no es un plano'))).toBeNull();
  });

  it('el motor de un plano CAD es el de CAD, y lo que abre es un DocCad', async () => {
    expect(motorDe('cad')).toBe(motorCad);
    expect(motorDe('pdf')).not.toBe(motorCad);
    const doc = await motorCad.abrir(bytes(), { signal: sinAbortar });
    expect(esDocCad(doc)).toBe(true);
    const ac = new AbortController();
    ac.abort();
    await expect(motorCad.abrir(bytes(), { signal: ac.signal })).rejects.toMatchObject({
      tipo: 'cancelado',
    });
  });

  it('un fichero que no se puede leer, o vacío, con su motivo', () => {
    expect(() => abrirCad(new ArrayBuffer(0))).toThrow(ErrorPdf);
    try {
      abrirCad(new TextEncoder().encode('no es un dxf').buffer as ArrayBuffer);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorPdf);
      expect((e as ErrorPdf).tipo).toBe('danado');
    }
  });
});

describe('las hojas como páginas', () => {
  it('cada hoja es una página del tamaño de su papel, con su escala', async () => {
    const doc = abrirCad(bytes());
    expect(doc.paginas).toBe(2);
    const p = await doc.pagina(1);
    // 38,5 m a 1:100 son 385 mm de papel: 1 091,3 puntos.
    expect(p.rotacion).toBe(0);
    expect(p.vista[0]).toBe(0);
    expect(p.vista[2]).toBeCloseTo((385 / 25.4) * 72, 1);
    expect(p.vista[3]).toBeCloseTo((283 / 25.4) * 72, 1);
    const escalas = doc.escalas()!;
    expect(escalas).toHaveLength(2);
    expect(escalas[0]!.n).toBe(100);
    // La escala cuadra con la del visor: «1:100» en el chip, y un punto son 35,3 mm.
    expect(escalaN(escalas[0]!.mPorUnidad)).toBe(100);
    expect(escalas[0]!.mPorUnidad).toBeCloseTo(mPorPunto(100), 12);
    expect(doc.titulos()).toEqual(['PLANTA BAJA', 'PLANTA ALTA']);
    expect(doc.unidades()).toMatchObject({ unidad: 'm', seguro: true });
  });

  it('lo que se mide sobre la página, a su escala, es lo que mide el dibujo', async () => {
    const doc = abrirCad(bytes());
    const [m] = doc.marcas([idDe(TABIQUE)]);
    const [a, b] = m!.trazos[0]!;
    const puntos = Math.hypot(b![0] - a![0], b![1] - a![1]);
    expect(puntos * doc.escalas()![0]!.mPorUnidad).toBeCloseTo(10, 9);
  });

  it('un dibujo sin marcos es una sola página, y si no se saben las unidades no trae escala', () => {
    const doc = abrirCad(
      dxf([linea('A', 0, 0, 1000, 0), linea('A', 0, 0, 0, 500)]).buffer as ArrayBuffer,
    );
    expect(doc.paginas).toBe(1);
    expect(doc.unidades().seguro).toBe(false);
    expect(doc.escalas()).toBeNull();
    expect(doc.titulos()).toEqual(['']);
  });

  it('la escala de una hoja: la del papel normal, la del cajetín si hay duda', () => {
    expect(escalaDeHoja(38.5)).toBe(100); // A3 a 1:100
    expect(escalaDeHoja(19.25)).toBe(50); // A3 a 1:50
    // 42 m cuadra en A3 a 1:100 y en A1 a 1:50: sin más, el A3; con el cajetín, lo que diga.
    expect(escalaDeHoja(42)).toBe(100);
    expect(escalaDeHoja(42, [50])).toBe(50);
    expect(escalaDeHoja(42, [20])).toBe(100);
    // Lo que no es un marco: la primera que cabe en un A3.
    expect(escalaDeHoja(13.3)).toBe(50);
    expect(escalasEscritas(['ESCALA 1.100', 'E: 1/50', '21.10.2026', '1:7'])).toEqual([100, 50]);
  });
});

describe('pintar', () => {
  it('pinta lo de la página, a su tamaño, y no lo de las capas ocultas', async () => {
    const doc = abrirCad(bytes());
    const p = await doc.pagina(1);
    const a = lienzoFalso();
    await doc.pintar(1, a.lienzo, p.vista, 2, sinAbortar);
    expect(a.lienzo.width).toBe(Math.ceil(p.vista[2] * 2));
    expect(a.lienzo.height).toBe(Math.ceil(p.vista[3] * 2));
    expect(a.n.fondo).toBe(1);
    // El marco (4), el tabique (1), la estancia (4) y los dos enchufes (2); no lo de la otra hoja.
    expect(a.n.tramos).toBe(11);
    expect(a.n.textos.sort()).toEqual(['PLANTA BAJA', 'SALON']);

    doc.ocultar(new Set(['TABIQUE', 'TXT']));
    const b = lienzoFalso();
    await doc.pintar(1, b.lienzo, p.vista, 2, sinAbortar);
    expect(b.n.tramos).toBe(10);
    expect(b.n.textos).toEqual([]);
    // Un bloque se oculta con la capa en la que está insertado.
    doc.ocultar(new Set(['ELEC']));
    const c = lienzoFalso();
    await doc.pintar(1, c.lienzo, p.vista, 2, sinAbortar);
    expect(c.n.tramos).toBe(9);
  });

  it('una región: solo lo que cae en ella, y los textos pequeños no se pintan', async () => {
    const doc = abrirCad(bytes());
    const p = await doc.pagina(1);
    const a = lienzoFalso();
    // La esquina de abajo a la izquierda, con el arranque del tabique.
    await doc.pintar(1, a.lienzo, [0, 0, p.vista[2] / 4, p.vista[3] / 4], 0.2, sinAbortar);
    expect(a.n.tramos).toBeGreaterThan(0);
    expect(a.n.tramos).toBeLessThan(11);
    expect(a.n.textos).toEqual([]);
    const ac = new AbortController();
    ac.abort();
    await expect(doc.pintar(1, a.lienzo, p.vista, 1, ac.signal)).rejects.toMatchObject({
      tipo: 'cancelado',
    });
    await expect(doc.pintar(9, a.lienzo, p.vista, 1, sinAbortar)).rejects.toBeInstanceOf(ErrorPdf);
  });

  it('las capas, con sus entidades, y los textos de cada página', async () => {
    const doc = abrirCad(bytes());
    expect(
      doc
        .capas()
        .map((c) => c.nombre)
        .sort(),
    ).toEqual(['ELEC', 'SUP', 'TABIQUE', 'TXT', 'formato']);
    expect(doc.capas().every((c) => !c.oculta)).toBe(true);
    const t = await doc.textos(2);
    expect(t.map((x) => x.texto)).toEqual(['PLANTA ALTA']);
    // En puntos de la página 2: a 30 m del borde de su hoja.
    expect(t[0]!.caja[0]).toBeCloseTo((30 * 1000 * 72) / 25.4 / 100, 3);
    expect(t[0]!.tamano).toBeCloseTo((0.5 * 1000 * 72) / 25.4 / 100, 3);
    expect(t[0]!.dir).toEqual([1, 0]);
  });
});

describe('marcar lo que se midió', () => {
  it('los trazos y los símbolos de unos elementos, página a página', () => {
    const doc = abrirCad(bytes());
    const ms = doc.marcas([
      idDe(TABIQUE),
      idDe(ESTANCIA),
      ...ENCHUFES.map(idDe),
      idDe(OTRO),
      'NO-ESTA',
    ]);
    expect(ms.map((m) => m.pagina)).toEqual([1, 2]);
    const [uno, dos] = ms;
    // El tabique (2 puntos) y la estancia (cerrada: 5 puntos); los enchufes, por su centro.
    expect(uno!.trazos.map((t) => t.length)).toEqual([2, 5]);
    expect(uno!.puntos).toHaveLength(2);
    expect(dos!.trazos).toHaveLength(1);
    expect(dos!.puntos).toHaveLength(0);
    // La caja coge todo lo marcado: de x = 2 m a x = 12 m.
    const k = (1000 * 72) / 25.4 / 100;
    expect(uno!.caja[0]).toBeCloseTo(2 * k, 3);
    expect(uno!.caja[2]).toBeCloseTo(12 * k, 3);
    expect(doc.marcas(['NO-ESTA'])).toEqual([]);
  });
});
