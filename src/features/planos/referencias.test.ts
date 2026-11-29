/* Las referencias externas de un dibujo CAD en la app: son otros planos de la
   obra, por el nombre de su fichero. Con ellas el dibujo tiene las hojas que ve
   el agente; si llegan después, el plano se pone al día solo, salvo que tenga
   líneas medidas a mano sobre sus páginas. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { planoLegible } from '../../core/planoDatos';
import type { MedLine, Partida, PlanoMeta } from '../../core/types';
import { __resetPlanosForTests, leerBytes } from '../../persist/planos';
import { __setLockManagerForTests } from '../../persist/tabLock';
import { blankObraData, useObraStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __historyState } from '../../store/temporal';
import { dxf, inserto, linea, rectangulo } from '../../test/dxfPrueba';
import { FakeLockManager } from '../../test/fakeLocks';
import { adjuntarPlano } from './adjuntar';
import { abrirCad, abrirCadConReferencias } from './cadDoc';
import { esDocCad, type DocCad } from './cadTipos';
import { motorCad } from './motor';
import {
  avisoReferencias,
  claveReferencias,
  cuadrarConElDibujo,
  referenciasDeLaObra,
} from './referencias';

/* La planta («BASE») trae dos hojas A3 a 1:100, una al lado de otra, con un muro
   en cada una. La instalación trae una hoja suya (el esquema), dos enchufes y la
   referencia a la planta. Todo en metros. */
const BASE = () =>
  dxf([
    rectangulo('formato', 0, 0, 38.5, 28.3),
    rectangulo('formato', 50, 0, 88.5, 28.3),
    linea('MUROS', 2, 2, 12, 2),
    linea('MUROS', 52, 2, 62, 2),
  ]);
