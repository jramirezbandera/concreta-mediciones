/* La línea de otra partida en la app: el diálogo que la crea, el marcador que
   dice de dónde sale y que la tabla la sigue cuando cambia la otra partida. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partidaCantidad } from '../../core/medicion';
import { useObraStore } from '../../store';
import { PresupuestoView } from './PresupuestoView';

const st = () => useObraStore.getState();
const p = (id: string) => st().partidas['01']!.find((x) => x.id === id)!;

/** Abre la 1.1.2 (pozos) y le añade una línea que sale de la 1.1.1 (zanjas). */
function crearDesdeElDialogo(factor: string) {
  fireEvent.click(screen.getByText('E02SZ070'));
  fireEvent.click(screen.getByText('Línea de otra partida'));
  const dialogo = screen.getByRole('dialog');
  fireEvent.change(within(dialogo).getByLabelText('De qué partida sale'), {
    target: { value: 'zanjas' },
  });
  fireEvent.click(within(dialogo).getByText('Excavación en zanjas a máquina'));
  fireEvent.change(within(dialogo).getByLabelText('Cuánto por cada m³'), {
    target: { value: factor },
  });
  return dialogo;
}

beforeEach(() => {
  st().reset();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('la línea de otra partida', () => {
  it('se crea buscando la partida y escribiendo el factor, y enseña lo que va a dar', () => {
    render(<PresupuestoView compact={false} />);
    const antes = p('p112').med.length;
    const dialogo = crearDesdeElDialogo('0,5');
    // Zanjas: 61,20 + 63,45 = 124,65 m³.
    expect(dialogo.querySelector('[data-derivada-sale]')).toHaveTextContent('124,65 m³ × 0,5');
    fireEvent.click(within(dialogo).getByText('Añadir línea'));
    expect(screen.queryByRole('dialog')).toBeNull();
    const l = p('p112').med.at(-1)!;
    expect(p('p112').med).toHaveLength(antes + 1);
    expect(l).toMatchObject({ uds: 0.5, largo: 124.65 });
    expect(l.origen).toMatchObject({ tipo: 'derivada', partida: 'p111', factor: 0.5 });
  });

  it('no se busca a sí misma, y un factor que no es un número no deja añadir', () => {
    render(<PresupuestoView compact={false} />);
    fireEvent.click(screen.getByText('E02SZ070'));
    fireEvent.click(screen.getByText('Línea de otra partida'));
    const dialogo = screen.getByRole('dialog');
    fireEvent.change(within(dialogo).getByLabelText('De qué partida sale'), {
      target: { value: 'pozos' },
    });
    expect(within(dialogo).queryByText('Excavación en pozos de cimentación')).toBeNull();
    fireEvent.change(within(dialogo).getByLabelText('De qué partida sale'), {
      target: { value: 'zanjas' },
    });
    fireEvent.click(within(dialogo).getByText('Excavación en zanjas a máquina'));
    fireEvent.change(within(dialogo).getByLabelText('Cuánto por cada m³'), {
      target: { value: 'dos' },
    });
    expect(within(dialogo).getByText('Añadir línea')).toBeDisabled();
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('no es un número');
  });

  it('la tabla la sigue, y el marcador dice de dónde sale y la desvincula', () => {
    render(<PresupuestoView compact={false} />);
    const dialogo = crearDesdeElDialogo('2');
    fireEvent.click(within(dialogo).getByText('Añadir línea'));
    const base = partidaCantidad(p('p112')) - 249.3;
    // Cambia la partida de la que sale: la línea cambia sola.
    act(() => st().addMedLines('01', 'p111', [{ uds: 1, largo: 10, ancho: 1, alto: 1 }]));
    expect(p('p112').med.at(-1)).toMatchObject({ uds: 2, largo: 134.65 });
    expect(partidaCantidad(p('p112'))).toBeCloseTo(base + 269.3, 2);

    const marcador = document.querySelector('[data-derivada]') as HTMLElement;
    expect(marcador.getAttribute('data-derivada')).toBe('al-dia');
    fireEvent.click(marcador);
    expect(screen.getByText('1.1.1 Excavación en zanjas a máquina')).toBeInTheDocument();
    expect(screen.getByText('134,65 m³ × 2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Desvincular'));
    expect(p('p112').med.at(-1)!.origen).toBeUndefined();
    expect(p('p112').med.at(-1)).toMatchObject({ uds: 2, largo: 134.65 });
    expect(document.querySelector('[data-derivada]')).toBeNull();
  });

  it('si se borra la partida de la que salía, el marcador lo dice', () => {
    render(<PresupuestoView compact={false} />);
    const dialogo = crearDesdeElDialogo('2');
    fireEvent.click(within(dialogo).getByText('Añadir línea'));
    act(() => st().deletePartida('01', 'p111'));
    const marcador = document.querySelector('[data-derivada]') as HTMLElement;
    expect(marcador.getAttribute('data-derivada')).toBe('sin-partida');
    fireEvent.click(marcador);
    expect(screen.getByText(/ya no está/)).toBeInTheDocument();
  });
});
