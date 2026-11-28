/* Las zonas con nombre en el visor (v17): marcarlas con dos clics y un nombre,
   verlas en la página, renombrarlas y quitarlas, y que lo medido dentro de una
   lleve su nombre en el comentario. Con el motor de PDF doble. */
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Punto } from '../../core/types';
import { useAppHotkeys } from '../../hooks/useAppHotkeys';
import { useSessionStore } from '../../persist';
import { __resetPlanosForTests } from '../../persist/planos';
import { useObraStore, useToastStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __resetHistoryForTests, initHistory, undo } from '../../store/temporal';
import { METRO_1_50 } from '../../test/pdfMinimo';
import { EJEMPLO, abrirEjemploPlanos } from './ejemplo';
import { __setMotorPdfForTests } from './motor';
import { crearAdapterFake } from './pdfAdapter.fake';
import { PlanosPanel } from './PlanosPanel';

const st = () => useObraStore.getState();
const P = (id: string) =>
  Object.values(st().partidas)
    .flat()
    .find((p) => p.id === id)!;
const A3_Y1 = 841.89;
const m = METRO_1_50;

function Harness() {
  useAppHotkeys({ onHelp: () => undefined });
  return <PlanosPanel estrecha={false} onCerrar={() => st().setPlanosOpen(false)} />;
}

async function montar() {
  __setMotorPdfForTests(crearAdapterFake());
  await abrirEjemploPlanos();
  __resetHistoryForTests();
  initHistory(useObraStore);
  const utils = render(<Harness />);
  const lienzo = await screen.findByRole('application');
  await waitFor(() => expect(screen.queryByText('Pintando…')).toBeNull());
  const visor = utils.container.querySelector<HTMLElement>('[data-planos-viewer]')!;
  return { ...utils, lienzo, visor };
}

function clic(lienzo: HTMLElement, [x, y]: Punto) {
  const v = JSON.parse(lienzo.dataset.vista!) as { s: number; tx: number; ty: number };
  fireEvent.click(lienzo, {
    clientX: v.tx + v.s * x,
    clientY: v.ty + v.s * (A3_Y1 - y),
    detail: 1,
    button: 0,
  });
}

/** Marca una zona que cubre el tabique del ejemplo y le pone nombre. */
function marcarZona(lienzo: HTMLElement, nombre: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
  fireEvent.click(screen.getByRole('button', { name: /Marcar una zona/ }));
  clic(lienzo, [100, 100]);
  clic(lienzo, [100 + 8 * m, 200 + 8 * m]);
  const dialogo = screen.getByRole('dialog', { name: 'Zonas de la página' });
  fireEvent.change(within(dialogo).getByLabelText('Nombre de la zona'), {
    target: { value: nombre },
  });
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
}

beforeEach(async () => {
  await __resetPlanosForTests();
  usePlanoUiStore.getState().reset();
  useSessionStore.setState({ readonly: false, readonlyMotivo: null });
  useToastStore.getState().clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom: sin canvas
});
afterEach(() => {
  __setMotorPdfForTests(null);
  __resetHistoryForTests();
  vi.restoreAllMocks();
});

describe('las zonas en el visor', () => {
  it('se marcan con dos clics y un nombre, y se ven en la página', async () => {
    const { lienzo, container } = await montar();
    marcarZona(lienzo, 'Vivienda A');
    const [z] = st().zonas!;
    expect(z).toMatchObject({
      nombre: 'Vivienda A',
      tipo: 'pdf',
      hoja: 1,
      plano: { nombre: 'planta-baja-ejemplo.pdf' },
    });
    expect(z!.caja[0]).toBeCloseTo(100, 0);
    expect(z!.caja[3]).toBeCloseTo(200 + 8 * m, 0);
    expect(container.querySelector('[data-zona-nombre="Vivienda A"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Zonas: 1 en esta página' })).toBeInTheDocument();
    // Un paso de Deshacer.
    act(() => undo());
    expect(st().zonas).toBeUndefined();
  });

  it('el nombre no se repite; se renombra y se quita desde la lista', async () => {
    const { lienzo, container } = await montar();
    marcarZona(lienzo, 'Vivienda A');
    marcarZona(lienzo, 'vivienda a');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ya hay una zona «Vivienda A» en esta página',
    );
    expect(st().zonas).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Zonas de la página' });
    fireEvent.click(within(dialogo).getByRole('textbox', { name: 'Nombre de la zona Vivienda A' }));
    const editor = within(dialogo).getByRole('textbox', { name: 'Nombre de la zona Vivienda A' });
    fireEvent.change(editor, { target: { value: 'Vivienda 1' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(st().zonas![0]!.nombre).toBe('Vivienda 1');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Quitar la zona Vivienda 1' }));
    expect(st().zonas).toBeUndefined();
    expect(container.querySelector('[data-zona-nombre]')).toBeNull();
  });

  it('Esc deja de marcar sin cerrar el visor', async () => {
    const { lienzo, visor } = await montar();
    fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
    fireEvent.click(screen.getByRole('button', { name: /Marcar una zona/ }));
    clic(lienzo, [100, 100]);
    fireEvent.keyDown(visor, { key: 'Escape' });
    expect(st().lateral).toBe('planos');
    clic(lienzo, [300, 300]);
    expect(screen.queryByLabelText('Nombre de la zona')).toBeNull();
    expect(st().zonas).toBeUndefined();
  });

  it('lo que se mide dentro de una zona lleva su nombre en el comentario', async () => {
    const { lienzo, visor } = await montar();
    marcarZona(lienzo, 'Vivienda A');
    fireEvent.click(screen.getByRole('radio', { name: 'Longitud' }));
    clic(lienzo, EJEMPLO.tabiqueDe);
    clic(lienzo, EJEMPLO.tabiqueA);
    fireEvent.keyDown(visor, { key: 'Enter' });
    const comentario = screen.getByRole('textbox', { name: 'Comentario de la línea' });
    expect(comentario).toHaveValue('Vivienda A');
    fireEvent.keyDown(comentario, { key: 'Enter' });
    expect(P(EJEMPLO.tabique).med[0]!.comment).toBe('PB · Vivienda A');
  });

  it('en solo lectura se ven, pero no se marcan', async () => {
    const { lienzo } = await montar();
    marcarZona(lienzo, 'Vivienda A');
    act(() => useSessionStore.setState({ readonly: true, readonlyMotivo: 'otra-pestana' }));
    fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
    expect(screen.queryByRole('button', { name: /Marcar una zona/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quitar la zona/ })).toBeNull();
    const dialogo = screen.getByRole('dialog', { name: 'Zonas de la página' });
    expect(within(dialogo).getByText('Vivienda A')).toBeInTheDocument();
  });
});
