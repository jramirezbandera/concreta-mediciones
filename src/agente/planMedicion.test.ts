/* B3: el plan de medición de punta a punta, con el fichero de la obra y un DXF
   de verdad en disco. El agente propone las filas, el técnico las aprueba (aquí,
   por el store, como hace la app), se miden y se comprueban por otro método: el
   estado lo pone el motor, no quien llama. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apartarPlanIlegible, cuadran, leerFila, resumenFila } from '../core/planMedicion';
import { origenCadLegible } from '../core/planoDatos';
import { SCHEMA_VERSION, fromSerializable, toSerializable, useObraStore } from '../store';
import { dxf, inserto, linea, rectangulo, texto, type EntidadPrueba } from '../test/dxfPrueba';
import { leerEntrada, repetirCadena } from './diario';
import { cargarEnStore, editarObra, nuevaObra } from './editar';
import { carpetaDiario, escribirObra, leerObra } from './fichero';
import { mismoMetodo } from './medirEnPlano';
import { leerOperaciones } from './operaciones';
import { ejecutar } from './ordenes';
import { olvidarPlanos } from './planosCad';

let carpeta: string;
let fichero: string;
let plano: string;

/* Una hoja: tres enchufes con su etiqueta «E16» al lado, y dos estancias con su
   superficie escrita dentro. */
const MARCO = rectangulo('formato', 0, 0, 38.5, 28.3);
const ENCHUFES = [5, 6, 7].map((x) => inserto('ELEC', 'ENCH16', x, 5));
const ETIQUETAS = [5, 6, 7].map((x) => texto('ETIQ', x, 5.4, 0.15, 'E16'));
const SALON = [rectangulo('SUP', 3, 10, 7, 13), texto('TXT', 4, 12, 0.3, 'SALON'), texto('TXT', 4, 11, 0.2, '12,00 m2')];
const COCINA = [rectangulo('SUP', 8, 10, 11, 13), texto('TXT', 9, 12, 0.3, 'COCINA'), texto('TXT', 9, 11, 0.2, '9,00 m2')];
const BLOQUES = [{ nombre: 'ENCH16', entidades: [linea('0', 0, 0, 0.3, 0)] }];
const BASE: EntidadPrueba[] = [MARCO, ...ENCHUFES, ...ETIQUETAS, ...SALON, ...COCINA];

