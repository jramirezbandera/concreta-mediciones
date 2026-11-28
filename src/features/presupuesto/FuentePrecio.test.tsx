/* La fuente del precio en la app: el store la apunta en cada cambio, la fila la
   enseña con su distintivo y el panel de justificación deja decir de dónde sale
   un precio a mano. */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fuenteDePrecio } from '../../core/precioFuente';
import { DEMO_REF_SOURCES } from '../../core/refdata';
import { selectPreciosPorFuente, useObraStore } from '../../store';
import { ResumenView } from '../resumen/ResumenView';
import { PresupuestoView } from './PresupuestoView';

const st = () => useObraStore.getState();
const p111 = () => st().partidas['01']!.find((p) => p.id === 'p111')!;
const fuente = (id: string) =>
  fuenteDePrecio(
    Object.values(st().partidas)
      .flat()
      .find((p) => p.id === id)!,
    st().recursos,
  );
/** Copia la excavación de la base de prueba al capítulo 01 y da su id. */
function copiarDeBase(): string {
  const src = DEMO_REF_SOURCES[0]!;
  const antes = new Set(st().partidas['01']!.map((p) => p.id));
  st().copyRefPartidas(
    [{ sourceName: src.name, partida: src.partidas.A![0]! }],
    { chId: '01', subId: null },
    false,
  );
  return st().partidas['01']!.find((p) => !antes.has(p.id))!.id;
}

