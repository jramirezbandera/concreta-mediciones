import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toEur } from '../core/money';
import { selectPem, useObraStore } from '../store';
import { Sidebar } from './Sidebar';

beforeEach(() => {
  useObraStore.getState().reset();
});
afterEach(() => {
  document.body.innerHTML = '';
});

const pemEur = () => toEur(selectPem(useObraStore.getState()));

/** La barra lateral con el pie de totales desplegado (plegado solo da PEM y Total). */
function renderSidebar() {
  render(<Sidebar />);
  fireEvent.click(screen.getByRole('button', { name: /Ver el desglose/ }));
}

describe('Sidebar — coeficiente K (Fase B)', () => {
  it('muestra el K vigente (1,0000) en el pie de totales', () => {
    renderSidebar();
    expect(screen.getByLabelText('Coeficiente K')).toHaveTextContent('1,0000');
  });

  it('editar el K inline reescala el PEM (×1,1 → +10 %)', () => {
    renderSidebar();
    const base = pemEur(); // 26.291,91 €
    fireEvent.click(screen.getByLabelText('Coeficiente K')); // entra en edición
    fireEvent.change(screen.getByLabelText('Coeficiente K'), { target: { value: '1,1' } });
    fireEvent.keyDown(screen.getByLabelText('Coeficiente K'), { key: 'Enter' });

    expect(useObraStore.getState().rates.coefK).toBe(1.1);
    expect(pemEur()).toBeGreaterThan(base);
  });

  it('"Ajusta" calcula el K que cuadra el PEM con el objetivo tecleado', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /Ajusta/ }));

    // El modal precarga el PEM actual; lo cambiamos a 30.000 € y aplicamos.
    const input = screen.getByLabelText('PEM objetivo en euros');
    fireEvent.change(input, { target: { value: '30000' } });
    fireEvent.click(screen.getByRole('button', { name: /Aplicar K/ }));

    const s = useObraStore.getState();
    expect(s.rates.coefK).toBe(1.141035); // 30.000 / 26.291,91, a 6 decimales
    // El PEM resultante cuadra con el objetivo dentro de la tolerancia (<1 €).
    expect(Math.abs(pemEur() - 30000)).toBeLessThan(1);
  });

  /* Feedback de obra 2026-08: teclear el K y pinchar fuera APLICA lo tecleado
     (sin obligar a pulsar Enter). El modal del PEM objetivo va aparte: ahí el
     clic fuera no puede descartar la cifra a medio escribir. */
  it('el K se aplica al pinchar fuera, sin pulsar Enter', () => {
    renderSidebar();
    fireEvent.click(screen.getByLabelText('Coeficiente K')); // entra en edición
    fireEvent.change(screen.getByLabelText('Coeficiente K'), { target: { value: '1,1' } });
    fireEvent.blur(screen.getByLabelText('Coeficiente K')); // clic fuera
    expect(useObraStore.getState().rates.coefK).toBe(1.1);
    expect(screen.getByLabelText('Coeficiente K')).toHaveTextContent('1,1000'); // cerrado, ya aplicado
  });

  it('el modal «Ajusta» no se cierra al pinchar en el fondo; Esc sí lo cierra', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /Ajusta/ }));
    fireEvent.change(screen.getByLabelText('PEM objetivo en euros'), { target: { value: '30000' } });
    fireEvent.click(screen.getByRole('dialog').parentElement!); // el overlay
    expect(screen.getByLabelText('PEM objetivo en euros')).toHaveValue('30000');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useObraStore.getState().rates.coefK).toBe(1); // cerrar sin aplicar no toca el K
  });

  it('no aplica un objetivo no numérico (botón deshabilitado)', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /Ajusta/ }));
    const input = screen.getByLabelText('PEM objetivo en euros');
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(screen.getByRole('button', { name: /Aplicar K/ })).toBeDisabled();
    expect(useObraStore.getState().rates.coefK).toBe(1); // intacto
  });
});

describe('Sidebar — pie de totales (auditoría de UI, fase 4)', () => {
  it('plegado: dos líneas, PEM y Total; el K y el IVA, dentro', () => {
    render(<Sidebar />);
    expect(screen.getByText('PEM')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.queryByLabelText('Coeficiente K')).toBeNull();
    expect(screen.queryByText('PEC sin IVA')).toBeNull();
    const boton = screen.getByRole('button', { name: /Ver el desglose/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(boton);
    expect(screen.getByText('PEC sin IVA')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ocultar el desglose' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('plegado, un K distinto de 1 se ve junto al PEM', () => {
    useObraStore.getState().setRates({ coefK: 1.1 });
    render(<Sidebar />);
    expect(screen.getByTitle('Coeficiente K aplicado')).toHaveTextContent('K 1,1000');
  });

  it('sin pie cuando no toca (cajón del móvil, vista Resumen)', () => {
    render(<Sidebar resumen={false} />);
    expect(screen.queryByText('Total')).toBeNull();
  });

  it('los importes de los capítulos van enteros, sin «k»', () => {
    render(<Sidebar />);
    const toda = screen.getByRole('button', { name: /Toda la obra/ });
    expect(toda).toHaveTextContent('26.292');
    expect(toda.textContent).not.toMatch(/k$/);
  });
});