const INSTALACION = () =>
  dxf(
    [
      inserto('0', 'BASE', 0, 0),
      rectangulo('formato', 100, 0, 138.5, 28.3),
      linea('ESQUEMA', 102, 2, 110, 2),
      inserto('ELEC', 'ENCH16', 5, 5),
      inserto('ELEC', 'ENCH16', 55, 5),
    ],
    [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
  );
const buffer = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;
const fichero = (b: Uint8Array, nombre: string) => new File([b], nombre);
const st = () => useObraStore.getState();
const planos = () => st().planos.filter((p): p is PlanoMeta => planoLegible(p));
const plano = (archivo: string) => planos().find((p) => p.archivo === archivo)!;
const sinAbortar = new AbortController().signal;

/** Abre el plano como lo abre el visor: con las referencias de la obra. */
async function abrir(archivo: string): Promise<DocCad> {
  const p = plano(archivo);
  const doc = await motorCad.abrir((await leerBytes(p.huella))!, {
    signal: sinAbortar,
    referencia: referenciasDeLaObra(archivo),
  });
  if (!esDocCad(doc)) throw new Error('no es un dibujo');
  return doc;
}

beforeEach(async () => {
  await __resetPlanosForTests();
  __setLockManagerForTests(new FakeLockManager());
  usePlanoUiStore.getState().reset();
  st().loadObra(blankObraData('Obra'));
});
afterEach(() => {
  __setLockManagerForTests(null);
});

describe('el dibujo con sus referencias', () => {
  it('sin la referencia solo tiene su hoja, y dice cuál falta', () => {
    const doc = abrirCad(buffer(INSTALACION()));
    expect(doc.paginas).toBe(1);
    expect(doc.referenciasQueFaltan()).toEqual(['BASE']);
    expect(avisoReferencias(doc)).toContain('«BASE»');
    expect(avisoReferencias(doc)).toContain('BASE.dwg');
  });

  it('con ella tiene también las hojas de la planta, y lo que dibuja', async () => {
    const pedidas: string[] = [];
    const doc = await abrirCadConReferencias(buffer(INSTALACION()), async (nombre) => {
      pedidas.push(nombre);
      return nombre === 'BASE' ? buffer(BASE()) : undefined;
    });
    expect(pedidas).toEqual(['BASE']);
    expect(doc.paginas).toBe(3);
    expect(doc.referenciasQueFaltan()).toEqual([]);
    expect(avisoReferencias(doc)).toBeUndefined();
    // Los enchufes caen cada uno en una hoja de la planta.
    expect(doc.hojaEn(5, 5)).toBe(1);
    expect(doc.hojaEn(55, 5)).toBe(2);
    expect(doc.hojaEn(105, 5)).toBe(3);
    expect(doc.hojaEn(-10, -10)).toBe(0);
  });

  it('una referencia que no se puede leer es una que falta', async () => {
    const doc = await abrirCadConReferencias(buffer(INSTALACION()), async () =>
      buffer(new TextEncoder().encode('esto no es un dibujo')),
    );
    expect(doc.paginas).toBe(1);
    expect(doc.referenciasQueFaltan()).toEqual(['BASE']);
  });
});

describe('las referencias son otros planos de la obra', () => {
  it('con la planta ya adjunta, la instalación llega con todas sus hojas y sin aviso', async () => {
    await adjuntarPlano(fichero(BASE(), 'base.DXF'));
    const r = await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    expect(r).toMatchObject({ kind: 'ok' });
    expect(r.kind === 'ok' && r.aviso).toBeFalsy();
    const p = plano('I08-ELECTRICIDAD.dxf');
    expect(p.paginas).toBe(3);
    expect(Object.keys(p.escalas)).toEqual(['1', '2', '3']);
  });

  it('sin la planta, llega con su hoja y avisa de qué adjuntar', async () => {
    const r = await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    expect(r.kind === 'ok' && r.aviso).toContain('Falta la referencia externa «BASE»');
    expect(plano('I08-ELECTRICIDAD.dxf').paginas).toBe(1);
  });

  it('al llegar la planta, el plano se pone al día al abrirlo, sin paso de Deshacer', async () => {
    await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    const clave = claveReferencias(st().planos, 'I08-ELECTRICIDAD.dxf');
    await adjuntarPlano(fichero(BASE(), 'BASE.dxf'));
    // Lo que hace que el visor vuelva a abrir el dibujo.
    expect(claveReferencias(st().planos, 'I08-ELECTRICIDAD.dxf')).not.toBe(clave);
    const p0 = plano('I08-ELECTRICIDAD.dxf');
    expect(p0.paginas).toBe(1);
    st().setPlanoPageLabel({
      planoId: p0.id,
      pagina: 1,
      etiqueta: 'ESQ',
      expect: { docToken: st().docToken },
    });
    const pasos = __historyState().past;

    const doc = await abrir('I08-ELECTRICIDAD.dxf');
    expect(cuadrarConElDibujo(p0.huella, doc)).toEqual({ tipo: 'actualizado', antes: 1, ahora: 3 });
    const p = plano('I08-ELECTRICIDAD.dxf');
    expect(p.paginas).toBe(3);
    expect(Object.keys(p.escalas)).toEqual(['1', '2', '3']);
    // El rótulo era de la página 1 de antes, que ahora es la 3.
    expect(p.etiquetas).toBeUndefined();
    expect(__historyState().past).toBe(pasos);
    // Y ya cuadra.
    expect(cuadrarConElDibujo(p0.huella, doc)).toEqual({ tipo: 'igual' });
  });

  it('las zonas del dibujo pasan a la hoja donde caen', async () => {
    await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    const p0 = plano('I08-ELECTRICIDAD.dxf');
    // Marcada sobre la única hoja que había (el esquema), que pasa a ser la 3.
    expect(
      st().ponerZona({
        id: 'z1',
        nombre: 'Cuadro',
        plano: { nombre: p0.archivo, huella: p0.huella },
        tipo: 'cad',
        hoja: 1,
        caja: [101, 1, 111, 3],
      }),
    ).toEqual({ ok: true });
    await adjuntarPlano(fichero(BASE(), 'BASE.dxf'));
    cuadrarConElDibujo(p0.huella, await abrir('I08-ELECTRICIDAD.dxf'));
    expect(st().zonas?.find((z) => z.id === 'z1')?.hoja).toBe(3);
  });

  it('con líneas medidas a mano sobre sus páginas, no se toca', async () => {
    await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    const p0 = plano('I08-ELECTRICIDAD.dxf');
    const medida = {
      id: 'm1',
      comment: 'Cuadro',
      uds: 1,
      origen: {
        planoId: p0.id,
        huella: p0.huella,
        pagina: 1,
        formaId: 'f1',
        herramienta: 'recuento',
        magnitud: 'recuento',
        slots: ['uds'],
        valores: { uds: 1 },
        puntos: [[10, 10]],
        mPorUnidad: 1,
        at: '2026-01-01T00:00:00.000Z',
      },
    } as unknown as MedLine;
    useObraStore.setState({
      partidas: { c1: [{ id: 'p1', med: [medida] } as unknown as Partida] },
    });
    await adjuntarPlano(fichero(BASE(), 'BASE.dxf'));
    const doc = await abrir('I08-ELECTRICIDAD.dxf');
    expect(doc.paginas).toBe(3);
    expect(cuadrarConElDibujo(p0.huella, doc)).toEqual({ tipo: 'con-lineas', apuntadas: 1 });
    expect(plano('I08-ELECTRICIDAD.dxf').paginas).toBe(1);
    // Y la acción, por sí sola, tampoco lo deja.
    expect(
      st().releerPlanoCad({
        planoId: p0.id,
        paginas: 3,
        escalas: {},
        hojasDeZonas: {},
        expect: { docToken: st().docToken, huella: p0.huella },
      }),
    ).toMatchObject({ ids: [], reason: 'has-lines' });
  });

  it('un plano quitado sigue sirviendo de referencia; el propio dibujo, no', async () => {
    await adjuntarPlano(fichero(BASE(), 'BASE.dxf'));
    await adjuntarPlano(fichero(INSTALACION(), 'I08-ELECTRICIDAD.dxf'));
    st().removePlano({ planoId: plano('BASE.dxf').id, expect: { docToken: st().docToken } });
    expect((await abrir('I08-ELECTRICIDAD.dxf')).paginas).toBe(3);
    // Un dibujo que se llama como su referencia no se carga a sí mismo.
    expect(await referenciasDeLaObra('BASE.dxf')('BASE')).toBeUndefined();
  });
});
