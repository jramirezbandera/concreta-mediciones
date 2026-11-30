import { describe, expect, it } from 'vitest';
import { ANCHO_COMPACTA, ANCHO_DETALLE_TABLA, detalleEnLista, disposicion } from './disposicion';

const PRESUPUESTO = { tabla: 780, compacta: ANCHO_COMPACTA };
const CERTIFICACIONES = { tabla: 880, compacta: ANCHO_COMPACTA };

describe('disposicion (tabla / tabla compacta / filas por ancho útil)', () => {
  it('sin medir todavía decide el corte por ventana', () => {
    expect(disposicion(0, false, PRESUPUESTO)).toBe('tabla');
    expect(disposicion(0, true, PRESUPUESTO)).toBe('filas');
  });

  it('Presupuesto: 780 y 480 son los cortes, inclusive por arriba', () => {
    expect(disposicion(1100, false, PRESUPUESTO)).toBe('tabla');
    expect(disposicion(780, false, PRESUPUESTO)).toBe('tabla');
    expect(disposicion(779, false, PRESUPUESTO)).toBe('compacta');
    expect(disposicion(480, false, PRESUPUESTO)).toBe('compacta');
    expect(disposicion(479, false, PRESUPUESTO)).toBe('filas');
    expect(disposicion(358, true, PRESUPUESTO)).toBe('filas');
  });

  it('Certificaciones: la tabla completa necesita 880', () => {
    expect(disposicion(880, false, CERTIFICACIONES)).toBe('tabla');
    expect(disposicion(879, false, CERTIFICACIONES)).toBe('compacta');
    expect(disposicion(480, false, CERTIFICACIONES)).toBe('compacta');
    expect(disposicion(479, false, CERTIFICACIONES)).toBe('filas');
  });

  it('manda el ancho medido, no la ventana', () => {
    // Escritorio de 1440 con un panel lateral abierto: 514 px de área útil.
    expect(disposicion(514, false, PRESUPUESTO)).toBe('compacta');
    expect(disposicion(514, false, CERTIFICACIONES)).toBe('compacta');
    // Móvil apaisado o tablet estrecha: ventana «móvil», pero cabe la tabla compacta.
    expect(disposicion(600, true, PRESUPUESTO)).toBe('compacta');
  });
});

describe('detalleEnLista (la partida desplegada)', () => {
  it('en filas siempre va en lista y en la tabla completa nunca', () => {
    expect(detalleEnLista(358, 'filas')).toBe(true);
    expect(detalleEnLista(0, 'filas')).toBe(true);
    expect(detalleEnLista(1100, 'tabla')).toBe(false);
  });

  it('en la tabla compacta depende de si caben las tablas interiores', () => {
    expect(detalleEnLista(ANCHO_DETALLE_TABLA, 'compacta')).toBe(false);
    expect(detalleEnLista(ANCHO_DETALLE_TABLA - 1, 'compacta')).toBe(true);
    expect(detalleEnLista(514, 'compacta')).toBe(true);
  });
});