const escribirPlano = (ents: EntidadPrueba[] = BASE) => writeFileSync(plano, dxf(ents, BLOQUES));

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'mediciones-b3-'));
  fichero = join(carpeta, 'Obra.mediciones.json');
  mkdirSync(join(carpeta, 'planos'));
  plano = join(carpeta, 'planos', 'proyecto.dxf');
  olvidarPlanos();
  escribirPlano();
  expect(nuevaObra(fichero, 'Obra').ok).toBe(true);
  const r = editarObra(fichero, [
    { op: 'crear_capitulo', titulo: 'Reforma' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Base de enchufe', ud: 'ud' },
    { op: 'crear_partida', capitulo: '1', titulo: 'Solado de gres', ud: 'm²' },
  ]);
  expect(r.ok).toBe(true);
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const obra = () => {
  const l = leerObra(fichero);
  if (!l.ok) throw new Error(l.mensaje);
  return l;
};
const filas = () => obra().data.planMedicion?.filas ?? [];
const partida = (pos: string) =>
  Object.values(obra().data.partidas)
    .flat()
    .find((p) => p.pos === pos)!;
const plan = () => ejecutar('plan_medicion', { obra: fichero }) as unknown as {
  ok: boolean;
  filas: { fila: string; estado: string; aprobada: boolean; medido?: number; partida: string | null }[];
  cuantas: Record<string, number>;
};

/** El técnico aprueba en la app: aquí, por el store y de vuelta al fichero. */
function aprobar(ids?: string[]): void {
  const l = obra();
  cargarEnStore(l.data);
  const st = useObraStore.getState();
  const todos = (st.planMedicion?.filas ?? []).map((f) => f.id);
  st.aprobarFilasPlan({ ids: ids ?? todos, aprobada: true, expect: { docToken: st.docToken } });
  const w = escribirObra(fichero, toSerializable(useObraStore.getState()), l.sello);
  expect(w.ok).toBe(true);
}

const ENCH = { que: 'recuento', bloque: 'ENCH16' };
const SUP = { que: 'area', capa: 'SUP' };

function proponer(): [string, string] {
  const r = editarObra(fichero, [
    { op: 'plan_fila', que: 'Bases de enchufe', plano, consulta: ENCH, partida: '1.1', aprox: 3 },
    { op: 'plan_fila', que: 'Solado', plano, consulta: SUP, desglose: 'elemento', partida: '1.2' },
  ]);
  expect(r.ok).toBe(true);
  const [a, b] = filas();
  return [a!.id, b!.id];
}

describe('el plan de medición en la obra', () => {
  it('sube el esquema a la 14 y se guarda con la obra', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(14);
    const [a] = proponer();
    expect(obra().data.schemaVersion).toBeGreaterThanOrEqual(14);
    expect(filas()).toHaveLength(2);
    expect(filas()[0]).toMatchObject({
      id: a,
      que: 'Bases de enchufe',
      plano: { nombre: 'proyecto.dxf', ruta: 'planos/proyecto.dxf' },
      consulta: { que: 'recuento', bloque: ['ENCH16'] },
      partidaId: partida('1.1').id,
      aprox: 3,
    });
    expect(a).toMatch(/^f[0-9a-f]{6}$/);
    // Una obra de la versión anterior se abre sin plan.
    const vieja = { ...obra().data, schemaVersion: 13, planMedicion: undefined };
    expect(fromSerializable(vieja).planMedicion).toBeUndefined();
  });

  it('lo que no se entiende del plan se aparta sin romper la obra', () => {
    proponer();
    const d = obra().data;
    const roto = { ...d, planMedicion: { filas: [...d.planMedicion!.filas, { id: 'x', que: 3 }] } };
    const limpio = apartarPlanIlegible(roto as typeof d);
    expect(limpio.planMedicion?.filas).toHaveLength(2);
    expect(limpio._ilegible?.at(-1)).toMatchObject({ donde: 'planMedicion/filas/2' });
    expect(apartarPlanIlegible({ planMedicion: 'no' as unknown as undefined }).planMedicion).toBeUndefined();
    expect(leerFila({ id: 'f1', que: 'x', plano: { nombre: 'a.dwg' }, consulta: { que: 'volumen' } })).toBeNull();
    // El agente no puede escribir la aprobación ni la comprobación en una fila.
    const r = leerOperaciones([{ op: 'plan_fila', que: 'x', plano, consulta: ENCH, aprobada: true }]);
    expect(r.ok).toBe(false);
  });
});

