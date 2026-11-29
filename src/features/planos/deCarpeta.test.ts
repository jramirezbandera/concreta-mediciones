/* Los DWG que nombra la obra y están en su carpeta se adjuntan solos: el técnico
   revisa lo del agente sin adjuntar nada. Con sus referencias externas, sin
   copiarlos otra vez a `planos/` y sin volver a meter uno que el técnico quitó. */
import 'fake-indexeddb/auto';
import { clear } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dibujosSinAdjuntar } from '../../core/dibujosDeObra';
import { planoLegible } from '../../core/planoDatos';
import { sha256Hex } from '../../core/sha256';
import type { MedLine, OrigenCad, PlanoMeta } from '../../core/types';
import { leerTextoObra, textoObra } from '../../agente/formato';
import {
  __esperarCarpetaForTests,
  __mirarAhoraForTests,
  __resetCarpetaForTests,
  armarCarpeta,
  llevarYa,
  pasarACarpeta,
  ponerAdjuntadorDeDibujos,
  useCarpetaStore,
} from '../../persist/carpeta';
import { __resetPlanosForTests } from '../../persist/planos';
import { usePersistStore } from '../../persist/persistStore';
import { __resetSyncForTests, hydrate, newObra } from '../../persist/sync';
import { __setLockManagerForTests } from '../../persist/tabLock';
import { blankObraData, useObraStore, useToastStore, type ObraData } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { __resetHistoryForTests, initHistory } from '../../store/temporal';
import { dxf, inserto, linea, rectangulo } from '../../test/dxfPrueba';
import { FakeLockManager } from '../../test/fakeLocks';
import { CarpetaMem } from '../../test/fsMemoria';
import { adjuntarDeCarpeta, textoAviso } from './deCarpeta';

/* La planta («BASE») con dos hojas; la instalación, con su hoja y la referencia. */
const BASE = dxf([
  rectangulo('formato', 0, 0, 38.5, 28.3),
  rectangulo('formato', 50, 0, 88.5, 28.3),
  linea('MUROS', 2, 2, 12, 2),
]);
const INSTALACION = dxf(
  [
    inserto('0', 'BASE', 0, 0),
    rectangulo('formato', 100, 0, 138.5, 28.3),
    inserto('ELEC', 'ENCH16', 5, 5),
  ],
  [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }],
);
const ELEC = 'I08-ELECTRICIDAD.dxf';

const lineaDelAgente = (id: string, plano: OrigenCad['plano']): MedLine => ({
  id,
  comment: '',
  uds: 1,
  largo: '',
  ancho: '',
  alto: '',
  origen: {
    tipo: 'cad',
    plano,
    medicionId: 'm1',
    consulta: { que: 'recuento', bloque: ['ENCH16'], hoja: [1] },
    unidades: 'm',
    parte: { por: 'total' },
    magnitud: 'recuento',
    cantidad: 1,
    elementos: 1,
    slots: ['uds'],
    valores: { uds: 1 },
    propuesta: true,
    at: '2026-11-29T10:00:00.000Z',
  },
});

describe('los dibujos que nombra la obra', () => {
  const plano = (archivo: string, extra: Partial<PlanoMeta> = {}): PlanoMeta => ({
    id: `pl-${archivo}`,
    tipo: 'cad',
    nombre: archivo,
    archivo,
    tamano: 1,
    huella: 'h-' + archivo,
    paginas: 1,
    escalas: {},
    ...extra,
  });
  const obra = (planos: PlanoMeta[]) => ({
    planos,
    partidas: {
      c1: [
        {
          med: [
            lineaDelAgente('l1', { nombre: ELEC, ruta: `planos/${ELEC}`, huella: 'a' }),
            lineaDelAgente('l2', { nombre: 'i08-electricidad.DXF', huella: 'a' }),
            lineaDelAgente('l3', { nombre: 'otro.pdf', huella: 'b' }),
          ],
        },
      ],
    } as unknown as ObraData['partidas'],
    planMedicion: { filas: [{ plano: { nombre: 'A01.dwg', ruta: 'planos/A01.dwg' } }] },
    zonas: [
      { tipo: 'cad', plano: { nombre: 'San.dwg', huella: 'c' } },
      { tipo: 'pdf', plano: { nombre: 'Planta.dwg', huella: 'd' } },
    ],
  });

  it('las líneas, el plan y las zonas, una vez cada uno y solo DWG o DXF', () => {
    expect(dibujosSinAdjuntar(obra([]))).toEqual([
      { nombre: ELEC, ruta: `planos/${ELEC}`, huella: 'a' },
      { nombre: 'A01.dwg', ruta: 'planos/A01.dwg' },
      { nombre: 'San.dwg', huella: 'c' },
    ]);
  });

  it('no faltan los adjuntos: por nombre, por huella o por una huella anterior; ni uno quitado', () => {
    expect(
      dibujosSinAdjuntar(
        obra([
          plano('I08-Electricidad.dxf', { quitado: '2026-11-29T10:00:00.000Z' }),
          plano('A01 rev B.dwg', { huellasAnteriores: ['x'], huella: 'y' }),
          plano('saneamiento.dwg', { huella: 'c' }),
        ]),
      ),
    ).toEqual([{ nombre: 'A01.dwg', ruta: 'planos/A01.dwg' }]);
  });
});

