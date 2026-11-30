import { Icon } from '../../components';
import { useImportPartidas } from './useImportPartidas';
import styles from './ImportPartidaButton.module.css';

/**
 * Botón «Importar partidas» (.bc3): camino accesible y descubrible para traer
 * partidas del Generador de Precios CYPE al capítulo activo (alternativa al
 * arrastrar los ficheros). Autocontenido: abre un selector MÚLTIPLE (CYPE baja
 * una partida por archivo, así que un capítulo son 10-15 descargas) y delega en
 * `importPartidasFromFiles` (toast + colisiones por el ConflictModal).
 */
export function ImportPartidaButton({ compact = false }: { compact?: boolean }) {
  const { elegir, input } = useImportPartidas();
  return (
    <>
      <button
        type="button"
        title="Importar partidas desde .bc3 (Generador de Precios CYPE, icono FIE BDC). Puedes elegir varios archivos a la vez."
        aria-label="Importar partidas desde .bc3"
        onClick={elegir}
        className={`t150 tcol ${styles.btn}`}
      >
        <Icon name="plus" size={compact ? 16 : 14} />
        {!compact && 'Importar partidas'}
      </button>
      {input}
    </>
  );
}
