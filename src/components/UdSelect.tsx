import { useState } from 'react';
import { Icon } from './Icon';
import { Menu } from './Menu';
import styles from './UdSelect.module.css';

/** Unidades habituales de medición en obra (petición de dogfood, post-F8). */
const UNITS: [string, string][] = [
  ['ud', 'unidad'],
  ['m', 'metro lineal'],
  ['m²', 'superficie'],
  ['m³', 'volumen'],
  ['kg', 'kilogramo'],
  ['t', 'tonelada'],
  ['l', 'litro'],
  ['h', 'hora'],
  ['pa', 'partida alzada'],
  ['mes', 'mes'],
];

export interface UdSelectProps {
  value: string;
  onCommit: (value: string) => void;
  ariaLabel?: string;
}

/**
 * Selector de unidad de medida: las unidades comunes y, en el pie, una entrada
 * libre para las raras («Otra unidad…»). Sustituye al texto libre de F8.0:
 * teclear «m2», «M2» o «m^2» a mano fragmentaba las unidades. El desplegable es
 * la primitiva `Menu`.
 */
export function UdSelect({ value, onCommit, ariaLabel }: UdSelectProps) {
  const [custom, setCustom] = useState('');

  function pick(u: string) {
    const v = u.trim();
    if (v && v !== value) onCommit(v);
  }

  return (
    <Menu
      label={ariaLabel ?? 'Unidad'}
      kind="listbox"
      minWidth={196}
      onOpenChange={(open) => {
        if (open) setCustom('');
      }}
      items={UNITS.map(([u, label]) => ({
        id: u,
        code: u,
        label,
        selected: u === value,
        onSelect: () => pick(u),
      }))}
      footer={(cerrar) => (
        <input
          value={custom}
          placeholder="Otra unidad…"
          aria-label="Otra unidad"
          size={1}
          className={styles.customInput}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            pick(custom);
            cerrar();
          }}
        />
      )}
      trigger={({ props }) => (
        <button
          type="button"
          {...props}
          aria-label={ariaLabel}
          data-editcell=""
          className={`mono tcol ${styles.trigger}`}
        >
          {value || <span className={styles.placeholder}>ud</span>}
          <Icon name="chevronDown" size={11} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
        </button>
      )}
    />
  );
}