describe('aprobar, medir y comprobar', () => {
  it('una fila sin aprobar no se mide; aprobada, sí, y sus líneas llevan la fila', () => {
    const [a] = proponer();
    expect(plan().filas[0]).toMatchObject({ fila: a, estado: 'sin-aprobar', aprobada: false, partida: '1.1 Base de enchufe' });
    const sin = editarObra(fichero, [{ op: 'medir_fila', fila: a }]);
    expect(sin.ok).toBe(false);
    expect(!sin.ok && sin.mensaje).toMatch(/no está aprobada: la aprueba el técnico/);
    expect(partida('1.1').med).toHaveLength(0);

    aprobar([a]);
    expect(plan().filas[0]).toMatchObject({ estado: 'pendiente', aprobada: true });
    const r = editarObra(fichero, [{ op: 'medir_fila', fila: a }]);
    expect(r.ok).toBe(true);
    expect(r.ok && r.recibos[0]!.detail).toMatch(/\+1 línea\(s\) propuesta\(s\) en 1\.1 .* 3 ud en 3 elemento/);
    const l = partida('1.1').med[0]!;
    expect(l).toMatchObject({ comment: 'Bases de enchufe', uds: 3 });
    expect(origenCadLegible(l.origen) && l.origen).toMatchObject({ fila: a, propuesta: true, cantidad: 3 });
    expect(plan().filas[0]).toMatchObject({ estado: 'medida', medido: 3 });
    // No se mide dos veces: sería contar doble.
    const otra = editarObra(fichero, [{ op: 'medir_fila', fila: a }]);
    expect(!otra.ok && otra.mensaje).toMatch(/ya está medida \(1 línea/);
    expect(partida('1.1').med).toHaveLength(1);
  });

  it('comprobada la pone el motor cuando otro método cuadra; si no, «no cuadra» con las dos cifras', () => {
    const [a, b] = proponer();
    aprobar();
    expect(editarObra(fichero, [{ op: 'medir_fila', fila: a }, { op: 'medir_fila', fila: b }]).ok).toBe(true);
    expect(partida('1.2').med.map((l) => [l.comment, l.largo])).toEqual([
      ['Solado · SALON', 12],
      ['Solado · COCINA', 9],
    ]);

    // La misma consulta no es otro método.
    const misma = editarObra(fichero, [{ op: 'comprobar', fila: a, con: { consulta: { ...ENCH, hoja: [1] } } }]);
    expect(!misma.ok && misma.mensaje).toMatch(/OTRO método/);
    // Ni los mismos bloques con una capa añadida: daría siempre lo mismo.
    const filtrada = editarObra(fichero, [
      { op: 'comprobar', fila: a, con: { consulta: { ...ENCH, capa: 'ELEC' } } },
    ]);
    expect(!filtrada.ok && filtrada.mensaje).toMatch(/OTRO método/);
    expect(mismoMetodo({ que: 'recuento', bloque: ['ENCH16'] }, { que: 'recuento', bloque: ['enchufe*'] })).toBe(false);
    expect(mismoMetodo({ que: 'area', capa: ['SUP'] }, { que: 'perimetro', capa: ['SUP'] })).toBe(false);
    expect(mismoMetodo({ que: 'longitud', capa: ['A', 'B'] }, { que: 'longitud', capa: ['b', 'a'], hoja: [2] })).toBe(true);
    // El agente no puede pegar su propio resultado.
    const trampa = editarObra(fichero, [
      { op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } }, resultado: { at: '', metodo: 'yo', medido: 3, otro: 3 } },
    ]);
    expect(!trampa.ok && trampa.motivo).toBe('forma');

    // Los enchufes, frente a sus etiquetas; el solado, frente a la superficie escrita.
    const r = editarObra(fichero, [
      { op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } } },
      { op: 'comprobar', fila: b, con: { escrito: true } },
    ]);
    expect(r.ok).toBe(true);
    expect(r.ok && r.recibos[0]!.detail).toMatch(/comprobada: 3 ud por la consulta y 3 ud por los textos que contienen «E16»/);
    expect(plan().filas.map((f) => f.estado)).toEqual(['comprobada', 'comprobada']);
    expect(filas()[1]!.comprobacion).toMatchObject({ medido: 21, otro: 21, cuadra: true, tolerancia: 0.02 });
    expect(plan().cuantas).toMatchObject({ filas: 2, comprobadas: 2, noCuadran: 0 });

    // Falta una etiqueta en el plano: el mismo recuento ya no cuadra.
    olvidarPlanos();
    escribirPlano([MARCO, ...ENCHUFES, ...ETIQUETAS.slice(1), ...SALON, ...COCINA]);
    const mal = editarObra(fichero, [{ op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } } }]);
    expect(mal.ok).toBe(true);
    expect(mal.ok && mal.recibos[0]!.detail).toMatch(/NO CUADRA: 3 ud por la consulta y 2 ud por/);
    expect(plan().filas[0]).toMatchObject({ estado: 'no-cuadra' });
    const v = ejecutar('validar', { obra: fichero }) as unknown as { avisos: { codigo: string; mensaje: string }[] };
    expect(v.avisos.map((x) => x.codigo)).toContain('plan/no-cuadra');
  });

  it('si lo medido deja de ser lo comprobado, la comprobación caduca', () => {
    const [a] = proponer();
    aprobar([a]);
    editarObra(fichero, [{ op: 'medir_fila', fila: a }, { op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } } }]);
    expect(plan().filas[0]!.estado).toBe('comprobada');
    // Se borra la línea: la fila vuelve a estar pendiente; la comprobación era de otra cosa.
    expect(editarObra(fichero, [{ op: 'borrar_lineas', ref: '1.1', indices: [1] }]).ok).toBe(true);
    expect(plan().filas[0]!.estado).toBe('pendiente');
    // Y si el dibujo cambia, comprobar pide remedir antes.
    editarObra(fichero, [{ op: 'medir_fila', fila: a }]);
    olvidarPlanos();
    escribirPlano([MARCO, ...ENCHUFES.slice(1), ...ETIQUETAS, ...SALON, ...COCINA]);
    const r = editarObra(fichero, [{ op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } } }]);
    expect(!r.ok && r.mensaje).toMatch(/lo medido en la obra \(3 ud\) no es lo que da hoy el plano \(2 ud\)/);
  });

  it('cambiar lo que mide una fila le quita la aprobación; cambiar lo esperado, no', () => {
    const [a] = proponer();
    aprobar([a]);
    const base = { op: 'plan_fila', fila: a, que: 'Bases de enchufe', plano, consulta: ENCH, partida: '1.1' };
    expect(editarObra(fichero, [{ ...base, aprox: 4 }]).ok).toBe(true);
    expect(filas()[0]).toMatchObject({ aprobada: true, aprox: 4 });
    const r = editarObra(fichero, [{ ...base, consulta: { ...ENCH, capa: 'ELEC' } }]);
    expect(r.ok && r.recibos[0]!.detail).toMatch(/SIN APROBAR/);
    expect(filas()[0]!.aprobada).toBeUndefined();
    // Quitar una fila; una que no existe, con su motivo.
    expect(editarObra(fichero, [{ op: 'plan_borrar_fila', fila: a }]).ok).toBe(true);
    expect(filas()).toHaveLength(1);
    const no = editarObra(fichero, [{ op: 'plan_borrar_fila', fila: a }]);
    expect(!no.ok && no.mensaje).toMatch(/no hay ninguna fila/);
  });

  it('validar dice lo que falta: sin aprobar, sin medir y sin comprobar', () => {
    const [a, b] = proponer();
    const codigos = () =>
      (ejecutar('validar', { obra: fichero }) as unknown as { avisos: { codigo: string }[] }).avisos.map((x) => x.codigo);
    expect(codigos()).toContain('plan/sin-aprobar');
    aprobar();
    expect(codigos().filter((c) => c === 'plan/pendiente')).toHaveLength(2);
    editarObra(fichero, [{ op: 'medir_fila', fila: a }]);
    expect(codigos()).toContain('plan/sin-comprobar');
    void b;
  });
});

