/* Exportar el plano marcado: qué se pinta de cada partida en una página, que
   se pinta donde toca y con su color, la leyenda y el nombre del fichero. */
import { describe, expect, it } from 'vitest';
import type { VistaPagina } from '../../core/planoGeom';
import type {
  Chapter,
  MedLine,
  OrigenCad,
  OrigenPlano,
  Partida,
  PlanoMeta,
  Punto,
} from '../../core/types';
import {
  COLORES_EXPORT,
  LADO_EXPORT,
  MAX_PX_EXPORT,
  TOPE_LEYENDA,
  altoLeyenda,
  escalaDeExport,
  gruposDePagina,
  nombreExport,
  pintarLeyenda,
  pintarMedidas,
  pintarZonas,
  type Ctx,
  type GrupoExport,
} from './exportarPlano';

const PLANO = {
  id: 'pl1',
  nombre: 'A01 Plantas.pdf',
  huella: 'h'.repeat(64),
  paginas: 3,
} as PlanoMeta;
const CAD = {
  id: 'pl2',
  nombre: 'proyecto.dwg',
  archivo: 'proyecto.dwg',
  huella: 'c'.repeat(64),
  paginas: 2,
  tipo: 'cad',
} as PlanoMeta;

const enPdf = (
  herramienta: OrigenPlano['herramienta'],
  puntos: Punto[],
  pagina = 1,
  planoId = 'pl1',
): OrigenPlano =>
  ({
    planoId,
    huella: 'h'.repeat(64),
    pagina,
    formaId: `f-${Math.random()}`,
    herramienta,
    magnitud:
      herramienta === 'recuento' ? 'recuento' : herramienta === 'longitud' ? 'longitud' : 'area',
    slots: ['largo'],
    valores: { largo: 1 },
    puntos,
    calRev: 'r1',
    mPorUnidad: herramienta === 'recuento' ? 1 : 0.035,
    n: 100,
    at: '2026-11-28',
  }) as OrigenPlano;

const enCad = (ids: string[] | undefined, hoja = 1): OrigenCad => ({
  tipo: 'cad',
  plano: { nombre: 'proyecto.dwg', huella: 'c'.repeat(64) },
  medicionId: 'm1',
  consulta: { que: 'recuento', bloque: ['ENCH16'], hoja: [hoja] },
  unidades: 'm',
  parte: { por: 'hoja', hoja },
  magnitud: 'recuento',
  cantidad: 3,
  elementos: 3,
  ...(ids ? { ids } : {}),
  slots: ['uds'],
  valores: { uds: 3 },
  at: '2026-11-28',
});

let nLinea = 0;
const linea = (l: Partial<MedLine>): MedLine => ({
  id: `l${nLinea++}`,
  comment: '',
  uds: '',
  largo: '',
  ancho: '',
  alto: '',
  ...l,
});
const partida = (id: string, pos: string, ud: string, med: MedLine[]): Partida =>
  ({
    id,
    pos,
    code: id,
    title: `Partida ${pos}`,
    ud,
    precio: 1,
    desc: '',
    items: [],
    med,
  }) as Partida;

const CHAPTERS = [
  { id: 'c2', code: '2', title: 'Dos' },
  { id: 'c1', code: '1', title: 'Uno' },
] as Chapter[];

