import { fmtPct } from '../core/money';
import styles from './Chip.module.css';

/**
 * Chip de costes indirectos de origen: una partida importada de una base (.bc3 de
 * CYPE) trae el % de CI declarado en su ~K. NO se pliega en el precio (CYPE lo
 * muestra aparte); aquí queda VISIBLE para que el 2%/3% no se mezcle en silencio
 * con la convención de la obra. Píldora azulada (`--accent`).
 */
export function CiChip({ pct, small = false }: { pct: number; small?: boolean }) {
  return (
    <span
      title={`Costes indirectos de la base de origen: ${fmtPct(pct, 1)} (no incluido en el precio unitario)`}
      className={`${styles.chip} ${styles.ci} ${small ? styles.small : ''}`}
    >
      CI {fmtPct(pct, 1)}
    </span>
  );
}
