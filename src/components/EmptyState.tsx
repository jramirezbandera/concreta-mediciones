import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

export type EmptyStateVariant = 'first' | 'inline';

/**
 * Estado vacío (auditoría de UI, apartado 8.1). Dos variantes, y ninguna lleva
 * icono en cuadro ni tarjeta:
 *
 * - `first` («primera vez»): una sola en la app, la de la obra vacía. Ocupa la
 *   vista, sobre la rejilla de puntos (firma de Concreta), con el título grande
 *   y las maneras de empezar.
 * - `inline` («en línea»): una frase y su acción, alineadas a la izquierda donde
 *   irá el contenido. Para todo lo demás: una vista que aún no tiene datos, un
 *   panel sin fuente, un anejo sin empezar.
 *
 * Cada pantalla escribe lo suyo y ofrece su acción real; el componente solo da
 * la maquetación.
 */
export function EmptyState({
  variant = 'inline',
  title,
  children,
  actions,
  className,
}: {
  variant?: EmptyStateVariant;
  /** Título: el de la pantalla (en línea) o la invitación a empezar (primera vez). */
  title?: string;
  /** El texto: una o dos frases. */
  children: ReactNode;
  /** Botones (`Button`). El principal va primero. */
  actions?: ReactNode;
  className?: string;
}) {
  if (variant === 'first')
    return (
      <div className={`dot-grid ${styles.first} ${className ?? ''}`}>
        <div className={`fadeUp ${styles.firstBody}`}>
          {title && <h1 className={styles.firstTitle}>{title}</h1>}
          <div className={styles.firstText}>{children}</div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      </div>
    );
  return (
    <div className={`${styles.inline} ${className ?? ''}`}>
      {title && <h2 className={styles.inlineTitle}>{title}</h2>}
      <div className={styles.inlineText}>{children}</div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
