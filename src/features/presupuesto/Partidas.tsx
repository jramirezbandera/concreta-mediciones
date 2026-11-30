import type { Cents } from '../../core/money';
import type { Chapter, Partida } from '../../core/types';
import type { Disposicion } from '../../hooks/disposicion';
import { PartidasCards } from './PartidasCards';
import { PartidasTable } from './PartidasTable';

/** Elige la disposición de las partidas: tabla, tabla compacta (menos columnas)
 *  o filas de dos líneas. La decide `PresupuestoView` por el ancho útil. */
export function Partidas({
  disp,
  lista = disp === 'filas',
  chapter,
  partidas,
  chapterTotal,
  focus,
  sticky,
}: {
  disp: Disposicion;
  /** El detalle de la partida desplegada va en lista: no caben sus tablas. */
  lista?: boolean;
  chapter: Chapter;
  partidas: Partida[];
  chapterTotal: Cents;
  /** Id de sub activo: aísla su subárbol (navegación de obras grandes). */
  focus?: string | null;
  sticky?: boolean;
}) {
  return disp === 'filas' ? (
    <PartidasCards chapter={chapter} partidas={partidas} focus={focus} />
  ) : (
    <PartidasTable
      chapter={chapter}
      partidas={partidas}
      chapterTotal={chapterTotal}
      focus={focus}
      sticky={sticky}
      dense={disp === 'compacta'}
      lista={lista}
    />
  );
}
