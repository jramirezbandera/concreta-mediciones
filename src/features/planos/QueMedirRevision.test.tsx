/* C2: el panel «Qué medir» (las partidas con su estado, junto al plano) y el modo
   de revisión (las líneas que propuso el agente, una a una en su plano). */
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewCadLine } from '../../core/cadLineas';
import { origenCadLegible, planoLegible } from '../../core/planoDatos';
import type { Chapter, MedLine, Partida, PartidasMap, PlanoMeta } from '../../core/types';
import { useSessionStore } from '../../persist';
import { __resetPlanosForTests } from '../../persist/planos';
import { __setLockManagerForTests } from '../../persist/tabLock';
import { useObraStore, useToastStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __resetHistoryForTests, initHistory, undo } from '../../store/temporal';
import { dxf, inserto, linea, rectangulo, texto } from '../../test/dxfPrueba';
import { FakeLockManager } from '../../test/fakeLocks';
import { adjuntarPlano } from './adjuntar';
import { EJEMPLO, abrirEjemploPlanos } from './ejemplo';
import { __setMotorPdfForTests } from './motor';
import { crearAdapterFake } from './pdfAdapter.fake';
import { PlanosPanel } from './PlanosPanel';
import { RevisionBanda } from './RevisionBanda';
import {
  cuentaQueMedir,
  filasQueMedir,
  filtrarQueMedir,
  otraPropuesta,
  propuestasPendientes,
} from './queMedir';

const st = () => useObraStore.getState();
const ui = () => usePlanoUiStore.getState();
const P = (id: string) =>
  Object.values(st().partidas)
    .flat()
    .find((p) => p.id === id)!;

/* ---- lo puro ---------------------------------------------------------------- */

const partida = (id: string, pos: string, ud: string, med: MedLine[] = [], extra: Partial<Partida> = {}): Partida => ({
  id,
  pos,
  code: `C${pos}`,
  title: `Partida ${pos}`,
  ud,
  precio: 10,
  desc: '',
  med,
  items: [],
  ...extra,
});
const aMano = (id: string, uds: number): MedLine => ({ id, comment: '', uds, largo: '', ancho: '', alto: '' });
const propuesta = (id: string, uds: number, aceptada = false): MedLine => ({
  ...aMano(id, uds),
  origen: {
    tipo: 'cad',
    plano: { nombre: 'proyecto.dxf', huella: 'a'.repeat(64) },
    medicionId: 'm1',
    consulta: { que: 'recuento', bloque: ['ENCH16'] },
    unidades: 'm',
    parte: { por: 'total' },
    magnitud: 'recuento',
    cantidad: uds,
    elementos: uds,
    slots: ['uds'],
    valores: { uds },
    ...(aceptada ? {} : { propuesta: true }),
    at: '2026-11-27T10:00:00.000Z',
  },
});

