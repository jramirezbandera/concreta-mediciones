import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon, type IconName } from './Icon';
import styles from './Modal.module.css';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Icono de la cabecera (chip con fondo de acento). */
  icon?: IconName;
  /** Slot del pie (botones). Si falta, no se pinta el pie. */
  footer?: ReactNode;
  /** En compacto el modal entra como hoja inferior (bottom-sheet). */
  compact?: boolean;
  /**
   * ¿Cerrar al hacer clic en el overlay? Por defecto sí. Ponlo a `false` en
   * diálogos de ENTRADA (p.ej. nombrar una obra) para que un clic fuera no
   * descarte lo escrito; ahí solo cierran Esc o el botón de cancelar.
   */
  closeOnOverlay?: boolean;
  /** Control que recibe el foco al abrir (por defecto, el panel mismo).
   *  Un diálogo que puede cambiar dinero lo pone en «Cancelar». */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Modal reutilizable con focus-trap (cierra T-7). Diseño portado del prototipo
 * (`app.jsx` ObraModal): overlay + panel surface, cabecera con icono/título/cierre,
 * cuerpo con scroll y pie opcional. Accesible (AA): `role="dialog"`/`aria-modal`,
 * Tab cicla DENTRO del panel, Esc cierra, clic en el overlay cierra, y el foco se
 * RESTAURA al elemento previo al cerrar (todo ello en `useDialogFocus`, que
 * comparte con la hoja inferior `Sheet`).
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  footer,
  compact,
  closeOnOverlay = true,
  initialFocus,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subId = useId();
  useDialogFocus(open, panelRef, onClose, initialFocus);

  if (!open) return null;

  return (
    <div
      className={`no-print ${styles.overlay} ${compact ? styles.sheet : ''}`}
      onClick={closeOnOverlay ? onClose : undefined}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subId : undefined}
        tabIndex={-1}
        className={styles.panel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.head}>
          {icon && (
            <span className={styles.iconChip}>
              <Icon name={icon} size={17} />
            </span>
          )}
          <div className={styles.heFill}>
            <div id={titleId} className={styles.title}>
              {title}
            </div>
            {subtitle && (
              <div id={subId} className={styles.subtitle}>
                {subtitle}
              </div>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="tcol icon-btn">
            <Icon name="x" size={17} />
          </button>
        </div>
        <div className={`scroll-thin ${styles.body}`}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>
  );
}