describe('gruposDePagina', () => {
  const partidas = {
    c1: [
      partida('a', '1.1', 'm²', [
        linea({
          uds: 1,
          largo: 12.5,
          origen: enPdf('superficie', [
            [0, 0],
            [10, 0],
            [10, 10],
          ]),
        }),
        linea({
          uds: -1,
          largo: 2,
          origen: enPdf('rectangulo', [
            [1, 1],
            [2, 1],
            [2, 2],
            [1, 2],
          ]),
        }),
        linea({
          uds: 1,
          largo: 99,
          origen: enPdf(
            'superficie',
            [
              [0, 0],
              [1, 0],
              [1, 1],
            ],
            2,
          ),
        }),
        linea({ uds: 1, largo: 7 }),
      ]),
      partida('sin', '1.2', 'ud', [linea({ uds: 4 })]),
    ],
    c2: [
      partida('b', '2.1', 'ud', [
        linea({
          uds: 3,
          origen: enPdf('recuento', [
            [5, 5],
            [6, 5],
            [7, 5],
          ]),
        }),
        linea({ uds: 9, origen: enPdf('recuento', [[5, 5]], 1, 'otro-plano') }),
      ]),
    ],
  };

  it('una partida por grupo, en el orden del presupuesto, con lo de esta página y su suma', () => {
    const g = gruposDePagina({ chapters: CHAPTERS, partidas, plano: PLANO, pagina: 1 });
    expect(g.map((x) => [x.n, x.pos, x.lineas, x.cantidad, x.color])).toEqual([
      [1, '2.1', 1, 3, COLORES_EXPORT[0]],
      [2, '1.1', 2, 10.5, COLORES_EXPORT[1]],
    ]);
    expect(g[1]!.formas.map((f) => [f.herramienta, f.resta])).toEqual([
      ['superficie', false],
      ['rectangulo', true],
    ]);
    // La página 2 solo tiene la otra superficie; la 3, nada.
    expect(gruposDePagina({ chapters: CHAPTERS, partidas, plano: PLANO, pagina: 2 })).toMatchObject(
      [{ pos: '1.1', lineas: 1, cantidad: 99 }],
    );
    expect(gruposDePagina({ chapters: CHAPTERS, partidas, plano: PLANO, pagina: 3 })).toEqual([]);
  });

  it('las medidas de consulta de un dibujo: en la página donde están sus elementos', () => {
    const cad = {
      c1: [
        partida('e', '1.1', 'ud', [
          linea({ uds: 3, origen: enCad(['A', 'B', 'C']) }),
          linea({ uds: 3, origen: enCad(undefined, 2) }),
        ]),
      ],
    };
    const marcasCad = (ids: readonly string[]) => [
      {
        pagina: 1,
        trazos: [],
        puntos: ids.map((_, i) => [i, 0] as Punto),
        caja: [0, 0, 1, 1] as [number, number, number, number],
      },
    ];
    const p1 = gruposDePagina({
      chapters: CHAPTERS,
      partidas: cad,
      plano: CAD,
      pagina: 1,
      marcasCad,
    });
    expect(p1).toMatchObject([{ lineas: 1, cantidad: 3, sinDibujar: 0 }]);
    expect(p1[0]!.marcas[0]!.puntos).toHaveLength(3);
    // La que no guarda sus elementos va por su hoja, y se dice que no se dibuja.
    const p2 = gruposDePagina({
      chapters: CHAPTERS,
      partidas: cad,
      plano: CAD,
      pagina: 2,
      marcasCad,
    });
    expect(p2).toMatchObject([{ lineas: 1, sinDibujar: 1, marcas: [] }]);
    // En otro plano no sale.
    expect(gruposDePagina({ chapters: CHAPTERS, partidas: cad, plano: PLANO, pagina: 1 })).toEqual(
      [],
    );
  });
});

/** Un contexto 2D que apunta lo que se le pide. */
function ctxFalso() {
  const llamadas: {
    que: string;
    args: unknown[];
    fillStyle: unknown;
    strokeStyle: unknown;
    alpha: number;
    dash: number[];
  }[] = [];
  let dash: number[] = [];
  const pila: { fillStyle: unknown; strokeStyle: unknown; alpha: number; dash: number[] }[] = [];
  const c = {
    fillStyle: '#000' as unknown,
    strokeStyle: '#000' as unknown,
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textBaseline: 'alphabetic',
    textAlign: 'left',
    lineJoin: 'miter',
    lineCap: 'butt',
    setLineDash: (d: number[]) => {
      dash = d;
    },
    measureText: (s: string) => ({ width: s.length * 7 }),
    save: () =>
      pila.push({
        fillStyle: c.fillStyle,
        strokeStyle: c.strokeStyle,
        alpha: c.globalAlpha as number,
        dash,
      }),
    restore: () => {
      const e = pila.pop()!;
      c.fillStyle = e.fillStyle;
      c.strokeStyle = e.strokeStyle;
      c.globalAlpha = e.alpha;
      dash = e.dash;
    },
  } as Record<string, unknown>;
  for (const que of [
    'beginPath',
    'moveTo',
    'lineTo',
    'closePath',
    'arc',
    'stroke',
    'fill',
    'fillRect',
    'fillText',
  ])
    c[que] = (...args: unknown[]) =>
      llamadas.push({
        que,
        args,
        fillStyle: c.fillStyle,
        strokeStyle: c.strokeStyle,
        alpha: c.globalAlpha as number,
        dash,
      });
  return { ctx: c as unknown as Ctx, llamadas };
}