describe('las filas de «Qué medir»', () => {
  const chapters: Chapter[] = [
    { id: 'c1', code: '1', title: 'Albañilería', children: [{ id: 's1', code: '1.1', title: 'Tabiques' }] },
    { id: 'c2', code: '2', title: 'Electricidad' },
    { id: 'c3', code: '3', title: 'Vacío' },
  ];
  const partidas: PartidasMap = {
    c1: [
      partida('p-sub', '1.1.1', 'm²', [aMano('l1', 2)], { sub: 's1' }),
      partida('p-dir', '1.1', 'm', []),
    ],
    c2: [
      partida('p-prop', '2.1', 'ud', [propuesta('l2', 31), propuesta('l3', 4), propuesta('l4', 2, true)]),
      partida('p-fija', '2.2', 'ud', [], { cantidad: 5 }),
    ],
    c3: [],
  };
  const grupos = filasQueMedir(chapters, partidas, null);

  it('van por capítulo, en el orden del presupuesto, cada una con su estado', () => {
    expect(grupos.map((g) => g.chapter.code)).toEqual(['1', '2']);
    // Primero las del capítulo y luego las de sus subcapítulos.
    expect(grupos[0]!.filas.map((f) => [f.partida.pos, f.estado])).toEqual([
      ['1.1', 'pendiente'],
      ['1.1.1', 'medida'],
    ]);
    expect(grupos[1]!.filas.map((f) => [f.partida.pos, f.estado, f.propuestas, f.dePlano])).toEqual([
      ['2.1', 'por-revisar', 2, 3],
      ['2.2', 'medida', 0, 0], // con cantidad fija: está medida, a mano
    ]);
    expect(cuentaQueMedir(grupos)).toEqual({ total: 4, pendientes: 1, porRevisar: 1, medidas: 2, propuestas: 2 });
  });

  it('se filtran por estado y se buscan por posición, código o título', () => {
    const pos = (g: typeof grupos) => g.flatMap((x) => x.filas.map((f) => f.partida.pos));
    expect(pos(filtrarQueMedir(grupos, 'pendientes', ''))).toEqual(['1.1']);
    expect(pos(filtrarQueMedir(grupos, 'por-revisar', ''))).toEqual(['2.1']);
    expect(pos(filtrarQueMedir(grupos, 'todas', 'c2.'))).toEqual(['2.1', '2.2']);
    expect(pos(filtrarQueMedir(grupos, 'todas', 'PARTIDA 1.1.1'))).toEqual(['1.1.1']);
    expect(filtrarQueMedir(grupos, 'pendientes', 'electricidad')).toEqual([]);
  });

  it('la cola de la revisión: las propuestas sin revisar, en orden, y a cuál se pasa', () => {
    const lista = propuestasPendientes(chapters, partidas);
    expect(lista.map((p) => [p.lineId, p.partida.pos, p.n, p.parcial])).toEqual([
      ['l2', '2.1', 1, 31],
      ['l3', '2.1', 2, 4],
    ]);
    expect(otraPropuesta(lista, 'l2', 1)).toBe('l3');
    expect(otraPropuesta(lista, 'l3', 1)).toBeNull();
    expect(otraPropuesta(lista, 'l3', -1)).toBe('l2');
    // Al decidir la actual, la siguiente que no sea de las decididas.
    expect(otraPropuesta(lista, 'l2', 1, new Set(['l2', 'l3']))).toBeNull();
    // Una que ya no está: la primera.
    expect(otraPropuesta(lista, 'ya-no', 1)).toBe('l2');
  });
});

describe('una línea repartida en varias hojas', () => {
  it('la banda dice en cuáles está y lleva a cada una', () => {
    const plano: PlanoMeta = {
      id: 'pl1',
      tipo: 'cad',
      nombre: 'proyecto',
      archivo: 'proyecto.dxf',
      tamano: 10,
      huella: 'a'.repeat(64),
      paginas: 3,
      escalas: {},
    };
    useObraStore.setState({
      chapters: [{ id: 'c2', code: '2', title: 'Electricidad' }],
      partidas: { c2: [partida('p-prop', '2.1', 'ud', [propuesta('l2', 15), propuesta('l3', 4)])] },
      planos: [plano],
    });
    act(() => ui().setRevision({ actual: 'l2' }));
    render(<RevisionBanda />);
    const banda = screen.getByRole('region', { name: 'Revisión de las líneas propuestas' });
    // En una sola hoja (o sin saberlo todavía) no se dice nada.
    expect(within(banda).queryByText(/Está en/)).toBeNull();
    // El visor, que conoce el dibujo, dice dónde está lo que contó la línea.
    act(() =>
      ui().setEnHojas({
        lineId: 'l2',
        hojas: [
          { pagina: 2, n: 14 },
          { pagina: 3, n: 1 },
        ],
      }),
    );
    expect(banda).toHaveTextContent(/Está en 2 hojas/);
    fireEvent.click(within(banda).getByRole('button', { name: 'Hoja 3 · 1' }));
    expect(ui().pagina).toBe(3);
    expect(within(banda).getByRole('button', { name: 'Hoja 3 · 1' })).toHaveAttribute('aria-pressed', 'true');
    // Lo de otra línea no se enseña en esta.
    act(() => ui().setEnHojas({ lineId: 'l3', hojas: [{ pagina: 1, n: 2 }, { pagina: 2, n: 2 }] }));
    expect(within(banda).queryByText(/Está en/)).toBeNull();
  });
});

