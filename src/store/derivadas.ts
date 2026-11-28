/* ===========================================================================
   store/derivadas — las líneas derivadas siguen a su partida.
   ---------------------------------------------------------------------------
   Una línea derivada (`core/medDerivada`) vale k veces la cantidad de otra
   partida. Esa cantidad cambia por muchos sitios (una línea, un pegado, una
   medida sobre un plano, un recálculo de escala, Deshacer, una carga, el lote
   de un agente), así que no se repasa acción por acción: este middleware mira
   cada `set` que cambia las partidas y, EN ESE MISMO `set`, deja las líneas
   derivadas al día.

   · Va entre `guardaSoloLectura` e `immer`: recibe ya el `produce` de immer,
     calcula el estado siguiente, lo pone al día y lo instala. Es un solo
     cambio: un paso de Deshacer, un guardado, un repintado.
   · Sin líneas derivadas en la obra sale enseguida (`sincronizarDerivadas`
     devuelve el mismo mapa) y no cuesta nada.
   · Un estado que ya estaba al día (un Deshacer, una carga) no cambia.
   =========================================================================== */
import type { StateCreator, StoreMutatorIdentifier } from 'zustand';
import { sincronizarDerivadas } from '../core/medDerivada';
import type { PartidasMap } from '../core/types';

type SiguenDerivadas = <
  T,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
>(
  initializer: StateCreator<T, Mps, Mcs>,
) => StateCreator<T, Mps, Mcs>;

type SetCrudo = (partial: unknown, replace?: boolean, ...rest: unknown[]) => void;

export const siguenDerivadas: SiguenDerivadas = (initializer) => (set, get, store) => {
  const crudo = set as unknown as SetCrudo;
  const alDia: SetCrudo = (partial, replace, ...rest) => {
    const cur = get() as { partidas?: PartidasMap };
    const next = (
      typeof partial === 'function' ? (partial as (s: unknown) => unknown)(cur) : partial
    ) as { partidas?: PartidasMap } | null | undefined;
    if (next && next !== cur && next.partidas && next.partidas !== cur.partidas) {
      const partidas = sincronizarDerivadas(next.partidas);
      if (partidas !== next.partidas) return crudo({ ...next, partidas }, replace, ...rest);
    }
    return crudo(next, replace, ...rest);
  };
  return initializer(alDia as unknown as typeof set, get, store);
};
