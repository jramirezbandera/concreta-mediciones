import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useObraStore } from '../../store';
import { CertificacionesView } from './CertificacionesView';

// El ancho ÚTIL del área lo da `useElementWidth` (ResizeObserver, que jsdom no
// tiene): aquí se fija a mano para cruzar los cortes de disposición.
const ancho = vi.hoisted(() => ({ px: 0 }));
vi.mock('../../hooks/useElementWidth', () => ({ useElementWidth: () => ancho.px }));

beforeEach(() => {
  useObraStore.getState().reset();
  useObraStore.getState().setCurCert(0);
});
afterEach(() => {
  ancho.px = 0;
  document.body.innerHTML = '';
});

/** Escribe lo ejecutado de la primera partida (p111) en su campo. */
function editarEjecutado(valor: string) {
  fireEvent.click(screen.getAllByRole('button', { name: 'Cantidad ejecutada' })[0]!);
  const input = screen.getAllByLabelText('Cantidad ejecutada')[0] as HTMLInputElement;
  fireEvent.change(input, { target: { value: valor } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('Certificaciones: tres disposiciones por ancho útil (auditoría de UI, fase 2)', () => {
  it('desde 880 px, la tabla completa de ocho columnas', () => {
    ancho.px = 1000;
    render(<CertificacionesView compact={false} />);
    expect(screen.getByText('Nº · Código')).toBeInTheDocument();
    expect(screen.getByText('Ofertada')).toBeInTheDocument();
    expect(document.querySelectorAll('thead th')).toHaveLength(8);
  });

  it('entre 480 y 879 px, tabla compacta de cinco columnas con lo ofertado bajo el campo', () => {
    ancho.px = 700;
    render(<CertificacionesView compact={false} />);
    expect(screen.queryByText('Nº · Código')).toBeNull();
    expect(screen.queryByText('Ofertada')).toBeNull();
    expect(document.querySelectorAll('thead th')).toHaveLength(5);
    expect(screen.getByText('de 124,65 m³')).toBeInTheDocument();
    expect(screen.getByText('E02EM030')).toBeInTheDocument();
  });

  it('un escritorio de 1440 con un panel lateral abierto (514 px útiles) ve la tabla compacta', () => {
    ancho.px = 514;
    render(<CertificacionesView compact={false} />);
    expect(document.querySelectorAll('thead th')).toHaveLength(5);
  });

  it('por debajo de 480 px, filas de dos líneas sin tabla', () => {
    ancho.px = 358;
    render(<CertificacionesView compact />);
    expect(document.querySelector('thead')).toBeNull();
    expect(screen.getByText('E02EM030')).toBeInTheDocument();
    // La casilla de completar lleva su etiqueta a la vista.
    const casilla = screen.getAllByRole('checkbox', { name: 'Completar partida al 100%' })[0]!;
    expect(casilla).toHaveTextContent('100 %');
  });

  it.each([
    ['tabla', 1000],
    ['tabla compacta', 700],
    ['filas', 358],
  ])('lo ejecutado se edita en la disposición de %s', (_nombre, px) => {
    ancho.px = px;
    render(<CertificacionesView compact={px < 480} />);
    editarEjecutado('10');
    expect(useObraStore.getState().certs[0]!.data.p111).toBe(10);
  });

  it.each([
    ['tabla compacta', 700],
    ['filas', 358],
  ])('en %s el precio unitario sale al desplegar la partida', (_nombre, px) => {
    ancho.px = px;
    render(<CertificacionesView compact={px < 480} />);
    expect(screen.queryByText(/^Precio/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^Desplegar / })[0]!);
    expect(screen.getByText(/^Precio/)).toHaveTextContent('18,42 €');
  });

  it('en filas, completar al 100 % y editar el % siguen funcionando', () => {
    ancho.px = 358;
    render(<CertificacionesView compact />);
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Completar partida al 100%' })[0]!);
    expect(useObraStore.getState().certs[0]!.data.p111).toBe(124.65);
    fireEvent.click(screen.getAllByLabelText('% de ejecución')[0]!);
    const input = screen.getAllByLabelText('% de ejecución')[0] as HTMLInputElement;
    fireEvent.change(input, { target: { value: '50' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useObraStore.getState().certs[0]!.data.p111).toBeCloseTo(62.33, 1);
  });

  it('en filas, un contradictorio se da de alta y se edita en el sitio', () => {
    ancho.px = 358;
    render(<CertificacionesView compact />);
    fireEvent.click(screen.getAllByText('Añadir precio contradictorio')[0]!);
    expect(useObraStore.getState().certs[0]!.extras).toHaveLength(1);
    expect(screen.getByLabelText('Título del contradictorio')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Precio' }));
    const input = screen.getByLabelText('Precio') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useObraStore.getState().certs[0]!.extras![0]!.precio).toBe(12);
  });
});
