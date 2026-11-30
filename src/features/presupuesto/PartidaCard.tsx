import { memo, type MouseEvent } from 'react';
import { Badge, CiChip, ContraChip, EditableNum, EditableText, UdSelect } from '../../components';
import { fmtNum, toEur } from '../../core/money';
import type { Partida } from '../../core/types';
import { useJustRevealed } from '../../hooks/useJustRevealed';
import { useCambiadaFuera } from '../../hooks/useCambiadaFuera';
import { usePartidaRow } from '../../hooks/usePartidaRow';
import { useObraStore } from '../../store';
import { necesitaRevision as necesitaRevisionRcd } from '../../core/rcd/reglas';
import { RcdChip } from '../residuos/RcdChip';
import { PccChip } from '../calidad/PccChip';
import { necesitaRevision } from '../../core/pcc/reglas';
import { DetailPanel } from './DetailPanel';
import { FuenteChip } from './FuentePrecio';
import { PartidaMenu } from './PartidaMenu';
import { precioOrigenSignal } from './precioOrigen';
import styles from './Presupuesto.module.css';

function stop(e: MouseEvent) {
  e.stopPropagation();
}

/**
 * Partida en la disposición de FILAS (ancho útil < 480, el móvil): dos líneas
 * sin caja, separadas de la siguiente por un filete (auditoría de UI, 3.1).
 *
 *   1.1.1  Excavación en zanjas a máquina          2.296,05
 *          E02EM030 · 124,65 m³ × 18,42 €                 ⋮
 *
 * Tocar la fila la despliega; el número de partida es el botón real (teclado y
 * lector de pantalla). Cantidad, unidad y precio se editan al tocarlos; el
 * título, con la fila desplegada (plegada, tocarlo abre la partida). Presenta
 * los MISMOS derivados que la fila de tabla (`usePartidaRow`) y está memoizada
 * por `p`/`chapterId`: editar otra partida no la re-renderiza.
 */
export const PartidaCard = memo(function PartidaCard({
  p,
  chapterId,
  canUp = false,
  canDown = false,
}: {
  p: Partida;
  chapterId: string;
  /** Hay hermana arriba/abajo en su grupo → «Subir/Bajar» del menú ⋮ activos. */
  canUp?: boolean;
  canDown?: boolean;
}) {
  const { cantidad, importe, origen, descompUnit } = usePartidaRow(p);
  const precio = precioOrigenSignal(origen, descompUnit, p.items.length);
  const editPartidaField = useObraStore((s) => s.editPartidaField);
  const setPrecio = useObraStore((s) => s.setPrecio);
  const setCantidad = useObraStore((s) => s.setCantidad);
  const sinMedicion = p.med.length === 0;
  const open = useObraStore((s) => s.openPartidaId === p.id);
  const conEstudio = useObraStore((s) => !!s.estudioRcd);
  const conPlan = useObraStore((s) => !!s.planCalidad);
  const togglePartida = useObraStore((s) => s.togglePartida);
  const justRevealed = useJustRevealed(p.id);
  const cambiadaFuera = useCambiadaFuera(p.id);

  return (
    <div
      id={`partida-${p.id}`}
      className={`${styles.pFila} ${open ? `${styles.open} ${styles.selected}` : ''} ${justRevealed ? styles.justRevealed : ''} ${cambiadaFuera ? styles.cambiadaFuera : ''}`}
      aria-selected={open}
    >
      <div className={styles.pFilaHead} onClick={() => togglePartida(p.id)}>
        <button
          type="button"
          className={`mono tap-target ${styles.pFilaPos}`}
          aria-expanded={open}
          aria-label={`${open ? 'Contraer' : 'Desplegar'} partida ${p.pos}`}
          onClick={(e) => {
            e.stopPropagation();
            togglePartida(p.id);
          }}
        >
          {p.pos}
        </button>

        <div className={styles.pFilaTitle}>
          {open ? (
            <span onClick={stop}>
              <EditableText
                value={p.title}
                ariaLabel="Título de la partida"
                placeholder="Título de la partida…"
                className={styles.title}
                onCommit={(v) => editPartidaField(chapterId, p.id, 'title', v)}
              />
            </span>
          ) : (
            <span className={`${styles.pFilaTitleText} ${p.title ? '' : styles.vacio}`}>
              {p.title || 'Sin título'}
            </span>
          )}
        </div>

        <span className={`mono ${styles.pFilaImporte}`} title="Importe">
          <span className={styles.srOnly}>Importe </span>
          {fmtNum(toEur(importe))}
        </span>

        <div className={styles.pFilaMeta}>
          <span className={styles.pFilaLine}>
          <span className={`mono ${styles.pFilaCode}`}>{p.code}</span>
          <span className={styles.pFilaSep} aria-hidden="true">
            ·
          </span>
          <span className={`mono ${styles.pFilaCalc}`}>
            <span
              className={styles.pCalcNum}
              onClick={sinMedicion ? stop : undefined}
              title={sinMedicion ? 'Cantidad (sin medición: se escribe a mano)' : 'Cantidad medida'}
            >
              {sinMedicion ? (
                <EditableNum
                  value={cantidad}
                  dec={2}
                  ariaLabel="Cantidad de la partida (sin medición)"
                  onCommit={(v) => setCantidad(chapterId, p.id, v)}
                />
              ) : (
                <span className={styles.pCalcFixed}>{fmtNum(cantidad)}</span>
              )}
            </span>
            <span onClick={stop} className={styles.pCalcUd}>
              <UdSelect
                value={p.ud}
                ariaLabel="Unidad de medida de la partida"
                onCommit={(v) => editPartidaField(chapterId, p.id, 'ud', v)}
              />
            </span>
            <span className={styles.pCalcOp} aria-hidden="true">
              ×
            </span>
            {/* «Precio fijado a mano» no lleva marca propia aquí: lo dicen el
                color (azul = sale del descompuesto) y el texto para lector. */}
            <span className={styles.pCalcNum} onClick={stop} title={precio.title}>
              <EditableNum
                value={p.precio}
                dec={2}
                accent={precio.accent}
                ariaLabel="Precio unitario"
                onCommit={(v) => setPrecio(chapterId, p.id, v)}
              />
              <span className={styles.srOnly}>{precio.sr}</span>
            </span>
            <span className={styles.pCalcOp} aria-hidden="true">
              €
            </span>
          </span>
          </span>
          {p.mainType && <Badge type={p.mainType} />}
          {p.contradictorio && <ContraChip />}
          <FuenteChip p={p} small />
          {p.ciPct != null && p.ciPct > 0 && <CiChip pct={p.ciPct} small />}
          {conEstudio && p.rcd && (
            <RcdChip estado={necesitaRevisionRcd(p.rcd, p) ? 'revisar' : p.rcd.estado} small />
          )}
          {conPlan && p.pcc && (
            <PccChip estado={necesitaRevision(p.pcc, p) ? 'revisar' : p.pcc.estado} small />
          )}
        </div>

        <span className={styles.pFilaMenu} onClick={stop}>
          <PartidaMenu p={p} chapterId={chapterId} canUp={canUp} canDown={canDown} />
        </span>
      </div>

      {open && <DetailPanel p={p} chapterId={chapterId} compact />}
    </div>
  );
});
