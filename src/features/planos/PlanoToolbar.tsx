/* ===========================================================================
   PlanoToolbar — Mano · Calibrar │ Longitud · Superficie · Rectángulo ·
   Recuento │ Restar │ zoom − / + / Ajustar (§5.2, §5.10). Las herramientas
   son un `radiogroup`; una deshabilitada sigue enfocable (`aria-disabled`) y al
   pulsarla dice su motivo. Restar es un conmutador (`aria-pressed`).
   [C1] En un dibujo CAD hay además Iguales (otra herramienta) y el imán (otro
   conmutador).
   [C3] Y, junto al zoom, exportar la página con todo lo medido.

   Una sola línea siempre (auditoría de UI, P4): la barra mide su ancho y lleva
   al menú «⋯» lo que no cabe, por escalones (`useNivelToolbar`): exportar, el
   zoom, restar e imán, calibrar y, lo último, las herramientas de medir.
   En solo ver (pantalla estrecha o solo lectura, P5) no se pintan las
   herramientas de medir: quedan las capas, las zonas, exportar y el zoom.
   =========================================================================== */
import { useRef, type ReactNode } from 'react';
import { Icon, Menu, type IconName, type MenuEntry } from '../../components';
import type { Armada } from '../../core/planoCiclo';
import { NOMBRE_HERRAMIENTA } from '../../core/planoMedida';
import type { Herramienta } from '../../core/types';
import { HERRAMIENTAS_MEDIR, TECLA, textoMotivoVisor, type MotivoVisor } from './herramientas';
import { disposicionToolbar, NIVEL_TOOLBAR_MAX, useNivelToolbar } from './useNivelToolbar';
import styles from './Planos.module.css';

const ICONO: Record<Herramienta, IconName> = {
  longitud: 'ruler',
  superficie: 'pentagon',
  rectangulo: 'squareDashed',
  recuento: 'hash',
};

const TXT_CALIBRAR = 'Calibrar la escala de esta página';
const TXT_IGUALES = 'Iguales: pincha un símbolo y los cuenta todos; pincha una línea y mide su capa';
const TXT_RESTAR = 'Restar: la medida descuenta (huecos)';
const TXT_IMAN = 'Imán: los puntos se enganchan a los extremos, cruces y puntos medios del dibujo';
const TXT_EXPORTAR = 'Exportar esta página con todo lo medido (PNG): cada partida de un color, con su leyenda';

/** Sin separadores al principio, al final ni dos seguidos. */
function limpiar(items: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const e of items) {
    if (e.type === 'separator' && (out.length === 0 || out[out.length - 1]!.type === 'separator')) continue;
    out.push(e);
  }
  while (out.length && out[out.length - 1]!.type === 'separator') out.pop();
  return out;
}

