/* Marcador de las líneas que el agente midió sobre un DWG (B2): «?» propuesta,
   darla por buena (sola o con las de la partida), «✎» retocada, y que se ve
   aunque el visor de planos esté apagado. */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NewCadLine } from '../../core/cadLineas';
import { origenCadLegible } from '../../core/planoDatos';
import type { OrigenCad, Partida, PlanoMeta } from '../../core/types';
import { __resetPlanosForTests } from '../../persist/planos';
import { fromSerializable, useObraStore, type ObraData } from '../../store';
import { useMedUiStore } from '../../store/medUiStore';
import { __resetHistoryForTests, initHistory, undo } from '../../store/temporal';
import { usePlanoUiStore } from '../../store/planoUiStore';
import a0 from '../../test/fixtures/planos/obra-v6-a0.json';
import { __setPlanosActivosForTests } from '../planos/flag';
import { DetailPanel } from './DetailPanel';

const A0 = a0 as unknown as ObraData;
const st = () => useObraStore.getState();
const partida = () => st().partidas.c02!.find((p) => p.id === 'p-enchufes')! as Partida;
const panel = () => render(<DetailPanel p={partida()} chapterId="c02" />);

const origen = (hoja: number, uds: number): OrigenCad => ({
  tipo: 'cad',
  plano: { nombre: 'proyecto.dwg', ruta: 'planos/proyecto.dwg', huella: 'a'.repeat(64) },
  medicionId: 'm1',
  consulta: { que: 'recuento', bloque: ['ENCH16'], hoja: [7, 8] },
  unidades: 'm',
  parte: { por: 'hoja', hoja },
  magnitud: 'recuento',
  cantidad: uds,
  elementos: uds,
  slots: ['uds'],
  valores: { uds },
  propuesta: true,
  at: '2026-11-27T10:00:00.000Z',
});
const linea = (comment: string, hoja: number, uds: number): NewCadLine => ({
  comment,
  uds,
  largo: '',
  ancho: '',
  alto: '',
  origen: origen(hoja, uds),
});
const cad = (i: number) => partida().med[i]!.origen as OrigenCad;

beforeEach(async () => {
  await __resetPlanosForTests();
  __resetHistoryForTests();
  usePlanoUiStore.getState().reset();
  useMedUiStore.getState().reset();
  __setPlanosActivosForTests(true);
  st().loadObra(fromSerializable(structuredClone(A0)));
  // La partida tiene ya una línea del PDF (la 1): las del DWG son la 2 y la 3.
  st().addCadLines('c02', 'p-enchufes', [
    linea('Planta baja', 7, 31),
    linea('Planta primera', 8, 12),
  ]);
  initHistory(useObraStore);
});
afterEach(() => {
  __resetHistoryForTests();
  __setPlanosActivosForTests(false);
  document.body.innerHTML = '';
});

describe('marcador de una línea medida sobre un DWG', () => {
  it('propuesta: «?», y el popover dice de qué dibujo y con qué consulta', async () => {
    panel();
    expect(partida().med).toHaveLength(3);
    expect(origenCadLegible(partida().med[1]!.origen)).toBe(true);
    const m = await screen.findByRole('button', { name: /^Línea 2: propuesta, sin revisar/ });
    expect(m).toHaveTextContent('2?');
    expect(m).toHaveAttribute('tabindex', '-1');
    fireEvent.click(m);
    expect(screen.getByText('proyecto.dwg')).toBeInTheDocument();
    expect(screen.getByText('Recuento · bloque ENCH16 · hoja 7, 8')).toBeInTheDocument();
    expect(screen.getByText(/Hoja 7 · 31 ud/)).toBeInTheDocument();
    expect(screen.getByText(/La midió Claude sobre el plano/)).toBeInTheDocument();
    // No hay visor de CAD todavía: nada de «Ver en plano».
    expect(screen.queryByRole('button', { name: 'Ver en plano' })).toBeNull();
  });

  it('«Dar por buena» quita la marca de esa línea y es un paso de deshacer', async () => {
    const r = panel();
    fireEvent.click(await screen.findByRole('button', { name: /^Línea 2: propuesta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Dar por buena' }));
    expect(cad(1).propuesta).toBeUndefined();
    expect(cad(2).propuesta).toBe(true);
    expect(partida().med[1]!.uds).toBe(31); // los números no cambian
    r.unmount();
    panel();
    const m = await screen.findByRole('button', { name: /^Línea 2: medida en el plano/ });
    expect(m).toHaveTextContent(/^2$/);
    fireEvent.click(m);
    expect(screen.queryByRole('button', { name: 'Dar por buena' })).toBeNull();
    undo();
    expect(cad(1).propuesta).toBe(true);
  });

  it('«Dar por buenas las 2 de la partida»', async () => {
    panel();
    fireEvent.click(await screen.findByRole('button', { name: /^Línea 3: propuesta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Dar por buenas las 2 de la partida' }));
    expect(cad(1).propuesta).toBeUndefined();
    expect(cad(2).propuesta).toBeUndefined();
  });

  it('retocada a mano: «✎», lo que dio el plano y «Desvincular»', async () => {
    useObraStore.setState((s) => {
      s.partidas.c02!.find((p) => p.id === 'p-enchufes')!.med[1]!.uds = 30;
    });
    panel();
    const m = await screen.findByRole('button', { name: /^Línea 2: retocada a mano/ });
    expect(m).toHaveTextContent('✎');
    fireEvent.click(m);
    expect(screen.getByText(/el plano dio 31 ud/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular del plano' }));
    expect(partida().med[1]!.origen).toBeUndefined();
    expect(partida().med[1]!.uds).toBe(30);
  });

  it('con el dibujo adjunto como plano, «Ver en plano» lo abre en su hoja', async () => {
    panel();
    fireEvent.click(await screen.findByRole('button', { name: /^Línea 3: propuesta/ }));
    // Sin el dibujo en la obra, dice qué fichero adjuntar.
    expect(screen.getByText(/Adjunta «proyecto.dwg» en Planos/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver en plano' })).toBeNull();

    const meta: PlanoMeta = {
      id: 'pl-cad',
      tipo: 'cad',
      nombre: 'proyecto',
      archivo: 'proyecto.dwg',
      tamano: 10,
      huella: 'a'.repeat(64),
      paginas: 14,
      escalas: {},
    };
    st().attachPlano({ meta, expect: { docToken: st().docToken } });
    fireEvent.click(await screen.findByRole('button', { name: 'Ver en plano' }));
    // La línea 3 es la de la hoja 8.
    expect(usePlanoUiStore.getState()).toMatchObject({ planoId: 'pl-cad', pagina: 8 });
    expect(usePlanoUiStore.getState().destacar).toMatchObject({
      planoId: 'pl-cad',
      lineId: partida().med[2]!.id,
    });
    expect(st().lateral).toBe('planos');
  });

  it('se ve aunque el visor de planos esté apagado', async () => {
    __setPlanosActivosForTests(false);
    panel();
    expect(await screen.findByRole('button', { name: /^Línea 2: propuesta/ })).toBeInTheDocument();
  });
});
