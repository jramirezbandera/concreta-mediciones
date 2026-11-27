/* ===========================================================================
   QueMedirPanel — «Qué medir» (C2): las partidas de la obra a un lado del
   plano, con su estado, para medir sin ir y venir al presupuesto.

   Al pinchar una fila se abre su partida (el visor enseña solo sus medidas) y,
   si está pendiente, queda armada su herramienta. Una fila con propuestas del
   agente lleva a revisarlas.
   =========================================================================== */
import { useMemo, useState } from 'react';
import { Icon } from '../../components';
import { fmtNum } from '../../core/money';
import type { PlanoMeta } from '../../core/types';
import { useObraStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import {
  cuentaQueMedir,
  filasQueMedir,
  filtrarQueMedir,
  type FilaQueMedir,
  type FiltroQueMedir,
} from './queMedir';
import styles from './Planos.module.css';

const TEXTO_ESTADO = { pendiente: 'pendiente', 'por-revisar': 'por revisar', medida: 'medida' } as const;

export function QueMedirPanel({
  plano,
  onRevisar,
  onCerrar,
}: {
  /** El plano abierto, o `null` en la lista de planos. */
  plano: PlanoMeta | null;
  /** Revisar las propuestas, empezando por las de una partida si se da. */
  onRevisar: (partidaId?: string) => void;
  onCerrar: () => void;
}) {
  const chapters = useObraStore((s) => s.chapters);
  const partidas = useObraStore((s) => s.partidas);
  const abierta = useObraStore((s) => s.openPartidaId);
  const [filtro, setFiltro] = useState<FiltroQueMedir>('todas');
  const [busca, setBusca] = useState('');

  const grupos = useMemo(() => filasQueMedir(chapters, partidas, plano), [chapters, partidas, plano]);
  const cuenta = useMemo(() => cuentaQueMedir(grupos), [grupos]);
  const vistos = useMemo(() => filtrarQueMedir(grupos, filtro, busca), [grupos, filtro, busca]);

  function elegir(f: FilaQueMedir) {
    useObraStore.getState().revealPartida(f.partida.id, f.chapterId, f.partida.sub ?? null);
    if (!plano) return;
    const ui = usePlanoUiStore.getState();
    ui.usarPartida(plano.id, f.partida.id);
    // El visor, que conoce la página y su escala, arma la herramienta de la partida.
    ui.pedirAlVisor('medir');
  }

  const pestana = (id: FiltroQueMedir, texto: string, n: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={filtro === id}
      className={`${styles.qmPestana} ${filtro === id ? styles.qmPestanaOn : ''}`}
      onClick={() => setFiltro(id)}
    >
      {texto} <span className="mono">{n}</span>
    </button>
  );

  return (
    <aside className={styles.queMedir} aria-label="Qué medir">
      <div className={styles.qmCabecera}>
        <strong>Qué medir</strong>
        <span className={styles.toolFill} />
        <button type="button" className={`tcol icon-btn ${styles.cabIcono}`} aria-label="Cerrar «Qué medir»" onClick={onCerrar}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className={styles.qmFiltros} role="tablist" aria-label="Qué partidas se ven">
        {pestana('todas', 'Todas', cuenta.total)}
        {pestana('pendientes', 'Pendientes', cuenta.pendientes)}
        {pestana('por-revisar', 'Por revisar', cuenta.porRevisar)}
      </div>
      <div className={styles.buscador}>
        <Icon name="search" size={14} />
        <input
          value={busca}
          placeholder="Buscar partida"
          aria-label="Buscar partida en «Qué medir»"
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>
      {cuenta.propuestas > 0 && (
        <button type="button" className={`${styles.btn} ${styles.qmRevisar}`} onClick={() => onRevisar()}>
          Revisar {cuenta.propuestas === 1 ? 'la línea propuesta' : `las ${cuenta.propuestas} líneas propuestas`}
        </button>
      )}
      <div className={styles.qmLista}>
        {vistos.map((g) => (
          <section key={g.chapter.id} aria-label={`${g.chapter.code} ${g.chapter.title}`}>
            <h3 className={`sec-head ${styles.qmCapitulo}`}>
              {g.chapter.code} {g.chapter.title}
            </h3>
            <ul className={styles.qmFilas}>
              {g.filas.map((f) => (
                <li key={f.partida.id} className={`${styles.qmFila} ${f.partida.id === abierta ? styles.qmFilaOn : ''}`}>
                  <button
                    type="button"
                    className={`tcol ${styles.qmPartida}`}
                    aria-current={f.partida.id === abierta ? 'true' : undefined}
                    title={`${f.partida.pos} ${f.partida.title}`}
                    onClick={() => elegir(f)}
                  >
                    <span className={`mono ${styles.opcionPos}`}>{f.partida.pos}</span>
                    <span className={styles.qmTitulo}>{f.partida.title || 'Sin título'}</span>
                    <span className={`mono ${styles.qmCantidad}`}>
                      {f.estado === 'pendiente' ? '—' : `${fmtNum(f.cantidad)} ${f.partida.ud}`}
                    </span>
                  </button>
                  {f.estado === 'por-revisar' ? (
                    <button
                      type="button"
                      className={`${styles.chip} ${styles.qmEstado} ${styles.qmPorRevisar}`}
                      title="Revisar en el plano las líneas que propuso Claude"
                      onClick={() => onRevisar(f.partida.id)}
                    >
                      {f.propuestas} por revisar
                    </button>
                  ) : (
                    <span
                      className={`${styles.chip} ${styles.qmEstado} ${f.estado === 'medida' ? styles.qmMedida : styles.chipNeutro}`}
                      title={
                        f.estado === 'medida'
                          ? f.dePlano
                            ? `${f.dePlano} de sus ${f.lineas} líneas salen de un plano${f.enPlano ? ` (${f.enPlano} de este)` : ''}`
                            : 'Medida a mano: ninguna línea sale de un plano'
                          : 'Sin medir'
                      }
                    >
                      {TEXTO_ESTADO[f.estado]}
                      {f.estado === 'medida' && !f.dePlano ? ' a mano' : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {vistos.length === 0 && (
          <p className={styles.popVacio}>
            {cuenta.total === 0
              ? 'La obra no tiene partidas todavía.'
              : busca.trim()
                ? `Ninguna partida con «${busca.trim()}».`
                : filtro === 'pendientes'
                  ? 'No queda ninguna partida pendiente.'
                  : 'No hay propuestas por revisar.'}
          </p>
        )}
      </div>
    </aside>
  );
}
