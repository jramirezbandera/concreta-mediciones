/* ===========================================================================
   importShared — componentes reutilizables del flujo de importación .bc3,
   compartidos por la vista a pantalla completa (ImportarView, REEMPLAZA la obra)
   y el modal del panel de Referencia (ReferenciaImportModal, AÑADE como obra de
   referencia). El estado/parseo vive en `useBc3Parse`; lo único que cambia entre
   superficies es la acción de confirmación y su copy.
   =========================================================================== */
import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components';
import { type Bc3ImportResult } from '../../core/bc3import';
import { fmtCents, fmtNum, fmtPct, toEur } from '../../core/money';
import { isTouchOnly } from '../../hooks/touchOnly';
import styles from './Importar.module.css';

/** Zona de soltar/elegir un .bc3 (con input file accesible). `disabled` la
 *  apaga de verdad (soltar, clic y teclado), no solo el dibujo; `title` y
 *  `accept` los cambia el modal de Referencia con una base oficial asociada. */
export function Bc3Dropzone({
  busy,
  onFile,
  disabled = false,
  title,
  accept = '.bc3',
}: {
  busy: boolean;
  onFile: (file: File | undefined) => void;
  disabled?: boolean;
  title?: string;
  accept?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // En táctil no hay nada que soltar: el gesto es tocar y elegir el fichero.
  const touch = isTouchOnly();
  return (
    <div
      className={`${styles.drop} ${over ? styles.over : ''} ${disabled ? styles.dropOff : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (disabled) {
          e.dataTransfer.dropEffect = 'none';
          return;
        }
        e.dataTransfer.dropEffect = 'copy';
        if (!over) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) onFile(e.dataTransfer.files?.[0]);
      }}
      onClick={() => {
        if (!disabled) inputRef.current?.click();
      }}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-label={title ?? 'Soltar o elegir un archivo .bc3'}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) inputRef.current?.click();
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        className={styles.fileInput}
        onChange={(e) => {
          if (!disabled) onFile(e.target.files?.[0] ?? undefined);
        }}
      />
      <Icon name={busy ? 'loader' : 'upload'} size={28} className={busy ? styles.spin : ''} />
      <div className={styles.dropTitle}>
        {busy ? 'Procesando…' : (title ?? (touch ? 'Elige un archivo .bc3' : 'Suelta el .bc3 aquí'))}
      </div>
      <div className={styles.dropHint}>
        {touch ? 'Toca para buscarlo en el dispositivo' : 'o haz clic para elegir un archivo'}
      </div>
    </div>
  );
}

/** Tarjeta de error de importación (mensaje + diagnósticos). */
export function Bc3ErrorCard({ error, diag }: { error: string; diag: string[] }) {
  return (
    <div className={`${styles.card} ${styles.errorCard}`}>
      <div className={styles.errorHead}>
        <Icon name="alert" size={16} /> No se pudo importar
      </div>
      <p className={styles.errorMsg}>{error}</p>
      {diag.length > 0 && (
        <ul className={styles.diagList}>
          {diag.slice(0, 8).map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Un dato del resumen de importación: rótulo encima y cifra debajo, sin caja.
 *  `total` es el PEM: el único a 600 (las demás cifras, a 500). */
function Stat({ label, value, total }: { label: string; value: string; total?: boolean }) {
  return (
    <div className={styles.stat}>
      <dt className={styles.statLabel}>{label}</dt>
      <dd className={`mono ${styles.statVal} ${total ? styles.statTotal : ''}`}>{value}</dd>
    </div>
  );
}

/** Resumen del .bc3 parseado (cabecera + stats + gate de PEM + avisos). El slot
 *  `children` es la fila de acción específica de cada superficie (o nada, si la
 *  acción vive en el pie de un modal). `enDialogo`: sin caja propia, porque el
 *  diálogo ya lo es (un solo nivel de caja).
 *
 *  El programa que generó el fichero se enseña tal como viene en su cabecera:
 *  es dato del fichero, no texto de la app (decisión del usuario, auditoría de
 *  UI, R6). */
export function Bc3ResultSummary({
  result,
  fileName,
  enDialogo,
  children,
}: {
  result: Bc3ImportResult;
  fileName: string;
  enDialogo?: boolean;
  children?: ReactNode;
}) {
  const r = result.report;
  const deltaEur = r.deltaCents != null ? toEur(r.deltaCents) : null;
  return (
    <div className={enDialogo ? styles.resultPlano : styles.card}>
      <div className={styles.resultHead}>
        <span className={styles.resultFile}>
          <Icon name="doc" size={15} /> {fileName}
        </span>
        <span className={styles.resultMeta}>
          {r.program ?? '—'} · {r.version ?? 'FIEBDC-3'} · {r.charset}
        </span>
      </div>

      <dl className={styles.stats}>
        <Stat label="Capítulos" value={String(r.chapters)} />
        <Stat label="Partidas" value={String(r.partidas)} />
        {/* Con medición: sin este contador, un archivo truncado que conserva las
            partidas pero pierde los ~M pasaba por bueno (auditoría C-03). */}
        <Stat label="Con medición" value={String(r.medVisible)} />
        <Stat label="Recursos" value={String(r.recursos)} />
        {/* El CI del ~K entra como línea «Costes indirectos» en cada partida
            (K queda en 1). Se muestra el % si lo hay. */}
        {r.ciPct > 0 ? (
          <Stat label="Costes indirectos" value={`${fmtPct(r.ciPct, 2)}`} />
        ) : (
          <Stat label="Coef. K" value={`×${fmtNum(r.coefK, 4)}`} />
        )}
        <Stat label="PEM" value={fmtCents(r.pemCents)} total />
        {r.rootPriceCents != null && <Stat label="PEM en el .bc3" value={fmtCents(r.rootPriceCents)} />}
      </dl>

      {deltaEur != null && (
        <div className={`${styles.gate} ${Math.abs(deltaEur) < 1 ? styles.ok : styles.warn}`}>
          <Icon name={Math.abs(deltaEur) < 1 ? 'check' : 'alert'} size={14} />
          {Math.abs(deltaEur) < 1
            ? `El PEM cuadra con el archivo (Δ ${fmtNum(deltaEur)} €, redondeo).`
            : `Desviación de PEM: ${fmtNum(deltaEur)} € — revisa el archivo.`}
        </div>
      )}

      {r.warnings.length > 0 && (
        <ul className={styles.warnList}>
          {r.warnings.map((w, i) => (
            <li key={i}>
              <Icon name="alert" size={12} /> {w}
            </li>
          ))}
        </ul>
      )}

      {children}
    </div>
  );
}
