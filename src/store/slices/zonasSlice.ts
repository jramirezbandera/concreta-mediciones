/* ===========================================================================
   store/slices/zonasSlice — las zonas con nombre de los planos (v17).
   Plan: docs/plan-medicion-agentica-planos.md §3.4, punto 3.

   · Cada acción es UN paso de Deshacer (`structural`): `zonas` es clave de
     dominio. Ninguna toca el presupuesto: las medidas hechas con una zona
     guardan su rectángulo, así que cambiarla o quitarla no las mueve.
   · El nombre es único en cada hoja de su plano (`core/zonas.problemaNombre`): lo guarda
     aquí, que es por donde pasan la app y el agente.
   =========================================================================== */
import { leerZona, mismoPlano, problemaNombre, type Zona } from '../../core/zonas';
import type { ObraSlice, ObraState } from '../obraStore';
import { structural } from './estructuraSlice';

type ZonasActions = Pick<ObraState, 'ponerZona' | 'ponerZonas' | 'quitarZona'>;

/** Las otras zonas del mismo plano que `z`. */
const delMismoPlano = (zonas: readonly Zona[], z: Zona) =>
  zonas.filter((x) => x.tipo === z.tipo && mismoPlano(x.plano, z.plano));

export const createZonasSlice: ObraSlice<ZonasActions> = (set, get) => ({
  ponerZona: (raw) => {
    const z = leerZona(raw);
    if (!z) return { ok: false, mensaje: 'la zona no está bien escrita' };
    const problema = problemaNombre(z.nombre, delMismoPlano(get().zonas ?? [], z), z.id, z.hoja);
    if (problema) return { ok: false, mensaje: problema };
    structural(() =>
      set((s) => {
        const zonas = s.zonas ?? [];
        const i = zonas.findIndex((x) => x.id === z.id);
        if (i < 0) s.zonas = [...zonas, z];
        else zonas[i] = z;
      }),
    );
    return { ok: true };
  },

  ponerZonas: (raws) => {
    const todas = [...(get().zonas ?? [])];
    const nuevas: Zona[] = [];
    const saltadas: { nombre: string; mensaje: string }[] = [];
    for (const raw of raws) {
      const z = leerZona(raw);
      if (!z) {
        saltadas.push({ nombre: String((raw as { nombre?: unknown })?.nombre ?? ''), mensaje: 'la zona no está bien escrita' });
        continue;
      }
      const problema = todas.some((x) => x.id === z.id)
        ? 'ya hay una zona con ese id'
        : problemaNombre(z.nombre, delMismoPlano(todas, z), z.id, z.hoja);
      if (problema) {
        saltadas.push({ nombre: z.nombre, mensaje: problema });
        continue;
      }
      todas.push(z);
      nuevas.push(z);
    }
    if (nuevas.length)
      structural(() =>
        set((s) => {
          s.zonas = [...(s.zonas ?? []), ...nuevas];
        }),
      );
    return { puestas: nuevas.length, saltadas };
  },

  quitarZona: (id) => {
    if (!(get().zonas ?? []).some((z) => z.id === id)) return;
    structural(() =>
      set((s) => {
        const quedan = (s.zonas ?? []).filter((z) => z.id !== id);
        s.zonas = quedan.length ? quedan : undefined;
      }),
    );
  },
});