beforeEach(() => {
  st().reset();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('el store apunta la fuente', () => {
  it('copiar de una base: de base; cambiarle un rendimiento: adaptada', () => {
    const id = copiarDeBase();
    expect(fuente(id)).toEqual({ tipo: 'base', de: 'Base de Precios de la Construcción 2025' });
    // Añadir mediciones no la cambia: el precio sigue siendo el de la base.
    st().addMedLines('01', id, [{ uds: 3 }]);
    expect(fuente(id).tipo).toBe('base');
    const antes = st().partidas['01']!.find((p) => p.id === id)!.precio;
    st().editItemCantidad('01', id, 0, 0.5);
    expect(st().partidas['01']!.find((x) => x.id === id)!.precio).not.toBe(antes);
    expect(fuente(id)).toEqual({ tipo: 'adaptada', de: 'Base de Precios de la Construcción 2025' });
  });

  it('escribir un precio: a mano; con su fuente, la que se diga; el mismo precio no la borra', () => {
    st().setPrecio('01', 'p111', 25);
    expect(fuente('p111')).toEqual({ tipo: 'mano' });
    st().setPrecioFuente('01', 'p111', { tipo: 'oferta', de: 'Excavaciones Sur' });
    expect(fuente('p111')).toEqual({ tipo: 'oferta', de: 'Excavaciones Sur' });
    st().setPrecio('01', 'p111', 25);
    expect(fuente('p111')).toEqual({ tipo: 'oferta', de: 'Excavaciones Sur' });
    st().setPrecio('01', 'p111', 26);
    expect(fuente('p111')).toEqual({ tipo: 'mano' });
    st().setPrecio('01', 'p111', 27, { tipo: 'oferta', de: 'Otra' });
    expect(fuente('p111')).toEqual({ tipo: 'oferta', de: 'Otra' });
  });

  it('seguirDescompuesto liga el precio a su justificación', () => {
    st().setPrecio('01', 'p111', 25, { tipo: 'mano', de: 'el promotor' });
    st().seguirDescompuesto('01', 'p111');
    expect(p111().precio).toBe(9.27);
    expect(p111().precioManual).toBeUndefined();
    expect(fuente('p111')).toEqual({ tipo: 'descompuesto' });
  });

  it('cambiar el precio de un recurso del banco adapta las partidas de base que lo usan', () => {
    const id = copiarDeBase();
    const p = st().partidas['01']!.find((x) => x.id === id)!;
    // La partida de base sigue a su descompuesto solo si no trae el precio fijado.
    useObraStore.setState((s) => {
      delete s.partidas['01']!.find((x) => x.id === id)!.precioManual;
    });
    st().editRecurso(p.items.find((i) => i.type !== '%CI')!.code, 'precio', 99);
    expect(fuente(id).tipo).toBe('adaptada');
  });

  it('agregarItem mete el recurso delante de los porcentajes y recalcula', () => {
    const id = copiarDeBase();
    const code = st().agregarItem('01', id, {
      code: 'NUEVO1',
      cantidad: 2,
      recurso: { type: 'MAT', desc: 'Geotextil', ud: 'm²', precio: 1.5 },
    });
    expect(code).toBe('NUEVO1');
    const items = st().partidas['01']!.find((x) => x.id === id)!.items;
    expect(items.at(-1)!.type).toBe('%CI');
    expect(items.at(-2)).toEqual({ code: 'NUEVO1', type: 'MAT', cantidad: 2 });
    // Sin datos del recurso, tiene que estar en el banco.
    expect(st().agregarItem('01', id, { code: 'NOESTA', cantidad: 1 })).toBe('');
    // Ya está con otro precio: aparte, con otro código.
    const aparte = st().agregarItem('01', 'p111', {
      code: 'NUEVO1',
      cantidad: 1,
      recurso: { type: 'MAT', desc: 'Geotextil', ud: 'm²', precio: 2 },
      aparte: true,
    });
    expect(aparte).toBe('NUEVO1~2');
    expect(st().recursos['NUEVO1~2']!.precio).toBe(2);
  });

  it('el reparto por fuentes suma el presupuesto entero', () => {
    const r = selectPreciosPorFuente(st());
    expect(r.reduce((s, f) => s + f.partidas, 0)).toBe(Object.values(st().partidas).flat().length);
    expect(Math.round(r.reduce((s, f) => s + f.pct, 0))).toBe(100);
  });
});

describe('la app la enseña', () => {
  it('el distintivo de la fila: BASE en lo copiado, nada en un precio a mano sin fuente', () => {
    const id = copiarDeBase();
    render(<PresupuestoView compact={false} />);
    const fila = document.getElementById(`partida-${id}`)!;
    const chip = fila.querySelector('[data-fuente]')!;
    expect(chip).toHaveTextContent('BASE');
    expect(chip.getAttribute('title')).toContain('Base de Precios de la Construcción 2025');
    // p111 trae el precio fijado en la semilla, sin decir de dónde: sin distintivo.
    expect(document.getElementById('partida-p111')!.querySelector('[data-fuente]')).toBeNull();
  });

  it('en la justificación se escribe de dónde sale un precio a mano, y sale el distintivo', () => {
    render(<PresupuestoView compact={false} />);
    fireEvent.click(screen.getByText('E02EM030'));
    fireEvent.click(screen.getByText('Justificación del precio'));
    expect(screen.getByText('De dónde sale el precio')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tipo de fuente del precio'), {
      target: { value: 'oferta' },
    });
    expect(p111().precioFuente).toEqual({ tipo: 'oferta' });
    fireEvent.click(screen.getByRole('textbox', { name: 'De dónde sale el precio' }));
    const editor = screen.getByRole('textbox', { name: 'De dónde sale el precio' });
    fireEvent.change(editor, { target: { value: 'Excavaciones Sur, 3/11/2026' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(p111().precioFuente).toEqual({ tipo: 'oferta', de: 'Excavaciones Sur, 3/11/2026' });
    expect(
      document.getElementById('partida-p111')!.querySelector('[data-fuente]'),
    ).toHaveTextContent('OFERTA');
    // El precio está fijado: se puede sacar otra vez del descompuesto.
    fireEvent.click(screen.getByText('Sacar el precio del descompuesto'));
    expect(p111().precio).toBe(9.27);
    expect(p111().precioFuente).toBeUndefined();
    expect(screen.queryByText('Sacar el precio del descompuesto')).toBeNull();
  });

  it('la hoja Resumen dice cuánto sale de cada fuente', () => {
    copiarDeBase();
    render(<ResumenView compact={false} />);
    expect(screen.getByText('De dónde salen los precios')).toBeInTheDocument();
    expect(document.querySelector('tr[data-fuente="base"]')).toHaveTextContent('De base');
    expect(document.querySelector('tr[data-fuente="mano"]')).not.toBeNull();
  });
});
