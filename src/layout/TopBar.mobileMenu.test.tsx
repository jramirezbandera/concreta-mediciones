import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Breakpoint } from '../hooks/useBreakpoint';
import { BottomTabBar } from './BottomTabBar';
import { entradasMenuMas } from './menuMas';
import { TopBar } from './TopBar';
import type { View } from './types';

const tablet: Breakpoint = {
  w: 820,
  isMobile: false,
  isTablet: true,
  isDesktop: false,
  isCompact: true,
};
const desktop: Breakpoint = {
  w: 1280,
  isMobile: false,
  isTablet: false,
  isDesktop: true,
  isCompact: false,
};

const importar = vi.fn();

function renderBar(bp: Breakpoint, extra: Partial<React.ComponentProps<typeof TopBar>> = {}) {
  importar.mockClear();
  const handlers = {
    onObra: vi.fn(),
    onHelp: vi.fn(),
    onToggleTheme: vi.fn(),
    onToggleRef: vi.fn(),
  };
  render(
    <TopBar
      view="presupuesto"
      onView={() => {}}
      theme="light"
      bp={bp}
      onMenu={() => {}}
      obraName="Reforma vivienda C/ Mayor 14"
      onToggleAsistente={() => {}}
      onExport={() => {}}
      moreActions={[
        { id: 'importar', label: 'Importar partidas…', icon: 'plus', onSelect: importar },
      ]}
      {...handlers}
      {...extra}
    />,
  );
  return handlers;
}

describe('TopBar — menú «⋯»', () => {
  it('lo que no tiene sitio propio va dentro: obra, copia, tema, ayuda e importar partidas', () => {
    const h = renderBar(desktop);
    // Ya no hay botones sueltos de solo icono para esto.
    expect(screen.queryByRole('button', { name: 'Datos de la obra' })).toBeNull();
    expect(screen.queryByRole('button', { name: /modo (claro|oscuro)/i })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Más acciones' });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu');
    for (const rotulo of ['Obra', 'Ajustes'])
      expect(within(menu).getByText(rotulo)).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Modo oscuro' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Ayuda' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Importar partidas…' }));
    expect(importar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Datos de la obra' }));
    expect(h.onObra).toHaveBeenCalledTimes(1);
  });

  it('con los paneles en la barra no se repiten en el menú', () => {
    renderBar(desktop);
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: /Referencia/ })).toBeNull();
  });

  it('apretada, Planos y Referencia (y Deshacer) entran en el menú, con su visto', () => {
    renderBar(tablet, { nivel: 6, refOpen: true, onTogglePlanos: () => {} });
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('Paneles')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Referencia/ })).toBeChecked();
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Planos/ })).not.toBeChecked();
    expect(within(menu).getByRole('menuitem', { name: 'Deshacer' })).toBeInTheDocument();
  });

  it('Escape cierra el menú y devuelve el foco al disparador', () => {
    renderBar(desktop);
    const trigger = screen.getByRole('button', { name: 'Más acciones' });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('recordatorio de copia: dentro del menú, que lleva aviso', () => {
    const copiar = vi.fn();
    renderBar(desktop, {
      moreActions: [
        {
          id: 'copia',
          label: 'Descargar copia (.json)',
          detail: 'Sin copia descargada',
          warn: true,
          icon: 'backup',
          onSelect: copiar,
        },
      ],
      moreBadge: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones (hay una copia pendiente)' }));
    fireEvent.click(
      within(screen.getByRole('menu')).getByRole('menuitem', { name: /Descargar copia/ }),
    );
    expect(copiar).toHaveBeenCalledTimes(1);
  });
});

function barraInferior(view: View, onView = vi.fn()) {
  render(
    <BottomTabBar
      view={view}
      onView={onView}
      masItems={entradasMenuMas({
        view,
        onView,
        theme: 'dark',
        onToggleTheme: () => {},
        conVistas: true,
        conPaneles: true,
        onToggleRef: () => {},
        conHistorial: true,
        onObra: () => {},
        onHelp: () => {},
      })}
      masBadge
    />,
  );
  return onView;
}

describe('BottomTabBar — Presupuesto · Certificaciones · Resumen · Más', () => {
  it('cuatro pestañas, con su nombre entero', () => {
    barraInferior('presupuesto');
    const nav = screen.getByRole('navigation', { name: 'Vistas' });
    const nombres = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(nombres).toEqual(['Presupuesto', 'Certificaciones', 'Resumen', 'Más']);
  });

  it('siempre hay una pestaña activa: en Ofertas o Anejos, «Más»', () => {
    barraInferior('anejos');
    expect(screen.getByRole('button', { name: /^Más/ })).toHaveAttribute('aria-current', 'page');
  });

  it('en Importar obra, la del presupuesto', () => {
    barraInferior('import');
    expect(screen.getByRole('button', { name: 'Presupuesto' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('«Más» abre el resto, por grupos, y lleva el aviso de la copia', () => {
    const onView = barraInferior('presupuesto');
    fireEvent.click(screen.getByRole('button', { name: 'Más (hay una copia pendiente)' }));
    const menu = screen.getByRole('menu');
    for (const rotulo of ['Ir a', 'Paneles', 'Obra', 'Ajustes'])
      expect(within(menu).getByText(rotulo)).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Deshacer' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Ayuda' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Ofertas' }));
    expect(onView).toHaveBeenCalledWith('ofertas');
  });
});
