import styles from './Bar.module.css';

export interface BarProps {
  /** Porcentaje 0–100 (se clampa a [2, 100]). */
  pct: number;
  /** Resalta en color de acento; si no, color atenuado. */
  active?: boolean;
  height?: number;
}

/** Barra de proporción lineal (peso de partida / % PEM). */
export function Bar({ pct, active = false, height = 4 }: BarProps) {
  return (
    <div className={styles.track} style={{ height }}>
      {/* Relleno a ancho completo desplazado (scaleX deformaría el extremo redondeado). */}
      <div
        className={`${styles.fill} ${active ? styles.active : ''}`}
        style={{ transform: `translateX(${Math.max(2, Math.min(100, pct)) - 100}%)` }}
      />
    </div>
  );
}
