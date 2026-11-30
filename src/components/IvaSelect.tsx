import { fmtPct } from '../core/money';
import { Icon } from './Icon';
import { Menu } from './Menu';
import styles from './IvaSelect.module.css';

const OPTS: [number, string][] = [
  [0.1, 'Reforma de vivienda'],
  [0.21, 'Obra nueva'],
];

export interface IvaSelectProps {
  rate: number;
  onChange: (rate: number) => void;
  align?: 'left' | 'right';
}

/**
 * Selector de tipo de IVA (10% reforma / 21% obra nueva).
 *
 * Primer menú pasado a la primitiva `Menu` (auditoría de UI, fase 1), como
 * prueba de que sirve: el cierre, el foco, el teclado y la hoja inferior en
 * móvil son suyos; aquí solo quedan el botón y las opciones.
 */
export function IvaSelect({ rate, onChange, align = 'left' }: IvaSelectProps) {
  return (
    <Menu
      label="Tipo de IVA"
      kind="listbox"
      align={align === 'right' ? 'end' : 'start'}
      minWidth={196}
      items={OPTS.map(([r, label]) => ({
        id: String(r),
        code: fmtPct(r * 100, 0),
        label,
        selected: Math.abs(r - rate) < 0.001,
        onSelect: () => onChange(r),
      }))}
      trigger={({ open, props }) => (
        <button
          type="button"
          {...props}
          className={`tcol ${styles.trigger}`}
          title="Cambiar tipo de IVA"
          style={{ background: open ? 'var(--bg-surface)' : 'transparent' }}
        >
          IVA {fmtPct(rate * 100, 0)}
          <Icon name="chevronDown" size={12} style={{ color: 'var(--text-disabled)' }} />
        </button>
      )}
    />
  );
}
