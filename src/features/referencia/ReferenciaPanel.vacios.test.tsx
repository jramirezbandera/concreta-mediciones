import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// El BCCA declara grupos sin ninguna partida (1.177 de 2.906): vienen así del
// propio fichero. El panel no los pinta: no hay nada que copiar.
vi.mock('../../core/refdata', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/refdata')>();
  const BASE = {
    id: 'base-huecos',
    kind: 'base',
    name: 'Base con huecos',
    org: 'Test',
    chapters: [
      {
        id: 'A',
        code: '1',
        title: 'Demoliciones',
        children: [
          { id: 'A1', code: '1.1', title: 'Huecos' },
          {
            id: 'A2',
            code: '1.2',
            title: 'Arcos',
            children: [{ id: 'A21', code: '1.2.1', title: 'Varios' }],
          },
        ],
      },
      { id: 'B', code: '2', title: 'Explosivos' },
    ],
    partidas: {
      A: [
        {
          id: 'p1',
          sub: 'A1',
          pos: '1.1.1',
          code: 'X1',
          title: 'Demolición de tabique',
          ud: 'm2',
          precio: 1,
          items: [],
        },
      ],
      B: [],
    },
  };
  return { ...actual, REF_SOURCES: [BASE] };
});

import { useObraStore } from '../../store';
import { ReferenciaPanel } from './ReferenciaPanel';

beforeEach(() => {
  useObraStore.getState().reset();
});

describe('grupos vacíos de una base', () => {
  it('no se pintan (ni sus hijos vacíos), los que tienen partidas sí', () => {
    render(<ReferenciaPanel onImport={() => {}} />);
    expect(screen.getByLabelText('Colapsar Demoliciones')).toBeInTheDocument();
    expect(screen.getByLabelText('Colapsar Huecos')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Arcos/)).toBeNull();
    expect(screen.queryByLabelText(/Varios/)).toBeNull();
    expect(screen.queryByLabelText(/Explosivos/)).toBeNull();
  });
});

describe('fuente guardada que ya no está', () => {
  it('vale la primera de la lista, la misma que enseña el selector', () => {
    // Al cambiar de obra o quitar una base, `refSourceId` puede apuntar a una
    // fuente que no existe: el selector enseñaba la primera y el árbol, vacío.
    useObraStore.setState({ refSourceId: 'obra:no-existe' });
    render(<ReferenciaPanel onImport={() => {}} />);
    expect(screen.getByText('Base con huecos')).toBeInTheDocument();
    expect(screen.getByLabelText('Colapsar Demoliciones')).toBeInTheDocument();
  });
});
