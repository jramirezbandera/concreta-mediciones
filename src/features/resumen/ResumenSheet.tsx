import { useState } from 'react';
import { Button, EditableNum, IvaSelect, Popover } from '../../components';
import type { ResumenListado } from '../../core/listado';
import { fmtCents, fmtNum, fmtPct, pctToRate } from '../../core/money';
import type { Rates } from '../../core/types';
import styles from './Resumen.module.css';

/**
 * Qué es cada eslabón de la cadena económica, en el orden del RGLCAP. Vive aquí
 * (no en los documentos) porque es ayuda de EDICIÓN: el usuario teclea cinco
 * porcentajes seguidos y los dos primeros se confunden con facilidad —los costes
 * indirectos son de la OBRA y van dentro del PEM; los gastos generales son de la
 * EMPRESA y van sobre el PEM ya cerrado—.
 */
const AYUDA = {
  ci: 'Gastos de la OBRA que no se pueden imputar a una unidad concreta: caseta, grúa, jefe de obra, agua y luz, imprevistos. Se reparten como % sobre los costes directos y quedan DENTRO del PEM (RGLCAP art. 130). Habitual: 2–6 %; en edificación, 2–3 %.',
  pem: 'Presupuesto de Ejecución Material: costes directos + costes indirectos. Lo que cuesta ejecutar la obra, antes del margen y la estructura de la empresa.',
  gg: 'Gastos de estructura de la EMPRESA —sede, administración, gastos financieros, tasas—, no de esta obra. Se calculan sobre el PEM. RGLCAP art. 131: del 13 % al 17 %; lo habitual es 13 %.',
  bi: 'Margen del contratista, sobre el PEM. RGLCAP art. 131: 6 %.',
  pec: 'Presupuesto de Ejecución por Contrata: PEM + gastos generales + beneficio industrial. Es el precio del contrato, sin IVA.',
  iva: 'Impuesto sobre el PEC. 21 % general; 10 % en obras de renovación y reparación de vivienda que cumplen los requisitos del art. 91 LIVA.',
  total: 'PEC + IVA: lo que paga el promotor, y la cifra a la que «asciende» el presupuesto.',
} as const;

const GLOSARIO: Array<[string, string]> = [
  ['Costes indirectos', AYUDA.ci],
  ['PEM', AYUDA.pem],
  ['Gastos generales', AYUDA.gg],
  ['Beneficio industrial', AYUDA.bi],
  ['PEC', AYUDA.pec],
  ['IVA', AYUDA.iva],
  ['Presupuesto total', AYUDA.total],
];

/** Una sola ayuda para toda la cadena (auditoría de UI, 8.7): qué es cada
 *  eslabón y sobre qué se calcula, en el orden en que salen en la hoja. */
