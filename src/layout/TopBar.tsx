import { useRef } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Menu, type MenuAction } from '../components/Menu';
import type { Breakpoint } from '../hooks/useBreakpoint';
import type { Theme } from '../hooks/useTheme';
import { useHistoryStore } from '../store/temporal';
import { entradasMenuMas } from './menuMas';
import { TABS, type View } from './types';
import { UndoRedoButtons } from './UndoRedoButtons';
import { disposicionBarra, useNivelBarra } from './useNivelBarra';
import styles from './TopBar.module.css';

export interface TopBarProps {
  view: View;
  onView: (v: View) => void;
  theme: Theme;
  onToggleTheme: () => void;
  bp: Breakpoint;
  /** Abre el cajón de capítulos (compacto). Sin él no hay botón ☰: la vista no
   *  va por capítulos. */
  onMenu?: () => void;
  obraName: string;
  refOpen?: boolean;
  onToggleRef?: () => void;
  asistenteOpen?: boolean;
  onToggleAsistente?: () => void;
  /** Visor de planos (medir sobre planos PDF): solo con su interruptor encendido. */
  planosOpen?: boolean;
  onTogglePlanos?: () => void;
  onExport?: () => void;
  onObra?: () => void;
  /** Abre el Centro de Ayuda. */
  onHelp?: () => void;
  /** Selector de obra (multi-obra, PR2). Si se pasa, sustituye al nombre de obra inline. */
  obraSwitcher?: React.ReactNode;
  /** Acciones de fuera de la barra (importar partidas, descargar copia): van como
   *  entradas del menú «⋯». */
  moreActions?: MenuAction[];
  /** Punto de aviso en «⋯»: hay algo pendiente dentro (la copia). */
  moreBadge?: boolean;
  /** Fija el escalón de apriete (pruebas y Sandbox); sin él se mide. */
  nivel?: number;
}

/** Un panel lateral en la barra: con su nombre o, si no cabe, solo el icono. */
function PanelBtn({
  label,
  icon,
  title,
  on,
  soloIcono,
  onClick,
  extra,
}: {
  label: string;
  icon: IconName;
  title: string;
  on: boolean;
  soloIcono: boolean;
  onClick: () => void;
  extra?: Record<string, string>;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={soloIcono ? label : undefined}
      aria-pressed={on}
      className={`tcol ${soloIcono ? 'icon-btn' : styles.panelBtn} ${on ? styles.on : ''}`}
      {...extra}
    >
      <Icon name={icon} size={soloIcono ? 16 : 15} />
      {!soloIcono && label}
    </button>
  );
}

/**
 * Barra superior (auditoría de UI, 5.1). Izquierda: logo y selector de obra, que
 * tiene su sitio garantizado. Centro: las vistas. Derecha: deshacer y rehacer,
 * los paneles (Planos, Referencia, Asistente) con su nombre, el menú «⋯» con lo
 * demás y «Exportar». Lo que no cabe se aprieta o cae al menú midiendo el ancho
 * real (`useNivelBarra`), nunca por umbrales.
 *
 * En móvil no hay pestañas ni «⋯»: las vistas y el menú van en la barra inferior.
 */
