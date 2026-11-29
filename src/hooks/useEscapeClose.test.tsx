import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { hasTransientOverlay } from './hotkeyGuards';
import { hayDesplegableAbierto, useEscapeClose } from './useEscapeClose';

function Menu() {
  const [open, setOpen] = useState(false);
  useEscapeClose(open, () => setOpen(false));
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)}>
        abrir
      </button>
      {open && <div data-testid="pop">menú</div>}
    </>
  );
}

describe('useEscapeClose', () => {
  it('Escape cierra el desplegable con el foco fuera de él (en el botón que lo abre)', () => {
    render(<Menu />);
    const btn = screen.getByRole('button', { name: 'abrir' });
    btn.focus();
    fireEvent.click(btn);
    expect(screen.getByTestId('pop')).toBeInTheDocument();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(btn, esc);
    expect(screen.queryByTestId('pop')).toBeNull();
    // Gastado: el atajo global no cierra además la partida abierta.
    expect(esc.defaultPrevented).toBe(true);
  });

  it('no gasta el Escape que otro ya atendió', () => {
    render(<Menu />);
    fireEvent.click(screen.getByRole('button', { name: 'abrir' }));
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    esc.preventDefault();
    fireEvent(document.body, esc);
    expect(screen.getByTestId('pop')).toBeInTheDocument();
  });

  it('mientras está abierto cuenta como UI transitoria aunque no lleve role', () => {
    render(<Menu />);
    expect(hayDesplegableAbierto()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'abrir' }));
    expect(hasTransientOverlay()).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(hayDesplegableAbierto()).toBe(false);
    expect(hasTransientOverlay()).toBe(false);
  });
});
