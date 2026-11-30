import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Sheet } from './Sheet';

function Fixture({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        abrir
      </button>
      <Sheet
        open={open}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        title="Filtrar"
      >
        <button type="button">uno</button>
        <button type="button">dos</button>
      </Sheet>
    </>
  );
}

describe('Sheet (hoja inferior)', () => {
  it('no monta nada cerrada', () => {
    render(<Fixture />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('es un diálogo modal con su título, colgado de <body>', () => {
    const { container } = render(<Fixture />);
    fireEvent.click(screen.getByRole('button', { name: 'abrir' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Filtrar');
    // Portal: fuera del árbol que la pide (no la recorta un overflow).
    expect(container.contains(dialog)).toBe(false);
  });

  it('sin título toma el nombre de ariaLabel y no pinta cabecera', () => {
    render(
      <Sheet open onClose={() => {}} ariaLabel="Acciones">
        <button type="button">uno</button>
      </Sheet>,
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Acciones');
    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
  });

  it('al abrir el foco va al panel; Tab cicla dentro', () => {
    render(<Fixture />);
    const abrir = screen.getByRole('button', { name: 'abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    expect(screen.getByRole('dialog')).toHaveFocus();
    // Desde el último control, Tab vuelve al primero (el de cerrar).
    screen.getByRole('button', { name: 'dos' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'dos' })).toHaveFocus();
  });

  it('Escape la cierra y devuelve el foco al botón que la abrió', () => {
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    const abrir = screen.getByRole('button', { name: 'abrir' });
    abrir.focus();
    fireEvent.click(abrir);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(abrir).toHaveFocus();
  });

  it('el toque en el velo cierra; dentro del panel, no', () => {
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'abrir' }));
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pinta el pie cuando se le da', () => {
    render(
      <Sheet open onClose={() => {}} title="T" footer={<button type="button">Aplicar</button>}>
        cuerpo
      </Sheet>,
    );
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeInTheDocument();
  });
});
