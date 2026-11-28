/* ===========================================================================
   presupuesto/MedDerivada — la línea que sale de otra partida, en la app.
   (docs/plan-medicion-agentica-planos.md §7.2, «las mediciones derivadas»)

   · `MedDerivadaBtn`: el botón del pie de la medición, «Línea de otra partida»,
     y su diálogo: se busca la partida, se escribe cuánto por cada unidad suya
     y se ve lo que va a dar antes de añadirla.
   · `MedOrigenDerivada`: el marcador de la línea (el mismo botón que el de las
     líneas medidas en un plano). Dice de qué partida sale y con qué factor,
     lleva a ella y deja desvincularla. Si la partida ya no está, o es un
     círculo, lo dice: la línea se queda con sus números.

   La regla (qué casillas, los ciclos, ponerla al día) es de `core/medDerivada`
   y del store; aquí solo se pinta y se llama.
   =========================================================================== */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Modal } from '../../components';
import { buildSearchIndex, searchPartidas } from '../../core/buscar';
import { evalEsExpr } from '../../core/expresion';
import {
  estadoDerivada,
  origenDerivadaLegible,
  prepararDerivada,
  type OrigenDerivada,
} from '../../core/medDerivada';
import { lineParcial, partidaCantidad } from '../../core/medicion';
import { fmtNum } from '../../core/money';
import { cifra } from '../../core/planoGeom';
import { findPartidaById } from '../../core/tree';
import type { MedLine, Partida } from '../../core/types';
import { useSessionStore } from '../../persist';
import { useObraStore, useToastStore } from '../../store';
import { textoResultado } from '../../store/motivos';
import propios from './MedDerivada.module.css';
import styles from './Presupuesto.module.css';

/** Resultados que enseña el buscador del diálogo. */
const TOPE = 8;

const cantidadTxt = (p: Partida) => `${fmtNum(partidaCantidad(p))} ${p.ud || 'ud'}`;

/* ---- crear una ------------------------------------------------------------- */

export function MedDerivadaBtn({
  p,
  chapterId,
  compact = false,
}: {
  p: Partida;
  chapterId: string;
  compact?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        title="Una línea que vale tantas veces la cantidad de otra partida, y que cambia con ella"
        className={`tcol ${styles.medAddBtn}`}
        onClick={() => setAbierto(true)}
      >
        <Icon name="split" size={14} /> {compact ? 'De otra partida' : 'Línea de otra partida'}
      </button>
      {abierto && (
        <Dialogo p={p} chapterId={chapterId} compact={compact} onClose={() => setAbierto(false)} />
      )}
    </>
  );
}

