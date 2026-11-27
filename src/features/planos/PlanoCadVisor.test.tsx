/* El visor con un dibujo CAD de verdad (C1), de punta a punta: se abre ya
   calibrado, tiene capas, se mide sobre él con las herramientas de siempre y la
   medida es la del dibujo, y lo que midió el agente sale marcado. */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewCadLine } from '../../core/cadLineas';
import { origenLegible, planoLegible } from '../../core/planoDatos';
import type { PlanoMeta, Punto } from '../../core/types';
import { useSessionStore } from '../../persist';
import { __resetPlanosForTests } from '../../persist/planos';
import { __setLockManagerForTests } from '../../persist/tabLock';
import { useObraStore, useToastStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __resetHistoryForTests, initHistory } from '../../store/temporal';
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

/* Una hoja A3 a 1:100, en metros: un tabique de 10 m y dos enchufes. */
const TABIQUE = linea('TABIQUE', 2, 2, 12, 2);
const ENCHUFES = [inserto('ELEC', 'ENCH16', 5, 5), inserto('ELEC', 'ENCH16', 6, 5)];
const BYTES = dxf(
  [
    rectangulo('formato', 0, 0, 38.5, 28.3),
    TABIQUE,
    ...ENCHUFES,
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

function clic(lienzo: HTMLElement, [x, y]: Punto) {
  const v = JSON.parse(lienzo.dataset.vista!) as { s: number; tx: number; ty: number };
  fireEvent.click(lienzo, {
    clientX: v.tx + v.s * x,
    clientY: v.ty + v.s * (ALTO - y),
    detail: 1,
    button: 0,
  });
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
