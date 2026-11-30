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
import { useEffect, useState } from 'react';
import { Button, EditableText, Icon, Popover } from '../../components';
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

  const guardar = (cerrar: () => void) => {
    const p = onGuardarNueva(nombre);
    setProblema(p);
    if (!p) {
      setNombre('');
      cerrar();
    }
  };
  const n = zonas.length;

  return (
    <Popover
      label="Zonas de la página"
      align="end"
      open={abierto}
      // Mientras se escribe el nombre de la zona recién pinchada, un clic en el
      // plano no la tira; Escape sí, y la cancela.
      cerrarFuera={!nombrando}
      onOpenChange={(v, motivo) => {
        setAbierto(v);
        if (!v && motivo === 'escape' && (nombrando || marcando)) onCancelar();
      }}
      trigger={({ props }) => (
        <button
          type="button"
          className={`tcol ${styles.tool} ${styles.toolAncha} ${marcando || nombrando ? styles.toolOn : n ? styles.toolMarcada : ''}`}
          {...props}
          aria-label={n ? `Zonas: ${n} en esta página` : 'Zonas'}
          title={
            marcando
              ? 'Pincha las dos esquinas de la zona (Esc cancela)'
              : n
                ? `Zonas con nombre de esta página (${n})`
                : 'Zonas con nombre: «Vivienda A», «Nave norte»'
          }
        >
          <Icon name="squareDashed" size={16} />
          {n > 0 && <span className={styles.toolCuenta}>{n}</span>}
        </button>
      )}
    >
      {(cerrar) => (
        <div className={styles.capasPop}>
          {nombrando ? (
            <form
              className={styles.zonaNueva}
              onSubmit={(e) => {
                e.preventDefault();
                guardar(cerrar);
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
                data-autofocus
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
                <Button type="submit" size="sm" variant="primary" disabled={!nombre.trim()}>
                  Guardar
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    onCancelar();
                    cerrar();
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          ) : copiar ? (
            <form
              className={styles.zonaNueva}
              onSubmit={(e) => {
                e.preventDefault();
                const p = onCopiar([...copiar].sort((a, b) => a - b));
                setProblema(p);
                if (!p) cerrar();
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
                <Button type="submit" size="sm" variant="primary" disabled={!copiar.size}>
                  Copiar
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setCopiar(null);
                    setProblema(null);
                  }}
                >
                  Cancelar
                </Button>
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
                        onCommit={(v) => {
                          if (v.trim() && v.trim() !== z.nombre) setProblema(onRenombrar(z, v));
                        }}
                      />
                    )}
                    {!soloLectura && (
                      <Button
                        size="sm"
                        variant="text"
                        icon="trash"
                        aria-label={`Quitar la zona ${z.nombre}`}
                        title="Quitar la zona (las medidas hechas con ella no cambian)"
                        onClick={() => onQuitar(z)}
                      />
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
                    <Button size="sm" onClick={onCancelar}>
                      Dejar de marcar
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      icon="plus"
                      onClick={() => {
                        onMarcar();
                        cerrar();
                      }}
                    >
                      Marcar una zona
                    </Button>
                  )}
                  {!marcando && n > 0 && destinos.length > 0 && (
                    <Button
                      size="sm"
                      title={`Marca las mismas zonas en otra ${hoja} del plano`}
                      onClick={() => {
                        setProblema(null);
                        setCopiar(new Set());
                      }}
                    >
                      Copiar a otra {hoja}…
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Popover>
  );
}