/* ---- en el visor ------------------------------------------------------------- */

const TABIQUE = linea('TABIQUE', 2, 2, 12, 2);
const ENCHUFES = [inserto('ELEC', 'ENCH16', 5, 5), inserto('ELEC', 'ENCH16', 6, 5)];
const BYTES = dxf(
  [rectangulo('formato', 0, 0, 38.5, 28.3), TABIQUE, ...ENCHUFES, texto('TXT', 30, 2, 0.5, 'PLANTA BAJA')],
  [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
);
const idDe = (e: { pares: [number, string | number][] }) => String(e.pares.find(([c]) => c === 5)![1]);

async function montar() {
  __setMotorPdfForTests(crearAdapterFake());
  await abrirEjemploPlanos();
  const r = await adjuntarPlano(new File([BYTES], 'proyecto.dxf'));
  expect(r.kind).toBe('ok');
  __resetHistoryForTests();
  initHistory(useObraStore);
  const utils = render(<PlanosPanel estrecha={false} onCerrar={() => st().setPlanosOpen(false)} />);
  await screen.findByRole('application');
  await waitFor(() => expect(screen.queryByText('Pintando…')).toBeNull());
  const plano = st().planos.find((p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad')!;
  return { ...utils, plano };
}

/** Dos líneas que propone el agente en el tabique: el tabique y los enchufes. */
function proponer(plano: PlanoMeta): void {
  const base = {
    tipo: 'cad' as const,
    plano: { nombre: 'proyecto.dxf', huella: plano.huella },
    unidades: 'm' as const,
    parte: { por: 'total' as const },
    propuesta: true as const,
    at: '2026-11-27T10:00:00.000Z',
  };
  const lineas: NewCadLine[] = [
    {
      comment: 'Tabique',
      uds: 1,
      largo: 10,
      ancho: '',
      alto: '',
      origen: {
        ...base,
        medicionId: 'm1',
        consulta: { que: 'longitud', capa: ['TABIQUE'] },
        magnitud: 'longitud',
        cantidad: 10,
        elementos: 1,
        ids: [idDe(TABIQUE)],
        slots: ['largo'],
        valores: { largo: 10 },
      },
    },
    {
      comment: 'Otro tabique',
      uds: 1,
      largo: 4,
      ancho: '',
      alto: '',
      origen: {
        ...base,
        plano: { nombre: 'otro.dwg', huella: 'b'.repeat(64) },
        medicionId: 'm2',
        consulta: { que: 'longitud', capa: ['T2'] },
        magnitud: 'longitud',
        cantidad: 4,
        elementos: 1,
        ids: ['FFFF'],
        slots: ['largo'],
        valores: { largo: 4 },
      },
    },
  ];
  act(() => st().addCadLines(EJEMPLO.capitulo, EJEMPLO.tabique, lineas));
}

beforeEach(async () => {
  await __resetPlanosForTests();
  __setLockManagerForTests(new FakeLockManager());
  usePlanoUiStore.getState().reset();
  useSessionStore.setState({ readonly: false, readonlyMotivo: null });
  useToastStore.getState().clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom: sin canvas
});
afterEach(() => {
  __setMotorPdfForTests(null);
  __setLockManagerForTests(null);
  __resetHistoryForTests();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('«Qué medir» junto al plano', () => {
  it('se abre desde la cabecera y enseña las partidas con su estado', async () => {
    await montar();
    expect(screen.queryByRole('complementary', { name: 'Qué medir' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    const panel = screen.getByRole('complementary', { name: 'Qué medir' });
    expect(screen.getByRole('button', { name: 'Qué medir' })).toHaveAttribute('aria-pressed', 'true');
    const filas = within(panel).getAllByRole('listitem');
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent(/1\.1.*Tabique de ladrillo.*pendiente/);
    expect(within(panel).getByRole('radio', { name: /Pendientes 2/ })).toBeInTheDocument();
    // La partida abierta va señalada.
    expect(within(filas[0]!).getByRole('button', { name: /Tabique/ })).toHaveAttribute('aria-current', 'true');
    // Se busca.
    fireEvent.change(within(panel).getByRole('textbox', { name: /Buscar partida/ }), { target: { value: 'solado' } });
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(within(panel).getByRole('button', { name: 'Cerrar «Qué medir»' }));
    expect(screen.queryByRole('complementary', { name: 'Qué medir' })).toBeNull();
  });

  it('al pinchar una partida pendiente se abre y queda armada su herramienta', async () => {
    await montar();
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    const panel = screen.getByRole('complementary', { name: 'Qué medir' });
    // El solado se mide por superficie.
    fireEvent.click(within(panel).getByRole('button', { name: /Solado/ }));
    expect(st().openPartidaId).toBe(EJEMPLO.solado);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Superficie' })).toBeChecked());
    // El tabique, por metros: Longitud.
    fireEvent.click(within(panel).getByRole('button', { name: /Tabique/ }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Longitud' })).toBeChecked());
    expect(ui().recientes[ui().planoId!]?.[0]).toBe(EJEMPLO.tabique);
  });

  it('en un dibujo, una partida por unidades queda con Iguales; una ya medida, como estaba', async () => {
    await montar();
    act(() => st().editPartidaField(EJEMPLO.capitulo, EJEMPLO.solado, 'ud', 'ud'));
    act(() => st().setMedForma(EJEMPLO.capitulo, EJEMPLO.solado, 'ud'));
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    const panel = screen.getByRole('complementary', { name: 'Qué medir' });
    fireEvent.click(within(panel).getByRole('button', { name: /Solado/ }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Iguales' })).toBeChecked());
    // Una partida con medición no cambia la herramienta.
    act(() => st().addMedLine(EJEMPLO.capitulo, EJEMPLO.tabique));
    act(() => st().editMedLine(EJEMPLO.capitulo, EJEMPLO.tabique, 0, 'largo', 3));
    fireEvent.click(within(panel).getByRole('button', { name: /Tabique/ }));
    expect(st().openPartidaId).toBe(EJEMPLO.tabique);
    expect(screen.getByRole('radio', { name: 'Iguales' })).toBeChecked();
    expect(within(panel).getAllByRole('listitem')[0]).toHaveTextContent(/medida a mano/);
  });
});

describe('la revisión de lo que propuso el agente', () => {
  it('recorre las propuestas una a una, cada una en su plano, y se dan por buenas o se quitan', async () => {
    const { container, plano } = await montar();
    expect(screen.queryByRole('button', { name: /por revisar/ })).toBeNull();
    proponer(plano);
    act(() => st().revealPartida(EJEMPLO.solado, EJEMPLO.capitulo, null));
    const n = P(EJEMPLO.tabique).med.length;

    fireEvent.click(screen.getByRole('button', { name: '2 por revisar' }));
    const banda = screen.getByRole('region', { name: 'Revisión de las líneas propuestas' });
    expect(banda).toHaveTextContent(/Revisando 1 de 2/);
    expect(banda).toHaveTextContent(/1\.1 Tabique de ladrillo.*Tabique.*10,00 m/);
    expect(banda).toHaveTextContent(/Longitud · capa TABIQUE/);
    // Se abre su partida y lo que midió queda destacado en el plano.
    expect(st().openPartidaId).toBe(EJEMPLO.tabique);
    const [l1, l2] = P(EJEMPLO.tabique).med.slice(-2) as [MedLine, MedLine];
    await waitFor(() =>
      expect(container.querySelector(`[data-marca="${l1.id}"]`)?.getAttribute('class')).toMatch(/formaDestacada/),
    );
    expect(within(banda).getByRole('button', { name: 'Propuesta anterior' })).toBeDisabled();

    // Se da por buena: deja de ser propuesta y se pasa a la siguiente.
    fireEvent.click(within(banda).getByRole('button', { name: 'Dar por buena' }));
    const o1 = P(EJEMPLO.tabique).med.find((l) => l.id === l1.id)!.origen;
    expect(origenCadLegible(o1) && o1.propuesta).toBeUndefined();
    expect(banda).toHaveTextContent(/Revisando 1 de 1/);
    expect(banda).toHaveTextContent(/Otro tabique/);
    // Su dibujo no está adjunto: se dice, y se puede decidir igual.
    expect(banda).toHaveTextContent(/adjunta «otro\.dwg» en Planos/);
    expect(ui().revision?.actual).toBe(l2.id);

    // Se quita: la línea desaparece y la revisión termina.
    fireEvent.click(within(banda).getByRole('button', { name: 'Quitar' }));
    expect(P(EJEMPLO.tabique).med).toHaveLength(n - 1);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Revisión de las líneas propuestas' })).toBeNull());
    expect(ui().revision).toBeNull();
    expect(screen.queryByRole('button', { name: /por revisar/ })).toBeNull();
  });

  it('las de una partida se dan por buenas de una vez, con un solo Deshacer', async () => {
    const { plano } = await montar();
    proponer(plano);
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    const panel = screen.getByRole('complementary', { name: 'Qué medir' });
    expect(within(panel).getAllByRole('listitem')[0]).toHaveTextContent(/2 por revisar/);
    // Desde la fila de la partida.
    fireEvent.click(within(panel).getByRole('button', { name: '2 por revisar' }));
    const banda = screen.getByRole('region', { name: 'Revisión de las líneas propuestas' });
    fireEvent.click(within(banda).getByRole('button', { name: 'Propuesta siguiente' }));
    expect(banda).toHaveTextContent(/Revisando 2 de 2/);
    fireEvent.click(within(banda).getByRole('button', { name: 'Propuesta anterior' }));
    expect(banda).toHaveTextContent(/Revisando 1 de 2/);
    fireEvent.click(within(banda).getByRole('button', { name: 'Las 2 de la partida' }));
    const propuestas = () =>
      P(EJEMPLO.tabique).med.filter((l) => origenCadLegible(l.origen) && l.origen.propuesta).length;
    expect(propuestas()).toBe(0);
    await waitFor(() => expect(ui().revision).toBeNull());
    expect(within(panel).getAllByRole('listitem')[0]).toHaveTextContent(/medida/);
    act(() => {
      undo();
    });
    expect(propuestas()).toBe(2);
  });

  it('si la línea se decide en otro sitio, la revisión sigue con la que quede', async () => {
    const { plano } = await montar();
    proponer(plano);
    fireEvent.click(screen.getByRole('button', { name: '2 por revisar' }));
    const banda = screen.getByRole('region', { name: 'Revisión de las líneas propuestas' });
    const [l1, l2] = P(EJEMPLO.tabique).med.slice(-2) as [MedLine, MedLine];
    // Desde el presupuesto se da por buena la que se estaba mirando.
    act(() => {
      st().acceptCadPropuestas({ lineIds: [l1.id], expect: { docToken: st().docToken } });
    });
    await waitFor(() => expect(ui().revision?.actual).toBe(l2.id));
    expect(banda).toHaveTextContent(/Revisando 1 de 1/);
    fireEvent.click(within(banda).getByRole('button', { name: 'Salir de la revisión' }));
    expect(ui().revision).toBeNull();
    expect(screen.getByRole('button', { name: '1 por revisar' })).toBeInTheDocument();
  });
});

describe('el plan de medición en «Qué medir»', () => {
  /** Dos filas que propone el agente: los enchufes al tabique, y una sin partida. */
  function planear(plano: PlanoMeta): void {
    const dibujo = { nombre: 'proyecto.dxf', huella: plano.huella };
    act(() => {
      st().ponerFilaPlan({
        id: 'f00001',
        que: 'Bases de enchufe',
        plano: dibujo,
        consulta: { que: 'recuento', bloque: ['ENCH16'] },
        partidaId: EJEMPLO.tabique,
        aprox: 2,
      });
      st().ponerFilaPlan({
        id: 'f00002',
        que: 'Tabiquería',
        plano: dibujo,
        consulta: { que: 'longitud', capa: ['TABIQUE'] },
      });
    });
  }
  const fila = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-fila-plan="${id}"]`)!;

  it('cada fila va bajo su partida y el técnico la aprueba: una, o todas de una vez', async () => {
    const { container, plano } = await montar();
    planear(plano);
    __resetHistoryForTests();
    initHistory(useObraStore);
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    const panel = screen.getByRole('complementary', { name: 'Qué medir' });
    expect(container.querySelector('[data-plan-resumen]')).toHaveTextContent(/Plan de medición: 2 filas/);
    // La de los enchufes, bajo el tabique; la otra, en «sin partida».
    const lista = within(panel).getByRole('list', { name: /Lo que mide la partida 1\.1/ });
    expect(within(lista).getByRole('listitem')).toHaveTextContent(/Bases de enchufe.*bloque ENCH16.*unas 2 ud/);
    expect(within(panel).getByRole('region', { name: 'Filas del plan sin partida' })).toHaveTextContent(/Tabiquería/);
    // Se aprueba una.
    fireEvent.click(within(fila(container, 'f00001')).getByRole('button', { name: 'Aprobar' }));
    expect(st().planMedicion!.filas[0]!.aprobada).toBe(true);
    expect(fila(container, 'f00001')).toHaveTextContent(/pendiente/);
    // Y las que quedan, de una vez; un Deshacer lo devuelve.
    fireEvent.click(within(panel).getByRole('button', { name: 'Aprobar la fila sin aprobar' }));
    expect(st().planMedicion!.filas.every((f) => f.aprobada)).toBe(true);
    expect(within(panel).queryByRole('button', { name: /sin aprobar/ })).toBeNull();
    act(() => {
      undo();
    });
    expect(st().planMedicion!.filas.map((f) => !!f.aprobada)).toEqual([true, false]);
  });

  it('el estado de una fila sale de la obra: medida, comprobada o no cuadra', async () => {
    const { container, plano } = await montar();
    planear(plano);
    act(() => {
      st().aprobarFilasPlan({ ids: ['f00001'], aprobada: true, expect: { docToken: st().docToken } });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Qué medir' }));
    // Las líneas que escribe el agente al medir la fila llevan su id.
    const linea: NewCadLine = {
      comment: 'Bases de enchufe',
      uds: 2,
      largo: 1,
      ancho: '',
      alto: '',
      origen: {
        tipo: 'cad',
        plano: { nombre: 'proyecto.dxf', huella: plano.huella },
        medicionId: 'm9',
        fila: 'f00001',
        consulta: { que: 'recuento', bloque: ['ENCH16'] },
        unidades: 'm',
        parte: { por: 'total' },
        magnitud: 'recuento',
        cantidad: 2,
        elementos: 2,
        ids: ENCHUFES.map(idDe),
        slots: ['uds'],
        valores: { uds: 2 },
        fijas: { largo: 1 },
        propuesta: true,
        at: '2026-11-27T10:00:00.000Z',
      },
    };
    act(() => st().addCadLines(EJEMPLO.capitulo, EJEMPLO.tabique, [linea]));
    expect(fila(container, 'f00001')).toHaveTextContent(/2 ud.*medida/);
    const comprobar = (otro: number) =>
      act(() =>
        st().ponerComprobacionFila('f00001', {
          at: '2026-11-27T10:05:00.000Z',
          metodo: 'los textos que contienen «E16»',
          medido: 2,
          otro,
          tolerancia: 0,
          cuadra: otro === 2,
        }),
      );
    comprobar(2);
    expect(fila(container, 'f00001')).toHaveTextContent(/comprobada/);
    expect(container.querySelector('[data-plan-resumen]')).toHaveTextContent(/1 comprobadas/);
    comprobar(3);
    expect(fila(container, 'f00001')).toHaveTextContent(/no cuadra/);
    expect(fila(container, 'f00001')).toHaveAttribute('title', expect.stringMatching(/2 ud por la consulta y 3 ud por los textos/));
    // Una fila se quita del plan; sus líneas se quedan.
    const n = P(EJEMPLO.tabique).med.length;
    fireEvent.click(within(fila(container, 'f00001')).getByRole('button', { name: /Quitar del plan/ }));
    expect(st().planMedicion!.filas.map((f) => f.id)).toEqual(['f00002']);
    expect(P(EJEMPLO.tabique).med).toHaveLength(n);
  });
});
