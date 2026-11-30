import type { IconName } from '../components/Icon';

/** Las vistas principales de la app. */
export type View = 'import' | 'presupuesto' | 'resumen' | 'ofertas' | 'certificaciones' | 'anejos';

export interface TabDef {
  k: View;
  /** Etiqueta en las barras. */
  label: string;
  /** Etiqueta abreviada: solo cuando la barra superior no cabe de otra forma
   *  (tablet estrecha). */
  short: string;
  icon: IconName;
}

/** Las vistas de primer nivel, en el orden del trabajo. «Importar» no está: se
 *  usa una vez por obra y la sustituye, así que se llega a ella desde el selector
 *  de obra y desde el estado vacío del presupuesto (auditoría de UI, 5.2). */
export const TABS: TabDef[] = [
  { k: 'presupuesto', label: 'Presupuesto', short: 'Presup.', icon: 'list' },
  { k: 'resumen', label: 'Resumen', short: 'Resumen', icon: 'grid' },
  // Comparativo de las ofertas de las constructoras (docs/plan-ofertas.md).
  { k: 'ofertas', label: 'Ofertas', short: 'Ofertas', icon: 'send' },
  { k: 'certificaciones', label: 'Certificaciones', short: 'Certif.', icon: 'clipboardCheck' },
  // Anejos de la memoria (residuos, calidad, seguridad), con sus pestañas dentro.
  { k: 'anejos', label: 'Anejos', short: 'Anejos', icon: 'anejos' },
];

/** Las vistas de la barra inferior del móvil, en su orden; el resto va en «Más». */
export const BARRA_INFERIOR: View[] = ['presupuesto', 'certificaciones', 'resumen'];

/** Vistas que van por capítulos: solo en ellas tiene sentido la barra lateral. */
export const VISTAS_CON_CAPITULOS: View[] = ['presupuesto', 'resumen', 'certificaciones'];

/** Etiqueta humana de una vista (para el breadcrumb). */
export const VIEW_LABEL: Record<View, string> = {
  import: 'Importar obra',
  presupuesto: 'Presupuesto',
  resumen: 'Resumen',
  ofertas: 'Ofertas',
  certificaciones: 'Certificaciones',
  anejos: 'Anejos',
};
