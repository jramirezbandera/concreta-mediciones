import { Icon, Menu } from '../../components';
import { MED_FORMAS, formaDeUd, medFormaDef } from '../../core/medForma';
import type { MedForma } from '../../core/types';
import styles from './MedFormaSelect.module.css';

/**
 * Selector de la forma de medir de una partida: qué columnas tiene su tabla de
 * medición (Uds · Superficie, Uds · Longitud · Anchura…). «Según la unidad»
 * deja que decida la ud (m → Longitud, m² → Superficie…); elegir una forma la
 * fija. El desplegable es la primitiva `Menu`.
 */
export function MedFormaSelect({
  forma,
  ud,
  onChange,
}: {
  /** Forma elegida a mano; undefined = la de la unidad. */
  forma: MedForma | undefined;
  ud: string;
  onChange: (forma: MedForma | undefined) => void;
}) {
  const auto = medFormaDef(formaDeUd(ud));
  const actual = forma ? medFormaDef(forma) : auto;

  const opcion = (id: MedForma | undefined, nombre: string, detalle: string) => ({
    id: id ?? 'auto',
    label: nombre,
    detail: detalle,
    selected: forma === id,
    onSelect: () => {
      if (id !== forma) onChange(id);
    },
  });

  return (
    <Menu
      label="Forma de medir"
      kind="listbox"
      align="end"
      minWidth={264}
      items={[
        opcion(undefined, 'Según la unidad', `${ud || 'sin ud'} → ${auto.nombre}`),
        { type: 'separator' },
        ...MED_FORMAS.map((f) => opcion(f.id, f.nombre, f.cols.join(' × '))),
      ]}
      trigger={({ props }) => (
        <button
          type="button"
          {...props}
          aria-label={`Forma de medir: ${actual.nombre}`}
          title="Qué columnas tiene la medición de esta partida"
          className={`tcol ${styles.trigger}`}
        >
          <span className={styles.label}>Medir por</span>
          <span className={styles.value}>{actual.nombre}</span>
          <Icon name="chevronDown" size={12} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
        </button>
      )}
    />
  );
}