export function PlanoToolbar({
  armada,
  calibrando,
  motivos,
  motivoCalibrar,
  restar,
  soloVer = false,
  claveExtra = '',
  inicio,
  onHerramienta,
  onCalibrar,
  onRestar,
  onZoom,
  onAjustar,
  extra,
  iguales,
  iman,
  onExportar,
}: {
  armada: Armada;
  calibrando: boolean;
  motivos: Record<Herramienta, MotivoVisor | null>;
  motivoCalibrar: string | null;
  restar: boolean;
  /** Pantalla estrecha o solo lectura: no se mide, y sus herramientas no se pintan. */
  soloVer?: boolean;
  /** Lo que cambia el ancho de `extra` (capas ocultas, zonas): al cambiar, se vuelve a medir. */
  claveExtra?: string;
  /** Lo que va antes de las herramientas (en móvil, la página y la escala). */
  inicio?: ReactNode;
  onHerramienta: (h: Armada) => void;
  onCalibrar: () => void;
  onRestar: () => void;
  onZoom: (f: number) => void;
  onAjustar: () => void;
  /** [C1] Lo propio del documento (las capas de un dibujo CAD), antes del zoom. */
  extra?: ReactNode;
  /** [C1] Iguales: pinchar un símbolo o una línea del dibujo y medir todos. */
  iguales?: { on: boolean; onClick: () => void };
  /** [C1] El imán a las entidades del dibujo. */
  iman?: { on: boolean; onCambio: () => void };
  /** [C3] Exportar la página con todo lo medido. Sin él, no hay botón. */
  onExportar?: () => void;
}) {
  const barra = useRef<HTMLDivElement>(null);
  const clave = [soloVer ? 'ver' : 'medir', iguales ? 'cad' : 'pdf', onExportar ? 'exp' : '', claveExtra].join('|');
  // En solo ver solo hay exportar y el zoom que llevar al menú.
  const nivel = useNivelToolbar(barra, clave, soloVer ? 2 : NIVEL_TOOLBAR_MAX);
  const d = disposicionToolbar(nivel);

  const tip = (nombre: string, tecla: string, motivo?: string | null) =>
    `${nombre} (${tecla})${motivo ? ` — ${motivo}` : ''}`;
  const manoOn = !calibrando && armada === 'mano' && !iguales?.on;

  const menu = limpiar([
    ...(!soloVer && d.medirEnMenu
      ? [
          ...HERRAMIENTAS_MEDIR.map((h): MenuEntry => {
            const m = motivos[h];
            return {
              id: h,
              label: NOMBRE_HERRAMIENTA[h],
              icon: ICONO[h],
              hint: TECLA[h],
              checked: !calibrando && armada === h,
              title: m ? textoMotivoVisor(m) : undefined,
              onSelect: () => onHerramienta(h),
            };
          }),
          ...(iguales
            ? [
                {
                  id: 'iguales',
                  label: 'Iguales',
                  icon: 'iguales',
                  hint: TECLA.iguales,
                  checked: iguales.on,
                  title: TXT_IGUALES,
                  onSelect: iguales.onClick,
                } satisfies MenuEntry,
              ]
            : []),
        ]
      : []),
    ...(!soloVer && d.calibrarEnMenu
      ? [
          {
            id: 'calibrar',
            label: 'Calibrar',
            icon: 'crosshair',
            hint: TECLA.calibrar,
            checked: calibrando,
            title: motivoCalibrar ?? TXT_CALIBRAR,
            onSelect: onCalibrar,
          } satisfies MenuEntry,
        ]
      : []),
    { type: 'separator' },
    ...(!soloVer && d.conmutadoresEnMenu
      ? [
          { id: 'restar', label: 'Restar', icon: 'minus', hint: TECLA.restar, checked: restar, title: TXT_RESTAR, onSelect: onRestar } satisfies MenuEntry,
          ...(iman
            ? [
                { id: 'iman', label: 'Imán', icon: 'magnet', hint: TECLA.iman, checked: iman.on, title: TXT_IMAN, onSelect: iman.onCambio } satisfies MenuEntry,
              ]
            : []),
        ]
      : []),
    { type: 'separator' },
    ...(d.zoomEnMenu
      ? ([
          { id: 'alejar', label: 'Alejar', icon: 'zoomOut', hint: '−', keepOpen: true, onSelect: () => onZoom(1 / 1.25) },
          { id: 'acercar', label: 'Acercar', icon: 'zoomIn', hint: '+', keepOpen: true, onSelect: () => onZoom(1.25) },
          { id: 'ajustar', label: 'Ajustar a la ventana', icon: 'scan', hint: TECLA.ajustar, onSelect: onAjustar },
        ] satisfies MenuEntry[])
      : []),
    { type: 'separator' },
    ...(onExportar && d.exportarEnMenu
      ? [{ id: 'exportar', label: 'Exportar el plano marcado', icon: 'download', title: TXT_EXPORTAR, onSelect: onExportar } satisfies MenuEntry]
      : []),
  ]);

  const herramientas = !soloVer && (
    <>
      <div role="radiogroup" aria-label="Herramienta" className={styles.toolGroup}>
        <button
          type="button"
          role="radio"
          aria-checked={manoOn}
          className={`tcol ${styles.tool} ${manoOn ? styles.toolOn : ''}`}
          title={tip('Mano: mover y seleccionar', TECLA.mano)}
          aria-label="Mano"
          onClick={() => onHerramienta('mano')}
        >
          <Icon name="hand" size={16} />
        </button>
        {!d.calibrarEnMenu && (
          <button
            type="button"
            role="radio"
            aria-checked={calibrando}
            aria-disabled={motivoCalibrar ? true : undefined}
            className={`tcol ${styles.tool} ${calibrando ? styles.toolOn : ''} ${motivoCalibrar ? styles.toolOff : ''}`}
            title={tip(TXT_CALIBRAR, TECLA.calibrar, motivoCalibrar)}
            aria-label="Calibrar"
            onClick={onCalibrar}
          >
            <Icon name="crosshair" size={16} />
          </button>
        )}
        {!d.medirEnMenu && (
          <>
            <span className={styles.toolSep} aria-hidden="true" />
            {HERRAMIENTAS_MEDIR.map((h) => {
              const m = motivos[h];
              const on = !calibrando && armada === h;
              return (
                <button
                  key={h}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-disabled={m ? true : undefined}
                  className={`tcol ${styles.tool} ${on ? styles.toolOn : ''} ${m ? styles.toolOff : ''}`}
                  title={tip(NOMBRE_HERRAMIENTA[h], TECLA[h], m ? textoMotivoVisor(m) : null)}
                  aria-label={NOMBRE_HERRAMIENTA[h]}
                  onClick={() => onHerramienta(h)}
                >
                  <Icon name={ICONO[h]} size={16} />
                </button>
              );
            })}
            {iguales && (
              <button
                type="button"
                role="radio"
                aria-checked={iguales.on}
                className={`tcol ${styles.tool} ${iguales.on ? styles.toolOn : ''}`}
                title={tip(TXT_IGUALES, TECLA.iguales)}
                aria-label="Iguales"
                onClick={iguales.onClick}
              >
                <Icon name="iguales" size={16} />
              </button>
            )}
          </>
        )}
      </div>
      {!d.conmutadoresEnMenu && (
        <>
          <span className={styles.toolSep} aria-hidden="true" />
          <button
            type="button"
            aria-pressed={restar}
            className={`tcol ${styles.tool} ${restar ? styles.toolOn : ''}`}
            title={tip(TXT_RESTAR, TECLA.restar)}
            aria-label="Restar"
            onClick={onRestar}
          >
            <Icon name="minus" size={16} />
          </button>
          {iman && (
            <button
              type="button"
              aria-pressed={iman.on}
              className={`tcol ${styles.tool} ${iman.on ? styles.toolMarcada : ''}`}
              title={tip(TXT_IMAN, TECLA.iman)}
              aria-label="Imán"
              onClick={iman.onCambio}
            >
              <Icon name="magnet" size={16} />
            </button>
          )}
        </>
      )}
    </>
  );

  return (
    <div ref={barra} className={styles.toolbar}>
      {inicio && <div className={styles.toolInicio}>{inicio}</div>}
      {herramientas}
      <span className={styles.toolFill} />
      {extra}
      {onExportar && !d.exportarEnMenu && (
        <button type="button" className={`tcol ${styles.tool}`} title={TXT_EXPORTAR} aria-label="Exportar el plano marcado" onClick={onExportar}>
          <Icon name="download" size={16} />
        </button>
      )}
      {!d.zoomEnMenu && (
        <>
          <button type="button" className={`tcol ${styles.tool}`} title="Alejar (−)" aria-label="Alejar" onClick={() => onZoom(1 / 1.25)}>
            <Icon name="zoomOut" size={16} />
          </button>
          <button type="button" className={`tcol ${styles.tool}`} title="Acercar (+)" aria-label="Acercar" onClick={() => onZoom(1.25)}>
            <Icon name="zoomIn" size={16} />
          </button>
          <button
            type="button"
            className={`tcol ${styles.tool}`}
            title={`Ajustar a la ventana (${TECLA.ajustar})`}
            aria-label="Ajustar a la ventana"
            onClick={onAjustar}
          >
            <Icon name="scan" size={16} />
          </button>
        </>
      )}
      {menu.length > 0 && (
        <Menu
          label="Más herramientas"
          align="end"
          minWidth={220}
          items={menu}
          trigger={({ props }) => (
            <button type="button" className={`tcol ${styles.tool}`} title="Más herramientas" aria-label="Más herramientas" {...props}>
              <Icon name="masH" size={16} />
            </button>
          )}
        />
      )}
    </div>
  );
}
