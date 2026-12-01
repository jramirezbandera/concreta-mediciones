/* PlanoToolbar: una sola línea, lo que no cabe al «⋯» (P4), y sin herramientas
   de medir en solo ver (P5). jsdom no mide: se simula el ancho de la barra
   (300 px) y el de su contenido (34 px por botón). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlanoToolbar } from './PlanoToolbar';

const SIN_MOTIVOS = { longitud: null, superficie: null, rectangulo: null, recuento: null };

function barra(props: Partial<Parameters<typeof PlanoToolbar>[0]> = {}) {
  const fns = {
    onHerramienta: vi.fn(),
    onCalibrar: vi.fn(),
    onRestar: vi.fn(),
    onZoom: vi.fn(),
    onAjustar: vi.fn(),
    onExportar: vi.fn(),
  };
  const raiz = document.body.appendChild(document.createElement('div'));
  raiz.id = 'raiz';
  render(
    <PlanoToolbar
      armada="mano"
      calibrando={false}
      motivos={SIN_MOTIVOS}
      motivoCalibrar={null}
      restar={false}
      {...fns}
      {...props}
    />,
    { container: raiz },
  );
  return fns;
}

/** La barra mide `ancho`; su contenido, 34 px por botón visible. */
function simularAnchos(ancho: number) {
  const esBarra = (el: HTMLElement) => el.parentElement?.id === 'raiz';
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return esBarra(this) ? ancho : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return esBarra(this) ? this.querySelectorAll('button').length * 34 : 0;
  });
}

afterEach(() => vi.restoreAllMocks());

describe('PlanoToolbar', () => {
  it('sin medidas (jsdom), todo a la vista y sin «⋯»', () => {
    barra();
    for (const n of ['Mano', 'Calibrar', 'Longitud', 'Superficie', 'Rectángulo', 'Recuento'])
      expect(screen.getByRole('radio', { name: n })).toBeInTheDocument();
    for (const n of [
      'Restar',
      'Exportar el plano marcado',
      'Alejar',
      'Acercar',
      'Ajustar a la ventana',
    ])
      expect(screen.getByRole('button', { name: n })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Más herramientas' })).toBeNull();
  });

  it('si no cabe, exportar y el zoom pasan al «⋯» antes que las herramientas', () => {
    simularAnchos(300); // 8 botones caben; hay 12
    const fns = barra();
    expect(screen.queryByRole('button', { name: 'Exportar el plano marcado' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Acercar' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Longitud' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Más herramientas' }));
    const menu = screen.getByRole('menu', { name: 'Más herramientas' });
    expect(within(menu).getByRole('menuitem', { name: /Ajustar a la ventana/ })).toHaveTextContent(
      'F',
    );
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Acercar/ }));
    expect(fns.onZoom).toHaveBeenCalledWith(1.25);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Exportar el plano marcado/ }));
    expect(fns.onExportar).toHaveBeenCalled();
  });

  it('muy estrecha: también las herramientas de medir; Mano se queda', () => {
    simularAnchos(120);
    const fns = barra();
    expect(screen.getByRole('radio', { name: 'Mano' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Longitud' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Más herramientas' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Longitud/ }));
    expect(fns.onHerramienta).toHaveBeenCalledWith('longitud');
  });

  it('en solo ver no hay herramientas de medir: quedan exportar y el zoom', () => {
    barra({ soloVer: true });
    expect(screen.queryByRole('radiogroup', { name: 'Herramienta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Acercar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar el plano marcado' })).toBeInTheDocument();
  });
});
