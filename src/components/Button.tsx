import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'text';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary`: la acción de la pantalla o del diálogo, una por bloque.
   *  `secondary` (por defecto): las demás. `text`: acciones de poco peso, en línea. */
  variant?: ButtonVariant;
  /** `md` (32 px, por defecto) o `sm` (28 px, dentro de tablas y barras). */
  size?: ButtonSize;
  /** Icono delante del texto. Sin `children`, el botón es de solo icono y
   *  necesita `aria-label`. */
  icon?: IconName;
  /** Tamaño del icono, si no es el del botón (15 en `md`, 14 en `sm`): la ✕ de
   *  un diálogo o el «⋯» de la barra van a 17. */
  iconSize?: number;
  /** Acción destructiva: rojo. Va al final y pide confirmación si no se deshace. */
  danger?: boolean;
  /** Ocupa todo el ancho (pies de hoja en móvil). */
  block?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}

/**
 * Botón único de la app (auditoría de UI, fase 1). Sustituye, según se vayan
 * migrando, a los botones que cada hoja pintaba por su cuenta (relleno azul,
 * borde fino, texto azul, píldora…). Tres variantes y dos tamaños; con dedo
 * (`pointer: coarse`) el `md` crece a 44 px y el `sm` amplía solo su área táctil.
 *
 * `type="button"` por defecto: dentro de un `<form>` no envía sin querer.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconSize,
  danger = false,
  block = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const soloIcono = children == null || children === false;
  const cls = [
    'tcol',
    styles.btn,
    styles[variant],
    styles[size],
    danger ? styles.danger : '',
    block ? styles.block : '',
    soloIcono ? styles.iconOnly : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type={type} className={cls} {...rest}>
      {icon && <Icon name={icon} size={iconSize ?? (size === 'sm' ? 14 : 15)} />}
      {children}
    </button>
  );
}
