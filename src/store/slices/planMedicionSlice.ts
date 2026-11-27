/* ===========================================================================
   store/slices/planMedicionSlice — el plan de medición de la obra (v14, B3).
   Plan: docs/plan-medicion-agentica-planos.md §6.

   · Cada acción es UN paso de Deshacer (`structural`): `planMedicion` es clave
     de dominio. Ninguna toca el presupuesto.
   · Las reglas del plan (`core/planMedicion`) se guardan aquí, que es por
     donde pasan la app y el agente:
       - cambiar lo que se mide en una fila le quita la aprobación y la
         comprobación (las dos eran de lo de antes);
       - la aprobación solo se pone con `aprobarFilasPlan` (el técnico);
       - la comprobación solo se pone con `ponerComprobacionFila` (el motor).
   =========================================================================== */
import { cambiaLoAprobado, type ComprobacionFila, type FilaPlan } from '../../core/planMedicion';
import type { ObraSlice, ObraState } from '../obraStore';
import { structural } from './estructuraSlice';

type PlanActions = Pick<
  ObraState,
  'ponerFilaPlan' | 'quitarFilaPlan' | 'aprobarFilasPlan' | 'ponerComprobacionFila'
>;

export const createPlanMedicionSlice: ObraSlice<PlanActions> = (set, get) => ({
  ponerFilaPlan: (fila: Omit<FilaPlan, 'aprobada' | 'comprobacion'>) =>
    structural(() =>
      set((s) => {
        const filas = s.planMedicion?.filas ?? [];
        const i = filas.findIndex((x) => x.id === fila.id);
        if (i < 0) {
          s.planMedicion = { filas: [...filas, { ...fila }] };
          return;
        }
        const antes = filas[i]!;
        const nueva: FilaPlan = { ...fila };
        // Lo aprobado y lo comprobado valen mientras se mida lo mismo.
        if (!cambiaLoAprobado(antes, nueva)) {
          if (antes.aprobada) nueva.aprobada = true;
          if (antes.comprobacion) nueva.comprobacion = antes.comprobacion;
        }
        filas[i] = nueva;
      }),
    ),

  quitarFilaPlan: (id: string) =>
    structural(() =>
      set((s) => {
        const quedan = (s.planMedicion?.filas ?? []).filter((x) => x.id !== id);
        s.planMedicion = quedan.length ? { filas: quedan } : undefined;
      }),
    ),

  aprobarFilasPlan: ({ ids, aprobada, expect }) => {
    const s0 = get();
    if (expect.docToken !== s0.docToken) return 0;
    const quiere = new Set(ids);
    const cambian = (s0.planMedicion?.filas ?? []).filter(
      (f) => quiere.has(f.id) && !!f.aprobada !== aprobada,
    );
    if (!cambian.length) return 0;
    structural(() =>
      set((s) => {
        for (const f of s.planMedicion?.filas ?? []) {
          if (!quiere.has(f.id)) continue;
          if (aprobada) f.aprobada = true;
          else delete f.aprobada;
        }
      }),
    );
    return cambian.length;
  },

  ponerComprobacionFila: (id: string, comprobacion: ComprobacionFila) =>
    structural(() =>
      set((s) => {
        const f = s.planMedicion?.filas.find((x) => x.id === id);
        if (f) f.comprobacion = comprobacion;
      }),
    ),
});
