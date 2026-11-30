import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Icon } from './Icon';
import styles from './Sheet.module.css';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Título visible. Si falta, hace falta `ariaLabel`. */
  title?: string;
  ariaLabel?: string;
  /** Pie fijo (botones). */
  footer?: ReactNode;
  /** Control que recibe el foco al abrir (por defecto, el panel). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Se abre desde dentro de un diálogo: va por encima de él. */
  overDialog?: boolean;
  children: ReactNode;
}

/**
 * Hoja inferior: lo que en escritorio es un desplegable anclado, en móvil sube
 * desde abajo a todo el ancho (auditoría de UI, apartado 4). Es un diálogo:
 * `role="dialog"`, Tab cicla dentro, Escape y el toque en el velo la cierran y el
 * foco vuelve al control que la abrió (`useDialogFocus`, el mismo de `Modal`).
 *
 * Va en un portal a `<body>`: se abre desde filas de tabla y paneles con
 * `overflow` o `transform`, que recortarían o descolocarían un `position: fixed`.
 * Capa `--z-sheet`: sobre los desplegables, bajo los diálogos; con `overDialog`
 * (una hoja abierta desde un diálogo), justo encima de él.
 */
export function Sheet({
  open,
  onClose,
  title,
  ariaLabel,
  footer,
  initialFocus,
  overDialog = false,
  children,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocus(open, panelRef, onClose, initialFocus);

  if (!open) return null;

  return createPortal(
    <div
      className={`no-print ${styles.overlay} ${overDialog ? styles.overDialog : ''}`}
      onClick={(e) => {
        // Dentro de un Modal el portal sigue siendo hijo suyo en React: el toque
        // en el velo cierra la hoja, no además el diálogo de debajo.
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : ariaLabel}
        tabIndex={-1}
        className={styles.panel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.grabber} aria-hidden="true" />
        {title && (
          <div className={styles.head}>
            <div id={titleId} className={styles.title}>
              {title}
            </div>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="tcol icon-btn">
              <Icon name="x" size={17} />
            </button>
          </div>
        )}
        <div className={`scroll-thin ${styles.body}`}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