const grupo = (g: Partial<GrupoExport>): GrupoExport => ({
  n: 1,
  partidaId: 'p',
  pos: '1.1',
  titulo: 'Solado de gres',
  ud: 'm²',
  color: '#e11d48',
  formas: [],
  marcas: [],
  lineas: 1,
  cantidad: 12.5,
  sinDibujar: 0,
  ...g,
});

describe('pintarMedidas', () => {
  // Una página de 100 × 50 a 2 px por unidad: (10, 40) cae en el píxel (20, 20).
  const v: VistaPagina = { caja: [0, 0, 100, 50], rotacion: 0, pxPorUnidad: 2 };

  it('un recinto se rellena y se contornea con el color de su partida, con su insignia', () => {
    const { ctx, llamadas } = ctxFalso();
    pintarMedidas(
      ctx,
      [
        grupo({
          n: 7,
          formas: [
            {
              herramienta: 'superficie',
              puntos: [
                [10, 40],
                [30, 40],
                [30, 20],
              ],
              resta: false,
            },
          ],
        }),
      ],
      v,
      1,
    );
    expect(llamadas.find((l) => l.que === 'moveTo')!.args).toEqual([20, 20]);
    const relleno = llamadas.find((l) => l.que === 'fill')!;
    expect(relleno).toMatchObject({ fillStyle: '#e11d48' });
    expect(relleno.alpha).toBeLessThan(0.5);
    expect(llamadas.find((l) => l.que === 'stroke')).toMatchObject({
      strokeStyle: '#e11d48',
      alpha: 1,
      dash: [],
    });
    expect(llamadas.filter((l) => l.que === 'closePath')).toHaveLength(2);
    expect(llamadas.find((l) => l.que === 'fillText')!.args[0]).toBe('7');
  });

  it('lo que resta va a trazos; una longitud no se cierra; un recuento, un círculo por punto', () => {
    const a = ctxFalso();
    pintarMedidas(
      a.ctx,
      [
        grupo({
          formas: [
            {
              herramienta: 'rectangulo',
              puntos: [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ],
              resta: true,
            },
          ],
        }),
      ],
      v,
      1,
    );
    expect(a.llamadas.find((l) => l.que === 'stroke')!.dash.length).toBe(2);

    const b = ctxFalso();
    pintarMedidas(
      b.ctx,
      [
        grupo({
          formas: [
            {
              herramienta: 'longitud',
              puntos: [
                [0, 0],
                [10, 0],
                [10, 10],
              ],
              resta: false,
            },
          ],
        }),
      ],
      v,
      1,
    );
    expect(b.llamadas.some((l) => l.que === 'closePath')).toBe(false);
    expect(b.llamadas.filter((l) => l.que === 'lineTo')).toHaveLength(2);

    const c = ctxFalso();
    pintarMedidas(
      c.ctx,
      [
        grupo({
          formas: [
            {
              herramienta: 'recuento',
              puntos: [
                [1, 1],
                [2, 2],
                [3, 3],
              ],
              resta: false,
            },
          ],
        }),
      ],
      v,
      1,
    );
    // Tres puntos (relleno y borde de cada uno) y una sola insignia (dos discos).
    expect(c.llamadas.filter((l) => l.que === 'arc')).toHaveLength(3 * 2 + 2);
    expect(c.llamadas.filter((l) => l.que === 'fillText')).toHaveLength(1);
  });

  it('las medidas de consulta: sus trazos en grueso y un anillo por símbolo', () => {
    const { ctx, llamadas } = ctxFalso();
    pintarMedidas(
      ctx,
      [
        grupo({
          marcas: [
            {
              trazos: [
                [
                  [0, 0],
                  [10, 0],
                ],
              ],
              puntos: [
                [5, 5],
                [6, 6],
              ],
            },
          ],
        }),
      ],
      v,
      1,
    );
    expect(llamadas.filter((l) => l.que === 'lineTo')).toHaveLength(1);
    expect(llamadas.filter((l) => l.que === 'arc')).toHaveLength(2 + 2);
    expect(llamadas.filter((l) => l.que === 'fillText')).toHaveLength(1);
  });
});

