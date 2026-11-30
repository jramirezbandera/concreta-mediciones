import { Icon } from '../../components/Icon';
import { useCopiaAccion } from './useCopiaAccion';
import styles from './CopiaRecordatorio.module.css';

/** El recordatorio en la barra superior (escritorio): un botón de icono. */
export function CopiaRecordatorio() {
  const a = useCopiaAccion();
  if (!a) return null;
  const label = `${a.texto}. ${a.conPlanos ? 'Descargar copia completa de la obra, con sus planos (.zip)' : 'Descargar copia .json de la obra'}`;
  return (
    <button
      type="button"
      onClick={a.copiar}
      title={label}
      aria-label={label}
      className={`tcol icon-btn ${styles.bar} ${a.vencida ? styles.dot : ''}`}
    >
      <Icon name="backup" size={16} />
    </button>
  );
}
