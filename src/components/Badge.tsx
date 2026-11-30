import styles from './Badge.module.css';

/** Tipos de recurso del banco. (F1 lo centraliza en core/types.) */
export type ResourceType = 'MO' | 'MQ' | 'MAT' | '%CI';

const BADGE: Record<ResourceType, { label: string; cls: string | undefined }> = {
  MO: { label: 'MO', cls: styles.mo },
  MQ: { label: 'MQ', cls: styles.mq },
  MAT: { label: 'MAT', cls: styles.mat },
  '%CI': { label: '%CI', cls: styles.ci },
};

/**
 * Badge de tipo de recurso (Concreta: punto 5px + mono caps, fondo al 13%).
 * Clase global `.badge` para la forma; el color, por tipo, en `Badge.module.css`.
 */
export function Badge({ type }: { type: ResourceType }) {
  const b = BADGE[type] ?? BADGE['%CI'];
  return (
    <span className={`badge ${styles.tinta} ${b.cls}`}>
      <span className="dot" />
      {b.label}
    </span>
  );
}
