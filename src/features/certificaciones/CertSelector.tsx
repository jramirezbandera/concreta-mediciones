import { Icon, Menu, type MenuEntry } from '../../components';
import { certSnapshotOf, certTotals, prevDataOf } from '../../core/certificacion';
import { fmtCents, fmtNum } from '../../core/money';
import { useObraStore } from '../../store';
import styles from './Certificaciones.module.css';

/** Selector de certificación: histórico (con % y líquido) + "Nueva certificación". */
export function CertSelector() {
  const certs = useObraStore((s) => s.certs);
  const curCert = useObraStore((s) => s.curCert);
  const partidas = useObraStore((s) => s.partidas);
  const rates = useObraStore((s) => s.rates);
  const setCurCert = useObraStore((s) => s.setCurCert);
  const addCert = useObraStore((s) => s.addCert);

  const flat = Object.values(partidas).flat();
  const cur = certs[curCert];

  const historico: MenuEntry[] = certs.map((c, i) => {
    // Cada cert del histórico se valora con SU snapshot (F7.0) y con sus
    // contradictorios (antes faltaban → el líquido no cuadraba con la vista).
    const tot = certTotals(
      flat,
      c.data,
      prevDataOf(certs, i),
      rates,
      c.retencion,
      rates.coefK,
      c.extras ?? [],
      certs[i - 1]?.extras ?? [],
      certSnapshotOf(c, rates.coefK),
      c.ajustes ?? [],
      c.cerradas,
    );
    return {
      id: c.id,
      label: `Certificación nº ${c.num}`,
      detail: `${c.period || 'sin periodo'} · ${fmtNum(tot.pctGlobal, 0)} % ejecutado${c.emitidaAt ? ' · emitida' : ''}`,
      hint: fmtCents(tot.liquido),
      selected: i === curCert,
      onSelect: () => setCurCert(i),
    };
  });

  return (
    <Menu
      label="Certificaciones"
      minWidth={300}
      items={[
        ...historico,
        { type: 'separator' },
        { id: 'nueva', label: 'Nueva certificación', icon: 'plus', onSelect: () => addCert() },
      ]}
      trigger={({ props }) => (
        <button type="button" {...props} className={`tcol ${styles.selBtn}`}>
          <Icon name="clipboardCheck" size={15} style={{ color: 'var(--text-secondary)' }} />
          Certificación nº {cur?.num ?? '—'}
          <Icon name="chevronDown" size={14} style={{ color: 'var(--text-disabled)' }} />
        </button>
      )}
    />
  );
}
