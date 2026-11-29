/* ===========================================================================
   QueMedirPanel — «Qué medir» (C2): las partidas de la obra a un lado del
   plano, con su estado, para medir sin ir y venir al presupuesto.

   Al pinchar una fila se abre su partida (el visor enseña solo sus medidas) y,
   si está pendiente, queda armada su herramienta. Una fila con propuestas del
   agente lleva a revisarlas.

   Si la obra tiene plan de medición (B3), bajo cada partida van sus filas: lo
   del plano que la mide y cómo está. Aquí es donde el técnico las APRUEBA, que
   es lo que deja medirlas; «comprobada» y «no cuadra» los pone el motor.
   =========================================================================== */
import { useMemo, useState } from 'react';
import { Icon } from '../../components';
import { fmtNum } from '../../core/money';
import {
  TEXTO_ESTADO_FILA,
  cuentaPlan,
  resumenFila,
  type ResumenFila,
} from '../../core/planMedicion';
import type { PlanoMeta } from '../../core/types';
import { useSessionStore } from '../../persist';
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

const TEXTO_ESTADO = {
  pendiente: 'pendiente',
  'por-revisar': 'por revisar',
  medida: 'medida',
} as const;

const TEXTO_DESGLOSE = {
  hoja: 'una línea por hoja',
  elemento: 'una línea por elemento',
  zona: 'una línea por zona',
  rotulo: 'una línea por rótulo (circuito)',
} as const;

const cifra = (r: ResumenFila, v: number) => `${r.unidad === 'ud' ? v : fmtNum(v)} ${r.unidad}`;