describe('el aviso', () => {
  it('dice qué se adjuntó, con sus referencias, y lo que no se pudo', () => {
    expect(textoAviso({ traidos: [], referencias: [], fallidos: [] })).toBeNull();
    expect(
      textoAviso({ traidos: ['a.dwg', 'b.dwg'], referencias: ['BASE.dwg'], fallidos: [] }),
    ).toBe('Adjuntados de la carpeta de la obra: «a.dwg» y «b.dwg», con su referencia «BASE.dwg».');
    expect(
      textoAviso({
        traidos: [],
        referencias: [],
        fallidos: [{ nombre: 'c.dwg', motivo: 'está dañado.' }],
      }),
    ).toBe('No se pudo adjuntar «c.dwg»: está dañado.');
  });
});

/* ---- con la obra en una carpeta ------------------------------------------------- */

const st = () => useObraStore.getState();
const planos = () => st().planos.filter((p): p is PlanoMeta => planoLegible(p));
const F = 'Camelias.mediciones.json';
let dir: CarpetaMem;

beforeEach(async () => {
  await clear();
  await __resetPlanosForTests();
  __setLockManagerForTests(new FakeLockManager());
  st().reset();
  __resetSyncForTests();
  __resetCarpetaForTests();
  __resetHistoryForTests();
  initHistory(useObraStore);
  usePlanoUiStore.getState().reset();
  usePersistStore.setState({ status: 'idle', recovery: null, recoveryKey: null });
  useToastStore.getState().clear();
  dir = new CarpetaMem('Camelias');
  (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = vi.fn(
    async () => dir,
  );
  ponerAdjuntadorDeDibujos((d) => adjuntarDeCarpeta(d));
});
afterEach(() => {
  ponerAdjuntadorDeDibujos(null);
  __resetCarpetaForTests();
  __setLockManagerForTests(null);
  delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
});

async function obraEnCarpeta(): Promise<void> {
  await hydrate();
  await newObra('Camelias');
  armarCarpeta();
  expect(await pasarACarpeta()).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(useCarpetaStore.getState().estado.tipo).toBe('al-dia'));
}

/** Lo que haría el agente: dejar sus DWG en `planos/` y medir sobre uno. */
function agenteMide(lineas: MedLine[]): void {
  const l = leerTextoObra(dir.leer(F)!);
  if (!l.ok) throw new Error(l.mensaje);
  const d = l.data;
  d.chapters.push({ id: 'c-el', code: '4', title: 'Electricidad', children: [] });
  d.partidas['c-el'] = [
    {
      id: 'p-el',
      pos: '4.1',
      code: '12.16',
      title: 'Base 16 A',
      ud: 'u',
      precio: 20,
      desc: '',
      med: lineas,
      items: [],
    },
  ];
  dir.escribirFuera(F, textoObra(d));
}

describe('al llegar lo del agente', () => {
  it('se adjuntan sus dibujos de la carpeta, la referencia primero, sin copiarlos otra vez', async () => {
    await obraEnCarpeta();
    const p = dir.carpeta('planos');
    p.ponerBytes(ELEC, INSTALACION);
    p.ponerBytes('BASE.dxf', BASE);
    agenteMide([
      lineaDelAgente('l1', {
        nombre: ELEC,
        ruta: `planos/${ELEC}`,
        huella: sha256Hex(INSTALACION),
      }),
    ]);

    await __mirarAhoraForTests();
    await vi.waitFor(() => expect(planos()).toHaveLength(2));
    expect(planos().map((x) => [x.archivo, x.paginas])).toEqual([
      ['BASE.dxf', 2],
      [ELEC, 3], // con las hojas de su referencia
    ]);
    expect(planos()[1]!.huella).toBe(sha256Hex(INSTALACION));
    await vi.waitFor(() =>
      expect(useToastStore.getState().msg).toBe(
        `Adjuntado de la carpeta de la obra: «${ELEC}», con su referencia «BASE.dxf».`,
      ),
    );
    // No se abre el visor: lo abre el técnico cuando quiera.
    expect(usePlanoUiStore.getState().planoId).toBeNull();

    // Al guardar, `planos/` sigue con sus dos ficheros: no se copian por su huella.
    await llevarYa();
    await __esperarCarpetaForTests();
    expect([...p.ficheros.keys()].sort()).toEqual(['BASE.dxf', ELEC]);
    // Y la obra de la carpeta ya los tiene entre sus planos.
    const l = leerTextoObra(dir.leer(F)!);
    expect(l.ok && l.data.planos.length).toBe(2);
  });

  it('sin ruta, se busca en planos/; si no está en la carpeta, no pasa nada', async () => {
    await obraEnCarpeta();
    dir.carpeta('planos').ponerBytes(ELEC, INSTALACION);
    agenteMide([
      lineaDelAgente('l1', { nombre: ELEC, huella: sha256Hex(INSTALACION) }),
      lineaDelAgente('l2', { nombre: 'NoEsta.dwg', ruta: 'planos/NoEsta.dwg', huella: 'x' }),
    ]);
    await __mirarAhoraForTests();
    await vi.waitFor(() => expect(planos().map((x) => x.archivo)).toEqual([ELEC]));
    // Sin la referencia al lado: llega con su hoja, y el visor dirá qué falta.
    expect(planos()[0]!.paginas).toBe(1);
  });

  it('una ruta que sale de la carpeta de la obra no se sigue', async () => {
    await obraEnCarpeta();
    dir.carpeta('planos').ponerBytes(ELEC, INSTALACION);
    agenteMide([lineaDelAgente('l1', { nombre: 'x.dxf', ruta: '../planos/x.dxf', huella: 'x' })]);
    await __mirarAhoraForTests();
    await __esperarCarpetaForTests();
    await new Promise((r) => setTimeout(r, 50));
    expect(planos()).toEqual([]);
  });

  it('una obra sin nada del agente no trae nada', async () => {
    await obraEnCarpeta();
    expect(blankObraData('x').planos).toEqual([]);
    expect(planos()).toEqual([]);
  });
});
