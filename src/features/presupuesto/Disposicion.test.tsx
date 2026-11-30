import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useObraStore } from '../../store';
import { PresupuestoView } from './PresupuestoView';

// El ancho ÚTIL del área lo da `useElementWidth` (ResizeObserver, que jsdom no
// tiene): aquí se fija a mano para cruzar los cortes de disposición.
const ancho = vi.hoisted(() => ({ px: 0 }));
vi.mock('../../hooks/useElementWidth', () => ({ useElementWidth: () => ancho.px }));

beforeEach(() => {
  useObraStore.getState().reset();
});
afterEach(() => {
  ancho.px = 0;
  document.body.innerHTML = '';
});

function p111() {
  return useObraStore.getState().partidas['01']!.find((p) => p.id === 'p111')!;
}

/** Edita el precio de la primera partida (p111) por su celda editable. */
function editarPrecio(valor: string) {
  fireEvent.click(screen.getAllByRole('button', { name: 'Precio unitario' })[0]!);
  const input = screen.getAllByLabelText('Precio unitario')[0] as HTMLInputElement;
  fireEvent.change(input, { target: { value: valor } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('Presupuesto: tres disposiciones por ancho útil (auditoría de UI, fase 2)', () => {
  it('desde 780 px, la tabla completa', () => {
    ancho.px = 1100;
    render(<PresupuestoView compact={false} />);
    expect(screen.getByText('Nº / código')).toBeInTheDocument();
    expect(screen.getByText('Ud.')).toBeInTheDocument();
    expect(document.querySelectorAll('thead th')).toHaveLength(7);
  });

  it('entre 480 y 779 px, tabla compacta: una columna menos y la unidad con la cantidad', () => {
    ancho.px = 600;
    render(<PresupuestoView compact={false} />);
    expect(screen.queryByText('Nº / código')).toBeNull();
    expect(screen.queryByText('Ud.')).toBeNull();
    expect(document.querySelectorAll('thead th')).toHaveLength(6);
    // Sigue siendo una tabla, con el código, la unidad y el título a mano.
    expect(document.querySelector('table')).not.toBeNull();
    expect(screen.getByText('E02EM030')).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Unidad de medida de la partida' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('textbox', { name: 'Título de la partida' }).length).toBeGreaterThan(
      0,
    );
  });

  it('un escritorio de 1440 con un panel lateral abierto (514 px útiles) ve la tabla compacta', () => {
    ancho.px = 514;
    render(<PresupuestoView compact={false} />);
    expect(document.querySelector('table')).not.toBeNull();
    expect(document.querySelectorAll('thead th')).toHaveLength(6);
  });

  it('por debajo de 480 px, filas de dos líneas sin tabla', () => {
    ancho.px = 358;
    render(<PresupuestoView compact />);
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByText('E02EM030')).toBeInTheDocument();
    expect(screen.getByText('Excavación en zanjas a máquina')).toBeInTheDocument();
  });

  it('manda el ancho medido: una ventana de móvil con 600 px útiles ve la tabla compacta', () => {
    ancho.px = 600;
    render(<PresupuestoView compact />);
    expect(document.querySelector('table')).not.toBeNull();
  });

  it.each([
    ['tabla', 1100],
    ['tabla compacta', 600],
    ['filas', 358],
  ])('el precio se edita en la disposición de %s', (_nombre, px) => {
    ancho.px = px;
    render(<PresupuestoView compact={px < 480} />);
    editarPrecio('21,5');
    expect(p111().precio).toBe(21.5);
  });

  it.each([
    ['tabla', 1100],
    ['tabla compacta', 600],
    ['filas', 358],
  ])('la partida se despliega con su botón en la disposición de %s', (_nombre, px) => {
    ancho.px = px;
    render(<PresupuestoView compact={px < 480} />);
    const btn = screen.getAllByRole('button', { name: /^Desplegar partida / })[0]!;
    fireEvent.click(btn);
    expect(useObraStore.getState().openPartidaId).toBe('p111');
    expect(screen.getByRole('tab', { name: /^Medición/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Zanjas de saneamiento')).toBeInTheDocument();
  });
});

describe('Presupuesto: la partida desplegada en estrecho', () => {
  it('en la tabla compacta ancha (≥ 640) la medición sigue en tabla', () => {
    ancho.px = 700;
    render(<PresupuestoView compact={false} />);
    fireEvent.click(screen.getByText('E02EM030'));
    expect(screen.getByText('Comentario')).toBeInTheDocument(); // cabecera de la tabla de medición
  });

  it('por debajo de 640 la medición pasa a lista, con las columnas rotuladas una vez', () => {
    ancho.px = 514;
    render(<PresupuestoView compact={false} />);
    fireEvent.click(screen.getByText('E02EM030'));
    expect(screen.queryByText('Comentario')).toBeNull();
    expect(screen.getAllByText('Longitud')).toHaveLength(1);
    expect(screen.getByText('Añadir línea')).toBeInTheDocument();
  });
});

describe('Presupuesto en filas (móvil)', () => {
  beforeEach(() => {
    ancho.px = 358;
  });

  it('tocar la fila la despliega; plegada, el título no es un campo', () => {
    render(<PresupuestoView compact />);
    expect(screen.queryByRole('textbox', { name: 'Título de la partida' })).toBeNull();
    fireEvent.click(screen.getByText('Excavación en zanjas a máquina'));
    expect(useObraStore.getState().openPartidaId).toBe('p111');
    // Desplegada, el título se edita en el sitio.
    fireEvent.click(screen.getByRole('textbox', { name: 'Título de la partida' }));
    const campo = screen.getByRole('textbox', { name: 'Título de la partida' });
    fireEvent.change(campo, { target: { value: 'Excavación en zanjas' } });
    fireEvent.keyDown(campo, { key: 'Enter' });
    expect(p111().title).toBe('Excavación en zanjas');
  });

  it('editar cantidad, unidad o precio no despliega la fila', () => {
    render(<PresupuestoView compact />);
    editarPrecio('19');
    fireEvent.click(screen.getAllByRole('button', { name: 'Unidad de medida de la partida' })[0]!);
    expect(useObraStore.getState().openPartidaId).toBeNull();
    expect(p111().precio).toBe(19);
  });

  it('cada subcapítulo tiene su «+» y la lista acaba en una fila de texto', () => {
    render(<PresupuestoView compact />);
    const antes = useObraStore.getState().partidas['01']!.length;
    fireEvent.click(screen.getByRole('button', { name: 'Añadir partida a 1.1' }));
    const ps = useObraStore.getState().partidas['01']!;
    expect(ps).toHaveLength(antes + 1);
    // Una sola fila de texto «Añadir partida…», al final: no una por subcapítulo.
    expect(screen.getAllByText(/^Añadir partida/)).toHaveLength(1);
  });

  it('el menú de la partida sigue en cada fila', () => {
    render(<PresupuestoView compact />);
    const filas = document.querySelectorAll('[id^="partida-"]');
    expect(filas.length).toBeGreaterThan(0);
    filas.forEach((f) => expect(f.querySelector('button[title="Más acciones"]')).not.toBeNull());
  });
});