describe('pintarZonas', () => {
  it('cada zona: su contorno a trazos y su nombre, en su sitio', () => {
    const { ctx, llamadas } = ctxFalso();
    const v: VistaPagina = { caja: [0, 0, 100, 50], rotacion: 0, pxPorUnidad: 2 };
    pintarZonas(ctx, [{ nombre: 'Vivienda A', caja: [10, 10, 40, 40] }], v, 1);
    const trazo = llamadas.find((l) => l.que === 'stroke')!;
    expect(trazo.dash.length).toBe(2);
    expect(llamadas.find((l) => l.que === 'moveTo')!.args).toEqual([20, 80]);
    const nombre = llamadas.find((l) => l.que === 'fillText')!;
    expect(nombre.args.slice(0, 3)).toEqual(['Vivienda A', 28, 27]);
  });
});

describe('la leyenda y el fichero', () => {
  const cab = {
    obra: 'Reforma Camelias',
    plano: 'A01 Plantas.pdf',
    pagina: 'P2',
    escala: '1:100',
    fecha: '28/11/2026',
  };

  it('dice la obra, el plano y, por partida, su número, su título y lo que suma', () => {
    const { ctx, llamadas } = ctxFalso();
    pintarLeyenda(ctx, [grupo({ n: 3, sinDibujar: 2 })], cab, 500, 1000, 1);
    const textos = llamadas.filter((l) => l.que === 'fillText').map((l) => String(l.args[0]));
    expect(textos[0]).toBe('Reforma Camelias');
    expect(textos[1]).toContain('A01 Plantas.pdf  ·  P2  ·  1:100  ·  Medido a 28/11/2026');
    expect(textos).toContain('3');
    expect(textos).toContain('12,50 m²');
    expect(
      textos.some((t) => t.includes('1.1  Solado de gres') && t.includes('2 sin dibujar')),
    ).toBe(true);
    // Empieza en su franja: nada se escribe por encima.
    expect(
      llamadas.filter((l) => l.que === 'fillText').every((l) => (l.args[2] as number) > 500),
    ).toBe(true);
  });

  it('sin medidas lo dice; con demasiadas, corta y dice cuántas faltan', () => {
    const a = ctxFalso();
    pintarLeyenda(a.ctx, [], cab, 0, 800, 1);
    expect(a.llamadas.some((l) => String(l.args[0]).includes('No hay ninguna medida'))).toBe(true);
    const muchos = Array.from({ length: TOPE_LEYENDA + 5 }, (_, i) => grupo({ n: i + 1 }));
    const b = ctxFalso();
    pintarLeyenda(b.ctx, muchos, cab, 0, 800, 1);
    expect(b.llamadas.some((l) => String(l.args[0]) === '… y 5 partidas más')).toBe(true);
    expect(altoLeyenda(TOPE_LEYENDA + 5, 1)).toBe(altoLeyenda(TOPE_LEYENDA, 1) + 22);
    expect(altoLeyenda(2, 2)).toBe(2 * altoLeyenda(2, 1));
  });

  it('un título largo se recorta para dejar sitio a la cantidad', () => {
    const { ctx, llamadas } = ctxFalso();
    pintarLeyenda(ctx, [grupo({ titulo: 'x'.repeat(400) })], cab, 0, 600, 1);
    const fila = llamadas.map((l) => String(l.args[0])).find((t) => t.startsWith('1.1'))!;
    expect(fila.endsWith('…')).toBe(true);
    expect(fila.length * 7).toBeLessThan(600);
  });

  it('la imagen: el lado mayor a su tamaño, sin pasarse de área', () => {
    expect(escalaDeExport({ vista: [0, 0, 1190, 842] }) * 1190).toBeCloseTo(LADO_EXPORT);
    const s = escalaDeExport({ vista: [0, 0, 3000, 3000] });
    expect(s * 3000 * s * 3000).toBeLessThanOrEqual(MAX_PX_EXPORT + 1);
    expect(escalaDeExport({ vista: [0, 0, 0, 0] })).toBe(1);
  });

  it('el nombre del fichero no lleva la extensión del plano ni caracteres prohibidos', () => {
    expect(nombreExport('A01 Plantas.pdf', 'P2')).toBe('Plano marcado - A01 Plantas - P2.png');
    expect(nombreExport('obra/planta: baja?.DWG', 'Pág. 3')).toBe(
      'Plano marcado - obra planta baja - Pág. 3.png',
    );
  });
});
