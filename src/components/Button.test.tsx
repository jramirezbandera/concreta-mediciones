import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

describe('Button', () => {
  it('es type="button" por defecto: dentro de un formulario no lo envía', () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button>Cancelar</Button>
      </form>,
    );
    const btn = screen.getByRole('button', { name: 'Cancelar' });
    expect(btn).toHaveAttribute('type', 'button');
    fireEvent.click(btn);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('admite type="submit" cuando se pide', () => {
    render(<Button type="submit">Guardar</Button>);
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAttribute('type', 'submit');
  });

  it('llama a onClick, y no si está desactivado', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Emitir</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Emitir' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button onClick={onClick} disabled>
        Emitir
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Emitir' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('variante, tamaño y tono salen como clases distintas', () => {
    render(
      <>
        <Button>a</Button>
        <Button variant="primary" size="sm">
          b
        </Button>
        <Button variant="text" danger>
          c
        </Button>
      </>,
    );
    const [a, b, c] = ['a', 'b', 'c'].map((n) => screen.getByRole('button', { name: n }));
    expect(a!.className).toMatch(/secondary/);
    expect(a!.className).toMatch(/md/);
    expect(b!.className).toMatch(/primary/);
    expect(b!.className).toMatch(/sm/);
    expect(c!.className).toMatch(/text/);
    expect(c!.className).toMatch(/danger/);
    expect(a!.className).not.toMatch(/danger/);
  });

  it('de solo icono: toma el nombre de aria-label y se marca como tal', () => {
    render(<Button icon="settings" aria-label="Ajustes" />);
    const btn = screen.getByRole('button', { name: 'Ajustes' });
    expect(btn.className).toMatch(/iconOnly/);
    expect(btn.querySelector('svg')).not.toBeNull();
  });

  it('pasa el ref y los atributos al <button>', () => {
    let el: HTMLButtonElement | null = null;
    render(
      <Button ref={(n) => void (el = n)} aria-expanded={true} data-x="1">
        Más
      </Button>,
    );
    expect(el).toBe(screen.getByRole('button', { name: 'Más' }));
    expect(el!).toHaveAttribute('aria-expanded', 'true');
    expect(el!).toHaveAttribute('data-x', '1');
  });
});
