import { Icon } from '../components/Icon';
import { fmtCents, type Cents } from '../core/money';
import styles from './MobileSummaryBar.module.css';

export interface MobileSummaryBarProps {
  /** PEM y Total (con IVA) en céntimos enteros, mismos valores que los selectores. */
  pem: Cents;
  total: Cents;
  /** Abre la hoja de totales (el desglose, con el coeficiente K y «Ajusta»). */
  onOpen: () => void;
}

/**
 * Franja de resumen en móvil (encima del BottomTabBar): mantiene SIEMPRE visible
 * el número más importante de la app —PEM y Total—, que en móvil desaparecía al
 * sustituir la StatusBar por la barra de pestañas. Al tocarla abre la hoja de
 * totales, con el desglose, el coeficiente K y «Ajusta» (el cajón de capítulos
 * ya no los repite).
 */
export function MobileSummaryBar({ pem, total, onOpen }: MobileSummaryBarProps) {
  return (
    <button
      type="button"
      className={`no-print ${styles.bar}`}
      onClick={onOpen}
      aria-label="Ver el resumen del presupuesto y ajustar el coeficiente K"
    >
      <span className={styles.item}>
        <span className={styles.label}>PEM</span>
        <span className="mono">{fmtCents(pem)}</span>
      </span>
      <span className={styles.sep}>·</span>
      <span className={styles.item}>
        <span className={`${styles.label}`}>Total</span>
        <span className={`mono ${styles.total}`}>{fmtCents(total)}</span>
      </span>
      <Icon name="chevron" size={13} className={styles.chev} />
    </button>
  );
}
