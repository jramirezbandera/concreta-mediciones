import type { EstadoControl } from '../../core/pcc/tipos';
import styles from '../residuos/ChipFila.module.css';

/* Chip «PCC» de la fila del presupuesto. Fichero propio, sin más dependencia
   que su pequeño módulo de estilos (ChipFila.module.css): la fila lo carga
   siempre; la vista Calidad y el editor van aparte (lazy). */

/** Estado que se pinta: el de la asignación, o «revisar» si la partida cambió tras confirmarla (O6). */
export type EstadoChipPcc = EstadoControl | 'revisar';

const TEXTO: Record<EstadoChipPcc, string> = {
  propuesta: 'por revisar',
  revisar: 'ha cambiado desde que se confirmó',
  confirmada: 'confirmada',
  sinControl: 'sin control',
  capituloControl: 'capítulo de control',
};

/** Tono del chip por estado (los colores, en ChipFila.module.css). */
const TONO: Record<EstadoChipPcc, string | undefined> = {
  propuesta: styles.warn,
  revisar: styles.warn,
  confirmada: styles.ok,
  sinControl: styles.neutral,
  capituloControl: styles.mq,
};

/** Chip «PCC» de la fila del presupuesto (solo con plan de control). */
export function PccChip({ estado, small = false }: { estado: EstadoChipPcc; small?: boolean }) {
  return (
    <span
      title={`Plan de control de calidad: ${TEXTO[estado]}`}
      className={`${styles.chip} ${small ? styles.small : ''} ${TONO[estado] ?? ''}`}
    >
      PCC
    </span>
  );
}
