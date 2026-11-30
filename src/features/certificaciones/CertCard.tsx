import { useState } from 'react';
import { Badge, EditableNum, EditableText, Icon, UdSelect } from '../../components';
import {
  cantidadToPct,
  certCalc,
  certPrecioK,
  estaCertDisplay,
  extraCalc,
  pctToCantidad,
  type CertSnapshot,
} from '../../core/certificacion';
import { fmtNum, round2, toEur } from '../../core/money';
import type { CertExtra, Partida } from '../../core/types';
import { useObraStore, type CertMode } from '../../store';
import { CertDetail, CerradaTag } from './CertTable';
import { PctBar } from './PctBar';
import styles from './Certificaciones.module.css';

type Data = Record<string, number>;

/**
 * Partida a certificar en la disposición de FILAS (ancho útil < 480, el móvil):
 * dos líneas sin caja (auditoría de UI, 3.4).
 *
 *   1.1.1  Excavación en zanjas a máquina          1.102,07
 *   [ 59,83 ] de 124,65 m³  ▬▬▬▬░░  48,0 %   ☐ 100 %
 *
 * Lo que se hace aquí es escribir lo ejecutado: es lo que manda. Lo ofertado va
 * de contexto junto al campo y el precio unitario sale al desplegar. Mismos
 * derivados que la fila de tabla (`certCalc`); el despliegue reusa `CertDetail`.
 */
