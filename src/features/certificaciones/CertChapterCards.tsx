import { Fragment, useMemo } from 'react';
import { Icon } from '../../components';
import { certCalc, extrasCantidad, type CertSnapshot } from '../../core/certificacion';
import { groupsForFocus } from '../../core/grouping';
import { rollupByDepth } from '../../core/tree';
import { fmtNum, sumCents, toEur, type Cents } from '../../core/money';
import type { CertExtra, Chapter, Partida } from '../../core/types';
import { useObraStore, type CertMode } from '../../store';
import { CertCard, CertExtraCard } from './CertCard';
import styles from './Certificaciones.module.css';

type Data = Record<string, number>;

/** Lista de partidas certificables en FILAS de dos líneas (ancho útil < 480).
 *  Mismos grupos que la tabla, con los contradictorios y el alta al final del
 *  capítulo. */
export function CertChapterCards({
  chapter,
  partidas,
  curData,
  prevData,
  mode,
  coefK,
  snap,
  extras,
  prevExtras,
  focus,
}: {
  chapter: Chapter;
  partidas: Partida[];
  curData: Data;
  prevData: Data;
  mode: CertMode;
  coefK: number;
  snap?: CertSnapshot;
  extras: CertExtra[];
  prevExtras: CertExtra[];
  /** Id de sub activo: aísla su subárbol (navegación de obras grandes). */
  focus?: string | null;
}) {
  const addContradictorio = useObraStore((s) => s.addContradictorio);
  // Aislado a un sub: los contradictorios son del CAPÍTULO → ni filas ni alta.
  const subFocused = focus != null && focus !== chapter.id;
  // Grupos en pre-orden (N niveles) con subtotal ACUMULADO por cabecera; los
  // contenedores intermedios con descendientes certificables se conservan.
  const groups = useMemo(() => {
    const gs = groupsForFocus(chapter, partidas, focus);
    const certImporte = (p: Partida): Cents => {
      const k = certCalc(p, curData, prevData, coefK, snap);
      return mode === 'origen' ? k.aOrigen : k.estaCert;
    };
    const rollups = rollupByDepth(
      gs,
      gs.map((g) => sumCents(g.items.map(certImporte))),
    );
    const counts = rollupByDepth(
      gs,
      gs.map((g) => g.items.length),
    );
    return gs
      .map((g, i) => ({ ...g, rollup: rollups[i] ?? 0, n: counts[i] ?? 0 }))
      .filter((g) => g.n > 0);
  }, [chapter, partidas, curData, prevData, coefK, snap, mode, focus]);
  const chapExtras = subFocused ? [] : extras.filter((e) => e.chapterId === chapter.id);
  const prevCant = extrasCantidad(prevExtras);

  return (
    <div className={styles.filas}>
      {groups.map((g, gi) => (
        <Fragment key={g.sub?.id ?? `orphan-${gi}`}>
          {g.sub && (
            <div
              className={styles.filasSubHead}
              style={{ paddingLeft: `calc(var(--gutter-compact) + ${(g.depth - 1) * 14}px)` }}
            >
              <span className={`mono ${styles.filasSubCode}`}>{g.sub.code}</span>
              <span className={styles.filasSubTitle}>{g.sub.title}</span>
              <span className={`mono ${styles.filasSubImporte}`}>{fmtNum(toEur(g.rollup))}</span>
            </div>
          )}
          {g.items.map((p) => (
            <CertCard
              key={p.id}
              p={p}
              curData={curData}
              prevData={prevData}
              mode={mode}
              coefK={coefK}
              snap={snap}
            />
          ))}
        </Fragment>
      ))}
      {chapExtras.map((e) => (
        <CertExtraCard key={e.id} e={e} prevCantidad={prevCant[e.id] ?? 0} mode={mode} />
      ))}
      {!subFocused && (
        <button
          type="button"
          className={`tcol ${styles.addBtn} ${styles.filasAdd}`}
          onClick={() => addContradictorio(chapter.id)}
        >
          <Icon name="plus" size={13} /> Añadir precio contradictorio
        </button>
      )}
    </div>
  );
}
