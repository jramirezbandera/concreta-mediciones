/* ---------- Menú ⋮ de un contenedor del árbol (T-17: edición profunda) ----- */
import { Icon, Menu, type MenuEntry } from '../../components';
import { flattenContainers, subtreeIds } from '../../core/tree';
import type { Chapter, SubChapter } from '../../core/types';
import { useObraStore } from '../../store';
import type { SiblingNav } from './shared';
import styles from '../Sidebar.module.css';

/** Pinta su botón ⋮ y el desplegable, que es la primitiva `Menu`. «Mover a…»
 *  es un segundo nivel con el árbol de capítulos. */
export function SubMenu({
  sub,
  chId,
  parentId,
  chapters,
  nav,
  onAddChild,
  onDelete,
}: {
  sub: SubChapter;
  chId: string;
  /** Contenedor del que cuelga (el capítulo para depth 1): destino "actual". */
  parentId: string;
  chapters: Chapter[];
  /** Hermanos: habilita «Subir/Bajar» (la vía no-ratón de reordenar). */
  nav: SiblingNav;
  onAddChild: (chId: string, parentId: string) => void;
  onDelete: (chId: string, subId: string) => void;
}) {
  const moveSubtree = useObraStore((s) => s.moveSubtree);
  const moveContainerBy = useObraStore((s) => s.moveContainerBy);

  // Destinos de "Mover a": cualquier contenedor FUERA del propio subárbol
  // (un nodo no puede colgar de sí mismo); el padre actual sale deshabilitado.
  const branch = subtreeIds(sub);
  const destino = (id: string, code: string, title: string, depth: number): MenuEntry => {
    const cur = id === parentId;
    return {
      id,
      code,
      label: title,
      indent: depth,
      disabled: cur,
      hint: cur ? 'actual' : undefined,
      onSelect: () => moveSubtree(sub.id, id),
    };
  };

  const items: MenuEntry[] = [
    {
      id: 'subir',
      label: 'Subir',
      icon: 'arrowUp',
      disabled: !nav.prev,
      onSelect: () => moveContainerBy(sub.id, -1),
    },
    {
      id: 'bajar',
      label: 'Bajar',
      icon: 'arrowDown',
      disabled: !nav.next,
      onSelect: () => moveContainerBy(sub.id, 1),
    },
    {
      type: 'submenu',
      id: 'mover',
      label: 'Mover a…',
      icon: 'move',
      items: chapters.flatMap((ch) => [
        destino(ch.id, ch.code, ch.title, 0),
        ...flattenContainers(ch)
          .filter((f) => !branch.has(f.sub.id))
          .map((f) => destino(f.sub.id, f.sub.code, f.sub.title, f.depth)),
      ]),
    },
    { type: 'separator' },
    {
      id: 'anadir',
      label: 'Añadir subcapítulo',
      icon: 'plus',
      onSelect: () => onAddChild(chId, sub.id),
    },
    { type: 'separator' },
    {
      id: 'eliminar',
      label: 'Eliminar',
      icon: 'trash',
      danger: true,
      onSelect: () => onDelete(chId, sub.id),
    },
  ];

  return (
    <Menu
      label="Acciones del subcapítulo"
      align="end"
      items={items}
      trigger={({ open, props }) => (
        <button
          type="button"
          {...props}
          aria-label="Acciones del subcapítulo"
          className={`tcol ${styles.subAct} ${styles.overRow} ${open ? styles.open : ''}`}
        >
          <Icon name="dots" size={13} />
        </button>
      )}
    />
  );
}
