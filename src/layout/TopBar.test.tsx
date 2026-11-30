import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Breakpoint } from '../hooks/useBreakpoint';
import { TopBar } from './TopBar';
import { disposicionBarra, NIVEL_MAX } from './useNivelBarra';

function bpOf(w: number): Breakpoint {
  return {
    w,
    isMobile: w < 760,
    isTablet: w >= 760 && w < 1024,
    isDesktop: w >= 1024,
    isCompact: w < 1024,
  };
}

function bar(w: number, nivel?: number) {
  return (
    <TopBar
      view="presupuesto"
      onView={() => {}}
      theme="dark"
      onToggleTheme={() => {}}
      bp={bpOf(w)}
      onMenu={() => {}}
      obraName="Reforma vivienda C/ Mayor 14"
      onToggleRef={() => {}}
      onTogglePlanos={() => {}}
      onToggleAsistente={() => {}}
      onExport={() => {}}
      nivel={nivel}
    />
  );
}

describe('TopBar — marco (auditoría de UI, fase 4)', () => {
  it('las vistas son cinco: «Importar» ya no es una pestaña', () => {
    render(bar(1440));
    const vistas = screen.getByRole('navigation', { name: 'Vistas' });
    expect(vistas.querySelectorAll('button')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Importar' })).toBeNull();
  });

  it('holgada: marca, paneles con su nombre y «Exportar» con texto', () => {
    render(bar(1440));
    expect(screen.getByText('Concreta')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Planos' })).toHaveTextContent('Planos');
    expect(screen.getByRole('button', { name: 'Referencia' })).toHaveTextContent('Referencia');
    expect(screen.getByRole('button', { name: 'Asistente' })).toHaveTextContent('Asistente');
    expect(screen.getByRole('button', { name: 'Exportar' })).toHaveTextContent('Exportar');
    expect(screen.getByRole('button', { name: 'Más acciones' })).toBeInTheDocument();
  });

  it('los paneles van juntos y dicen si están abiertos', () => {
    render(
      <TopBar
        view="presupuesto"
        onView={() => {}}
        theme="dark"
        onToggleTheme={() => {}}
        bp={bpOf(1440)}
        obraName="Obra"
        onToggleRef={() => {}}
        refOpen
        onToggleAsistente={() => {}}
      />,
    );
    const grupo = screen.getByRole('group', { name: 'Paneles' });
    expect(grupo).toContainElement(screen.getByRole('button', { name: 'Referencia' }));
    expect(screen.getByRole('button', { name: 'Referencia' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Asistente' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('apretada: Planos y Referencia caen al menú, y el asistente queda en icono con su nombre', () => {
    render(bar(1024, 4));
    expect(screen.queryByText('Concreta')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Planos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Referencia' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Asistente' })).not.toHaveTextContent('Asistente');
    expect(screen.getByRole('button', { name: 'Exportar' })).not.toHaveTextContent('Exportar');
  });

  it('lo último: pestañas abreviadas, con su nombre accesible completo', () => {
    render(bar(820, NIVEL_MAX));
    expect(screen.getByRole('button', { name: 'Certificaciones' })).toHaveTextContent('Certif.');
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
  });

  it('sin capítulos (Ofertas, Anejos) no hay botón ☰ en compacto', () => {
    render(
      <TopBar
        view="ofertas"
        onView={() => {}}
        theme="dark"
        onToggleTheme={() => {}}
        bp={bpOf(820)}
        obraName="Obra"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Abrir capítulos' })).toBeNull();
  });

  it('en móvil: ni pestañas ni «⋯» (van abajo); quedan el asistente y «Exportar»', () => {
    render(bar(390));
    expect(screen.queryByRole('navigation', { name: 'Vistas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Más acciones' })).toBeNull();
    expect(screen.queryByText('Concreta')).toBeNull();
    expect(screen.getByRole('button', { name: 'Asistente de IA' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir capítulos' })).toBeInTheDocument();
  });
});

describe('disposicionBarra — el orden en que se aprieta la barra', () => {
  it('cada escalón quita una cosa más, y nunca devuelve lo quitado', () => {
    const claves = Object.keys(disposicionBarra(0)) as (keyof ReturnType<
      typeof disposicionBarra
    >)[];
    const quitado = (n: number) =>
      claves.filter((k) => (k === 'marca' ? !disposicionBarra(n).marca : disposicionBarra(n)[k]))
        .length;
    expect(quitado(0)).toBe(0);
    for (let n = 1; n <= NIVEL_MAX; n++) expect(quitado(n)).toBe(n);
  });

  it('el nombre de la app es lo primero que se va, y las abreviaturas lo último', () => {
    expect(disposicionBarra(1).marca).toBe(false);
    expect(disposicionBarra(NIVEL_MAX - 1).tabsCortas).toBe(false);
    expect(disposicionBarra(NIVEL_MAX).tabsCortas).toBe(true);
  });
});
