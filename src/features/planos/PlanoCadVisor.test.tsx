/* El visor con un dibujo CAD de verdad (C1), de punta a punta: se abre ya
   calibrado, tiene capas, se mide sobre él con las herramientas de siempre y la
   medida es la del dibujo, y lo que midió el agente sale marcado. Con el imán,
   los puntos caen en el dibujo; con Iguales, se pincha un símbolo o una línea
   y entra todo lo que es igual, con su consulta. */
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewCadLine } from '../../core/cadLineas';
import { origenCadLegible, origenLegible, planoLegible } from '../../core/planoDatos';
import type { PlanoMeta, Punto } from '../../core/types';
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

const st = () => useObraStore.getState();
const P = (id: string) =>
  Object.values(st().partidas)
    .flat()
    .find((p) => p.id === id)!;

/* Una hoja A3 a 1:100, en metros: un tabique de 10 m, dos enchufes y un salón de 12 m². */
const TABIQUE = linea('TABIQUE', 2, 2, 12, 2);
const ENCHUFES = [inserto('ELEC', 'ENCH16', 5, 5), inserto('ELEC', 'ENCH16', 6, 5)];
const BYTES = dxf(
  [
    rectangulo('formato', 0, 0, 38.5, 28.3),
    TABIQUE,
    ...ENCHUFES,
    rectangulo('SUP', 3, 10, 7, 13),
    texto('TXT', 4, 11, 0.3, 'SALON'),
    texto('TXT', 30, 2, 0.5, 'PLANTA BAJA'),
  ],
  [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
);
const idDe = (e: { pares: [number, string | number][] }) =>
  String(e.pares.find(([c]) => c === 5)![1]);
/** Puntos de página por metro de dibujo, a 1:100. */
const K = (1000 * 72) / 25.4 / 100;
const ALTO = 28.3 * K;
const enPagina = (x: number, y: number): Punto => [x * K, y * K];

async function montar() {
  __setMotorPdfForTests(crearAdapterFake());
  await abrirEjemploPlanos();
  const r = await adjuntarPlano(new File([BYTES], 'proyecto.dxf'));
  expect(r.kind).toBe('ok');
  __resetHistoryForTests();
  initHistory(useObraStore);
  const utils = render(<PlanosPanel estrecha={false} onCerrar={() => st().setPlanosOpen(false)} />);
  const lienzo = await screen.findByRole('application');
  await waitFor(() => expect(screen.queryByText('Pintando…')).toBeNull());
  const visor = utils.container.querySelector<HTMLElement>('[data-planos-viewer]')!;
  const plano = st().planos.find((p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad')!;
  return { ...utils, lienzo, visor, plano };
}

const enPantalla = (lienzo: HTMLElement, [x, y]: Punto) => {
  const v = JSON.parse(lienzo.dataset.vista!) as { s: number; tx: number; ty: number };
  return { clientX: v.tx + v.s * x, clientY: v.ty + v.s * (ALTO - y) };
};
function clic(lienzo: HTMLElement, p: Punto) {
  fireEvent.click(lienzo, { ...enPantalla(lienzo, p), detail: 1, button: 0 });
}
/** El ratón sobre un punto de la página (en jsdom un `PointerEvent` no lleva coordenadas). */
function mover(lienzo: HTMLElement, p: Punto) {
  fireEvent(lienzo, new MouseEvent('pointermove', { bubbles: true, ...enPantalla(lienzo, p) }));
}
const medidaIguales = (c: HTMLElement) => c.querySelector('[data-iguales-medida]')?.textContent;
const ultima = (id: string) => P(id).med.at(-1)!;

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

describe('un dibujo CAD en el visor', () => {
  it('se abre calibrado, con sus capas, y no pide calibrar', async () => {
    const { lienzo, plano } = await montar();
    expect(lienzo).toHaveAccessibleName(/^Plano página 1, 1:100/);
    expect(screen.getByRole('button', { name: 'Capas' })).toBeInTheDocument();
    // El título de la hoja queda a mano para el selector de páginas.
    expect(usePlanoUiStore.getState().titulos[plano.id]).toEqual(['PLANTA BAJA']);
    fireEvent.click(screen.getByRole('button', { name: 'Capas' }));
    expect(screen.getByRole('checkbox', { name: /TABIQUE/ })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /TABIQUE/ }));
    expect(screen.getByRole('button', { name: 'Capas: 1 ocultas' })).toBeInTheDocument();
  });

  it('una longitud medida con la herramienta de siempre da los metros del dibujo', async () => {
    const { lienzo, visor, plano } = await montar();
    fireEvent.click(screen.getByRole('radio', { name: 'Longitud' }));
    clic(lienzo, enPagina(2, 2));
    clic(lienzo, enPagina(12, 2));
    fireEvent.keyDown(visor, { key: 'Enter' });
    const comentario = screen.getByRole('textbox', { name: 'Comentario de la línea' });
    fireEvent.change(comentario, { target: { value: 'Tabique' } });
    fireEvent.keyDown(comentario, { key: 'Enter' });
    const l = P(EJEMPLO.tabique).med.at(-1)!;
    expect(l.largo).toBe(10);
    expect(origenLegible(l.origen) && l.origen).toMatchObject({
      planoId: plano.id,
      pagina: 1,
      herramienta: 'longitud',
      n: 100,
    });
  });

  it('lo que midió el agente con las líneas de la partida abierta sale marcado', async () => {
    const { container, plano } = await montar();
    expect(container.querySelectorAll('[data-marca]')).toHaveLength(0);
    const base = {
      tipo: 'cad' as const,
      plano: { nombre: 'proyecto.dxf', huella: plano.huella },
      unidades: 'm' as const,
      parte: { por: 'total' as const },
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
          propuesta: true,
        },
      },
      {
        comment: 'De otro dibujo',
        uds: 1,
        largo: 3,
        ancho: '',
        alto: '',
        origen: {
          ...base,
          plano: { nombre: 'otro.dwg', huella: 'b'.repeat(64) },
          medicionId: 'm2',
          consulta: { que: 'longitud' },
          magnitud: 'longitud',
          cantidad: 3,
          elementos: 1,
          ids: [idDe(TABIQUE)],
          slots: ['largo'],
          valores: { largo: 3 },
        },
      },
    ];
    const hit = Object.entries(st().partidas).find(([, ps]) =>
      ps.some((p) => p.id === EJEMPLO.tabique),
    )!;
    st().addCadLines(hit[0], EJEMPLO.tabique, lineas);
    await waitFor(() => expect(container.querySelectorAll('[data-marca]')).toHaveLength(1));
    const marca = container.querySelector('[data-marca]')!;
    expect(marca.querySelectorAll('path')).toHaveLength(1);
    // La insignia lleva el número de la línea y la «?» de propuesta.
    expect(marca.textContent).toMatch(/\d+\?/);

    // «Ver en plano»: la destaca.
    const l = P(EJEMPLO.tabique).med.find((x) => x.comment === 'Tabique')!;
    usePlanoUiStore
      .getState()
      .pedirDestacar({ planoId: plano.id, pagina: 1, formaId: 'm1', lineId: l.id });
    await waitFor(() => expect(marca.getAttribute('class')).toMatch(/formaDestacada/));
  });
});

