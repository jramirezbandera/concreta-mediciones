import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Breakpoint } from '../hooks/useBreakpoint';
import { TopBar } from './TopBar';

function bpOf(w: number): Breakpoint {
  return {
    w,
    isMobile: w < 760,
    isTablet: w >= 760 && w < 1024,
    isDesktop: w >= 1024,
    isCompact: w < 1024,
  };
}

function bar(w: number) {
  return (
    <TopBar
      view="presupuesto"
      onView={() => {}}
      theme="dark"
      onToggleTheme={() => {}}
      bp={bpOf(w)}
      onMenu={() => {}}
      obraName="Reforma vivienda C/ Mayor 14"
    />
  );
}

describe('TopBar (F8.1 — responsive del chrome)', () => {
  it('en tablet (760–1023) el wordmark cede el sitio a las pestañas (solo logo)', () => {
    render(bar(768));
    expect(screen.queryByText('Concreta')).toBeNull();
    expect(screen.getByRole('button', { name: 'Presupuesto' })).toBeInTheDocument(); // pestañas en el TopBar
  });

  it('en móvil el wordmark vuelve (las pestañas viven en la barra inferior)', () => {
    render(bar(390));
    expect(screen.getByText('Concreta')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Presupuesto' })).toBeNull();
  });

  it('en desktop conviven wordmark y pestañas', () => {
    render(bar(1440));
    expect(screen.getByText('Concreta')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Presupuesto' })).toBeInTheDocument();
  });

  it('en escritorio estrecho (<WORDMARK_W) el wordmark se oculta para no pisar las pestañas', () => {
    // Justo por encima del umbral de tablet el selector de obra + pestañas +
    // acciones van muy justos; el wordmark cede el sitio hasta que sobra.
    render(bar(1100));
    expect(screen.queryByText('Concreta')).toBeNull();
    expect(screen.getByRole('button', { name: 'Presupuesto' })).toBeInTheDocument();
    render(bar(1379));
    expect(screen.queryByText('Concreta')).toBeNull();
  });

  // E1 de la auditoría de UI: a 1024–1100 la marca se quedaba en 5 px y el
  // selector de obra se montaba sobre la primera pestaña.
  it('en escritorio justo (<SNUG_W) las pestañas van con etiqueta corta y nombre accesible completo', () => {
    render(bar(1100));
    expect(screen.getByRole('button', { name: 'Certificaciones' })).toHaveTextContent('Certif.');
  });

  it('desde SNUG_W las pestañas llevan su nombre entero', () => {
    render(bar(1180));
    expect(screen.getByRole('button', { name: 'Certificaciones' })).toHaveTextContent('Certificaciones');
  });

  it('«Exportar» va solo con icono por debajo de TIGHT_W, sin perder el nombre', () => {
    const { unmount } = render(<TopBarExport w={1240} />);
    expect(screen.getByRole('button', { name: 'Exportar' })).not.toHaveTextContent('Exportar');
    unmount();
    render(<TopBarExport w={1300} />);
    expect(screen.getByRole('button', { name: 'Exportar' })).toHaveTextContent('Exportar');
  });

  it('el rótulo «Mediciones» solo sale cuando no le quita el sitio a la obra', () => {
    const { unmount } = render(bar(1440));
    expect(screen.queryByText('Mediciones')).toBeNull();
    unmount();
    render(bar(1700));
    expect(screen.getByText('Mediciones')).toBeInTheDocument();
  });
});

function TopBarExport({ w }: { w: number }) {
  return (
    <TopBar
      view="presupuesto"
      onView={() => {}}
      theme="dark"
      onToggleTheme={() => {}}
      bp={bpOf(w)}
      onMenu={() => {}}
      obraName="Obra"
      onExport={() => {}}
    />
  );
}
