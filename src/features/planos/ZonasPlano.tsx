/* ===========================================================================
   ZonasPlano — las zonas con nombre de la página, en el visor (v17).
   (docs/plan-medicion-agentica-planos.md §3.4, punto 3)

   Un botón de la barra con cuántas zonas tiene la página y un popover:

     · la lista de sus zonas, con el nombre editable y la papelera;
     · «Marcar una zona»: se pinchan dos esquinas en el plano y, después, se
       escribe su nombre aquí mismo (el visor avisa con `nombrando`).

   Las zonas son de la obra (`store/zonasSlice`): las marca el técnico aquí o
   el agente con su operación `zona`, y se ven igual. Este componente solo
   pinta y llama; el rectángulo lo pincha el visor, que sabe pasar de la
   página al dibujo.
   =========================================================================== */
import { useEffect, useRef, useState } from 'react';
import { EditableText, Icon } from '../../components';
import type { Zona } from '../../core/zonas';
import styles from './Planos.module.css';

export function ZonasPlano({
  zonas,
  marcando,
  nombrando,
  soloLectura,
  onMarcar,
  onCancelar,
  onGuardarNueva,
  onRenombrar,
  onQuitar,
  destinos,
  deHojas,
  onCopiar,
}: {
  /** Las otras páginas del plano, a las que se pueden copiar las zonas de esta. */
  destinos: readonly { n: number; titulo: string }[];
  /** Un dibujo CAD: sus páginas se llaman hojas. */
  deHojas: boolean;
  /** Copia las zonas de esta página a esas; devuelve el problema, si lo hay. */
  onCopiar: (paginas: number[]) => string | null;
  /** Las de esta página. */
  zonas: readonly Zona[];
  /** Se están pinchando las esquinas en el plano. */
  marcando: boolean;
  /** El rectángulo ya está: falta su nombre. */
  nombrando: boolean;
  soloLectura: boolean;
  onMarcar: () => void;
  onCancelar: () => void;
  /** Guarda la zona pinchada con este nombre; devuelve el problema, si lo hay. */
  onGuardarNueva: (nombre: string) => string | null;
  onRenombrar: (z: Zona, nombre: string) => string | null;
  onQuitar: (z: Zona) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [problema, setProblema] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  /** Copiar a otras hojas: las elegidas. `null` = no se está copiando. */
  const [copiar, setCopiar] = useState<ReadonlySet<number> | null>(null);
  const hoja = deHojas ? 'hoja' : 'página';
  useEffect(() => {
    if (!abierto) setCopiar(null);
  }, [abierto]);

  // Al acabar de pinchar, el popover se abre para pedir el nombre.
  useEffect(() => {
    if (nombrando) {
      setAbierto(true);
      setCopiar(null);
      setNombre('');
      setProblema(null);
    }
  }, [nombrando]);

  useEffect(() => {
    if (!abierto || nombrando) return;
    const fuera = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto, nombrando]);

  const guardar = () => {
    const p = onGuardarNueva(nombre);
    setProblema(p);
    if (!p) {
      setNombre('');
      setAbierto(false);
    }
  };
  const n = zonas.length;

  return (
    <span ref={ref} className={styles.capasWrap}>
      <button
        type="button"
        className={`tcol ${styles.tool} ${styles.toolAncha} ${marcando || nombrando ? styles.toolOn : n ? styles.toolMarcada : ''}`}
        aria-expanded={abierto}
        aria-label={n ? `Zonas: ${n} en esta página` : 'Zonas'}
        title={
          marcando
            ? 'Pincha las dos esquinas de la zona (Esc cancela)'
            : n
              ? `Zonas con nombre de esta página (${n})`
              : 'Zonas con nombre: «Vivienda A», «Nave norte»'
        }
        onClick={() => setAbierto((x) => !x)}
      >
        <Icon name="squareDashed" size={16} />
        {n > 0 && <span className={styles.toolCuenta}>{n}</span>}
      </button>
      {abierto && (
        <div
          className={styles.capasPop}
          role="dialog"
          aria-label="Zonas de la página"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              if (nombrando || marcando) onCancelar();
              setAbierto(false);
            }
          }}
        >
          {nombrando ? (
            <form
              className={styles.zonaNueva}
              onSubmit={(e) => {
                e.preventDefault();
                guardar();
              }}
            >
              <label className={styles.zonaRotulo} htmlFor="zona-nombre">
                Nombre de la zona
              </label>
              <input
                id="zona-nombre"
                className={styles.capasFiltro}
                value={nombre}
                placeholder="Vivienda A, Nave norte…"
                autoFocus
                onChange={(e) => {
                  setNombre(e.target.value);
                  setProblema(null);
                }}
              />
              {problema && (
                <p className={styles.zonaProblema} role="alert">
                  {problema}
                </p>
              )}
              <div className={styles.capasAcciones}>
                <button type="submit" className={styles.capasBtn} disabled={!nombre.trim()}>
                  Guardar
                </button>
                <button
                  type="button"
                  className={styles.capasBtn}
                  onClick={() => {
                    onCancelar();
                    setAbierto(false);
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : copiar ? (
            <form
              className={styles.zonaNueva}
              onSubmit={(e) => {
                e.preventDefault();
                const p = onCopiar([...copiar].sort((a, b) => a - b));
                setProblema(p);
                if (!p) setAbierto(false);
              }}
            >
              <span className={styles.zonaRotulo} id="zonas-copiar">
                Copiar {n === 1 ? `la zona «${zonas[0]!.nombre}»` : `las ${n} zonas`} a…
              </span>
              <ul className={styles.capasLista} aria-labelledby="zonas-copiar">
                {destinos.map((d) => (
                  <li key={d.n}>
                    <label className={styles.capasFila}>
                      <input
                        type="checkbox"
                        checked={copiar.has(d.n)}
                        onChange={(e) => {
                          const s = new Set(copiar);
                          if (e.target.checked) s.add(d.n);
                          else s.delete(d.n);
                          setCopiar(s);
                          setProblema(null);
                        }}
                      />
                      <span className={styles.capasNombre} title={d.titulo}>
                        {deHojas ? 'Hoja' : 'Página'} {d.n}
                        {d.titulo ? ` · ${d.titulo}` : ''}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {problema && (
                <p className={styles.zonaProblema} role="alert">
                  {problema}
                </p>
              )}
              <div className={styles.capasAcciones}>
                <button type="submit" className={styles.capasBtn} disabled={!copiar.size}>
                  Copiar
                </button>
                <button
                  type="button"
                  className={styles.capasBtn}
                  onClick={() => {
                    setCopiar(null);
                    setProblema(null);
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <>
              <ul className={styles.capasLista} aria-label="Zonas">
                {zonas.map((z) => (
                  <li key={z.id} className={styles.capasFila} data-zona-id={z.id}>
                    {soloLectura ? (
                      <span className={styles.capasNombre}>{z.nombre}</span>
                    ) : (
                      <EditableText
                        value={z.nombre}
                        ariaLabel={`Nombre de la zona ${z.nombre}`}
                        style={{ flex: 1, minWidth: 0 }}
                        onCommit={(v) => {
                          if (v.trim() && v.trim() !== z.nombre) setProblema(onRenombrar(z, v));
                        }}
                      />
                    )}
                    {!soloLectura && (
                      <button
                        type="button"
                        className={`tcol ${styles.zonaQuitar}`}
                        aria-label={`Quitar la zona ${z.nombre}`}
                        title="Quitar la zona (las medidas hechas con ella no cambian)"
                        onClick={() => onQuitar(z)}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    )}
                  </li>
                ))}
                {n === 0 && (
                  <li className={styles.capasVacio}>
                    Esta página no tiene zonas. Sirven para repartir lo medido («Vivienda A», «Nave
                    norte») y salen en el comentario de cada medida.
                  </li>
                )}
              </ul>
              {problema && (
                <p className={styles.zonaProblema} role="alert">
                  {problema}
                </p>
              )}
              {!soloLectura && (
                <div className={styles.capasAcciones}>
                  {marcando ? (
                    <button type="button" className={styles.capasBtn} onClick={onCancelar}>
                      Dejar de marcar
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.capasBtn}
                      onClick={() => {
                        onMarcar();
                        setAbierto(false);
                      }}
                    >
                      <Icon name="plus" size={12} /> Marcar una zona
                    </button>
                  )}
                  {!marcando && n > 0 && destinos.length > 0 && (
                    <button
                      type="button"
                      className={styles.capasBtn}
                      title={`Marca las mismas zonas en otra ${hoja} del plano`}
                      onClick={() => {
                        setProblema(null);
                        setCopiar(new Set());
                      }}
                    >
                      Copiar a otra {hoja}…
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </span>
  );
}
