/* ===========================================================================
   Los planos CAD con DWG REALES (docs/spike/04-e0-dwg-reales.md).

   Los DWG son de obras reales (datos de cliente): viven en `ej mediciones/`,
   fuera de git. Sin esa carpeta la prueba se salta. Aquí no van nombres de
   ficheros ni de obras: los dibujos se reconocen por lo que tienen.

   · Todos se leen, con sus hojas y sus unidades.
   · El que tiene una polilínea por estancia (capa SUTIL) da las superficies de
     la medición real de esa obra: 137,07 m² de solado de gres, 14,30 m² de
     patio y 2,90 m² de terraza (el DWG da 137,13 por el redondeo de cada una).
   · Su hoja de electricidad da los bloques que se contaron en E0.
   · Los que cuelgan de una referencia externa la cargan de su carpeta.
   =========================================================================== */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inventario, medir } from '../core/cadMedir';
import { leerPlanoCad } from './planosCad';

const CARPETA = resolve(__dirname, '../..', 'ej mediciones');

function dwgs(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) out.push(...dwgs(f));
    else if (/\.dwg$/i.test(n)) out.push(f);
  }
  return out;
}

describe.skipIf(!existsSync(CARPETA))('planos CAD reales (ej mediciones/)', () => {
  const ficheros = existsSync(CARPETA) ? dwgs(CARPETA) : [];
  const leidos = ficheros.map((f) => leerPlanoCad(f));

  it('se leen todos, en metros', () => {
    expect(ficheros.length).toBeGreaterThan(0);
    for (const l of leidos) {
      expect(l.ok, l.ok ? '' : l.mensaje).toBe(true);
      if (l.ok) expect(l.dibujo.unidades.unidad).toBe('m');
    }
  });

  it('los que cuelgan de una referencia externa la cargan de su carpeta', () => {
    const con = leidos.filter((l) => l.ok && l.dibujo.xrefs.length > 0);
    expect(con.length).toBeGreaterThan(0);
    for (const l of con) if (l.ok) expect(l.dibujo.xrefs.every((x) => x.cargada)).toBe(true);
  });

  /** El dibujo que tiene una polilínea cerrada por estancia en la capa SUTIL. */
  const conSutil = () => {
    for (const l of leidos)
      if (l.ok && l.dibujo.elementos.some((e) => e.capa === 'SUTIL' && e.cerrada)) return l.dibujo;
    return null;
  };

  it('las superficies por estancia dan las de la medición real', () => {
    const d = conSutil();
    expect(d).not.toBeNull();
    if (!d) return;
    const r = medir(d, { que: 'area', capa: ['SUTIL'] });
    expect(r.elementos).toBe(15);
    const de = (nombre: RegExp) => r.items.filter((i) => nombre.test(i.nombre ?? ''));
    expect(de(/PATIO/).map((i) => i.valor)).toEqual([14.3]);
    expect(de(/TERRAZA/).map((i) => i.valor)).toEqual([2.9]);
    // El solado de gres: todas menos el patio y la terraza.
    const gres = r.items
      .filter((i) => !/PATIO|TERRAZA/.test(i.nombre ?? ''))
      .reduce((s, i) => s + i.valor, 0);
    expect(gres).toBeCloseTo(137.13, 2);
    expect(Math.abs(gres - 137.07) / 137.07).toBeLessThan(0.001);
    // Cada estancia cuadra con lo escrito dentro, salvo la que está partida en dos polilíneas.
    expect(r.items.filter((i) => i.noCuadra)).toHaveLength(1);
    expect(
      r.items.filter((i) => i.escrito !== undefined && !i.noCuadra).length,
    ).toBeGreaterThanOrEqual(13);
  });

  it('las hojas salen solas, con su título, y la electricidad da los bloques de E0', () => {
    const d = conSutil();
    if (!d) return;
    expect(d.hojas).toHaveLength(14);
    const elec = d.hojas.find((h) => h.titulo.some((t) => /ELECTRICIDAD/.test(t)));
    expect(elec).toBeDefined();
    const cuenta = (bloque: string) =>
      medir(d, { que: 'recuento', bloque: [bloque], hoja: [elec!.n] });
    expect(cuenta('ENCH16').cantidad).toBe(31);
    expect(cuenta('Interruptor').cantidad).toBe(10);
    expect(cuenta('CONMUTADOR').cantidad).toBe(20);
    expect(cuenta('ENCH20').cantidad).toBe(2);
    // El de la leyenda no está contado: va aparte.
    expect(cuenta('ENCH16').enBloques.reduce((s, b) => s + b.elementos, 0)).toBe(1);
    // Ningún bloque queda fuera de las hojas.
    expect(
      d.elementos.filter((e) => e.clase === 'INSERT' && e.nivel === 0 && e.hoja === 0),
    ).toHaveLength(0);
    const inv = inventario(d, { hoja: elec!.n });
    expect(inv.bloques.find((b) => b.bloque === 'ENCH16')).toMatchObject({ n: 31, enBloques: 1 });
  });

  it('los sombreados se leen todos, y el falso techo solo sombreado da el de la medición real', () => {
    const d = conSutil();
    if (!d) return;
    // Ninguno sin contorno.
    expect(d.noLeido.HATCH ?? 0).toBe(0);
    expect(d.elementos.filter((e) => e.clase === 'SOMBREADO').length).toBeGreaterThan(100);
    const techos = d.hojas.find((h) => h.titulo.some((t) => /FALSOS TECHOS/.test(t)));
    expect(techos).toBeDefined();
    // El registrable: un baño con su polilínea y otro solo sombreado. Fuera queda la muestra de la
    // leyenda, a la derecha de la hoja.
    const leyenda: [number, number, number, number] = [
      techos!.caja[2] - 12,
      techos!.caja[1],
      techos!.caja[2],
      techos!.caja[3],
    ];
    const q = { que: 'area' as const, capa: ['FALSO TECHO 2.7'], hoja: [techos!.n], fuera: [leyenda] };
    expect(medir(d, q).cantidad).toBe(4.39);
    expect(medir(d, { ...q, sombreados: 'tambien' }).cantidad).toBe(9.04);
    expect(medir(d, { ...q, sombreados: 'solo' }).cantidad).toBe(9.04);
  });

  it('ningún sombreado se queda sin contorno (y las islas repetidas no lo dejan sin área)', () => {
    for (const l of leidos) if (l.ok) expect(l.dibujo.noLeido.HATCH ?? 0).toBe(0);
  });

  it('los solados de la urbanización, cada uno por su patrón, dan los de la medición real', () => {
    // El dibujo con los solados exteriores sombreados en una capa, uno por patrón.
    const d = leidos.find(
      (l) =>
        l.ok &&
        l.dibujo.elementos.some((e) => e.patron === 'AR-HBONE' && e.capa === '-1 PLANTA SOTANO'),
    );
    expect(d).toBeDefined();
    if (!d?.ok) return;
    const hoja = d.dibujo.elementos.find((e) => e.patron === 'AR-HBONE' && e.capa === '-1 PLANTA SOTANO')!.hoja;
    const de = (patron: string) =>
      medir(d.dibujo, { que: 'area', capa: ['-1 PLANTA SOTANO'], sombreados: 'solo', patron: [patron], hoja: [hoja] })
        .cantidad;
    // Gres rústico: 269,70 m² en la medición real; hormigón impreso: 31,25.
    expect(Math.abs(de('AR-HBONE') - 269.7) / 269.7).toBeLessThan(0.015);
    expect(Math.abs(de('ASPHALT') - 31.25) / 31.25).toBeLessThan(0.005);
  });

  it('las bases de 16 A por su circuito: el C5 da el de la medición real', () => {
    // El dibujo con la leyenda de electricidad y los circuitos escritos junto a cada símbolo.
    const d = leidos.find((l) => l.ok && l.dibujo.textos.some((t) => /LEYENDA DE ELECTRICIDAD/.test(t.texto)));
    expect(d).toBeDefined();
    if (!d?.ok) return;
    const m = medir(d.dibujo, {
      que: 'recuento',
      bloque: ['ENCH16', 'A$C923b34af'],
      hoja: [1, 2, 3],
      rotulo: ['C?', 'C??'],
      max: 1000,
    });
    const por = Object.fromEntries((m.porRotulo ?? []).map((r) => [r.nombre, r.cantidad]));
    // La medición real: C2 16, C4 13, C5 17, C6 13 (y 14 más que el plano no tiene).
    expect(por).toEqual({ C2: 17, C4: 15, C5: 17, C6: 14 });
  });

  it('la carpintería por su rótulo da las puertas de la medición real', () => {
    // El dibujo con la memoria de carpintería: cada hoja trae la planta con sus rótulos.
    const d = leidos.find((l) => l.ok && l.dibujo.textos.some((t) => /MEMORIA DE CARPINTERIA \(1\)/.test(t.texto)));
    expect(d).toBeDefined();
    if (!d?.ok) return;
    const hoja = d.dibujo.textos.find((t) => /MEMORIA DE CARPINTERIA \(1\)/.test(t.texto))!.hoja;
    const cuenta = (texto: string[]) => medir(d.dibujo, { que: 'recuento', texto, hoja: [hoja] }).cantidad;
    expect(cuenta(['P2', 'P3'])).toBe(8);
    expect(cuenta(['P4'])).toBe(1);
  });

  it('los tabiques por su eje dan la longitud de la medición real, planta a planta', () => {
    // El dibujo de albañilería: las dos caras de cada tabique en una capa, a 10 cm (y a 15).
    const capa = 'PLA 1.2 TABIQUERÍA';
    const titulo = (l: (typeof leidos)[number], t: RegExp) =>
      l.ok && l.dibujo.hojas.some((h) => h.titulo.some((x) => t.test(x)));
    const ds = leidos.filter(
      (l) =>
        l.ok &&
        l.dibujo.elementos.some((e) => e.capa === capa) &&
        titulo(l, /PLANTA S[ÓO]TANO\. ALBA/) &&
        titulo(l, /PLANTA BAJA\. ALBA/),
    );
    expect(ds.length).toBeGreaterThan(0);
    for (const l of ds) {
      if (!l.ok) continue;
      const d = l.dibujo;
      const hoja = (t: RegExp) => d.hojas.find((h) => h.titulo.some((x) => t.test(x)))!.n;
      const sotano = hoja(/PLANTA S[ÓO]TANO\. ALBA/);
      const baja = hoja(/PLANTA BAJA\. ALBA/);
      const eje = (h: number, o: object = {}) => medir(d, { que: 'longitud', capa: [capa], hoja: [h], eje: true, ...o });
      // Por el eje es la mitad de la capa (las dos caras), y no más.
      const bruto = medir(d, { que: 'longitud', capa: [capa], hoja: [sotano] }).cantidad;
      expect(eje(sotano).cantidad).toBeLessThan(bruto / 2 + 1);
      // Sótano: tabicón (21,80 m) y medio pie (10,10 m) están dibujados igual, a 10 cm.
      const diez = (h: number, o: object = {}) => eje(h, { espesor: [0.095, 0.105], ...o }).cantidad;
      expect(Math.abs(diez(sotano) - 31.9) / 31.9).toBeLessThan(0.02);
      // Planta baja: el tabicón (45,35 m a cinta corrida), a 10 y a 15 cm.
      const pb = eje(baja);
      const g = Object.fromEntries((pb.porEspesor ?? []).map((x) => [x.nombre, x.cantidad]));
      expect(g['10 cm']).toBeGreaterThan(30);
      expect(g['15 cm']).toBeGreaterThan(5);
      const corrida = diez(baja, { cintaCorrida: true }) + eje(baja, { espesor: [0.145, 0.155], cintaCorrida: true }).cantidad;
      expect(Math.abs(corrida - 45.35) / 45.35).toBeLessThan(0.04);
    }
  });
});
