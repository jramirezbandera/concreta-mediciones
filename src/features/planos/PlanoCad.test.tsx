/* Un dibujo CAD como plano de la obra (C1): adjuntarlo (llega con sus hojas y su
   escala), sus revisiones, la lista de capas, y casar las líneas del agente con
   el plano adjunto. */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { escalaDe, planoLegible } from '../../core/planoDatos';
import { sha256Hex } from '../../core/sha256';
import type { OrigenCad, PlanoMeta } from '../../core/types';
import { __resetPlanosForTests, leerBytes } from '../../persist/planos';
import { __setLockManagerForTests } from '../../persist/tabLock';
import { blankObraData, useObraStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { dxf, linea, rectangulo, texto } from '../../test/dxfPrueba';
import { FakeLockManager } from '../../test/fakeLocks';
import { pdfMinimo } from '../../test/pdfMinimo';
import { adjuntarPlano, adjuntarRevision, nombreDeArchivo, usarPdfParaPlano } from './adjuntar';
import { esDeEstePlano, hojaDeOrigen, planoDeOrigen } from './cadMarcas';
import { CapasCad } from './CapasCad';
import { __setMotorPdfForTests } from './motor';
import { crearAdapterFake } from './pdfAdapter.fake';

const st = () => useObraStore.getState();
const planos = () => st().planos.filter((p): p is PlanoMeta => planoLegible(p));

/** Dos hojas A3 a 1:100, en metros. `largo` cambia los bytes (otra huella). */
const dibujo = (largo = 10) =>
  dxf([
    rectangulo('formato', 0, 0, 38.5, 28.3),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    linea('TABIQUE', 2, 2, 2 + largo, 2),
    texto('TXT', 30, 2, 0.5, 'PLANTA BAJA'),
  ]);
const archivo = (bytes: Uint8Array, nombre = 'proyecto.dxf') => new File([bytes], nombre);

beforeEach(async () => {
  await __resetPlanosForTests();
  __setLockManagerForTests(new FakeLockManager());
  usePlanoUiStore.getState().reset();
  st().loadObra(blankObraData('Obra'));
  __setMotorPdfForTests(crearAdapterFake());
});
afterEach(() => {
  __setMotorPdfForTests(null);
  __setLockManagerForTests(null);
  document.body.innerHTML = '';
});

describe('adjuntar un dibujo CAD', () => {
  it('llega con sus hojas como páginas y con la escala puesta', async () => {
    const bytes = dibujo();
    const r = await adjuntarPlano(archivo(bytes));
    expect(r).toMatchObject({ kind: 'ok', revivido: false });
    expect('aviso' in r && r.aviso).toBeFalsy();
    const p = planos()[0]!;
    expect(p).toMatchObject({
      tipo: 'cad',
      nombre: 'proyecto',
      archivo: 'proyecto.dxf',
      paginas: 2,
    });
    expect(p.huella).toBe(sha256Hex(bytes));
    expect(Array.from(new Uint8Array((await leerBytes(p.huella))!))).toEqual(Array.from(bytes));
    // Las dos páginas, calibradas a 1:100 sin que nadie marque una cota.
    for (const n of [1, 2]) expect(escalaDe(p, n)).toMatchObject({ n: 100 });
    expect(escalaDe(p, 1)!.mPorUnidad).toBeCloseTo(100 * (0.0254 / 72), 12);
    expect(escalaDe(p, 1)!.rev).not.toBe(escalaDe(p, 2)!.rev);
    expect(usePlanoUiStore.getState()).toMatchObject({ planoId: p.id, pagina: 1 });
    expect(nombreDeArchivo('Planta 1.DWG')).toBe('Planta 1');
  });

  it('con las unidades dudosas llega sin escala y lo dice', async () => {
    const r = await adjuntarPlano(archivo(dxf([linea('A', 0, 0, 1000, 0)]), 'croquis.dxf'));
    expect(r.kind).toBe('ok');
    expect(r.kind === 'ok' && r.aviso).toContain('calibra cada hoja');
    expect(planos()[0]).toMatchObject({ tipo: 'cad', paginas: 1, escalas: {} });
  });

  it('un DXF dañado se dice como tal, y no se guarda nada', async () => {
    const r = await adjuntarPlano(
      archivo(new TextEncoder().encode('  0\nSECTION\n  2\nROTO'), 'roto.dxf'),
    );
    expect(r.kind).toBe('error');
    expect(r.kind === 'error' && r.texto).toContain('«roto.dxf»');
    expect(planos()).toHaveLength(0);
  });

  it('su revisión es otro dibujo y también llega calibrada; un PDF no vale para reenlazarlo', async () => {
    // Cada `dibujo()` sale con otros handles (otros bytes): el mismo fichero son los mismos bytes.
    const bytes = dibujo();
    await adjuntarPlano(archivo(bytes));
    const viejo = planos()[0]!;
    const igual = await adjuntarRevision(archivo(bytes), { sustituye: viejo.id });
    expect(igual.kind === 'error' && igual.texto).toContain('Es el mismo dibujo');
    const rev = await adjuntarRevision(archivo(dibujo(12), 'proyecto-revB.dxf'), {
      sustituye: viejo.id,
    });
    expect(rev).toMatchObject({ kind: 'ok', revision: 'Rev. B' });
    const nuevo = planos().find((p) => p.id !== viejo.id)!;
    expect(nuevo).toMatchObject({ tipo: 'cad', sustituye: viejo.id, paginas: 2 });
    expect(escalaDe(nuevo, 1)).toMatchObject({ n: 100 });
    const pdf = pdfMinimo([{ mediaBox: [0, 0, 842, 595] }, { mediaBox: [0, 0, 842, 595] }]);
    const r = await usarPdfParaPlano(new File([pdf], 'otro.pdf'), { planoId: viejo.id });
    expect(r).toEqual({ kind: 'no-encaja' });
  });
});

describe('las líneas del agente y el plano adjunto', () => {
  const origen = (huella: string, nombre = 'proyecto.dxf'): OrigenCad => ({
    tipo: 'cad',
    plano: { nombre, huella },
    medicionId: 'm1',
    consulta: { que: 'recuento', bloque: ['ENCH16'], hoja: [7, 8] },
    unidades: 'm',
    parte: { por: 'total' },
    magnitud: 'recuento',
    cantidad: 3,
    elementos: 3,
    slots: ['uds'],
    valores: { uds: 3 },
    at: '2026-11-27T10:00:00.000Z',
  });

  it('se casan por la huella y, si es otra versión, por el nombre del fichero', async () => {
    await adjuntarPlano(archivo(dibujo()));
    const p = planos()[0]!;
    expect(esDeEstePlano(origen(p.huella), p)).toBe(true);
    expect(esDeEstePlano(origen('b'.repeat(64)), p)).toBe(true); // mismo nombre: otra versión
    expect(esDeEstePlano(origen('b'.repeat(64), 'otro.dwg'), p)).toBe(false);
    expect(planoDeOrigen(origen(p.huella, 'da-igual.dwg'), st().planos)?.id).toBe(p.id);
    expect(planoDeOrigen(origen('b'.repeat(64), 'PROYECTO.DXF'), st().planos)?.id).toBe(p.id);
    expect(planoDeOrigen(origen('b'.repeat(64), 'otro.dwg'), st().planos)).toBeNull();
    // Un plano quitado no cuenta, ni un PDF que se llame igual.
    st().removePlano({ planoId: p.id, expect: { docToken: st().docToken } });
    expect(planoDeOrigen(origen(p.huella), st().planos)).toBeNull();
  });

  it('la hoja por la que empezar: la de la línea o la primera de la consulta', () => {
    const o = origen('a'.repeat(64));
    expect(hojaDeOrigen(o)).toBe(7);
    expect(hojaDeOrigen({ ...o, parte: { por: 'hoja', hoja: 8 } })).toBe(8);
    expect(hojaDeOrigen({ ...o, consulta: { que: 'recuento' } })).toBe(1);
  });
});

describe('las capas del dibujo', () => {
  const CAPAS = [
    { nombre: 'TABIQUE', oculta: false, entidades: 40 },
    { nombre: 'MUEBLES', oculta: false, entidades: 78 },
    { nombre: 'Sección', oculta: true, entidades: 3 },
  ];

  it('el botón dice cuántas hay ocultas; la lista las enciende y las apaga', () => {
    let ocultas = new Set(['Sección']);
    const pintar = () => (
      <CapasCad
        capas={CAPAS}
        ocultas={ocultas}
        onCambio={(s) => ((ocultas = s), r.rerender(pintar()))}
      />
    );
    const r = render(pintar());
    fireEvent.click(screen.getByRole('button', { name: 'Capas: 1 ocultas' }));
    expect(screen.getByRole('checkbox', { name: /TABIQUE/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Sección/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /MUEBLES/ }));
    expect([...ocultas].sort()).toEqual(['MUEBLES', 'Sección']);
    expect(screen.getByRole('button', { name: 'Capas: 2 ocultas' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    expect(ocultas.size).toBe(0);
    expect(screen.getByRole('button', { name: 'Capas' })).toBeInTheDocument();
  });

  it('el buscador no mira acentos, y «Ninguna» va sobre lo que se ve', () => {
    let ocultas = new Set<string>();
    const pintar = () => (
      <CapasCad
        capas={CAPAS}
        ocultas={ocultas}
        onCambio={(s) => ((ocultas = s), r.rerender(pintar()))}
      />
    );
    const r = render(pintar());
    fireEvent.click(screen.getByRole('button', { name: 'Capas' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar capa' }), {
      target: { value: 'seccion' },
    });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('1 de 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ninguna' }));
    expect([...ocultas]).toEqual(['Sección']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar capa' }), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText('Ninguna capa con ese nombre.')).toBeInTheDocument();
  });
});
