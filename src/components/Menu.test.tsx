import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasTransientOverlay } from '../hooks/hotkeyGuards';
import { Menu, Popover, type MenuEntry, type MenuProps } from './Menu';
import { Modal } from './Modal';

function entradas(spy: (id: string) => void = () => {}): MenuEntry[] {
  return [
    { type: 'label', label: 'Ordenar' },
    { id: 'subir', label: 'Subir', icon: 'arrowUp', hint: 'Alt ↑', onSelect: () => spy('subir') },
    { id: 'bajar', label: 'Bajar', onSelect: () => spy('bajar') },
    { type: 'separator' },
    { id: 'pegar', label: 'Pegar', disabled: true, onSelect: () => spy('pegar') },
    { id: 'fijar', label: 'Fijar precio', keepOpen: true, onSelect: () => spy('fijar') },
    {
      type: 'submenu',
      id: 'mover',
      label: 'Mover a…',
      items: [
        { id: 'c1', label: 'Cimentación', onSelect: () => spy('c1') },
        { id: 'c2', label: 'Estructura', onSelect: () => spy('c2') },
      ],
    },
    { type: 'separator' },
    { id: 'borrar', label: 'Eliminar', danger: true, onSelect: () => spy('borrar') },
  ];
}

function M(p: Partial<MenuProps> & { nombre?: string }) {
  const { nombre = 'abrir', ...rest } = p;
  return (
    <Menu
      label="Acciones"
      items={entradas()}
      {...rest}
      trigger={({ props }) => (
        <button type="button" {...props}>
          {nombre}
        </button>
      )}
    />
  );
}

const abrir = (nombre = 'abrir') => {
  const btn = screen.getByRole('button', { name: nombre });
  btn.focus();
  fireEvent.click(btn);
  return btn;
};
const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });

const anchoOriginal = window.innerWidth;
afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: anchoOriginal });
});

describe('Menu — abrir y cerrar', () => {
  it('cerrado no pinta nada; el botón anuncia el desplegable', () => {
    render(<M />);
    expect(screen.queryByRole('menu')).toBeNull();
    const btn = screen.getByRole('button', { name: 'abrir' });
    expect(btn).toHaveAttribute('aria-haspopup', 'menu');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
  });

  it('al pulsar abre un menú con nombre, enlazado al botón y fuera de su árbol', () => {
    const { container } = render(<M />);
    const btn = abrir();
    const menu = screen.getByRole('menu', { name: 'Acciones' });
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(btn).toHaveAttribute('aria-controls', menu.id);
    expect(container.contains(menu)).toBe(false); // portal a <body>
    expect(hasTransientOverlay()).toBe(true);
  });

  it('otro clic en el botón lo cierra', () => {
    render(<M />);
    const btn = abrir();
    fireEvent.click(btn);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(hasTransientOverlay()).toBe(false);
  });

  it('↓ sobre el botón lo abre', () => {
    render(<M />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'abrir' }), { key: 'ArrowDown' });
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('Escape cierra, gasta la tecla y devuelve el foco al botón', () => {
    render(<M />);
    const btn = abrir();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(document.activeElement!, esc);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(esc.defaultPrevented).toBe(true);
    expect(btn).toHaveFocus();
  });

  it('dentro de un diálogo, Escape cierra el menú y deja el diálogo abierto', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Datos">
        <M />
      </Modal>,
    );
    abrir();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // El siguiente Escape ya es del diálogo.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('el clic fuera cierra sin robar el foco; dentro del menú, no', () => {
    render(
      <>
        <M />
        <input aria-label="otro" />
      </>,
    );
    abrir();
    fireEvent.mouseDown(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    const otro = screen.getByLabelText('otro');
    otro.focus();
    fireEvent.mouseDown(otro);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(otro).toHaveFocus();
  });

  it('desplazar la página o cambiar su tamaño lo cierra', () => {
    render(<M />);
    abrir();
    fireEvent.scroll(document);
    expect(screen.queryByRole('menu')).toBeNull();
    abrir();
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Tab cierra y deja el foco en el botón', () => {
    render(<M />);
    const btn = abrir();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(btn).toHaveFocus();
  });

  it('solo uno abierto: abrir otro cierra el anterior', () => {
    render(
      <>
        <M nombre="uno" label="Primero" />
        <M nombre="dos" label="Segundo" />
      </>,
    );
    abrir('uno');
    expect(screen.getByRole('menu', { name: 'Primero' })).toBeInTheDocument();
    // Sin pasar por el clic fuera: abierto con el teclado.
    fireEvent.keyDown(screen.getByRole('button', { name: 'dos' }), { key: 'ArrowDown' });
    expect(screen.queryByRole('menu', { name: 'Primero' })).toBeNull();
    expect(screen.getByRole('menu', { name: 'Segundo' })).toBeInTheDocument();
  });

  it('avisa de abrir y cerrar con onOpenChange', () => {
    const onOpenChange = vi.fn();
    render(<M onOpenChange={onOpenChange} />);
    expect(onOpenChange).not.toHaveBeenCalled();
    const btn = abrir();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(btn);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });
});

