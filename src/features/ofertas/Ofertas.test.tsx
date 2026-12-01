import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bc3ToObra } from '../../core/bc3import';
import { obraToBc3 } from '../../core/bc3export';
import { filasDeObra, type Oferta } from '../../core/ofertas';
import type { Partida } from '../../core/types';
import { blankObraData, useObraStore } from '../../store';
import { __resetHistoryForTests, initHistory } from '../../store/temporal';
import { ofertaDesdeFilas } from './importarOferta';
import { OfertasView } from './OfertasView';

const state = () => useObraStore.getState();
const partida = (id: string, code: string, title: string, cantidad: number, precio: number): Partida => ({
  id,
  pos: id,
  code,
  title,
  ud: 'm²',
  precio,
  cantidad,
  desc: '',
  med: [],
  items: [],
});
const oferta = (id: string, empresa: string, precios: Record<string, number>): Oferta => ({
  id,
  empresa,
  fecha: '2026-11-01T10:00:00.000Z',
  fichero: `${empresa}.bc3`,
  precios,
  cantidades: {},
  sinCasar: [],
});

beforeEach(() => {
  __resetHistoryForTests();
  const d = blankObraData('Reforma');
  d.chapters = [{ id: 'a', code: '1', title: 'Albañilería' }];
  d.partidas = { a: [partida('p1', 'ALB01', 'Tabique', 100, 20), partida('p2', 'ALB02', 'Enfoscado', 50, 10)] };
  state().loadObra(d);
  initHistory(useObraStore);
});
afterEach(() => __resetHistoryForTests());

const vista = () => render(<OfertasView compact={false} onGoPresupuesto={vi.fn()} />);

describe('OfertasView', () => {
  it('sin ofertas explica cómo pedirlas y ofrece añadir una', () => {
    vista();
    expect(screen.getByText('Comparativo de ofertas')).toBeInTheDocument();
    expect(screen.getByText(/mediciones sin precios/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Añadir oferta/ })).toBeInTheDocument();
  });

  it('sin presupuesto lleva al presupuesto', () => {
    state().loadObra(blankObraData('Vacía'));
    vista();
    expect(screen.getByText(/Las ofertas se casan con las partidas del presupuesto/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ir al presupuesto' })).toBeInTheDocument();
  });

  it('compara cada oferta con el presupuesto y marca la más baja', () => {
    state().addOferta(oferta('o1', 'Pérez', { p1: 22, p2: 9 }));
    state().addOferta(oferta('o2', 'García', { p1: 18 }));
    vista();
    expect(screen.getAllByText('Pérez').length).toBeGreaterThan(0);
    // Totales de las tarjetas: 2.650 € y 1.800 € (García, incompleta).
    expect(screen.getByText('2.650,00 €')).toBeInTheDocument();
    expect(screen.getByText(/Incompleta/)).toBeInTheDocument();
    expect(screen.getByText('sin precio')).toBeInTheDocument();
    const fila = screen.getByText('Tabique').closest('tr')!;
    expect(within(fila).getByText('+10,0 %')).toBeInTheDocument();
    expect(within(fila).getByText('−10,0 %')).toBeInTheDocument();
  });

  it('la cantidad distinta de la oferta va aparte del importe y dice qué es', () => {
    state().addOferta({ ...oferta('o1', 'Pérez', { p1: 22, p2: 9 }), cantidades: { p1: 120 } });
    vista();
    const fila = screen.getByText('Tabique').closest('tr')!;
    // Importe con nuestra cantidad (100 × 22) y, en su línea, la de la oferta.
    expect(within(fila).getByText('2.200,00')).toBeInTheDocument();
    const otra = within(fila).getByText(/cantidad de la oferta/).parentElement!;
    expect(otra).toHaveTextContent('cantidad de la oferta: 120,00 m²');
    expect(otra).toHaveAttribute('title', expect.stringMatching(/La oferta trae 120,00 m²/));
  });

  it('en estrecho el resumen va en una línea por oferta: empresa, total y desviación', () => {
    state().addOferta(oferta('o1', 'Pérez', { p1: 22, p2: 9 }));
    state().addOferta(oferta('o2', 'López', { p1: 19, p2: 10 }));
    state().addOferta(oferta('o3', 'García', { p1: 18 }));
    render(<OfertasView compact onGoPresupuesto={vi.fn()} />);
    const resumen = screen.getByRole('list', { name: 'Resumen de las ofertas' });
    const lineas = within(resumen).getAllByRole('listitem');
    expect(lineas).toHaveLength(4);
    expect(lineas[0]).toHaveTextContent('Presupuesto (PEM)2.500,00 €');
    // López: 1.900 + 500 = 2.400 (−4,0 %), la más baja de las completas.
    expect(within(lineas[2]!).getByDisplayValue('López')).toBeInTheDocument();
    expect(lineas[2]).toHaveTextContent('2.400,00 €');
    expect(lineas[2]).toHaveTextContent('−4,0 % sobre el PEM');
    expect(within(lineas[2]!).getByText('La más baja')).toBeInTheDocument();
    // García viene incompleta: sin desviación y con el aviso en la línea.
    expect(lineas[3]).toHaveTextContent('1 partida sin precio');
    expect(lineas[3]).not.toHaveTextContent('%');
    // Sin las tarjetas: ni el fichero ni el rótulo «Incompleta».
    expect(screen.queryByText(/Incompleta/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pérez\.bc3/)).not.toBeInTheDocument();
    expect(within(lineas[1]!).getByRole('button', { name: 'Quitar la oferta de Pérez' })).toBeInTheDocument();
  });

  it('renombrar y quitar una oferta (con Deshacer)', () => {
    state().addOferta(oferta('o1', 'Pérez', { p1: 22, p2: 9 }));
    vista();
    fireEvent.change(screen.getByLabelText('Nombre de la constructora'), { target: { value: 'Pérez S.L.' } });
    expect(state().ofertas![0]!.empresa).toBe('Pérez S.L.');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la oferta de Pérez S.L.' }));
    expect(state().ofertas).toBeUndefined();
  });
});

describe('ofertaDesdeFilas', () => {
  it('el .bc3 sin precios devuelto con precios casa entero con la obra', () => {
    const s = state();
    const vuelta = bc3ToObra(obraToBc3(s, { sinPrecios: true })).data;
    for (const ps of Object.values(vuelta.partidas)) for (const p of ps) p.precio = p.code === 'ALB01' ? 21 : 11;
    const { oferta: o, casamiento } = ofertaDesdeFilas(filasDeObra(vuelta), 'Construcciones_Pérez.bc3', s);
    expect(o.empresa).toBe('Construcciones Pérez');
    expect(o.precios).toEqual({ p1: 21, p2: 11 });
    expect(casamiento.sinCasar).toEqual([]);
  });
});
