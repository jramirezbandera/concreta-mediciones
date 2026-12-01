import { useState } from 'react';
import { Button, EmptyState, Tabs } from '../../components';
import { fmtNum } from '../../core/money';
import { useObraStore, useToastStore } from '../../store';
import { exportDocxRcd } from '../exportar';
import { hoyIso } from './formato';
import { DatosEstudio } from './DatosEstudio';
import { Estimacion } from './Estimacion';
import { ListaPartidas } from './ListaPartidas';
import { Pendientes, type PestanaRcd } from './Pendientes';
import { useEstudioRcd } from './useEstudioRcd';
import styles from './Residuos.module.css';

const PESTANAS: Array<[PestanaRcd, string]> = [
  ['partidas', 'Partidas'],
  ['estimacion', 'Estimación'],
  ['datos', 'Datos'],
  ['pendientes', 'Antes de entregar'],
];

/**
 * Vista «Residuos»: el estudio de gestión de residuos de construcción y
 * demolición (RD 105/2008, art. 4.1 a) sacado del presupuesto. Partidas con su
 * residuo (propuesto por las reglas o el banco, confirmado por el usuario), la
 * estimación por código y lo demás del estudio, y lo que falta antes de entregar.
 */
export function ResiduosView({ compact, onGoPresupuesto }: { compact: boolean; onGoPresupuesto: () => void }) {
  const datos = useObraStore((s) => s.estudioRcd);
  const hayPartidas = useObraStore((s) => Object.values(s.partidas).some((ps) => (ps ?? []).length > 0));
  const iniciar = useObraStore((s) => s.iniciarEstudioRcd);
  const r = useEstudioRcd();
  const [pestana, setPestana] = useState<PestanaRcd>('partidas');
  const [abrir, setAbrir] = useState<string | null>(null);

  if (!datos || !r) {
    return (
      <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
        <div className={styles.page}>
          <h1 className={`${styles.title} ${styles.titleVacio}`}>Estudio de gestión de residuos</h1>
          <EmptyState
            actions={
              hayPartidas ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    const n = iniciar();
                    useToastStore.getState().show(n ? `Estudio empezado: ${n} partida${n === 1 ? '' : 's'} con propuesta para revisar` : 'Estudio empezado');
                  }}
                >
                  Empezar el estudio
                </Button>
              ) : (
                <>
                  <Button
                    variant="primary"
                    onClick={() => {
                      iniciar();
                      setPestana('datos');
                      useToastStore.getState().show('Estudio empezado con ECO-eficiencia: pon la superficie construida');
                    }}
                  >
                    Estimar con los m² construidos
                  </Button>
                  <Button onClick={onGoPresupuesto}>Ir al presupuesto</Button>
                </>
              )
            }
          >
            {hayPartidas ? (
              <p>
                Las toneladas y los m³ de cada residuo, con su código LER, salen de las partidas del presupuesto. Las
                demoliciones reciben una propuesta que revisas una a una; el resto del estudio del RD 105/2008 se rellena aquí.
              </p>
            ) : (
              <p>
                Sin partidas medidas, como en un proyecto básico, el estudio se estima con los m² construidos y los ratios de
                ECO-eficiencia. Con presupuesto, sale de sus partidas.
              </p>
            )}
          </EmptyState>
        </div>
      </div>
    );
  }

  const ir = (p: PestanaRcd, partidaId?: string) => {
    setPestana(p);
    if (partidaId) {
      setAbrir(partidaId);
      requestAnimationFrame(() => document.querySelector(`[data-partida-rcd="${partidaId}"]`)?.scrollIntoView?.({ block: 'center' }));
    }
  };

  // Con propuestas sin revisar, la acción principal es confirmarlas (en «Partidas»):
  // un solo azul por pantalla, así que exportar pasa a secundario hasta entonces.
  const hayPorRevisar = r.pendientes.some((x) => x.id === 'sin-revisar' || x.id.startsWith('revisar:'));

  return (
    <div className={`fadeUp ${styles.view} ${compact ? styles.compact : ''}`}>
      <div className={styles.page}>
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>Estudio de gestión de residuos</h1>
          </div>
          <div className={styles.totals}>
            <div className={styles.total}>
              <span className={`mono ${styles.totalVal}`}>{fmtNum(r.totales.t, 2)} t</span>
              <span className={styles.totalLbl}>de residuos</span>
            </div>
            {/* Sin los m³ de algún residuo el total no se conoce: «—», no la suma de los demás. */}
            <div
              className={styles.total}
              title={r.totales.m3Aparente == null ? 'A algún residuo le falta un dato: mira «Antes de entregar»' : undefined}
            >
              <span className={`mono ${styles.totalVal}`}>
                {r.totales.m3Aparente == null ? '—' : fmtNum(r.totales.m3Aparente, 2)} m³
              </span>
              <span className={styles.totalLbl}>aparentes</span>
            </div>
            {r.totales.peligrososT > 0 && (
              <div className={styles.total}>
                <span className={`mono ${styles.totalVal}`}>{fmtNum(r.totales.peligrososT, 3)} t</span>
                <span className={styles.totalLbl}>peligrosos</span>
              </div>
            )}
            <Button
              variant={hayPorRevisar ? 'secondary' : 'primary'}
              size="sm"
              icon="download"
              title={r.pendientes.length ? `Sale con ${r.pendientes.length} pendiente${r.pendientes.length === 1 ? '' : 's'} marcado${r.pendientes.length === 1 ? '' : 's'}` : undefined}
              onClick={() => {
                exportDocxRcd(hoyIso()).catch(() => useToastStore.getState().show('No se pudo generar el Word. Recarga la página.', undefined, { tone: 'error' }));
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

        {pestana === 'partidas' && <ListaPartidas abrir={abrir} onAbrir={setAbrir} />}
        {pestana === 'estimacion' && <Estimacion r={r} datos={datos} />}
        {pestana === 'datos' && <DatosEstudio datos={datos} />}
        {pestana === 'pendientes' && <Pendientes r={r} onIr={ir} />}
      </div>
    </div>
  );
}