describe('Menu — filas y teclado', () => {
  it('al abrir el foco va a la primera fila, la única tabulable', () => {
    render(<M />);
    abrir();
    expect(item(/Subir/)).toHaveFocus();
    expect(item(/Subir/)).toHaveAttribute('tabindex', '0');
    expect(item('Bajar')).toHaveAttribute('tabindex', '-1');
  });

  it('↓/↑ recorren saltando la desactivada y dan la vuelta; Inicio y Fin saltan', () => {
    render(<M />);
    abrir();
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Bajar')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' }); // «Pegar» está desactivada
    expect(item('Fijar precio')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(item('Eliminar')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item(/Subir/)).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Eliminar')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(item(/Subir/)).toHaveFocus();
  });

  it('una letra salta a la siguiente fila que empieza por ella', () => {
    render(<M />);
    abrir();
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'e' });
    expect(item('Eliminar')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'M' });
    expect(item('Mover a…')).toHaveFocus();
  });

  it('elegir ejecuta la acción, cierra y devuelve el foco', () => {
    const spy = vi.fn();
    render(<M items={entradas(spy)} />);
    const btn = abrir();
    fireEvent.click(item('Bajar'));
    expect(spy).toHaveBeenCalledWith('bajar');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(btn).toHaveFocus();
  });

  it('keepOpen ejecuta sin cerrar; la desactivada no hace nada', () => {
    const spy = vi.fn();
    render(<M items={entradas(spy)} />);
    abrir();
    fireEvent.click(item('Fijar precio'));
    expect(spy).toHaveBeenCalledWith('fijar');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(item('Pegar')).toBeDisabled();
    fireEvent.click(item('Pegar'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('pinta separadores, el rótulo de grupo y el dato secundario', () => {
    render(<M />);
    abrir();
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('separator')).toHaveLength(2);
    expect(within(menu).getByText('Ordenar')).toBeInTheDocument();
    expect(within(menu).getByText('Alt ↑')).toBeInTheDocument();
    expect(item('Eliminar').className).toMatch(/danger/);
    expect(item('Bajar').className).not.toMatch(/danger/);
  });

  it('segundo nivel: entra con clic o →, vuelve con ← o con la fila de volver', () => {
    const spy = vi.fn();
    render(<M items={entradas(spy)} />);
    abrir();
    fireEvent.click(item('Mover a…'));
    const sub = screen.getByRole('menu', { name: 'Mover a…' });
    expect(within(sub).queryByRole('menuitem', { name: 'Bajar' })).toBeNull();
    expect(item('Cimentación')).toHaveFocus();
    fireEvent.keyDown(sub, { key: 'ArrowLeft' });
    expect(screen.getByRole('menu', { name: 'Acciones' })).toBeInTheDocument();
    expect(item('Mover a…')).toHaveFocus(); // vuelve a la fila de la que salió
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowRight' });
    expect(item('Cimentación')).toHaveFocus();
    fireEvent.click(item('Volver de Mover a…'));
    expect(item('Mover a…')).toBeInTheDocument();
    fireEvent.click(item('Mover a…'));
    fireEvent.click(item('Estructura'));
    expect(spy).toHaveBeenCalledWith('c2');
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Menu — elegir un valor', () => {
  const unidades = (onSelect: (u: string) => void = () => {}): MenuEntry[] =>
    ['ud', 'm', 'm²'].map((u) => ({
      id: u,
      code: u,
      label: `unidad ${u}`,
      selected: u === 'm',
      onSelect: () => onSelect(u),
    }));

  it('kind="listbox": opciones con aria-selected y foco en la elegida', () => {
    render(<M kind="listbox" label="Unidad" items={unidades()} />);
    const btn = abrir();
    expect(btn).toHaveAttribute('aria-haspopup', 'listbox');
    expect(screen.getByRole('listbox', { name: 'Unidad' })).toBeInTheDocument();
    const m = screen.getByRole('option', { name: 'm unidad m' });
    expect(m).toHaveAttribute('aria-selected', 'true');
    expect(m).toHaveFocus();
    expect(screen.getByRole('option', { name: 'ud unidad ud' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });

  it('kind="menu" con opciones elegibles: menuitemradio con aria-checked', () => {
    render(<M items={unidades()} />);
    abrir();
    expect(screen.getByRole('menuitemradio', { name: 'm unidad m' })).toBeChecked();
    expect(screen.getByRole('menuitemradio', { name: 'ud unidad ud' })).not.toBeChecked();
  });

  it('el pie se pinta bajo la lista', () => {
    render(<M footer={<input aria-label="Otra unidad" />} />);
    abrir();
    expect(screen.getByLabelText('Otra unidad')).toBeInTheDocument();
  });
});

describe('Menu — hoja inferior', () => {
  it('presentation="sheet": el menú va dentro de un diálogo con su título', () => {
    render(<M presentation="sheet" />);
    abrir();
    const dialog = screen.getByRole('dialog', { name: 'Acciones' });
    expect(within(dialog).getByRole('menu')).toBeInTheDocument();
    expect(item(/Subir/)).toHaveFocus();
  });

  it('elegir, Escape y el velo cierran la hoja y devuelven el foco al botón', () => {
    const spy = vi.fn();
    render(<M presentation="sheet" items={entradas(spy)} />);
    const btn = abrir();
    fireEvent.click(item('Bajar'));
    expect(spy).toHaveBeenCalledWith('bajar');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(btn).toHaveFocus();

    abrir();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(btn).toHaveFocus();

    abrir();
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(btn).toHaveFocus();
  });

  it('automático: hoja por debajo de 760 px de ventana, desplegable en escritorio', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const { unmount } = render(<M />);
    abrir();
    expect(screen.getByRole('dialog', { name: 'Acciones' })).toBeInTheDocument();
    unmount();

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    render(<M />);
    abrir();
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Menu — lo que añadió la fase 3', () => {
  it('segunda línea, sangría, marca propia y ayuda al pasar el ratón', () => {
    render(
      <M
        items={[
          { id: 'a', label: 'Volumen', detail: 'Uds × Largo × Ancho × Alto', onSelect: () => {} },
          { id: 'b', label: 'Excavaciones', code: '1.1', indent: 2, title: 'Subcapítulo', onSelect: () => {} },
          { id: 'c', label: 'Mano de obra', lead: <i data-testid="marca" />, onSelect: () => {} },
          { id: 'd', label: 'Copia', detail: 'Sin copia descargada', warn: true, onSelect: () => {} },
        ]}
      />,
    );
    abrir();
    expect(item(/Volumen/)).toHaveTextContent('Uds × Largo × Ancho × Alto');
    const sangrada = item(/Excavaciones/);
    expect(sangrada.style.paddingLeft).toBe('36px');
    expect(sangrada).toHaveAttribute('title', 'Subcapítulo');
    expect(within(item('Mano de obra')).getByTestId('marca')).toBeInTheDocument();
    expect(screen.getByText('Sin copia descargada').className).toMatch(/warn/);
    // La segunda línea no cuenta para saltar por inicial.
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'u' });
    expect(item(/Volumen/)).toHaveFocus();
  });

  it('un conmutador es menuitemcheckbox y no convierte a los demás en opciones', () => {
    render(
      <M
        items={[
          { id: 'ref', label: 'Referencia', checked: true, onSelect: () => {} },
          { id: 'pla', label: 'Planos', checked: false, onSelect: () => {} },
          { id: 'ofe', label: 'Ofertas', selected: true, onSelect: () => {} },
          { id: 'obra', label: 'Datos de la obra', onSelect: () => {} },
        ]}
      />,
    );
    abrir();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Referencia' })).toBeChecked();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Planos' })).not.toBeChecked();
    expect(screen.getByRole('menuitemradio', { name: 'Ofertas' })).toBeChecked();
    expect(item('Datos de la obra')).toBeInTheDocument();
  });

  it('un segundo nivel destructivo va en rojo', () => {
    render(
      <M
        items={[
          { id: 'n', label: 'Nueva obra', onSelect: () => {} },
          {
            type: 'submenu',
            id: 'borrar',
            label: 'Borrar una obra…',
            danger: true,
            items: [{ id: 'x', label: 'Borrar Obra B', danger: true, onSelect: () => {} }],
          },
        ]}
      />,
    );
    abrir();
    expect(item('Borrar una obra…').className).toMatch(/danger/);
    expect(item('Nueva obra').className).not.toMatch(/danger/);
  });

  it('el pie puede cerrar el menú', () => {
    render(
      <M
        footer={(cerrar) => (
          <button type="button" onClick={cerrar}>
            Hecho
          </button>
        )}
      />,
    );
    const btn = abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Hecho' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(btn).toHaveFocus();
  });

  it('vaciar el documento con el menú abierto no rompe su cierre', () => {
    render(<M />);
    abrir();
    document.body.innerHTML = '';
    expect(() => act(() => void window.dispatchEvent(new Event('resize')))).not.toThrow();
  });

  it('en tablet es hoja solo con dedo; con ratón, desplegable', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 820 });
    const { unmount } = render(<M />);
    abrir();
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();

    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: /coarse/.test(q) })) as typeof window.matchMedia;
    try {
      render(<M />);
      abrir();
      expect(screen.getByRole('dialog', { name: 'Acciones' })).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('Popover — panel de contenido libre', () => {
  function P() {
    return (
      <Popover
        label="De dónde sale"
        trigger={({ props }) => (
          <button type="button" {...props}>
            ficha
          </button>
        )}
      >
        {(cerrar) => (
          <>
            <p>Medida en el plano</p>
            <button type="button">Ver en plano</button>
            <button type="button" onClick={cerrar}>
              Desvincular
            </button>
          </>
        )}
      </Popover>
    );
  }

  it('abre un grupo con nombre, con el foco dentro; Tab recorre sus botones en ciclo', () => {
    render(<P />);
    const btn = abrir('ficha');
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    const panel = screen.getByRole('group', { name: 'De dónde sale' });
    expect(panel).toHaveFocus();
    expect(hasTransientOverlay()).toBe(true);
    fireEvent.keyDown(panel, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Ver en plano' })).toHaveFocus();
    fireEvent.keyDown(panel, { key: 'Tab' });
    fireEvent.keyDown(panel, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Ver en plano' })).toHaveFocus();
    fireEvent.keyDown(panel, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Desvincular' })).toHaveFocus();
  });

  it('cierra con su acción, con Escape y con clic fuera', () => {
    render(<P />);
    const btn = abrir('ficha');
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    expect(screen.queryByRole('group')).toBeNull();
    expect(btn).toHaveFocus();

    abrir('ficha');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();

    abrir('ficha');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('en móvil es una hoja inferior con su título', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    render(<P />);
    abrir('ficha');
    const hoja = screen.getByRole('dialog', { name: 'De dónde sale' });
    expect(within(hoja).getByText('Medida en el plano')).toBeInTheDocument();
  });
});
