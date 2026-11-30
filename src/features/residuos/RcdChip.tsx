import type { EstadoResiduo } from '../../core/rcd/tipos';
import styles from './ChipFila.module.css';

/** El estado de la asignación, o «revisar» si la partida cambió tras confirmarla (TD1). */
export type EstadoChipRcd = EstadoResiduo | 'revisar';

/* Chip «RCD» de la fila del presupuesto. Fichero propio, sin más dependencia
   que su pequeño módulo de estilos (ChipFila.module.css): la fila lo carga
   siempre; la vista Residuos y el editor van aparte (lazy). */

const TEXTO: Record<EstadoChipRcd, string> = {
  propuesta: 'por revisar',
  revisar: 'ha cambiado desde que se confirmó',
  confirmada: 'confirmada',
  noGenera: 'no genera',
  gestion: 'gestión',
};

/** Tono del chip por estado (los colores, en ChipFila.module.css). */
const TONO: Record<EstadoChipRcd, string | undefined> = {
  propuesta: styles.warn,
  revisar: styles.warn,
  confirmada: styles.ok,
  noGenera: styles.neutral,
  gestion: styles.mq,
};

/** Chip «RCD» de la fila del presupuesto (solo con estudio de residuos). */
export function RcdChip({ estado, small = false }: { estado: EstadoChipRcd; small?: boolean }) {
  return (
    <span
      title={`Estudio de residuos: ${TEXTO[estado]}`}
      className={`${styles.chip} ${small ? styles.small : ''} ${TONO[estado] ?? ''}`}
    >
      RCD
    </span>
  );
}
