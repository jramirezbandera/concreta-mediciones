import type { KeyboardEvent } from 'react';
import { Icon, type IconName } from './Icon';
import { tabIds } from './tabIds';
import styles from './Tabs.module.css';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: IconName;
  /** Contador junto al rótulo («Medición 2»). */
  count?: number;
  /** El contador es un aviso (lo que falta antes de entregar): en ámbar. */
  countTone?: 'warn';
  disabled?: boolean;
}

interface Comun<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Nombre accesible del grupo. */
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

export interface TabsProps<T extends string = string> extends Comun<T> {
  /** Prefijo de ids para enlazar pestaña y panel: ver `tabIds`. */
  id?: string;
}

/** Flechas, Inicio y Fin sobre un grupo de botones; devuelve el destino. */
function destino<T extends string>(
  e: KeyboardEvent,
  items: TabItem<T>[],
  value: T,
): TabItem<T> | null {
  const vivos = items.filter((t) => !t.disabled);
  if (vivos.length === 0) return null;
  const i = vivos.findIndex((t) => t.id === value);
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return vivos[(i + 1) % vivos.length]!;
    case 'ArrowLeft':
    case 'ArrowUp':
      return vivos[(i - 1 + vivos.length) % vivos.length]!;
    case 'Home':
      return vivos[0]!;
    case 'End':
      return vivos[vivos.length - 1]!;
    default:
      return null;
  }
}

function alTeclear<T extends string>(
  e: KeyboardEvent<HTMLDivElement>,
  items: TabItem<T>[],
  value: T,
  onChange: (id: T) => void,
) {
  const d = destino(e, items, value);
  if (!d) return;
  e.preventDefault();
  if (d.id !== value) onChange(d.id);
  // El botón de destino ya existe; el foco le sigue (activación automática).
  Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-tab]'))
    .find((el) => el.dataset.tab === d.id)
    ?.focus();
}

/**
 * Pestañas de subrayado: para cambiar de vista o de sección (auditoría de UI,
 * apartado 7). Es uno de los dos únicos estilos de pestaña; el otro es
 * `Segmented`, para alternar un modo.
 *
 * `role="tablist"`: una sola pestaña tabulable; ←/→, Inicio y Fin cambian de
 * pestaña y la activan. Con `id`, cada pestaña apunta a su panel (`tabIds`).
 */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  id,
  className,
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${styles.tabs} ${styles[size]} ${className ?? ''}`}
      onKeyDown={(e) => alTeclear(e, items, value, onChange)}
    >
      {items.map((t) => {
        const on = t.id === value;
        const ids = id ? tabIds(id, t.id) : null;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={ids?.tab}
            aria-controls={ids?.panel}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            disabled={t.disabled}
            data-tab={t.id}
            onClick={() => onChange(t.id)}
            className={`tcol ${styles.tab} ${on ? styles.on : ''}`}
          >
            {t.icon && <Icon name={t.icon} size={15} />}
            {t.label}
            {t.count != null && (
              <span className={`mono ${styles.count} ${t.countTone === 'warn' ? styles.countWarn : ''}`}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export type SegmentedProps<T extends string = string> = Comun<T>;

/**
 * Control segmentado: alterna un modo entre dos o tres («A origen / Esta
 * certificación»). No cambia de pantalla; para eso están las `Tabs`.
 *
 * `role="radiogroup"`: una opción tabulable; las flechas cambian la elegida.
 */
export function Segmented<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`${styles.seg} ${styles[size]} ${className ?? ''}`}
      onKeyDown={(e) => alTeclear(e, items, value, onChange)}
    >
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={t.disabled}
            data-tab={t.id}
            onClick={() => onChange(t.id)}
            className={`tcol ${styles.segBtn} ${on ? styles.on : ''}`}
          >
            {t.icon && <Icon name={t.icon} size={14} />}
            {t.label}
            {t.count != null && (
              <span className={`mono ${styles.count} ${t.countTone === 'warn' ? styles.countWarn : ''}`}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
