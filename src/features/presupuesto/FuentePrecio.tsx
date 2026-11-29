/* ===========================================================================
   presupuesto/FuentePrecio — de dónde sale el precio de una partida (B4).
   ---------------------------------------------------------------------------
   · `FuenteChip`: el distintivo de la fila («BASE», «ADAPTADA», «OFERTA»,
     «A MANO»). No sale en un precio de descompuesto propio (ya lo dice el color
     de la cifra) ni en uno a mano que no dice de dónde: el presupuesto de quien
     teclea todos sus precios no se llena de etiquetas.
   · `FuentePrecioPie`: la línea del panel de justificación. Dice la fuente y,
     si el precio es a mano o de una oferta, deja escribir de dónde sale. Si el
     precio está fijado, ofrece sacarlo otra vez del descompuesto.
   La clasificación es del dominio (`core/precioFuente`); aquí solo se pinta.
   =========================================================================== */
import { EditableText, Icon } from '../../components';
import { precioCuadraDescompuesto } from '../../core/banco';
import {
  TOPE_DE,
  fuenteDePrecio,
  textoFuente,
  type Fuente,
  type FuenteDada,
} from '../../core/precioFuente';
import type { Partida } from '../../core/types';
import { useObraStore } from '../../store';
import styles from './Presupuesto.module.css';

const ROTULO: Partial<Record<Fuente, string>> = {
  base: 'BASE',
  adaptada: 'ADAPTADA',
  oferta: 'OFERTA',
  mano: 'A MANO',
};

/** El color de cada fuente: la base, neutra; lo que hay que mirar, en ámbar. */
const COLOR: Partial<Record<Fuente, string>> = {
  base: 'var(--state-neutral)',
  adaptada: 'var(--state-mq)',
  oferta: 'var(--state-mat)',
  mano: 'var(--state-warn)',
};

export function FuenteChip({ p, small = false }: { p: Partida; small?: boolean }) {
  const banco = useObraStore((s) => s.recursos);
  const f = fuenteDePrecio(p, banco);
  const rotulo = ROTULO[f.tipo];
  if (!rotulo || (f.tipo === 'mano' && !f.de)) return null;
  const color = COLOR[f.tipo]!;
  return (
    <span
      data-fuente={f.tipo}
      title={`Precio: ${textoFuente(f)}`}
      style={{
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        padding: small ? '1px 5px' : '1px 6px',
        borderRadius: 20,
        fontSize: small ? 9 : 9.5,
        fontWeight: 600,
        letterSpacing: '.04em',
        whiteSpace: 'nowrap',
        background: `color-mix(in srgb, ${color} 16%, transparent)`,
        color,
      }}
    >
      {rotulo}
    </span>
  );
}

export function FuentePrecioPie({ p, chapterId }: { p: Partida; chapterId: string }) {
  const banco = useObraStore((s) => s.recursos);
  const setPrecioFuente = useObraStore((s) => s.setPrecioFuente);
  const seguirDescompuesto = useObraStore((s) => s.seguirDescompuesto);
  const f = fuenteDePrecio(p, banco);
  if (f.tipo === 'sin-precio') return null;
  const dada = f.tipo === 'mano' || f.tipo === 'oferta';
  const fijado = p.items.length > 0 && !precioCuadraDescompuesto(p, banco);
  const poner = (tipo: FuenteDada, de: string | undefined) =>
    setPrecioFuente(chapterId, p.id, {
      tipo,
      ...(de?.trim() ? { de: de.trim().slice(0, TOPE_DE) } : {}),
    });

  return (
    <div className={styles.jFuente}>
      <span className={`caps ${styles.jFootLabel}`}>De dónde sale el precio</span>
      {dada ? (
        <>
          <select
            className={styles.jFuenteSel}
            aria-label="Tipo de fuente del precio"
            value={f.tipo}
            onChange={(e) => poner(e.target.value as FuenteDada, f.de)}
          >
            <option value="mano">A mano</option>
            <option value="oferta">Oferta</option>
          </select>
          <EditableText
            value={f.de ?? ''}
            ariaLabel="De dónde sale el precio"
            placeholder={
              f.tipo === 'oferta'
                ? 'Qué oferta: empresa y fecha…'
                : 'Quién lo ha dado, o de dónde sale…'
            }
            style={{ fontSize: 12.5, color: 'var(--text-secondary)', flex: 1, minWidth: 120 }}
            onCommit={(v) => poner(f.tipo as FuenteDada, v)}
          />
        </>
      ) : (
        <span className={styles.jFuenteTxt}>{textoFuente(f)}</span>
      )}
      {fijado && (
        <button
          type="button"
          className={`tcol ${styles.jFuenteBtn}`}
          title="El precio de la partida vuelve a ser la suma de su descompuesto"
          onClick={() => seguirDescompuesto(chapterId, p.id)}
        >
          <Icon name="check" size={12} /> Sacar el precio del descompuesto
        </button>
      )}
    </div>
  );
}
