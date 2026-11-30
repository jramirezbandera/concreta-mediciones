/* ---------- selector de fuente ------------------------------------------- */
import { Icon, Menu, type MenuEntry } from '../../../components';
import styles from '../Referencia.module.css';

/** Descriptor ligero de fuente para el selector (sin cargar la obra entera). */
export interface SourceDesc {
  id: string;
  kind: 'base' | 'presupuesto';
  name: string;
  org: string;
  /** Obra de solo-referencia (importada): se puede quitar desde el selector. */
  removable?: boolean;
}

export function SourceSelect({
  sources,
  curId,
  onSelect,
  onImport,
  onDelete,
}: {
  sources: SourceDesc[];
  curId: string;
  onSelect: (id: string) => void;
  onImport: () => void;
  onDelete: (id: string) => void;
}) {
  // Sin fuentes (arranque limpio: ni bases precargadas ni otras obras): la lista
  // puede estar vacía, así que `cur` puede ser undefined → placeholder, sin crash.
  const cur = sources.find((s) => s.id === curId) ?? sources[0];
  const quitables = sources.filter((x) => x.removable);
  const items: MenuEntry[] = [
    ...sources.map(
      (x): MenuEntry => ({
        id: x.id,
        icon: x.kind === 'base' ? 'layers' : 'doc',
        label: x.name,
        detail: `${x.org} · ${x.kind === 'base' ? 'Base de precios' : 'Presupuesto'}`,
        selected: x.id === curId,
        onSelect: () => onSelect(x.id),
      }),
    ),
    ...(sources.length > 0 ? [{ type: 'separator' } as const] : []),
    {
      id: 'anadir',
      icon: 'upload',
      label: 'Añadir base de referencia…',
      detail: 'Archivo .bc3 (FIEBDC-3) de cualquier banco de precios',
      onSelect: onImport,
    },
    ...(quitables.length > 0
      ? ([
          { type: 'separator' },
          {
            type: 'submenu',
            id: 'quitar',
            icon: 'trash',
            label: 'Quitar una referencia…',
            danger: true,
            items: quitables.map((x) => ({
              id: `quitar-${x.id}`,
              icon: 'trash',
              label: `Quitar ${x.name} de las referencias`,
              danger: true,
              onSelect: () => onDelete(x.id),
            })),
          },
        ] satisfies MenuEntry[])
      : []),
  ];

  return (
    <div className={styles.srcWrap}>
      <Menu
        label="Fuente de referencia"
        minWidth={300}
        items={items}
        trigger={({ props }) => (
          <button type="button" {...props} className={`tcol ${styles.srcBtn}`}>
            <span className={styles.srcIcon}>
              <Icon name={cur?.kind === 'presupuesto' ? 'doc' : 'layers'} size={15} />
            </span>
            <span className={styles.srcText}>
              <span className={styles.srcName}>{cur ? cur.name : 'Sin fuentes de referencia'}</span>
              <span className={styles.srcOrg}>{cur ? cur.org : 'Añade una base o crea otra obra'}</span>
            </span>
            <Icon name="chevronDown" size={15} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
          </button>
        )}
      />
    </div>
  );
}