export function TopBar({
  view,
  onView,
  theme,
  onToggleTheme,
  bp,
  onMenu,
  obraName,
  refOpen = false,
  onToggleRef,
  asistenteOpen = false,
  onToggleAsistente,
  planosOpen = false,
  onTogglePlanos,
  onExport,
  onObra,
  onHelp,
  obraSwitcher,
  moreActions,
  moreBadge = false,
  nivel: nivelFijo,
}: TopBarProps) {
  const { isMobile, isCompact } = bp;
  const barRef = useRef<HTMLElement>(null);
  const obraRef = useRef<HTMLDivElement>(null);
  const clave = `${obraName}|${view}|${isMobile}|${!!onMenu}|${!!onTogglePlanos}`;
  const nivel = useNivelBarra(barRef, obraRef, clave, isMobile ? 0 : nivelFijo);
  const d = disposicionBarra(nivel);
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);

  const masItems = entradasMenuMas({
    view,
    onView,
    theme,
    onToggleTheme,
    conPaneles: d.panelesEnMenu,
    refOpen,
    onToggleRef,
    planosOpen,
    onTogglePlanos,
    conHistorial: d.historialEnMenu,
    canUndo,
    canRedo,
    acciones: moreActions,
    onObra,
    onHelp,
  });

  return (
    <header ref={barRef} className={`${styles.bar} ${isMobile ? styles.mobile : ''}`}>
      {/* Marca y obra */}
      <div className={styles.brand}>
        {isCompact && onMenu && (
          <button
            type="button"
            onClick={onMenu}
            title="Capítulos"
            aria-label="Abrir capítulos"
            className={`tcol icon-btn ${styles.menuBtn}`}
          >
            <Icon name="menu" size={18} />
          </button>
        )}
        {/* BASE_URL: en GitHub Pages la app vive bajo /concreta-mediciones/ y la
            ruta absoluta /favicon.svg daba 404 (logo roto en producción). */}
        <img
          src={`${import.meta.env.BASE_URL}favicon.svg`}
          width={21}
          height={21}
          className={styles.logo}
          alt=""
        />
        {/* El nombre de la app solo donde sobra sitio: saber en qué obra se está
            pesa más (el logo ya la firma). En el móvil, nunca. */}
        {!isMobile && d.marca && <span className={styles.name}>Concreta</span>}
        <div ref={obraRef} className={styles.obraSlot}>
          {obraSwitcher ??
            (onObra && (
              <button
                type="button"
                onClick={onObra}
                title="Datos de la obra"
                data-obra-nombre=""
                className={`tcol ${styles.obra}`}
              >
                {obraName}
              </button>
            ))}
        </div>
      </div>

      {/* Vistas (en móvil, en la barra inferior) */}
      {!isMobile && (
        <nav
          className={`${styles.tabs} ${d.tabsJustas ? styles.tabsJustas : ''}`}
          aria-label="Vistas"
        >
          {TABS.map((t) => {
            const active = view === t.k;
            const corta = d.tabsCortas && t.short !== t.label;
            return (
              <button
                key={t.k}
                type="button"
                onClick={() => onView(t.k)}
                aria-current={active ? 'page' : undefined}
                aria-label={corta ? t.label : undefined}
                className={`tcol ${styles.tab} ${active ? styles.active : ''}`}
              >
                {corta ? t.short : t.label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Acciones */}
      <div className={styles.actions}>
        {!isMobile && !d.historialEnMenu && <UndoRedoButtons />}
        {!isMobile && (onTogglePlanos || onToggleRef || onToggleAsistente) && (
          <div
            className={`${styles.paneles} ${d.panelesEnMenu ? styles.panelesSolo : ''}`}
            role="group"
            aria-label="Paneles"
          >
            {!d.panelesEnMenu && onTogglePlanos && (
              <PanelBtn
                label="Planos"
                icon="plano"
                title="Planos: ver y medir sobre el plano"
                on={planosOpen}
                soloIcono={false}
                onClick={onTogglePlanos}
                extra={{ 'data-boton-planos': '' }}
              />
            )}
            {!d.panelesEnMenu && onToggleRef && (
              <PanelBtn
                label="Referencia"
                icon="split"
                title="Referencia: copiar partidas de una base de precios o de otra obra"
                on={refOpen}
                soloIcono={false}
                onClick={onToggleRef}
              />
            )}
            {onToggleAsistente && (
              <PanelBtn
                label="Asistente"
                icon="assistant"
                title="Asistente de IA (Ctrl/⌘+J)"
                on={asistenteOpen}
                soloIcono={d.panelesEnMenu}
                onClick={onToggleAsistente}
              />
            )}
          </div>
        )}
        {/* Móvil: el asistente, en icono; el resto, en «Más» de la barra inferior. */}
        {isMobile && onToggleAsistente && (
          <PanelBtn
            label="Asistente de IA"
            icon="assistant"
            title="Asistente de IA"
            on={asistenteOpen}
            soloIcono
            onClick={onToggleAsistente}
          />
        )}
        {!isMobile && (
          <Menu
            label="Más acciones"
            align="end"
            minWidth={248}
            items={masItems}
            trigger={({ open, props }) => (
              <button
                type="button"
                {...props}
                title="Más acciones"
                aria-label={moreBadge ? 'Más acciones (hay una copia pendiente)' : 'Más acciones'}
                // Con los planos dentro del menú, este es el botón al que vuelve
                // el foco al cerrar el visor.
                data-boton-planos={onTogglePlanos && d.panelesEnMenu ? '' : undefined}
                className={`tcol icon-btn ${moreBadge ? styles.badge : ''} ${open ? styles.open : ''}`}
              >
                <Icon name="dots" size={17} />
              </button>
            )}
          />
        )}
        {onExport && (
          <button
            type="button"
            onClick={onExport}
            title="Exportar listados"
            aria-label={d.exportarIcono || isMobile ? 'Exportar' : undefined}
            className={`t150 ${styles.export} ${d.exportarIcono || isMobile ? styles.compact : ''}`}
          >
            <Icon name="download" size={d.exportarIcono || isMobile ? 16 : 14} />
            {!(d.exportarIcono || isMobile) && 'Exportar'}
          </button>
        )}
      </div>
    </header>
  );
}