function Glosario() {
  return (
    <Popover
      label="Qué es cada concepto"
      align="end"
      trigger={({ props }) => (
        <Button {...props} size="sm" variant="text" icon="help" aria-label="Qué es cada concepto" title="Qué es cada concepto" />
      )}
    >
      {() => (
        <dl className={styles.glosario}>
          {GLOSARIO.map(([t, d]) => (
            <div key={t} className={styles.glosarioFila}>
              <dt>{t}</dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      )}
    </Popover>
  );
}

/** Fila de porcentaje (CI/GG/BI): % editable + importe. */
function PctRow({
  label,
  rate,
  value,
  onRate,
  children,
}: {
  label: string;
  rate: number;
  value: number; // céntimos
  onRate?: (rate: number) => void;
  /** Aviso bajo la fila (la propuesta de CI de las partidas importadas). */
  children?: React.ReactNode;
}) {
  return (
    <>
      <div className={styles.pctRow}>
        <span className={styles.pctLeft}>
          <span className={styles.pctLabel}>{label}</span>
        </span>
        <span className={styles.pctEdit}>
          <span className={styles.pctEditNum}>
            <EditableNum
              value={rate * 100}
              dec={1}
              accent
              ariaLabel={label}
              onCommit={(v) => onRate?.(pctToRate(v))}
            />
          </span>
          <span className={`mono ${styles.pctUnit}`}>%</span>
        </span>
        <span className={`mono ${styles.pctVal}`}>{fmtCents(value)}</span>
      </div>
      {children}
    </>
  );
}

/**
 * Hoja resumen (F7.1) EN PANTALLA: desglose por capítulos + CI → PEM → GG → BI →
 * PEC → IVA → Presupuesto total, editable (CI/GG/BI inline +
 * selector de IVA — único hogar de edición de esas tasas). Los documentos
 * exportados NO reutilizan esta hoja: tienen su propia jerarquía de papel
 * (`PrintResumen`, `resumenBloques` del DOCX, `buildResumenXlsx`) sobre el MISMO
 * `ResumenListado`.
 *
 * La fila de costes indirectos se ve SIEMPRE, también a 0 %: es aquí donde se
 * ponen, y una fila que solo aparece cuando ya tiene valor no se encuentra nunca.
 * La de «Costes directos» solo cuando hay CI, que es cuando deja de ser el PEM y
 * la cuenta necesita verse. En el papel, en cambio, un 0 % no imprime nada.
 */
export function ResumenSheet({
  data,
  onRates,
  ciPropuesto,
}: {
  data: ResumenListado;
  /** Edición de tasas (ci/gg/bi/iva). */
  onRates?: (patch: Partial<Rates>) => void;
  /** % de CI que declaran mayoritariamente las partidas importadas de un banco
   *  (chip «CI x%»), para ofrecerlo cuando la obra aún no tiene indirectos. */
  ciPropuesto?: number;
}) {
  const { rows, cd, ci, pem, gg, bi, pec, iva, total, rates } = data;
  // La propuesta se descarta por sesión: es un ofrecimiento, no una tarea
  // pendiente que deba perseguir al usuario hoja tras hoja.
  const [propuestaOff, setPropuestaOff] = useState(false);
  const ofrece = !propuestaOff && rates.ci === 0 && ciPropuesto != null && ciPropuesto > 0;

  return (
    <div className={styles.sheet}>
      <div className={`sec-head ${styles.desgloseHead}`}>
        Desglose por capítulos
      </div>
      <div>
        {rows.map((r) => (
          <div key={r.id} className={styles.chapRow}>
            <span className={`mono ${styles.chapCode}`}>{r.code}</span>
            <span className={styles.chapTitle}>{r.title}</span>
            <span className={`mono ${styles.chapPct}`}>{fmtPct(r.pct, 1)}</span>
            <span className={`mono ${styles.chapImp}`}>{fmtNum(r.importe / 100)}</span>
          </div>
        ))}
      </div>

      <div className={styles.totals}>
        <div className={styles.totalsHead}>
          <span className="sec-head">De los costes directos al total</span>
          <Glosario />
        </div>
        {ci > 0 && (
          <div className={styles.totalRow}>
            <span className={styles.totalLabel}>Costes directos (suma de capítulos)</span>
            <span className={`mono ${styles.totalVal}`}>{fmtCents(cd)}</span>
          </div>
        )}
        <PctRow
          label="Costes indirectos"
          rate={rates.ci}
          value={ci}
          onRate={(r) => onRates?.({ ci: r })}
        >
          {ofrece && (
            <div className={styles.ciHint}>
              <span className={styles.ciHintText}>
                Las partidas importadas declaran un CI del{' '}
                <b className="mono">{fmtPct(ciPropuesto, 1)}</b> en su banco de origen; este
                presupuesto aún no lo aplica.
              </span>
              <Button size="sm" onClick={() => onRates?.({ ci: pctToRate(ciPropuesto) })}>
                Aplicar {fmtPct(ciPropuesto, 1)}
              </Button>
              <Button
                size="sm"
                variant="text"
                icon="x"
                aria-label="Descartar la propuesta de costes indirectos"
                onClick={() => setPropuestaOff(true)}
              />
            </div>
          )}
        </PctRow>
        <div className={styles.pemRow}>
          <span className={styles.pemLabel}>
            Presupuesto de Ejecución Material (PEM)
          </span>
          <span className={`mono ${styles.pemVal}`}>{fmtCents(pem)}</span>
        </div>
        <PctRow
          label="Gastos generales"
          rate={rates.gg}
          value={gg}
          onRate={(r) => onRates?.({ gg: r })}
        />
        <PctRow
          label="Beneficio industrial"
          rate={rates.bi}
          value={bi}
          onRate={(r) => onRates?.({ bi: r })}
        />
        <div className={`${styles.totalRow} ${styles.strong}`}>
          <span className={styles.totalLabel}>
            Presupuesto de Ejecución por Contrata (sin IVA)
          </span>
          <span className={`mono ${styles.totalVal}`}>{fmtCents(pec)}</span>
        </div>
        <div className={styles.pctRow}>
          <span className={styles.pctLeft}>
            <IvaSelect rate={rates.iva} onChange={(r) => onRates?.({ iva: r })} />
          </span>
          <span className={`mono ${styles.pctVal}`}>{fmtCents(iva)}</span>
        </div>
        <div className={styles.bigRow}>
          <span className={styles.bigLabel}>
            Presupuesto total
          </span>
          <span className={`mono ${styles.bigVal}`}>{fmtCents(total)}</span>
        </div>
      </div>
    </div>
  );
}
