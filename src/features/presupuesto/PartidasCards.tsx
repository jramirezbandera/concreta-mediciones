import { Fragment, useMemo } from 'react';
import { Icon } from '../../components';
import { partidaImporte } from '../../core/medicion';
import { fmtNum, sumCents, toEur } from '../../core/money';
import type { Chapter, Partida } from '../../core/types';
import { groupsForFocus } from '../../core/grouping';
import { rollupByDepth } from '../../core/tree';
import { usePartidaClipboard } from '../../hooks/usePartidaClipboard';
import { useObraStore } from '../../store';
import { PartidaCard } from './PartidaCard';
import styles from './Presupuesto.module.css';

/** Lista de partidas en FILAS de dos líneas (ancho útil < 480). Mismos grupos
 *  que la tabla. No hay barra de peso, así que no necesita el total del capítulo.
 *
 *  Alta de partidas (auditoría de UI, 3.2): un «+» en la cabecera de cada
 *  subcapítulo y una fila de texto al final de la lista, como en la tabla; ya
 *  no hay un bloque de borde discontinuo bajo cada grupo. */
export function PartidasCards({
  chapter,
  partidas,
  focus,
}: {
  chapter: Chapter;
  partidas: Partida[];
  /** Id de sub activo: aísla su subárbol (navegación de obras grandes). */
  focus?: string | null;
}) {
  const coefK = useObraStore((s) => s.rates.coefK);
  const addPartida = useObraStore((s) => s.addPartida);
  const { hasClip, paste } = usePartidaClipboard();
  const groups = useMemo(
    () => groupsForFocus(chapter, partidas, focus),
    [chapter, partidas, focus],
  );
  // Subtotal ACUMULADO por cabecera (directas + descendientes), como la tabla.
  const rollups = rollupByDepth(
    groups,
    groups.map((g) => sumCents(g.items.map((p) => partidaImporte(p, coefK)))),
  );

  return (
    <div className={styles.filas}>
      {groups.map((g, gi) => {
        const subId = g.sub?.id ?? null;
        // Fila de texto «Añadir partida»: en el grupo sin cabecera (no tiene
        // «+») y al final de la lista.
        const addRow = !g.sub || gi === groups.length - 1;
        return (
          <Fragment key={g.sub?.id ?? `orphan-${gi}`}>
            {g.sub && (
              <div
                className={styles.filasSubHead}
                style={{ paddingLeft: `calc(var(--gutter-compact) + ${(g.depth - 1) * 14}px)` }}
              >
                <span className={`mono ${styles.filasSubCode}`}>{g.sub.code}</span>
                <span className={styles.filasSubTitle}>{g.sub.title}</span>
                <span className={`mono ${styles.filasSubImporte}`}>{fmtNum(toEur(rollups[gi] ?? 0))}</span>
                <button
                  type="button"
                  className={`tcol tap-target ${styles.filasSubAdd}`}
                  aria-label={`Añadir partida a ${g.sub.code}`}
                  title={`Añadir partida a ${g.sub.code}`}
                  onClick={() => addPartida(chapter.id, subId)}
                >
                  <Icon name="plus" size={15} />
                </button>
              </div>
            )}
            {/* En táctil no hay arrastre HTML5: reordenar va por «Subir/Bajar» del
                menú ⋮, que necesita saber si hay vecino arriba/abajo en el grupo. */}
            {g.items.map((p, i) => (
              <PartidaCard
                key={p.id}
                p={p}
                chapterId={chapter.id}
                canUp={i > 0}
                canDown={i < g.items.length - 1}
              />
            ))}
            {(addRow || hasClip) && (
              <div className={styles.filasBtns}>
                {addRow && (
                  <button
                    type="button"
                    className={`tcol add-partida ${styles.addBtn}`}
                    onClick={() => addPartida(chapter.id, subId)}
                  >
                    <Icon name="plus" size={13} /> Añadir partida{g.sub ? ` a ${g.sub.code}` : ''}
                  </button>
                )}
                {hasClip && (
                  <button
                    type="button"
                    title="Pegar la partida copiada aquí"
                    className={`tcol ${styles.pasteBtn}`}
                    onClick={() => paste({ chId: chapter.id, subId })}
                  >
                    <Icon name="paste" size={13} /> Pegar{g.sub ? ` en ${g.sub.code}` : ' aquí'}
                  </button>
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
