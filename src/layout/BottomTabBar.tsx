import { Icon } from '../components/Icon';
import { Menu, type MenuEntry } from '../components/Menu';
import { BARRA_INFERIOR, TABS, type View } from './types';
import styles from './BottomTabBar.module.css';

export interface BottomTabBarProps {
  view: View;
  onView: (v: View) => void;
  /** Lo que va en «Más»: las vistas sin pestaña, los paneles, la obra y los ajustes. */
  masItems: MenuEntry[];
  /** Punto de aviso en «Más»: hay algo pendiente dentro (la copia). */
  masBadge?: boolean;
}

/**
 * Barra de pestañas inferior (móvil): Presupuesto · Certificaciones · Resumen ·
 * Más (auditoría de UI, 5.2). «Más» abre una hoja con el resto, y es la pestaña
 * activa cuando se está en una vista que no tiene la suya (Ofertas, Anejos): así
 * siempre hay una marcada. Importar obra cuelga del presupuesto.
 */
export function BottomTabBar({ view, onView, masItems, masBadge = false }: BottomTabBarProps) {
  const enBarra = (v: View) => BARRA_INFERIOR.includes(v) || v === 'import';
  const activa: View | 'mas' = view === 'import' ? 'presupuesto' : enBarra(view) ? view : 'mas';
  return (
    <nav className={`no-print ${styles.bar}`} aria-label="Vistas">
      {BARRA_INFERIOR.map((k) => {
        const t = TABS.find((x) => x.k === k)!;
        const active = activa === k;
        return (
          <button
            key={k}
            type="button"
            onClick={() => onView(k)}
            aria-current={active ? 'page' : undefined}
            className={`${styles.tab} ${active ? styles.active : ''}`}
          >
            <Icon name={t.icon} size={19} sw={active ? 2 : 1.7} />
            <span className={styles.label}>{t.label}</span>
          </button>
        );
      })}
      <Menu
        label="Más"
        align="end"
        items={masItems}
        trigger={({ props }) => (
          <button
            type="button"
            {...props}
            aria-label={masBadge ? 'Más (hay una copia pendiente)' : 'Más'}
            aria-current={activa === 'mas' ? 'page' : undefined}
            className={`${styles.tab} ${activa === 'mas' ? styles.active : ''}`}
          >
            <span className={`${styles.icon} ${masBadge ? styles.badge : ''}`}>
              <Icon name="masH" size={19} sw={activa === 'mas' ? 2 : 1.7} />
            </span>
            <span className={styles.label}>Más</span>
          </button>
        )}
      />
    </nav>
  );
}
