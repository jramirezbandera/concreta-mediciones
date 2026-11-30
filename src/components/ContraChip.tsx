import styles from './Chip.module.css';

/**
 * Chip de precio contradictorio (P.C.): partida no prevista en el presupuesto
 * inicial. Píldora ámbar (`--state-warn`).
 */
export function ContraChip({ small = false }: { small?: boolean }) {
  return (
    <span
      title="Precio contradictorio: no incluido en el presupuesto inicial"
      className={`${styles.chip} ${styles.contra} ${small ? styles.small : ''}`}
    >
      P.C.
    </span>
  );
}
