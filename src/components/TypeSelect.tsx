import { Badge } from './Badge';
import { Icon } from './Icon';
import { Menu } from './Menu';
import type { ResourceType } from '../core/types';
import styles from './TypeSelect.module.css';

/** Tipos editables del descompuesto. `%CI` se excluye a propósito: cambiar una
 *  línea a/desde costes indirectos altera el cálculo y queda fuera de alcance. */
const TYPES: [ResourceType, string][] = [
  ['MO', 'Mano de obra'],
  ['MQ', 'Maquinaria'],
  ['MAT', 'Materiales'],
];

export interface TypeSelectProps {
  value: ResourceType;
  onCommit: (value: ResourceType) => void;
  ariaLabel?: string;
}

/**
 * Selector de tipo de recurso (MO/MQ/MAT). El botón es el propio distintivo de
 * color; el desplegable es la primitiva `Menu`, que va en un portal (vive dentro
 * de la tabla de justificación, cuyo `overflow` recortaría uno propio).
 */
export function TypeSelect({ value, onCommit, ariaLabel }: TypeSelectProps) {
  return (
    <Menu
      label={ariaLabel ?? 'Tipo de recurso'}
      kind="listbox"
      items={TYPES.map(([t, label]) => ({
        id: t,
        lead: <Badge type={t} />,
        label,
        selected: t === value,
        onSelect: () => {
          if (t !== value) onCommit(t);
        },
      }))}
      trigger={({ props }) => (
        <button
          type="button"
          {...props}
          aria-label={ariaLabel}
          data-editcell=""
          className={`tcol ${styles.trigger}`}
        >
          <Badge type={value} />
          <Icon name="chevronDown" size={11} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
        </button>
      )}
    />
  );
}