/** Una fila del plan de medición: lo del plano que mide la partida, y cómo está. */
function FilaDelPlan({ r, soloVer }: { r: ResumenFila; soloVer: boolean }) {
  const f = r.fila;
  const c = f.comprobacion;
  const aprobar = () => {
    const st = useObraStore.getState();
    st.aprobarFilasPlan({ ids: [f.id], aprobada: true, expect: { docToken: st.docToken } });
  };
  const detalle = [
    r.consulta,
    f.plano.nombre,
    f.criterio,
    r.estado === 'no-cuadra' && c
      ? `${cifra(r, c.medido)} por la consulta y ${cifra(r, c.otro)} por ${c.metodo}`
      : null,
    r.estado === 'comprobada' && c ? `comprobada con ${c.metodo}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={styles.qmFilaPlan} data-fila-plan={f.id} title={detalle}>
      <span className={styles.qmPlanTexto}>
        <span className={styles.qmPlanQue}>{f.que || r.consulta}</span>
        <span className={styles.qmPlanMide}>
          {r.consulta}
          {f.desglose && f.desglose !== 'total' ? ` · ${TEXTO_DESGLOSE[f.desglose]}` : ''}
          {r.lineas
            ? ` · ${cifra(r, r.medido)}`
            : f.aprox !== undefined
              ? ` · unas ${cifra(r, f.aprox)}`
              : ''}
        </span>
        {/* Lo que decidió el técnico, a la vista: es lo que aprueba. */}
        {f.criterio && <span className={styles.qmPlanCriterio}>{f.criterio}</span>}
      </span>
      {r.estado === 'sin-aprobar' ? (
        <button
          type="button"
          className={`${styles.chip} ${styles.qmEstado} ${styles.qmAprobar}`}
          disabled={soloVer}
          title="Aprobar esta fila: sin aprobar, Claude no puede medirla"
          onClick={aprobar}
        >
          Aprobar
        </button>
      ) : (
        <span
          className={`${styles.chip} ${styles.qmEstado} ${
            r.estado === 'comprobada'
              ? styles.qmMedida
              : r.estado === 'no-cuadra'
                ? styles.qmNoCuadra
                : r.estado === 'medida'
                  ? styles.chipAccent
                  : styles.chipNeutro
          }`}
        >
          {TEXTO_ESTADO_FILA[r.estado]}
        </span>
      )}
      <button
        type="button"
        className={`tcol icon-btn ${styles.qmQuitar}`}
        aria-label={`Quitar del plan «${f.que || r.consulta}»`}
        title="Quitar esta fila del plan (sus líneas medidas se quedan)"
        disabled={soloVer}
        onClick={() => useObraStore.getState().quitarFilaPlan(f.id)}
      >
        <Icon name="x" size={12} />
      </button>
    </li>
  );
}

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
  const plan = useObraStore((s) => s.planMedicion);
  const soloVer = useSessionStore((s) => s.readonly);
  const [filtro, setFiltro] = useState<FiltroQueMedir>('todas');
  const [busca, setBusca] = useState('');

  const grupos = useMemo(
    () => filasQueMedir(chapters, partidas, plano),
    [chapters, partidas, plano],
  );
  const cuenta = useMemo(() => cuentaQueMedir(grupos), [grupos]);
  const vistos = useMemo(() => filtrarQueMedir(grupos, filtro, busca), [grupos, filtro, busca]);
  // El plan de medición: sus filas, cada una bajo su partida.
  const resumenes = useMemo(
    () => (plan?.filas ?? []).map((f) => resumenFila(f, partidas)),
    [plan, partidas],
  );
  const cuentaDelPlan = useMemo(() => cuentaPlan(resumenes), [resumenes]);
  const delPlan = useMemo(() => {
    const por = new Map<string, ResumenFila[]>();
    for (const r of resumenes)
      if (r.partida) por.set(r.partida.id, [...(por.get(r.partida.id) ?? []), r]);
    return por;
  }, [resumenes]);
  const sinPartida = resumenes.filter((r) => !r.partida);
  const sinAprobar = resumenes.filter((r) => r.estado === 'sin-aprobar').map((r) => r.fila.id);
  const aprobarTodas = () => {
    const st = useObraStore.getState();
    st.aprobarFilasPlan({ ids: sinAprobar, aprobada: true, expect: { docToken: st.docToken } });
  };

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
        <button
          type="button"
          className={`tcol icon-btn ${styles.cabIcono}`}
          aria-label="Cerrar «Qué medir»"
          onClick={onCerrar}
        >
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
        <button
          type="button"
          className={`${styles.btn} ${styles.qmRevisar}`}
          onClick={() => onRevisar()}
        >
          Revisar{' '}
          {cuenta.propuestas === 1
            ? 'la línea propuesta'
            : `las ${cuenta.propuestas} líneas propuestas`}
        </button>
      )}
      {resumenes.length > 0 && (
        <div className={styles.qmPlanResumen} data-plan-resumen="">
          <span>
            Plan de medición: {resumenes.length} {resumenes.length === 1 ? 'fila' : 'filas'}
            {cuentaDelPlan.comprobadas ? ` · ${cuentaDelPlan.comprobadas} comprobadas` : ''}
            {cuentaDelPlan.noCuadran ? ` · ${cuentaDelPlan.noCuadran} no cuadran` : ''}
          </span>
          {sinAprobar.length > 0 && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimario}`}
              disabled={soloVer}
              onClick={aprobarTodas}
            >
              Aprobar {sinAprobar.length === 1 ? 'la fila' : `las ${sinAprobar.length} filas`} sin
              aprobar
            </button>
          )}
        </div>
      )}
      <div className={styles.qmLista}>
        {sinPartida.length > 0 && (
          <section aria-label="Filas del plan sin partida">
            <h3 className={`sec-head ${styles.qmCapitulo}`}>Del plan, sin partida</h3>
            <ul className={styles.qmPlan}>
              {sinPartida.map((r) => (
                <FilaDelPlan key={r.fila.id} r={r} soloVer={soloVer} />
              ))}
            </ul>
          </section>
        )}
        {vistos.map((g) => (
          <section key={g.chapter.id} aria-label={`${g.chapter.code} ${g.chapter.title}`}>
            <h3 className={`sec-head ${styles.qmCapitulo}`}>
              {g.chapter.code} {g.chapter.title}
            </h3>
            <ul className={styles.qmFilas}>
              {g.filas.map((f) => (
                <li key={f.partida.id} className={styles.qmItem}>
                  <div
                    className={`${styles.qmFila} ${f.partida.id === abierta ? styles.qmFilaOn : ''}`}
                  >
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
                  </div>
                  {delPlan.has(f.partida.id) && (
                    <ul
                      className={styles.qmPlan}
                      aria-label={`Lo que mide la partida ${f.partida.pos} en el plan`}
                    >
                      {delPlan.get(f.partida.id)!.map((r) => (
                        <FilaDelPlan key={r.fila.id} r={r} soloVer={soloVer} />
                      ))}
                    </ul>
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
