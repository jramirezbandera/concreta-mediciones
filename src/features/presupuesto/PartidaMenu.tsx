import { Icon, Menu, type MenuEntry } from '../../components';
import { flattenContainers } from '../../core/tree';
import type { Partida } from '../../core/types';
import { usePartidaClipboard } from '../../hooks/usePartidaClipboard';
import { deletePartidaWithUndo } from '../../hooks/usePartidaDelete';
import { useObraStore, useToastStore } from '../../store';
import { getDomainRevision, undo } from '../../store/temporal';
import styles from './Presupuesto.module.css';

/**
 * Menú ⋮ de una partida (F2.4): subir/bajar, copiar, duplicar con medición, mover a otro
 * capítulo/subcapítulo o eliminar. «Subir/Bajar» es la vía de reordenar en
 * táctil y con teclado (el arrastre de la fila es sólo de ratón); `canUp`/
 * `canDown` los da la tabla, que ya conoce el grupo, en vez de suscribir cada
 * menú a la lista de partidas (rompería la memoización de la fila, T1.1).
 *
 * Es la primitiva `Menu` (auditoría de UI, fase 3): todo neutro, lo destructivo
 * al final, y «Mover a…» en un segundo nivel en vez de llevar el árbol de
 * capítulos dentro. En móvil sale como hoja inferior.
 */
export function PartidaMenu({
  p,
  chapterId,
  canUp = false,
  canDown = false,
}: {
  p: Partida;
  chapterId: string;
  canUp?: boolean;
  canDown?: boolean;
}) {
  const chapters = useObraStore((s) => s.chapters);
  const movePartida = useObraStore((s) => s.movePartida);
  const movePartidaBy = useObraStore((s) => s.movePartidaBy);
  const duplicarPartida = useObraStore((s) => s.duplicarPartida);
  const togglePartida = useObraStore((s) => s.togglePartida);
  const { copy } = usePartidaClipboard();

  const isCur = (chId: string, subId: string | null) =>
    chId === chapterId && (subId ?? null) === (p.sub ?? null);

  // Destinos a CUALQUIER profundidad (T-17), sangrados por nivel.
  const destino = (chId: string, subId: string | null, code: string, label: string, depth: number): MenuEntry => {
    const cur = isCur(chId, subId);
    return {
      id: `${chId}/${subId ?? ''}`,
      code,
      label,
      indent: depth,
      disabled: cur,
      hint: cur ? 'actual' : undefined,
      onSelect: () => movePartida(chapterId, p.id, chId, subId),
    };
  };

  const items: MenuEntry[] = [
    {
      id: 'subir',
      label: 'Subir',
      icon: 'arrowUp',
      title: 'Subir la partida una posición',
      disabled: !canUp,
      onSelect: () => movePartidaBy(chapterId, p.id, -1),
    },
    {
      id: 'bajar',
      label: 'Bajar',
      icon: 'arrowDown',
      title: 'Bajar la partida una posición',
      disabled: !canDown,
      onSelect: () => movePartidaBy(chapterId, p.id, 1),
    },
    {
      type: 'submenu',
      id: 'mover',
      label: 'Mover a…',
      icon: 'move',
      items: chapters.flatMap((ch) => [
        destino(ch.id, null, ch.code, ch.title, 0),
        ...flattenContainers(ch).map((f) => destino(ch.id, f.sub.id, f.sub.code, f.sub.title, f.depth)),
      ]),
    },
    { type: 'separator' },
    {
      id: 'copiar',
      label: 'Copiar partida',
      icon: 'copy',
      title: 'Copiar partida (Ctrl+C)',
      onSelect: () => copy(p),
    },
    {
      id: 'duplicar',
      label: 'Duplicar con medición',
      icon: 'layers',
      title: 'Una copia justo debajo, con sus líneas de medición',
      onSelect: () => {
        const nueva = duplicarPartida(chapterId, p.id);
        if (!nueva) return;
        togglePartida(nueva); // abre la copia para retocarla
        useToastStore
          .getState()
          .show('Partida duplicada con su medición', { label: 'Deshacer', run: () => undo() }, { rev: getDomainRevision() });
      },
    },
    { type: 'separator' },
    {
      id: 'eliminar',
      label: 'Eliminar partida',
      icon: 'trash',
      title: 'Eliminar partida (Supr)',
      danger: true,
      onSelect: () => deletePartidaWithUndo(chapterId, p.id),
    },
  ];

  return (
    <Menu
      label="Acciones de la partida"
      align="end"
      items={items}
      trigger={({ open, props }) => (
        <button
          type="button"
          {...props}
          title="Más acciones"
          className={`tcol tap-target ${styles.menuBtn} ${open ? styles.open : ''}`}
        >
          <Icon name="dots" size={16} />
        </button>
      )}
    />
  );
}