describe('la app repite el lote sin el dibujo', () => {
  it('el diario lleva la medida y el resultado: mismas líneas y mismo estado', () => {
    const [a] = proponer();
    aprobar([a]);
    // Lo que la app tiene abierto: la fila aprobada y sin medir.
    const abierta = obra().data;
    const autor = { sesion: 's1' };
    expect(editarObra(fichero, [{ op: 'medir_fila', fila: a }], { autor }).ok).toBe(true);
    expect(
      editarObra(fichero, [{ op: 'comprobar', fila: a, con: { textos: { buscar: 'E16' } } }], { autor }).ok,
    ).toBe(true);
    const escrito = obra().data;
    // El dibujo desaparece: la app no lo tiene.
    rmSync(plano);
    olvidarPlanos();
    const dir = carpetaDiario(fichero);
    const entradas = readdirSync(dir)
      .sort()
      .slice(-2)
      .map((n) => leerEntrada(readFileSync(join(dir, n), 'utf8'))!);
    expect(entradas.every(Boolean)).toBe(true);
    const pasos = entradas.map((e) => e.pasos[0]!.op);
    expect(pasos[0]!.op === 'medir_fila' && pasos[0]!.medida?.cantidad).toBe(3);
    expect(pasos[1]!.op === 'comprobar' && pasos[1]!.resultado).toMatchObject({ medido: 3, otro: 3 });
    const rep = repetirCadena(abierta, entradas);
    expect(rep.ok).toBe(true);
    if (!rep.ok) return;
    expect(rep.data.partidas).toEqual(escrito.partidas);
    expect(rep.data.planMedicion).toEqual(escrito.planMedicion);
    const fila = rep.data.planMedicion!.filas.find((f) => f.id === a)!;
    expect(resumenFila(fila, rep.data.partidas)).toMatchObject({ estado: 'comprobada', lineas: 1, medido: 3 });
  });
});

describe('cuadrar', () => {
  it('un recuento cuadra si es igual; una medida, dentro de su tolerancia', () => {
    expect(cuadran(31, 31, 0)).toBe(true);
    expect(cuadran(31, 30, 0)).toBe(false);
    expect(cuadran(100, 101.9, 0.02)).toBe(true);
    expect(cuadran(100, 103, 0.02)).toBe(false);
    expect(cuadran(12, 12.004, 0)).toBe(true); // el céntimo del redondeo
  });
});
