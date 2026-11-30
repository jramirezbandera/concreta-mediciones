/* ---------- Pie de totales (composición del presupuesto) ------------------ */
import { useMemo, useState } from 'react';
import { EditableNum, Icon, IvaSelect } from '../../components';
import { fmtCents, fmtNum, fmtPct, type Cents } from '../../core/money';
import { costesDirectos as cdCore, pem as pemCore } from '../../core/totales';
import {
  selectCostesDirectos,
  selectCostesIndirectos,
  selectPec,
  selectPem,
  selectTotalConIva,
  useObraStore,
} from '../../store';
import { AjustaModal } from './AjustaModal';
import styles from '../Sidebar.module.css';

/**
 * Los totales de la obra en dos líneas, PEM y Total, que se despliegan al pulsar
 * para enseñar el resto: coeficiente K (con «Ajusta»), costes indirectos, GG + BI,
 * PEC e IVA (auditoría de UI, 5.3). Antes era una tarjeta de ~240 px que dejaba
 * siete capítulos a la vista en una pantalla de 768 de alto.
 *
 * `abierto`: siempre desplegado y sin botón (la hoja de totales del móvil).
 */
export function ResumenCard({ compact, abierto = false }: { compact: boolean; abierto?: boolean }) {
  const cd = useObraStore(selectCostesDirectos);
  const ci = useObraStore(selectCostesIndirectos);
  const pem = useObraStore(selectPem);
  const pec = useObraStore(selectPec);
  const total = useObraStore(selectTotalConIva);
  const rates = useObraStore((s) => s.rates);
  const { gg, bi, iva, coefK } = rates;
  const setRates = useObraStore((s) => s.setRates);
  const partidas = useObraStore((s) => s.partidas);
  const [desplegado, setDesplegado] = useState(false);
  const open = abierto || desplegado;

  // PEM a K=1: base del ajuste por objetivo, independiente del K vigente. Lleva
  // el CI, como el PEM que se teclea como objetivo (el K sale igual: multiplica
  // arriba y abajo de la razón).
  const baseCents = useMemo(() => pemCore(cdCore(partidas, 1), rates), [partidas, rates]);
  const [targeting, setTargeting] = useState(false);

  const ggbi: Cents = pec - pem;
  const ivaCents: Cents = total - pec;
  const ajustado = coefK !== 1;

  return (
    // Plegado, pulsar en cualquier sitio lo despliega (el botón es la vía del teclado).
    <div
      className={`${styles.resumen} ${open ? styles.resOpen : ''}`}
      onClick={open ? undefined : () => setDesplegado(true)}
    >
      <div className={styles.resRow}>
        <span className={styles.resLabel}>
          PEM
          {/* Plegado, el K solo se ve si ajusta algo: si no, es ruido. */}
          {!open && ajustado && (
            <span className={`mono ${styles.resK}`} title="Coeficiente K aplicado">
              K {fmtNum(coefK, 4)}
            </span>
          )}
        </span>
        <span className={`mono ${styles.resVal} ${styles.strong}`}>{fmtCents(pem)}</span>
        {!abierto && (
          <button
            type="button"
            className={`tcol ${styles.resToggle}`}
            aria-expanded={open}
            aria-label={open ? 'Ocultar el desglose' : 'Ver el desglose: K, GG + BI, PEC e IVA'}
            title={open ? 'Ocultar el desglose' : 'Ver el desglose'}
            onClick={() => setDesplegado((v) => !v)}
          >
            <Icon
              name="chevronDown"
              size={14}
              style={{ transform: open ? undefined : 'rotate(180deg)' }}
            />
          </button>
        )}
      </div>

      {open && (
        <div className={styles.resRows}>
          <div className={styles.resRow}>
            <span className={styles.resLabel}>Coeficiente K</span>
            <span className={styles.kBox} title="Coeficiente K global de la obra (1 = sin ajuste)">
              <span className={`mono ${styles.kNum}`}>
                <EditableNum
                  value={coefK}
                  dec={4}
                  ariaLabel="Coeficiente K"
                  onCommit={(v) => setRates({ coefK: v })}
                />
              </span>
              <button
                type="button"
                className={`tcol ${styles.kBtn}`}
                onClick={() => setTargeting(true)}
                disabled={baseCents <= 0}
                title="Ajustar K a un PEM objetivo"
              >
                Ajusta
              </button>
            </span>
          </div>
          {ci > 0 && (
            <div className={styles.resRow}>
              <span className={styles.resLabel}>Costes directos</span>
              <span className={`mono ${styles.resVal}`}>{fmtCents(cd)}</span>
            </div>
          )}
          {ci > 0 && (
            <div className={styles.resRow}>
              {/* 1 dec, como GG+BI: un «3%» que en realidad es 2,5 % engaña. */}
              <span className={styles.resLabel}>
                Costes indirectos ({fmtPct(rates.ci * 100, 1)})
              </span>
              <span className={`mono ${styles.resVal}`}>{fmtCents(ci)}</span>
            </div>
          )}
          <div className={styles.resRow}>
            {/* 1 dec (B-09): Math.round decía «20%» aplicando 19,5 %. */}
            <span className={styles.resLabel}>GG + BI ({fmtPct((gg + bi) * 100, 1)})</span>
            <span className={`mono ${styles.resVal}`}>{fmtCents(ggbi)}</span>
          </div>
          <div className={styles.resRow}>
            <span className={styles.resLabel}>PEC sin IVA</span>
            <span className={`mono ${styles.resVal}`}>{fmtCents(pec)}</span>
          </div>
          <div className={styles.resRow}>
            <span className={styles.resLabel}>
              <IvaSelect rate={iva} onChange={(r) => setRates({ iva: r })} />
            </span>
            <span className={`mono ${styles.resVal}`}>{fmtCents(ivaCents)}</span>
          </div>
        </div>
      )}

      <div className={styles.resRow}>
        <span className={`${styles.resLabel} ${styles.resTotalLabel}`}>Total</span>
        <span className={`mono ${styles.resVal} ${styles.resTotalVal}`}>{fmtCents(total)}</span>
        {!abierto && <span className={styles.resToggleSpacer} aria-hidden />}
      </div>

      <AjustaModal
        open={targeting}
        onClose={() => setTargeting(false)}
        baseCents={baseCents}
        currentPem={pem}
        pemAt={(k) => pemCore(cdCore(partidas, k), rates)}
        onApply={(k) => setRates({ coefK: k })}
        compact={compact}
      />
    </div>
  );
}
