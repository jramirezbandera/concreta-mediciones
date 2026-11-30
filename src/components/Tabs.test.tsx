import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Segmented, Tabs, type TabItem } from './Tabs';
import { tabIds } from './tabIds';

const ITEMS: TabItem[] = [
  { id: 'med', label: 'Medición', count: 2 },
  { id: 'precio', label: 'Precio' },
  { id: 'notas', label: 'Notas', disabled: true },
  { id: 'docs', label: 'Documentos' },
];

function TabsFixture({ onChange = () => {} }: { onChange?: (id: string) => void }) {
  const [v, setV] = useState('med');
  return (
    <Tabs
      id="p"
      ariaLabel="Secciones"
      items={ITEMS}
      value={v}
      onChange={(id) => {
        onChange(id);
        setV(id);
      }}
    />
  );
}

describe('Tabs (subrayado)', () => {
  it('expone tablist/tab con la activa marcada y la única tabulable', () => {
    render(<TabsFixture />);
    expect(screen.getByRole('tablist', { name: 'Secciones' })).toBeInTheDocument();
    const med = screen.getByRole('tab', { name: /Medición/ });
    const precio = screen.getByRole('tab', { name: 'Precio' });
    expect(med).toHaveAttribute('aria-selected', 'true');
    expect(med).toHaveAttribute('tabindex', '0');
    expect(precio).toHaveAttribute('aria-selected', 'false');
    expect(precio).toHaveAttribute('tabindex', '-1');
  });

  it('con id, cada pestaña apunta a su panel', () => {
    render(<TabsFixture />);
    const ids = tabIds('p', 'precio');
    const precio = screen.getByRole('tab', { name: 'Precio' });
    expect(precio).toHaveAttribute('id', ids.tab);
    expect(precio).toHaveAttribute('aria-controls', ids.panel);
  });

  it('el clic cambia de pestaña', () => {
    const onChange = vi.fn();
    render(<TabsFixture onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Precio' }));
    expect(onChange).toHaveBeenCalledWith('precio');
    expect(screen.getByRole('tab', { name: 'Precio' })).toHaveAttribute('aria-selected', 'true');
  });

  it('→ y ← activan la vecina y le llevan el foco, saltando la desactivada y con vuelta', () => {
    render(<TabsFixture />);
    const lista = screen.getByRole('tablist');
    fireEvent.keyDown(lista, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Precio' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Precio' })).toHaveFocus();
    fireEvent.keyDown(lista, { key: 'ArrowRight' }); // salta «Notas»
    expect(screen.getByRole('tab', { name: 'Documentos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(lista, { key: 'ArrowRight' }); // vuelta al principio
    expect(screen.getByRole('tab', { name: /Medición/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(lista, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Documentos' })).toHaveFocus();
  });

  it('Inicio y Fin van a los extremos', () => {
    render(<TabsFixture />);
    const lista = screen.getByRole('tablist');
    fireEvent.keyDown(lista, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Documentos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(lista, { key: 'Home' });
    expect(screen.getByRole('tab', { name: /Medición/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('la desactivada no se activa con clic', () => {
    const onChange = vi.fn();
    render(<TabsFixture onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Notas' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Segmented', () => {
  function Fixture({ onChange = () => {} }: { onChange?: (id: string) => void }) {
    const [v, setV] = useState('origen');
    return (
      <Segmented
        ariaLabel="Qué se muestra"
        items={[
          { id: 'origen', label: 'A origen' },
          { id: 'parcial', label: 'Esta certificación' },
        ]}
        value={v}
        onChange={(id) => {
          onChange(id);
          setV(id);
        }}
      />
    );
  }

  it('es un grupo de radios con la opción elegida marcada', () => {
    render(<Fixture />);
    expect(screen.getByRole('radiogroup', { name: 'Qué se muestra' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'A origen' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Esta certificación' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Esta certificación' })).toHaveAttribute(
      'tabindex',
      '-1',
    );
  });

  it('clic y flechas cambian la opción', () => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Esta certificación' }));
    expect(onChange).toHaveBeenLastCalledWith('parcial');
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('origen');
    expect(screen.getByRole('radio', { name: 'A origen' })).toHaveFocus();
  });

  it('no avisa si se pulsa la que ya está elegida con el teclado', () => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'Home' });
    expect(onChange).not.toHaveBeenCalled();
  });
});
