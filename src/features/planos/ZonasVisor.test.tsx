/* Las zonas con nombre en el visor (v17): marcarlas con dos clics y un nombre,
   verlas en la página, renombrarlas y quitarlas, y que lo medido dentro de una
   lleve su nombre en el comentario. Con el motor de PDF doble. */
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planoLegible } from '../../core/planoDatos';
import type { PlanoMeta, Punto } from '../../core/types';
import { useAppHotkeys } from '../../hooks/useAppHotkeys';
import { useSessionStore } from '../../persist';
import { __resetPlanosForTests } from '../../persist/planos';
import { useObraStore, useToastStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __resetHistoryForTests, initHistory, undo } from '../../store/temporal';
import { dxf, linea, rectangulo, texto } from '../../test/dxfPrueba';
import { METRO_1_50 } from '../../test/pdfMinimo';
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

  it('con una sola página no hay a dónde copiarlas', async () => {
    const { lienzo } = await montar();
    marcarZona(lienzo, 'Vivienda A');
    fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
    expect(screen.queryByRole('button', { name: /Copiar a otra/ })).toBeNull();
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

describe('copiar las zonas a otra hoja', () => {
  /** Una planta de 10 × 8 m, movida (dx, dy). */
  const planta = (dx: number, dy: number) => [
    linea('MURO', 5 + dx, 5 + dy, 15 + dx, 5 + dy),
    linea('MURO', 15 + dx, 5 + dy, 15 + dx, 13 + dy),
    linea('MURO', 15 + dx, 13 + dy, 5 + dx, 13 + dy),
    linea('MURO', 5 + dx, 13 + dy, 5 + dx, 5 + dy),
    linea('TABIQUE', 9 + dx, 5 + dy, 9 + dx, 10.5 + dy),
    linea('TABIQUE', 5 + dx, 9 + dy, 8.2 + dx, 9 + dy),
  ];
  /* Tres hojas: la planta, la misma planta en otro sitio de la hoja, y una leyenda. */
  const BYTES = dxf([
    rectangulo('formato', 0, 0, 38.5, 28.3),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    rectangulo('formato', 100, 0, 138.5, 28.3),
    ...planta(0, 0),
    ...planta(53, 2),
    texto('TXT', 30, 2, 0.5, 'DISTRIBUCION'),
    texto('TXT', 80, 2, 0.5, 'ELECTRICIDAD'),
    texto('TXT', 130, 2, 0.5, 'LEYENDA'),
  ]);

  async function montarCad() {
    __setMotorPdfForTests(crearAdapterFake());
    await abrirEjemploPlanos();
    const r = await adjuntarPlano(new File([BYTES], 'proyecto.dxf'));
    expect(r.kind).toBe('ok');
    __resetHistoryForTests();
    initHistory(useObraStore);
    const utils = render(<Harness />);
    await screen.findByRole('application');
    await waitFor(() => expect(screen.queryByText('Pintando…')).toBeNull());
    const plano = st().planos.find((p): p is PlanoMeta => planoLegible(p) && p.tipo === 'cad')!;
    const zona = (id: string, nombre: string, caja: [number, number, number, number]) =>
      act(() => {
        st().ponerZona({
          id,
          nombre,
          plano: { nombre: plano.archivo, huella: plano.huella },
          tipo: 'cad',
          hoja: 1,
          caja,
        });
      });
    zona('za', 'Vivienda A', [4, 4, 9, 14]);
    zona('zb', 'Vivienda B', [9, 4, 16, 14]);
    return utils;
  }
  const abrirCopiar = () => {
    fireEvent.click(screen.getByRole('button', { name: /^Zonas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar a otra hoja…' }));
    return screen.getByRole('dialog', { name: 'Zonas de la página' });
  };

  it('van a la otra hoja, donde está allí la planta, en un paso de Deshacer', async () => {
    const { container } = await montarCad();
    const dialogo = abrirCopiar();
    expect(within(dialogo).getByText('Copiar las 2 zonas a…')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Copiar' })).toBeDisabled();
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Hoja 2 · ELECTRICIDAD' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Copiar' }));
    expect(st().zonas!.map((z) => [z.nombre, z.hoja, z.caja])).toEqual([
      ['Vivienda A', 1, [4, 4, 9, 14]],
      ['Vivienda B', 1, [9, 4, 16, 14]],
      ['Vivienda A', 2, [57, 6, 62, 16]],
      ['Vivienda B', 2, [62, 6, 69, 16]],
    ]);
    expect(useToastStore.getState().msg).toBe('2 zonas copiadas a la hoja 2');
    expect(screen.queryByRole('dialog', { name: 'Zonas de la página' })).toBeNull();
    // Se ven al pasar a esa hoja.
    act(() => usePlanoUiStore.getState().setPagina(2));
    await waitFor(() => expect(container.querySelectorAll('[data-zona-nombre]')).toHaveLength(2));
    act(() => undo());
    expect(st().zonas).toHaveLength(2);
  });

  it('otra vez a la misma hoja no las repite; donde no está el dibujo, se avisa', async () => {
    await montarCad();
    let dialogo = abrirCopiar();
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /Hoja 2/ }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Copiar' }));
    dialogo = abrirCopiar();
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /Hoja 2/ }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Copiar' }));
    expect(within(dialogo).getByRole('alert')).toHaveTextContent(
      'Esa hoja ya tiene zonas con esos nombres.',
    );
    expect(st().zonas).toHaveLength(4);
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /Hoja 2/ }));
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Hoja 3 · LEYENDA' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Copiar' }));
    expect(st().zonas!.at(-1)).toMatchObject({ nombre: 'Vivienda B', hoja: 3, caja: [109, 4, 116, 14] });
    expect(useToastStore.getState().msg).toBe(
      '2 zonas copiadas a la hoja 3 · en la 3 no está el mismo dibujo: van en el mismo sitio de la hoja, míralas',
    );
  });
});