function Dialogo({
  p,
  chapterId,
  compact,
  onClose,
}: {
  p: Partida;
  chapterId: string;
  compact: boolean;
  onClose: () => void;
}) {
  const chapters = useObraStore((s) => s.chapters);
  const partidas = useObraStore((s) => s.partidas);
  const [q, setQ] = useState('');
  const [fuenteId, setFuenteId] = useState<string | null>(null);
  const [factorTxt, setFactorTxt] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const factorRef = useRef<HTMLInputElement>(null);

  const dq = useDeferredValue(q);
  const buscando = dq.trim().length >= 2;
  const indice = useMemo(
    () => (buscando ? buildSearchIndex(chapters, partidas) : []),
    [buscando, chapters, partidas],
  );
  const hits = useMemo(
    () =>
      searchPartidas(indice, dq, TOPE + 1)
        .hits.filter((h) => h.p.id !== p.id)
        .slice(0, TOPE),
    [indice, dq, p.id],
  );

  const fuente = fuenteId ? findPartidaById(partidas, fuenteId)?.partida : undefined;
  const factor = evalEsExpr(factorTxt);
  const preparada =
    fuente && factor !== null
      ? prepararDerivada({ partidas, destinoId: p.id, fuenteId: fuente.id, factor })
      : null;

  useEffect(() => {
    if (fuenteId) factorRef.current?.select();
  }, [fuenteId]);

  const anadir = () => {
    if (!fuente || factor === null) return;
    const r = useObraStore
      .getState()
      .addDerivadaLine(chapterId, p.id, { partida: fuente.id, factor });
    if (!r.ok) {
      setError(r.mensaje);
      return;
    }
    useToastStore
      .getState()
      .show(`Línea añadida: sigue a la partida ${fuente.pos} ${fuente.title}`.trim());
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Línea de otra partida"
      subtitle={`En ${p.pos} ${p.title}`.trim()}
      icon="split"
      compact={compact}
      closeOnOverlay={false}
      footer={
        <>
          <button type="button" className={`tcol ${propios.cancelar}`} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={propios.anadir}
            disabled={!preparada?.ok}
            onClick={anadir}
          >
            Añadir línea
          </button>
        </>
      }
    >
      <div className={propios.cuerpo}>
        {!fuente ? (
          <>
            <label className={propios.rotulo} htmlFor="derivada-buscar">
              De qué partida sale
            </label>
            <div className={propios.buscar}>
              <Icon name="search" size={14} />
              <input
                id="derivada-buscar"
                className={propios.input}
                value={q}
                placeholder="Busca por número, código o título…"
                autoComplete="off"
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <ul className={propios.lista} aria-label="Partidas encontradas">
              {hits.map((h) => (
                <li key={h.p.id}>
                  <button
                    type="button"
                    className={`tcol ${propios.opcion}`}
                    onClick={() => {
                      setFuenteId(h.p.id);
                      setError(null);
                    }}
                  >
                    <span className={`mono ${propios.pos}`}>{h.p.pos}</span>
                    <span className={propios.titulo}>{h.p.title || '(sin título)'}</span>
                    <span className={`mono ${propios.cant}`}>{cantidadTxt(h.p)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {buscando && hits.length === 0 && (
              <p className={propios.vacio}>Ninguna partida con ese texto.</p>
            )}
            {!buscando && (
              <p className={propios.vacio}>
                La línea valdrá tantas veces la cantidad de esa partida, y cambiará con ella: 8 m de
                cable por luminaria, una caja por mecanismo.
              </p>
            )}
          </>
        ) : (
          <>
            <div className={propios.rotulo}>De qué partida sale</div>
            <div className={propios.elegida}>
              <span className={`mono ${propios.pos}`}>{fuente.pos}</span>
              <span className={propios.titulo}>{fuente.title || '(sin título)'}</span>
              <span className={`mono ${propios.cant}`}>{cantidadTxt(fuente)}</span>
              <button
                type="button"
                className={`tcol ${propios.cambiar}`}
                onClick={() => setFuenteId(null)}
              >
                Cambiar
              </button>
            </div>
            <label className={propios.rotulo} htmlFor="derivada-factor">
              Cuánto por cada {fuente.ud || 'ud'}
            </label>
            <div className={propios.factorFila}>
              <input
                id="derivada-factor"
                ref={factorRef}
                className={`mono ${propios.factor}`}
                value={factorTxt}
                inputMode="decimal"
                autoComplete="off"
                onChange={(e) => {
                  setFactorTxt(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && preparada?.ok) anadir();
                }}
              />
              <span className={propios.ud}>
                {p.ud || 'ud'} por {fuente.ud || 'ud'}
              </span>
            </div>
            {preparada?.ok && (
              <p className={`mono ${propios.sale}`} data-derivada-sale="">
                {cantidadTxt(fuente)} × {cifra(preparada.linea.origen.factor)} ={' '}
                <b>
                  {fmtNum(lineParcial(preparada.linea))} {p.ud || 'ud'}
                </b>
              </p>
            )}
            {(error ?? (preparada && !preparada.ok ? preparada.mensaje : null)) && (
              <p className={propios.error} role="alert">
                {error ?? (preparada && !preparada.ok ? preparada.mensaje : '')}
              </p>
            )}
            {factor === null && factorTxt.trim() !== '' && (
              <p className={propios.error} role="alert">
                Eso no es un número.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/* ---- el marcador ----------------------------------------------------------- */

const ESTADO = {
  'al-dia': 'sale de otra partida',
  desfasada: 'sale de otra partida',
  'sin-partida': 'salía de una partida que ya no está',
  ciclo: 'sale de una partida que sale de esta',
} as const;

export function MedOrigenDerivada({
  line,
  numero,
  chip = false,
}: {
  line: MedLine;
  numero: number;
  chip?: boolean;
}) {
  const readonly = useSessionStore((s) => s.readonly);
  const partidas = useObraStore((s) => s.partidas);
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

  const o = line.origen;
  if (!origenDerivadaLegible(o)) return null;
  const hit = findPartidaById(partidas, o.partida);
  const fuente = hit?.partida;
  // La partida de esta línea: hace falta para saber si cierra un círculo.
  const mia = Object.values(partidas)
    .flat()
    .find((x) => x.med.some((l) => l.id === line.id));
  const estado = mia
    ? estadoDerivada(partidas, mia.id, line as MedLine & { origen: OrigenDerivada })
    : 'al-dia';
  const rota = estado === 'sin-partida' || estado === 'ciclo';
  const titulo = `Línea ${numero}: ${ESTADO[estado]}. De dónde sale`;

  const ir = () => {
    if (!hit || !fuente) return;
    setAbierto(false);
    useObraStore.getState().revealPartida(fuente.id, hit.chapterId, fuente.sub ?? null);
  };
  const desvincular = () => {
    setAbierto(false);
    const st = useObraStore.getState();
    const r = st.unlinkLineOrigen({
      lineId: line.id,
      expect: {
        docToken: st.docToken,
        valores: { uds: line.uds, largo: line.largo, ancho: line.ancho, alto: line.alto },
      },
    });
    if (r.ids.length)
      useToastStore.getState().show(`Línea ${numero} desvinculada: conserva sus números`);
    else useToastStore.getState().show(textoResultado(r), undefined, { tone: 'error' });
  };

  return (
    <span ref={ref} className={styles.origenWrap}>
      <button
        type="button"
        tabIndex={-1}
        data-derivada={estado}
        className={`tcol mono ${chip ? styles.origenChip : styles.origenBtn} ${rota ? styles.origenRetocada : ''}`}
        title={titulo}
        aria-label={titulo}
        aria-expanded={abierto}
        onClick={() => setAbierto((x) => !x)}
      >
        {numero}
        <span aria-hidden="true">{rota ? '!' : '×'}</span>
      </button>
      {abierto && (
        <div
          className={styles.origenPop}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setAbierto(false);
            }
          }}
        >
          <div className={styles.origenPopTit}>
            <Icon name="split" size={14} />
            {fuente ? `${fuente.pos} ${fuente.title || '(sin título)'}` : 'Otra partida'}
          </div>
          {fuente && (
            <div className={styles.origenPopMeta}>
              {cantidadTxt(fuente)} × {cifra(o.factor)}
            </div>
          )}
          {estado === 'sin-partida' && (
            <p className={styles.origenPopAviso}>
              La partida de la que salía ya no está. La línea conserva sus números, pero nadie los
              pone al día.
            </p>
          )}
          {estado === 'ciclo' && (
            <p className={styles.origenPopAviso}>
              Esa partida sale, a su vez, de esta: es un círculo y no se calcula. Desvincula una de
              las dos.
            </p>
          )}
          {!rota && (
            <p className={styles.origenPopTexto}>
              Cambia sola cuando cambia la cantidad de esa partida. Para otro factor, escríbelo en
              su casilla.
            </p>
          )}
          {(fuente || !readonly) && (
            <div className={styles.origenPopBtns}>
              {fuente && (
                <button type="button" className={styles.origenPopBtn} onClick={ir}>
                  Ir a la partida
                </button>
              )}
              {!readonly && (
                <button type="button" className={styles.origenPopBtn} onClick={desvincular}>
                  Desvincular
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
