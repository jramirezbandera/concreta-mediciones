import { useState } from 'react';
import { Button, EmptyState, Tabs } from '../../components';
import { fmtCents, fmtPct } from '../../core/money';
import { useObraStore, useToastStore } from '../../store';
import { exportDocxPcc } from '../exportar';
import { hoyIso } from '../residuos/formato';
import { DatosPlan } from './DatosPlan';
import { Estructura } from './Estructura';
import { ListaControl } from './ListaControl';
import { Pendientes, type PestanaPcc } from './Pendientes';
import { Plan } from './Plan';
import { usePlanCalidad } from './usePlanCalidad';
import { Valoracion } from './Valoracion';
import styles from '../residuos/Residuos.module.css';

const PESTANAS: Array<[PestanaPcc, string]> = [
  ['partidas', 'Partidas'],
  ['estructura', 'Estructura'],
  ['plan', 'Plan'],
  ['valoracion', 'Valoración'],
  ['datos', 'Datos'],
  ['pendientes', 'Antes de entregar'],
];

/**
 * Vista «Control de calidad» (dentro de «Anejos»): el plan de control del
 * proyecto de ejecución (CTE parte I, art. 6.1 y anejo I) sacado del
 * presupuesto. Partidas con su control (propuesto por las reglas, confirmado
 * por el usuario), la estructura por lotes, el plan por familia, su
 * valoración y lo que falta antes de entregar.
 */
export function CalidadView({ compact, onGoPresupuesto }: { compact: boolean; onGoPresupuesto: () => void }) {
  const datos = useObraStore((s) => s.planCalidad);
  const hayPartidas = useObraStore((s) => Object.values(s.partidas).some((ps) => (ps ?? []).length > 0));
  const iniciar = useObraStore((s) => s.iniciarPlanCalidad);
  const r = usePlanCalidad();
  const [pestana, setPestana] = useState<PestanaPcc>('partidas');
  const [abrir, setAbrir] = useState<string | null>(null);

  if (!datos || !r) {
    return (
      <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
        <div className={styles.page}>
          <h1 className={`${styles.title} ${styles.titleVacio}`}>Plan de control de calidad</h1>
          <EmptyState
            actions={
              hayPartidas ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    const n = iniciar();
                    useToastStore.getState().show(n ? `Plan empezado: ${n} partida${n === 1 ? '' : 's'} con propuesta para revisar` : 'Plan empezado');
                  }}
                >
                  Empezar el plan de control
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
                Cada partida recibe una propuesta de control de recepción, de ejecución y de obra terminada, con los lotes de la
                estructura y su valoración. Nada cuenta hasta que lo revisas.
              </p>
            ) : (
              <p>El plan sale de las partidas del presupuesto, y esta obra aún no tiene ninguna.</p>
            )}
          </EmptyState>
        </div>
      </div>
    );
  }

  const ir = (p: PestanaPcc, partidaId?: string) => {
    setPestana(p);
    if (partidaId) {
      setAbrir(partidaId);
      requestAnimationFrame(() => document.querySelector(`[data-partida-pcc="${partidaId}"]`)?.scrollIntoView?.({ block: 'center' }));
    }
  };
  const porRevisar = r.sinRevisar + r.revisar.length;
  // Con propuestas por revisar, la acción principal es confirmarlas: «Exportar
  // Word» va en secundario hasta entonces (un solo azul por pantalla).

  return (
    <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
      <div className={styles.page}>
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>Plan de control de calidad</h1>
          </div>
          <div className={styles.totals}>
            <div className={styles.total} title={r.totalCompleto ? undefined : 'A algún ensayo le falta el precio: mira «Antes de entregar»'}>
              <span className={`mono ${styles.totalVal}`}>{r.valoracion.length ? fmtCents(r.total) : '—'}</span>
              <span className={styles.totalLbl}>{r.totalCompleto ? 'valoración' : 'valoración, faltan precios'}</span>
            </div>
            {r.porcentaje && (
              <div className={styles.total}>
                <span className={`mono ${styles.totalVal}`}>{fmtPct(r.porcentaje.valor, 2)}</span>
                <span className={styles.totalLbl}>del PEM</span>
              </div>
            )}
            {r.estructura.totales.amasadas > 0 && (
              <div className={styles.total}>
                <span className={`mono ${styles.totalVal}`}>{r.estructura.totales.amasadas}</span>
                <span className={styles.totalLbl}>amasadas a controlar</span>
              </div>
            )}
            {porRevisar > 0 && (
              <div className={styles.total}>
                <span className={`mono ${styles.totalVal}`}>{porRevisar}</span>
                <span className={styles.totalLbl}>por revisar</span>
              </div>
            )}
            <Button
              variant={porRevisar > 0 ? 'secondary' : 'primary'}
              size="sm"
              icon="download"
              title={r.pendientes.length ? `Sale con ${r.pendientes.length} pendiente${r.pendientes.length === 1 ? '' : 's'} marcado${r.pendientes.length === 1 ? '' : 's'}` : undefined}
              onClick={() => {
                exportDocxPcc(hoyIso()).catch(() => useToastStore.getState().show('No se pudo generar el Word. Recarga la página.', undefined, { tone: 'error' }));
              }}
            >
              Exportar Word
            </Button>
          </div>
        </div>

        <Tabs
          size="sm"
          className={styles.tabs}
          ariaLabel="Partes del plan"
          items={PESTANAS.map(([k, label]) => ({
            id: k,
            label,
            count: k === 'pendientes' && r.pendientes.length > 0 ? r.pendientes.length : undefined,
            countTone: 'warn',
          }))}
          value={pestana}
          onChange={setPestana}
        />

        {pestana === 'partidas' && <ListaControl abrir={abrir} onAbrir={setAbrir} />}
        {pestana === 'estructura' && <Estructura r={r} datos={datos} />}
        {pestana === 'plan' && <Plan r={r} datos={datos} />}
        {pestana === 'valoracion' && <Valoracion r={r} datos={datos} />}
        {pestana === 'datos' && <DatosPlan r={r} datos={datos} />}
        {pestana === 'pendientes' && <Pendientes r={r} onIr={ir} />}
      </div>
    </div>
  );
}
