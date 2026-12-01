import { useState } from 'react';
import { Button, EmptyState, Tabs } from '../../components';
import { seleccionDeFichas } from '../../core/ess/seleccion';
import { useObraStore, useToastStore } from '../../store';
import { exportDocxEss } from '../exportar';
import { hoyIso } from '../residuos/formato';
import { DatosSs } from './DatosSs';
import { Fichas } from './Fichas';
import { PendientesSs, type PestanaSs } from './PendientesSs';
import { useEntradaEss, useEstudioSs } from './useEstudioSs';
import styles from '../residuos/Residuos.module.css';

const PESTANAS: Array<[PestanaSs, string]> = [
  ['fichas', 'Fichas'],
  ['datos', 'Datos'],
  ['pendientes', 'Antes de entregar'],
];

const RESULTADO = {
  basico: 'estudio básico',
  completo: 'hace falta el completo',
  pendiente: 'art. 4 sin decidir',
} as const;

const euros = (v: number) =>
  `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/**
 * Vista «Seguridad y salud» (dentro de «Anejos»): el estudio básico del art. 6
 * del RD 1627/1997 sacado del presupuesto. Las fichas de riesgos las proponen
 * las partidas y el técnico las marca, quita y edita; el art. 4 se justifica
 * con el PEC de la obra (docs/plan-seguridad-salud.md, E4).
 */
export function SeguridadView({
  compact,
  onGoPresupuesto,
}: {
  compact: boolean;
  onGoPresupuesto: () => void;
}) {
  const hayPartidas = useObraStore((s) =>
    Object.values(s.partidas).some((ps) => (ps ?? []).length > 0),
  );
  const iniciar = useObraStore((s) => s.iniciarEstudioSs);
  const e = useEntradaEss();
  const r = useEstudioSs(e);
  const [pestana, setPestana] = useState<PestanaSs>('fichas');

  if (!e || !r) {
    return (
      <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
        <div className={styles.page}>
          <h1 className={`${styles.title} ${styles.titleVacio}`}>Estudio de seguridad y salud</h1>
          <EmptyState
            actions={
              hayPartidas ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    iniciar();
                    useToastStore.getState().show('Estudio empezado: revisa las fichas propuestas');
                  }}
                >
                  Empezar el estudio
                </Button>
              ) : (
                <Button variant="primary" onClick={onGoPresupuesto}>
                  Ir al presupuesto
                </Button>
              )
            }
          >
            {hayPartidas ? (
              <p>
                El estudio básico con las fichas de riesgos de lo que tiene la obra, propuestas por sus partidas, y la
                justificación del art. 4 con el PEC. Tú marcas, quitas y editas.
              </p>
            ) : (
              <p>Las fichas de riesgos salen de las partidas del presupuesto, y esta obra aún no tiene ninguna.</p>
            )}
          </EmptyState>
        </div>
      </div>
    );
  }

  const nFichas = seleccionDeFichas(r.propuestas, e.datos.seleccion).filter(
    (f) => f.marcada,
  ).length;
  return (
    <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
      <div className={styles.page}>
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>Estudio de seguridad y salud</h1>
          </div>
          <div className={styles.totals}>
            <div
              className={styles.total}
              title="Resultado de los cuatro supuestos del art. 4.1 del RD 1627/1997"
            >
              <span
                className={`mono ${styles.totalVal} ${r.art4.resultado === 'completo' ? styles.totalValFallo : ''}`}
              >
                {r.art4.resultado === 'basico'
                  ? 'Básico'
                  : r.art4.resultado === 'completo'
                    ? 'Completo'
                    : '—'}
              </span>
              <span className={styles.totalLbl}>{RESULTADO[r.art4.resultado]}</span>
            </div>
            {r.art4.pec && (
              <div className={styles.total}>
                <span className={`mono ${styles.totalVal}`}>{euros(r.art4.pec.pec)}</span>
                <span className={styles.totalLbl}>PEC (umbral 450.759,08 €)</span>
              </div>
            )}
            <div className={styles.total}>
              <span className={`mono ${styles.totalVal}`}>{nFichas}</span>
              <span className={styles.totalLbl}>fichas en el estudio</span>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon="download"
              disabled={r.art4.resultado === 'completo'}
              title={
                r.art4.resultado === 'completo'
                  ? 'Se da un supuesto del art. 4.1: hace falta el estudio completo, que la app aún no redacta'
                  : r.pendientes.length
                    ? `Sale con ${r.pendientes.length} pendiente${r.pendientes.length === 1 ? '' : 's'} marcado${r.pendientes.length === 1 ? '' : 's'}`
                    : undefined
              }
              onClick={() => {
                exportDocxEss(hoyIso()).catch(() =>
                  useToastStore
                    .getState()
                    .show('No se pudo generar el Word. Recarga la página.', undefined, {
                      tone: 'error',
                    }),
                );
              }}
            >
              Exportar Word
            </Button>
          </div>
        </div>

        <Tabs
          size="sm"
          className={styles.tabs}
          ariaLabel="Partes del estudio"
          items={PESTANAS.map(([k, label]) => ({
            id: k,
            label,
            count: k === 'pendientes' && r.pendientes.length > 0 ? r.pendientes.length : undefined,
            countTone: 'warn',
          }))}
          value={pestana}
          onChange={setPestana}
        />

        {pestana === 'fichas' && <Fichas r={r} datos={e.datos} />}
        {pestana === 'datos' && <DatosSs e={e} />}
        {pestana === 'pendientes' && <PendientesSs r={r} onIr={setPestana} />}
      </div>
    </div>
  );
}
