import type { MenuAction, MenuEntry } from '../components/Menu';
import type { Theme } from '../hooks/useTheme';
import { redo, undo } from '../store/temporal';
import { BARRA_INFERIOR, TABS, VIEW_LABEL, type View } from './types';

/** Lo que cabe en el menú «⋯» de la barra superior (o en «Más» de la barra
 *  inferior del móvil): todo lo que no tiene sitio propio en la barra. */
export interface MenuMasOpciones {
  view: View;
  onView: (v: View) => void;
  theme: Theme;
  onToggleTheme: () => void;
  /** Vistas que no tienen pestaña (móvil: las que no caben en la barra inferior). */
  conVistas?: boolean;
  /** Referencia y Planos como entradas (cuando no caben en la barra). */
  conPaneles?: boolean;
  refOpen?: boolean;
  onToggleRef?: () => void;
  planosOpen?: boolean;
  onTogglePlanos?: () => void;
  /** Deshacer y Rehacer como filas (móvil, o barra sin sitio para ellos). */
  conHistorial?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Acciones de fuera de la barra: importar partidas, descargar copia. */
  acciones?: MenuAction[];
  onObra?: () => void;
  onHelp?: () => void;
}

/**
 * Entradas del menú «Más», por grupos con rótulo: ir a (las vistas sin pestaña),
 * paneles, obra (lo que se hace sobre ella) y ajustes. Todo neutro: el visto azul
 * marca la vista en la que se está y los paneles abiertos (auditoría de UI, 4).
 */
export function entradasMenuMas(o: MenuMasOpciones): MenuEntry[] {
  const grupo = (label: string, entradas: MenuEntry[]): MenuEntry[] =>
    entradas.length ? [{ type: 'label', label }, ...entradas] : [];

  const vistas: MenuEntry[] = o.conVistas
    ? TABS.filter((t) => !BARRA_INFERIOR.includes(t.k)).map((t) => ({
        id: `vista-${t.k}`,
        label: VIEW_LABEL[t.k],
        icon: t.icon,
        selected: o.view === t.k,
        onSelect: () => o.onView(t.k),
      }))
    : [];

  const paneles: MenuEntry[] = [];
  if (o.conPaneles && o.onTogglePlanos)
    paneles.push({
      id: 'planos',
      label: 'Planos',
      detail: 'Ver y medir sobre el plano',
      icon: 'plano',
      checked: !!o.planosOpen,
      onSelect: o.onTogglePlanos,
    });
  if (o.conPaneles && o.onToggleRef)
    paneles.push({
      id: 'referencia',
      label: 'Referencia',
      detail: 'Copiar partidas de una base o de otra obra',
      icon: 'split',
      checked: !!o.refOpen,
      onSelect: o.onToggleRef,
    });

  const obra: MenuEntry[] = [];
  if (o.conHistorial)
    // No cierran el menú: se deshacen varios pasos seguidos.
    obra.push(
      {
        id: 'deshacer',
        label: 'Deshacer',
        icon: 'undo',
        disabled: !o.canUndo,
        keepOpen: true,
        onSelect: undo,
      },
      {
        id: 'rehacer',
        label: 'Rehacer',
        icon: 'redo',
        disabled: !o.canRedo,
        keepOpen: true,
        onSelect: redo,
      },
    );
  obra.push(...(o.acciones ?? []));
  if (o.onObra)
    obra.push({ id: 'obra', label: 'Datos de la obra', icon: 'building', onSelect: o.onObra });

  const ajustes: MenuEntry[] = [
    {
      id: 'tema',
      label: o.theme === 'dark' ? 'Modo claro' : 'Modo oscuro',
      icon: o.theme === 'dark' ? 'sun' : 'moon',
      onSelect: o.onToggleTheme,
    },
  ];
  if (o.onHelp) ajustes.push({ id: 'ayuda', label: 'Ayuda', icon: 'help', onSelect: o.onHelp });

  return [
    ...grupo('Ir a', vistas),
    ...grupo('Paneles', paneles),
    ...grupo('Obra', obra),
    ...grupo('Ajustes', ajustes),
  ];
}
