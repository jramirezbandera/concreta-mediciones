import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ObraMeta } from '../persist';
import { useSessionStore } from '../persist';
import { SCHEMA_VERSION, useObraStore } from '../store';
import { ObraSwitcher } from './ObraSwitcher';

const meta = (id: string, name: string, kind?: ObraMeta['kind']): ObraMeta => ({
  id,
  name,
  savedAt: '2026-06-14T00:00:00.000Z',
  schemaVersion: SCHEMA_VERSION,
  ...(kind ? { kind } : {}),
});

beforeEach(() => {
  useObraStore.getState().reset();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('ObraSwitcher (separación obra/referencia)', () => {
  it('lista obras de trabajo pero NO las de solo-referencia', () => {
    useSessionStore.setState({
      obras: [meta('a', 'Obra A'), meta('r', 'Base ITeC', 'reference')],
      activeId: 'a',
      switching: false,
    });
    render(<ObraSwitcher />);
    fireEvent.click(screen.getByTitle('Cambiar de obra'));

    // El nombre de la activa aparece también en el disparador; acotamos al menú.
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitemradio', { name: 'Obra A' })).toBeChecked();
    expect(within(menu).queryByText('Base ITeC')).toBeNull(); // la referencia no contamina el selector
  });

  it('todo neutro: borrar va al final, en rojo, en un segundo nivel y con confirmación', () => {
    useSessionStore.setState({
      obras: [meta('a', 'Obra A'), meta('b', 'Obra B')],
      activeId: 'a',
      switching: false,
    });
    render(<ObraSwitcher />);
    fireEvent.click(screen.getByTitle('Cambiar de obra'));
    const filas = screen.getByRole('menu').querySelectorAll<HTMLElement>('[data-menu-item]');
    const borrar = filas[filas.length - 1]!;
    expect(borrar).toHaveTextContent('Borrar una obra…');
    expect(borrar.className).toMatch(/danger/);
    expect(screen.getByRole('menuitem', { name: 'Nueva obra' }).className).not.toMatch(/danger/);

    // Segundo nivel con las obras; elegir una no borra: pregunta.
    fireEvent.click(borrar);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Borrar Obra B' }));
    expect(screen.queryByRole('menu')).toBeNull();
    const dialogo = screen.getByRole('dialog');
    expect(dialogo).toHaveTextContent('¿Borrar la obra?');
    expect(dialogo).toHaveTextContent('Obra B');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useSessionStore.getState().obras).toHaveLength(2);
  });
});