export function CertCard({
  p,
  curData,
  prevData,
  mode,
  coefK,
  snap,
}: {
  p: Partida;
  curData: Data;
  prevData: Data;
  mode: CertMode;
  coefK: number;
  snap?: CertSnapshot;
}) {
  const onCertEdit = useObraStore((s) => s.onCertEdit);
  const completePartida = useObraStore((s) => s.completePartida);
  const uncompletePartida = useObraStore((s) => s.uncompletePartida);
  const cerrada = useObraStore((s) => Boolean(s.certs[s.curCert]?.cerradas?.[p.id]));
  const [expanded, setExpanded] = useState(false);
  const k = certCalc(p, curData, prevData, coefK, snap);
  const abono = mode === 'origen' ? k.aOrigen : k.estaCert;
  const complete = k.ofertada > 0 && k.ejecutada >= k.ofertada;
  const execValue = mode === 'origen' ? k.ejecutada : estaCertDisplay(k.ejecutada, k.prev);
  const execPct = cantidadToPct(k.ofertada, execValue);
  // Precio mostrado = el de la valoración (congelado si la cert lo tiene, F7.0).
  const precioK = round2(certPrecioK(p, coefK, snap));

  return (
    <div className={`${styles.cFila} ${expanded ? styles.open : ''} ${cerrada ? styles.cardCerrada : ''}`}>
      <div className={styles.cFilaHead} onClick={() => setExpanded((v) => !v)}>
        <button
          type="button"
          className={`mono tap-target ${styles.cFilaPos}`}
          aria-expanded={expanded}
          aria-label={expanded ? `Contraer ${p.title}` : `Desplegar ${p.title}`}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
        >
          {p.pos}
        </button>
        {/* Título a dos líneas como mucho (entero al desplegar); el código va
            detrás, en gris, dentro del mismo párrafo. */}
        <div className={`${styles.cFilaTitle} ${expanded ? '' : styles.clamp}`}>
          {p.mainType && <Badge type={p.mainType} />}
          {p.contradictorio && (
            <span className={styles.pcBadge}>
              <span className="dot" style={{ background: 'var(--state-warn)' }} />
              P.C.
            </span>
          )}{' '}
          <span className={styles.cardTitle}>{p.title}</span>{' '}
          <span className={`mono ${styles.cFilaCode}`}>{p.code}</span>
        </div>
        <span className={`mono ${styles.cFilaAbono}`}>{fmtNum(toEur(abono))}</span>

        <div className={styles.cFilaExec} onClick={(e) => e.stopPropagation()}>
          <span className={`mono ${styles.cFilaField}`}>
            {cerrada ? (
              // Cerrada: la cantidad se ve pero no se edita hasta reabrirla.
              <span className={styles.cFilaLocked}>{fmtNum(execValue)}</span>
            ) : (
              <EditableNum
                value={execValue}
                dec={2}
                accent
                field
                ariaLabel="Cantidad ejecutada"
                onCommit={(v) => onCertEdit(p.id, v, mode)}
              />
            )}
          </span>
          <span className={styles.cFilaDe} title={mode === 'origen' ? 'Ejecutado a origen, de lo ofertado' : 'Ejecutado en esta certificación, de lo ofertado'}>
            de <span className="mono">{fmtNum(k.ofertada)}</span> {p.ud}
          </span>
          {cerrada ? (
            <CerradaTag p={p} ejecutada={k.ejecutada} pct={k.pct} />
          ) : (
            k.ofertada > 0 && (
              <>
                <div className={styles.pctBarWrap}>
                  <PctBar
                    pct={execPct}
                    onCommitPct={(pct) => onCertEdit(p.id, pctToCantidad(k.ofertada, pct), mode)}
                  />
                </div>
                {/* La casilla lleva su etiqueta a la vista: sola no se entendía. */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={complete}
                  aria-label={complete ? 'Quitar completado de la partida' : 'Completar partida al 100%'}
                  title={
                    complete
                      ? `Completada al 100% a origen. Pulsa para deshacer${mode === 'esta' ? ' (esta certificación puede no sumar)' : ''}`
                      : 'Completar: 100% a origen'
                  }
                  className={`tap-target ${styles.completeBtn}`}
                  onClick={() => (complete ? uncompletePartida(p.id) : completePartida(p.id))}
                >
                  <span className={`${styles.completeCheck} ${complete ? styles.on : ''}`}>
                    {complete && <Icon name="check" size={12} />}
                  </span>
                  <span className="mono">100 %</span>
                </button>
              </>
            )
          )}
        </div>
      </div>

      {expanded && (
        <div className={styles.cardDetail}>
          <CertDetail p={p} precio={precioK} />
        </div>
      )}
    </div>
  );
}

/** Precio contradictorio (F4.4) en la disposición de filas: mismas dos líneas,
 *  con título, cantidad, unidad y precio editables en el sitio. */
export function CertExtraCard({
  e,
  prevCantidad,
  mode,
}: {
  e: CertExtra;
  prevCantidad: number;
  mode: CertMode;
}) {
  const editContradictorio = useObraStore((s) => s.editContradictorio);
  const deleteContradictorio = useObraStore((s) => s.deleteContradictorio);
  const k = extraCalc(e, prevCantidad);
  const abono = mode === 'origen' ? k.aOrigen : k.estaCert;

  return (
    <div className={`${styles.cFila} ${styles.extraCard}`}>
      <div className={`${styles.cFilaHead} ${styles.sinDespliegue}`}>
        <span className={`mono ${styles.cFilaPos}`}>{e.pos}</span>
        <div className={styles.cFilaTitle}>
          <span className={styles.pcBadge}>
            <span className="dot" style={{ background: 'var(--state-warn)' }} />
            P.C.
          </span>{' '}
          <EditableText
            value={e.title}
            ariaLabel="Título del contradictorio"
            placeholder="Descripción del precio contradictorio…"
            style={{ fontSize: 13 }}
            onCommit={(v) => editContradictorio(e.id, 'title', v)}
          />
        </div>
        <span className={`mono ${styles.cFilaAbono}`}>{fmtNum(toEur(abono))}</span>

        <div className={styles.cFilaExec}>
          <span className={`mono ${styles.cFilaField}`}>
            <EditableNum
              value={e.cantidad}
              dec={2}
              accent
              field
              ariaLabel="Cantidad ejecutada"
              onCommit={(v) => editContradictorio(e.id, 'cantidad', v)}
            />
          </span>
          <span className="mono">
            <UdSelect value={e.ud} ariaLabel="Unidad" onCommit={(v) => editContradictorio(e.id, 'ud', v)} />
          </span>
          <span className={styles.cFilaOp} aria-hidden="true">
            ×
          </span>
          <span className={`mono ${styles.cFilaPrecio}`}>
            <EditableNum
              value={e.precio}
              dec={2}
              ariaLabel="Precio"
              onCommit={(v) => editContradictorio(e.id, 'precio', v)}
            />
          </span>
          <span className={styles.cFilaOp} aria-hidden="true">
            €
          </span>
          <button
            type="button"
            className={`tap-target ${styles.extraDel} ${styles.cFilaDel}`}
            aria-label="Eliminar contradictorio"
            onClick={() => deleteContradictorio(e.id)}
          >
            <Icon name="trash" size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
