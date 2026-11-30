import { Button, EmptyState } from '../../components';
import { fmtNum, toEur } from '../../core/money';
import { NOMBRE_FUENTE } from '../../core/precioFuente';
import { selectCiPropuesto, selectPreciosPorFuente, selectResumen, useObraStore } from '../../store';
import { ResumenSheet } from './ResumenSheet';
import styles from './Resumen.module.css';

/**
 * Vista Resumen (F7.1, front-runea el núcleo de F3): hoja resumen EDITABLE
 * (CI/GG/BI inline + selector de IVA, vía `setRates` — único hogar de edición de
 * esas tasas) + observaciones persistidas en `obra.notes`. El doc de impresión
 * renderiza la misma hoja en solo-lectura desde el mismo selector.
 */
export function ResumenView({ compact }: { compact: boolean }) {
  const data = useObraStore(selectResumen);
  const ciPropuesto = useObraStore(selectCiPropuesto);
  const porFuente = useObraStore(selectPreciosPorFuente);
  const obraName = useObraStore((s) => s.obra.denominacion);
  const notes = useObraStore((s) => s.obra.notes ?? '');
  const setRates = useObraStore((s) => s.setRates);
  const setObraPath = useObraStore((s) => s.setObraPath);
  const setView = useObraStore((s) => s.setView);

  // Estado vacío (obra sin capítulos): no una hoja a 0,00 (design review F7.1).
  if (data.rows.length === 0) {
    return (
      <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
        <div className={styles.page}>
          <h1 className={styles.title}>{obraName}</h1>
          <EmptyState
            actions={
              <Button variant="primary" onClick={() => setView('presupuesto')}>
                Ir al presupuesto
              </Button>
            }
          >
            <p>
              Aquí sale la hoja resumen: el importe de cada capítulo, los costes indirectos, gastos generales, beneficio e
              IVA, hasta el presupuesto total. Se calcula sola con los capítulos del presupuesto, y esta obra aún no tiene
              ninguno.
            </p>
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
      <div className={styles.page}>
        <h1 className={styles.title}>{obraName}</h1>

        <ResumenSheet data={data} onRates={setRates} ciPropuesto={ciPropuesto} />

        {/* De dónde salen los precios: lo que pesa mucho y no viene de una base
            se revisa antes. Solo en pantalla: no va al documento. */}
        {porFuente.length > 0 && (
          <section className={styles.bloque}>
            <h2 className={`sec-head ${styles.bloqueHead}`}>De dónde salen los precios</h2>
            <table className={styles.fuentes}>
              <thead>
                <tr>
                  <th>Fuente</th>
                  <th className={styles.fuentesNum}>Partidas</th>
                  <th className={styles.fuentesNum}>Importe (€)</th>
                  <th className={styles.fuentesNum}>%</th>
                </tr>
              </thead>
              <tbody>
                {porFuente.map((f) => (
                  <tr key={f.tipo} data-fuente={f.tipo}>
                    <td>{NOMBRE_FUENTE[f.tipo]}</td>
                    <td className={`mono ${styles.fuentesNum}`}>{f.partidas}</td>
                    <td className={`mono ${styles.fuentesNum}`}>{fmtNum(toEur(f.importe))}</td>
                    <td className={`mono ${styles.fuentesNum}`}>{fmtNum(f.pct, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.fuentesNota}>
              Sobre los costes directos. El distintivo de cada partida dice su fuente; en su
              justificación de precio se escribe de dónde sale un precio a mano o de una oferta.
            </p>
          </section>
        )}

        <section className={styles.bloque}>
          <h2 className={`sec-head ${styles.bloqueHead}`}>Observaciones y notas</h2>
          <textarea
            className={styles.notesArea}
            value={notes}
            aria-label="Observaciones y notas"
            placeholder="Condiciones, plazos, notas de la propiedad, exclusiones, criterios de revisión de precios…"
            onChange={(e) => setObraPath('notes', e.target.value)}
          />
        </section>
        <div className={styles.spacer} />
      </div>
    </div>
  );
}
