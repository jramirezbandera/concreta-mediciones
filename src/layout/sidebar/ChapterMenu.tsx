/* ---------- Menú ⋮ de un capítulo (reordenar + eliminar) ------------------- */
import { Icon, Menu } from '../../components';
import { useObraStore } from '../../store';
import type { SiblingNav } from './shared';
import styles from '../Sidebar.module.css';

/**
 * Menú del capítulo, espejo del de subcapítulos (`SubMenu`). Da la vía NO-ratón
 * de reordenar —arrastrar la tarjeta es cómodo pero no existe en táctil ni con
 * teclado— y recoge «Eliminar», que antes era un icono a un clic dentro de la
 * propia tarjeta (borrar un capítulo se lleva sus partidas: mejor un paso más).
 * «Añadir subcapítulo» sigue fuera, a un clic: es la acción frecuente.
 *
 * Pinta su botón ⋮ y el desplegable, que es la primitiva `Menu`.
 */
export function ChapterMenu({
  chId,
  nav,
  onDelete,
}: {
  chId: string;
  nav: SiblingNav;
  onDelete: (id: string) => void;
}) {
  const moveContainerBy = useObraStore((s) => s.moveContainerBy);
  return (
    <Menu
      label="Acciones del capítulo"
      align="end"
      items={[
        {
          id: 'subir',
          label: 'Subir',
          icon: 'arrowUp',
          disabled: !nav.prev,
          onSelect: () => moveContainerBy(chId, -1),
        },
        {
          id: 'bajar',
          label: 'Bajar',
          icon: 'arrowDown',
          disabled: !nav.next,
          onSelect: () => moveContainerBy(chId, 1),
        },
        { type: 'separator' },
        {
          id: 'eliminar',
          label: 'Eliminar capítulo',
          icon: 'trash',
          danger: true,
          onSelect: () => onDelete(chId),
        },
      ]}
      trigger={({ open, props }) => (
        <button
          type="button"
          {...props}
          aria-label="Acciones del capítulo"
          className={`tcol ${styles.chapAction} ${styles.overRow} ${open ? styles.open : ''}`}
        >
          <Icon name="dots" size={13} />
        </button>
      )}
    />
  );
}