describe('el imán', () => {
  it('un punto pinchado cerca de un extremo cae en el extremo, y se ve dónde engancha', async () => {
    const { container, lienzo, visor } = await montar();
    expect(screen.getByRole('button', { name: 'Imán' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Longitud' }));
    // A un palmo del arranque del tabique: la marca del extremo.
    mover(lienzo, enPagina(2.2, 2.15));
    expect(container.querySelector('[data-iman]')).toHaveAttribute('data-iman', 'extremo');
    clic(lienzo, enPagina(2.2, 2.15));
    clic(lienzo, enPagina(11.85, 1.8));
    fireEvent.keyDown(visor, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Comentario de la línea' }), { key: 'Enter' });
    expect(ultima(EJEMPLO.tabique).largo).toBe(10);
  });

  it('apagado (I), el punto cae donde se pincha', async () => {
    const { container, lienzo, visor } = await montar();
    fireEvent.keyDown(visor, { key: 'i' });
    expect(screen.getByRole('button', { name: 'Imán' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('radio', { name: 'Longitud' }));
    mover(lienzo, enPagina(2.2, 2.15));
    expect(container.querySelector('[data-iman]')).toBeNull();
    clic(lienzo, enPagina(2.2, 2.15));
    clic(lienzo, enPagina(11.85, 1.8));
    fireEvent.keyDown(visor, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Comentario de la línea' }), { key: 'Enter' });
    expect(ultima(EJEMPLO.tabique).largo).not.toBe(10);
    expect(ultima(EJEMPLO.tabique).largo).toBeCloseTo(9.66, 1);
  });

  it('con Mano no hay imán', async () => {
    const { container, lienzo } = await montar();
    mover(lienzo, enPagina(2.2, 2.15));
    expect(container.querySelector('[data-iman]')).toBeNull();
  });
});

describe('Iguales', () => {
  it('contar iguales: se pincha un símbolo y entran todos, con la consulta en la línea', async () => {
    const { container, lienzo, visor, plano } = await montar();
    const lateral = st().lateral;
    fireEvent.click(screen.getByRole('radio', { name: 'Iguales' }));
    expect(screen.getByRole('radio', { name: 'Iguales' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Mano' })).not.toBeChecked();
    expect(lienzo).toHaveAccessibleName(/herramienta Iguales$/);
    clic(lienzo, enPagina(5.1, 5));
    expect(medidaIguales(container)).toBe('2 × ENCH16');
    // Lo que se va a contar, marcado antes de añadirlo.
    expect(container.querySelectorAll('[data-marca="·previa"] circle')).toHaveLength(2);
    // El tabique se mide en metros: un recuento pide la longitud de cada unidad.
    const anadir = screen.getByRole('button', { name: 'Añadir la línea' });
    expect(anadir).toBeDisabled();
    fireEvent.change(container.querySelector('[data-fija="largo"]')!, { target: { value: '2,5' } });
    expect(anadir).toBeEnabled();
    const n = P(EJEMPLO.tabique).med.length;
    fireEvent.click(anadir);
    expect(P(EJEMPLO.tabique).med).toHaveLength(n + 1);
    const l = ultima(EJEMPLO.tabique);
    expect(l).toMatchObject({ comment: 'Pág. 1 · ENCH16', uds: 2, largo: 2.5 });
    const o = l.origen;
    expect(origenCadLegible(o) && o).toMatchObject({
      tipo: 'cad',
      plano: { nombre: 'proyecto.dxf', huella: plano.huella },
      consulta: { que: 'recuento', bloque: ['ENCH16'], hoja: [1] },
      magnitud: 'recuento',
      cantidad: 2,
      elementos: 2,
      unidades: 'm',
    });
    // La mide el técnico viéndola: no es una propuesta.
    expect(origenCadLegible(o) && o.propuesta).toBeUndefined();
    expect(origenCadLegible(o) && o.ids).toEqual(ENCHUFES.map(idDe));
    // Queda marcada con su número, y la herramienta sigue lista para otro símbolo.
    await waitFor(() => expect(container.querySelectorAll(`[data-marca="${l.id}"] circle`)).toHaveLength(2));
    expect(container.querySelector('[data-marca="·previa"]')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Iguales' })).toBeChecked();
    // Un Deshacer la quita.
    act(() => {
      undo();
    });
    expect(P(EJEMPLO.tabique).med).toHaveLength(n);
    // Esc sale de la herramienta sin cerrar el visor.
    fireEvent.keyDown(visor, { key: 'Escape' });
    expect(screen.getByRole('radio', { name: 'Mano' })).toBeChecked();
    expect(st().lateral).toBe(lateral);
  });

  it('en una zona: solo los que caen dentro del rectángulo que se marca', async () => {
    const { container, lienzo, visor } = await montar();
    fireEvent.keyDown(visor, { key: 'g' });
    clic(lienzo, enPagina(5.1, 5));
    fireEvent.change(screen.getByRole('combobox', { name: 'Dónde se busca' }), { target: { value: 'zona' } });
    expect(screen.getByText(/Pincha una esquina de la zona/)).toBeInTheDocument();
    clic(lienzo, enPagina(4.5, 4.5));
    mover(lienzo, enPagina(5.6, 5.5));
    // La zona se ve mientras se marca: de 4,5 a 5,6 m son 1,1 m de ancho.
    const v = JSON.parse(lienzo.dataset.vista!) as { s: number };
    expect(Number(container.querySelector('[data-zona]')!.getAttribute('width'))).toBeCloseTo(1.1 * K * v.s, 3);
    clic(lienzo, enPagina(5.6, 5.5));
    expect(medidaIguales(container)).toBe('1 × ENCH16');
    expect(container.querySelectorAll('[data-marca="·previa"] circle')).toHaveLength(1);
    expect(container.querySelector('[data-zona]')).not.toBeNull();
    fireEvent.change(container.querySelector('[data-fija="largo"]')!, { target: { value: '1' } });
    fireEvent.keyDown(visor, { key: 'Enter' });
    const o = ultima(EJEMPLO.tabique).origen;
    expect(origenCadLegible(o) && o.consulta.dentro?.map((v) => Math.round(v * 10) / 10)).toEqual([4.5, 4.5, 5.6, 5.5]);
    expect(origenCadLegible(o) && o.cantidad).toBe(1);
  });

  it('longitud por selección: se pincha una línea y entra lo que miden las de su capa', async () => {
    const { container, lienzo } = await montar();
    fireEvent.click(screen.getByRole('radio', { name: 'Iguales' }));
    clic(lienzo, enPagina(8, 2.05));
    expect(medidaIguales(container)).toBe('10,00 m · 1 tramo de TABIQUE');
    expect(container.querySelectorAll('[data-marca="·previa"] path')).toHaveLength(1);
    const comentario = screen.getByRole('textbox', { name: 'Comentario de las líneas' });
    expect(comentario).toHaveValue('TABIQUE');
    fireEvent.change(comentario, { target: { value: 'Tabique de 7' } });
    fireEvent.keyDown(comentario, { key: 'Enter' });
    const l = ultima(EJEMPLO.tabique);
    expect(l).toMatchObject({ comment: 'Pág. 1 · Tabique de 7', uds: 1, largo: 10 });
    expect(origenCadLegible(l.origen) && l.origen.consulta).toEqual({ que: 'longitud', capa: ['TABIQUE'], hoja: [1] });
  });

  it('un recinto en una partida de superficie: una línea con su nombre y sus m²', async () => {
    const { container, lienzo } = await montar();
    act(() => st().revealPartida(EJEMPLO.solado, EJEMPLO.capitulo, null));
    fireEvent.click(screen.getByRole('radio', { name: 'Iguales' }));
    clic(lienzo, enPagina(3.05, 12));
    expect(medidaIguales(container)).toBe('12,00 m² · 1 recinto de SUP');
    expect(screen.getByRole('combobox', { name: 'Qué se mide' })).toHaveValue('area');
    expect(screen.getByRole('checkbox', { name: 'Una línea por recinto' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Añadir la línea' }));
    const l = ultima(EJEMPLO.solado);
    expect(l).toMatchObject({ comment: 'Pág. 1 · SUP · SALON', uds: 1, largo: 12 });
    expect(origenCadLegible(l.origen) && l.origen.parte).toMatchObject({ por: 'elemento' });
    // Su contorno, en la misma partida, pide la altura que lo multiplica.
    clic(lienzo, enPagina(3.05, 12));
    fireEvent.change(screen.getByRole('combobox', { name: 'Qué se mide' }), { target: { value: 'perimetro' } });
    expect(medidaIguales(container)).toBe('14,00 m · 1 recinto de SUP');
    expect(screen.getByRole('button', { name: 'Añadir la línea' })).toBeDisabled();
    fireEvent.change(container.querySelector('[data-fija="factor"]')!, { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir la línea' }));
    expect(ultima(EJEMPLO.solado)).toMatchObject({ largo: 35, expr: { largo: '14×2,5' } });
  });

  it('donde no hay nada, lo dice; y otra herramienta la apaga', async () => {
    const { container, lienzo } = await montar();
    fireEvent.click(screen.getByRole('radio', { name: 'Iguales' }));
    clic(lienzo, enPagina(30, 25));
    expect(screen.getByRole('status')).toHaveTextContent(/Ahí no hay nada que medir/);
    expect(medidaIguales(container)).toBeUndefined();
    fireEvent.click(screen.getByRole('radio', { name: 'Longitud' }));
    expect(screen.getByRole('radio', { name: 'Iguales' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Longitud' })).toBeChecked();
  });
});
