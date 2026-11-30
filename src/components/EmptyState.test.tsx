import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

describe('EmptyState (auditoría de UI, 8.1)', () => {
  it('en línea: título de pantalla, la frase y su acción, sin rejilla de puntos', () => {
    const { container } = render(
      <EmptyState
        title="Certificaciones"
        actions={<Button variant="primary">Ir al presupuesto</Button>}
      >
        <p>Se certifica sobre las partidas del presupuesto.</p>
      </EmptyState>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Certificaciones' })).toBeInTheDocument();
    expect(screen.getByText(/Se certifica/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ir al presupuesto' })).toBeInTheDocument();
    expect(container.querySelector('.dot-grid')).toBeNull();
    expect(container.querySelector('svg')).toBeNull(); // sin icono de adorno
  });

  it('primera vez: título principal sobre la rejilla de puntos', () => {
    const { container } = render(
      <EmptyState variant="first" title="Empieza la obra">
        <p>Importa un .bc3 o empieza en blanco.</p>
      </EmptyState>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Empieza la obra' })).toBeInTheDocument();
    expect(container.querySelector('.dot-grid')).not.toBeNull();
  });

  it('sin acciones no pinta su fila', () => {
    render(
      <EmptyState>
        <p>Nada que hacer aquí.</p>
      </EmptyState>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
