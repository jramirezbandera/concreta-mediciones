/* ===========================================================================
   RevisionBanda — el modo de revisión (C2): las líneas que propuso el agente,
   una a una, cada una en su plano.

   Para cada propuesta se abre su partida y, si el dibujo con el que se midió
   está adjunto, se va a su hoja y se encuadra lo que contó. El técnico la da
   por buena, la quita o pasa a la siguiente. Dar por buenas varias a la vez es
   un solo paso de Deshacer.

   Va fuera del visor (que se monta de nuevo al cambiar de plano): la revisión
   sigue aunque la siguiente línea sea de otro dibujo, o de uno que no está.
   =========================================================================== */
import { useEffect, useMemo, useRef } from 'react';
import { Icon } from '../../components';
import { describirConsulta } from '../../core/cadConsulta';
import { fmtNum } from '../../core/money';
import { useSessionStore } from '../../persist';
import { useObraStore, useToastStore } from '../../store';
import { deleteLines } from '../../store/medLineOps';
import { textoResultado } from '../../store/motivos';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { hojaDeOrigen, planoDeOrigen } from './cadMarcas';
import { otraPropuesta, propuestasPendientes } from './queMedir';
import styles from './Planos.module.css';

export function RevisionBanda() {
  const chapters = useObraStore((s) => s.chapters);
  const partidas = useObraStore((s) => s.partidas);
  const planos = useObraStore((s) => s.planos);
  const readonly = useSessionStore((s) => s.readonly);
  const actual = usePlanoUiStore((s) => s.revision?.actual ?? null);
  const setRevision = usePlanoUiStore((s) => s.setRevision);
  const enHojas = usePlanoUiStore((s) => s.enHojas);
  const pagina = usePlanoUiStore((s) => s.pagina);
  const aceptarRef = useRef<HTMLButtonElement>(null);

  const lista = useMemo(() => propuestasPendientes(chapters, partidas), [chapters, partidas]);
  // Si la línea ya no está por revisar (se decidió en el presupuesto, o un
  // Deshacer), se sigue con la primera que quede.
  const hallada = lista.findIndex((x) => x.lineId === actual);
  const i = hallada >= 0 ? hallada : 0;
  const p = lista[i] ?? null;
  const plano = p ? planoDeOrigen(p.origen, planos) : null;

  useEffect(() => {
    if (p) {
      if (p.lineId !== actual) setRevision({ actual: p.lineId });
      return;
    }
    setRevision(null);
    useToastStore.getState().show('Revisión terminada: no quedan líneas propuestas.');
  }, [p, actual, setRevision]);

  // Cada propuesta, en su partida y en su plano.
  const lineId = p?.lineId ?? null;
  useEffect(() => {
    if (!p) return;
    useObraStore.getState().revealPartida(p.partida.id, p.chapterId, p.partida.sub ?? null);
    usePlanoUiStore.getState().pedirAlVisor('mirar'); // revisar es mirar: sin herramienta armada
    if (plano)
      usePlanoUiStore.getState().pedirDestacar({
        planoId: plano.id,
        pagina: Math.min(hojaDeOrigen(p.origen), plano.paginas),
        formaId: p.origen.medicionId,
        lineId: p.lineId,
      });
    aceptarRef.current?.focus();
    // Solo al cambiar de línea: lo demás (la partida, el plano) es de esa línea.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineId]);

  if (!p) return null;

  /** Tras decidir `ids`: a la siguiente que quede (o a la anterior, si era la última). */
  const pasar = (ids: readonly string[]) => {
    const menos = new Set(ids);
    setRevision({
      actual: otraPropuesta(lista, p.lineId, 1, menos) ?? otraPropuesta(lista, p.lineId, -1, menos),
    });
  };
  const aceptar = (ids: string[]) => {
    const st = useObraStore.getState();
    const r = st.acceptCadPropuestas({ lineIds: ids, expect: { docToken: st.docToken } });
    if (!r.ids.length) {
      useToastStore.getState().show(textoResultado(r));
      return;
    }
    if (ids.length > 1) useToastStore.getState().show(`${r.ids.length} líneas dadas por buenas.`);
    pasar(ids);
  };
  const quitar = () => {
    const menos = new Set([p.lineId]);
    const otra = otraPropuesta(lista, p.lineId, 1, menos) ?? otraPropuesta(lista, p.lineId, -1, menos);
    deleteLines(p.partida.id, [p.lineId], { toast: true });
    // Si estaba certificada se pregunta antes de borrar: entonces sigue ahí, y
    // la cola se pone al día sola cuando se decida.
    const sigue = Object.values(useObraStore.getState().partidas).some((ps) =>
      ps.some((x) => x.med.some((l) => l.id === p.lineId)),
    );
    if (!sigue) setRevision({ actual: otra });
  };
  const dePartida = lista.filter((x) => x.partida.id === p.partida.id).map((x) => x.lineId);
  const anterior = otraPropuesta(lista, p.lineId, -1);
  const siguiente = otraPropuesta(lista, p.lineId, 1);

  return (
    <div className={styles.revision} role="region" aria-label="Revisión de las líneas propuestas">
      <div className={styles.revisionTexto}>
        <span className={`${styles.chip} ${styles.qmPorRevisar}`}>
          Revisando {i + 1} de {lista.length}
        </span>
        <span className={styles.revisionLinea} data-revision-linea={p.lineId}>
          <span className="mono">{p.partida.pos}</span> {p.partida.title || 'Sin título'} · línea {p.n}
          {p.linea.comment ? ` · ${p.linea.comment}` : ''} ·{' '}
          <strong className="mono">
            {fmtNum(p.parcial)} {p.partida.ud}
          </strong>
        </span>
        <span className={styles.pistas}>
          {describirConsulta(p.origen.consulta)}
          {plano ? '' : ` · adjunta «${p.origen.plano.nombre}» en Planos para verla en el dibujo`}
        </span>
        {plano && enHojas?.lineId === p.lineId && (
          <span className={styles.revisionHojas} data-revision-hojas>
            Está en {enHojas.hojas.length} hojas:
            {enHojas.hojas.map((h) => (
              <button
                key={h.pagina}
                type="button"
                className={`${styles.chip} ${h.pagina === pagina ? styles.revisionHojaActual : ''}`}
                aria-pressed={h.pagina === pagina}
                title={`Ver lo de la hoja ${h.pagina}`}
                onClick={() => usePlanoUiStore.getState().setPagina(h.pagina)}
              >
                Hoja {h.pagina} · {h.n}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className={styles.revisionAcciones}>
        <button
          type="button"
          className={`tcol icon-btn ${styles.cabIcono}`}
          aria-label="Propuesta anterior"
          title="Anterior"
          disabled={!anterior}
          onClick={() => setRevision({ actual: anterior })}
        >
          <Icon name="chevronLeft" size={15} />
        </button>
        <button
          type="button"
          className={`tcol icon-btn ${styles.cabIcono}`}
          aria-label="Propuesta siguiente"
          title="Siguiente, sin decidir esta"
          disabled={!siguiente}
          onClick={() => setRevision({ actual: siguiente })}
        >
          <Icon name="chevron" size={15} />
        </button>
        <button type="button" className={`${styles.btn} ${styles.btnPeligro}`} disabled={readonly} onClick={quitar}>
          Quitar
        </button>
        <button
          ref={aceptarRef}
          type="button"
          className={`${styles.btn} ${styles.btnPrimario}`}
          disabled={readonly}
          onClick={() => aceptar([p.lineId])}
        >
          Dar por buena
        </button>
        {dePartida.length > 1 && (
          <button type="button" className={styles.btn} disabled={readonly} onClick={() => aceptar(dePartida)}>
            Las {dePartida.length} de la partida
          </button>
        )}
        {lista.length > dePartida.length && (
          <button
            type="button"
            className={styles.btn}
            disabled={readonly}
            onClick={() => aceptar(lista.map((x) => x.lineId))}
          >
            Las {lista.length} que quedan
          </button>
        )}
        <button
          type="button"
          className={`tcol icon-btn ${styles.cabIcono}`}
          aria-label="Salir de la revisión"
          title="Salir de la revisión"
          onClick={() => setRevision(null)}
        >
          <Icon name="x" size={15} />
        </button>
      </div>
    </div>
  );
}
