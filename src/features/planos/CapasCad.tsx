/* ===========================================================================
   CapasCad — encender y apagar las capas de un dibujo CAD en el visor (C1).

   Un botón de la barra de herramientas con el número de capas ocultas y un
   `Popover` (la primitiva: Escape, clic fuera, hoja en móvil) con la lista: un buscador (un proyecto trae más de cien capas),
   «Todas» y «Ninguna», y una casilla por capa con sus entidades. Lo que está
   oculto no se pinta; no cambia nada de la obra.
   =========================================================================== */
import { useMemo, useState } from 'react';
import { Button, Icon, Popover } from '../../components';
import type { CapaCad } from './cadTipos';
import styles from './Planos.module.css';

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function CapasCad({
  capas,
  ocultas,
  onCambio,
}: {
  capas: readonly CapaCad[];
  ocultas: ReadonlySet<string>;
  onCambio: (ocultas: Set<string>) => void;
}) {
  const [filtro, setFiltro] = useState('');

  const vistas = useMemo(() => {
    const f = sinAcentos(filtro.trim());
    const orden = [...capas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return f ? orden.filter((c) => sinAcentos(c.nombre).includes(f)) : orden;
  }, [capas, filtro]);

  const cambiar = (nombre: string, ver: boolean) => {
    const s = new Set(ocultas);
    if (ver) s.delete(nombre);
    else s.add(nombre);
    onCambio(s);
  };
  /** «Todas» y «Ninguna» van sobre lo que se ve en la lista (lo filtrado). */
  const todas = (ver: boolean) => {
    const s = new Set(ocultas);
    for (const c of vistas) {
      if (ver) s.delete(c.nombre);
      else s.add(c.nombre);
    }
    onCambio(s);
  };
  const n = ocultas.size;

  return (
    <Popover
      label="Capas del dibujo"
      align="end"
      onOpenChange={(v) => !v && setFiltro('')}
      trigger={({ props }) => (
        <button
          type="button"
          className={`tcol ${styles.tool} ${styles.toolAncha} ${n ? styles.toolMarcada : ''}`}
          {...props}
          aria-label={n ? `Capas: ${n} ocultas` : 'Capas'}
          title={n ? `Capas del dibujo (${n} ocultas)` : 'Capas del dibujo'}
        >
          <Icon name="layers" size={16} />
          {n > 0 && <span className={styles.toolCuenta}>{n}</span>}
        </button>
      )}
    >
      {() => (
        <div className={styles.capasPop}>
          <input
            type="search"
            className={styles.capasFiltro}
            placeholder={`Buscar entre ${capas.length} capas`}
            aria-label="Buscar capa"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            data-autofocus
          />
          <div className={styles.capasAcciones}>
            <Button size="sm" onClick={() => todas(true)}>
              Todas
            </Button>
            <Button size="sm" onClick={() => todas(false)}>
              Ninguna
            </Button>
            <span className={styles.capasCuenta}>
              {vistas.length === capas.length ? '' : `${vistas.length} de ${capas.length}`}
            </span>
          </div>
          <ul className={styles.capasLista}>
            {vistas.map((c) => (
              <li key={c.nombre}>
                <label className={styles.capasFila}>
                  <input
                    type="checkbox"
                    checked={!ocultas.has(c.nombre)}
                    onChange={(e) => cambiar(c.nombre, e.target.checked)}
                  />
                  <span className={styles.capasNombre}>{c.nombre}</span>
                  <span className={styles.capasN}>{c.entidades}</span>
                </label>
              </li>
            ))}
            {vistas.length === 0 && <li className={styles.capasVacio}>Ninguna capa con ese nombre.</li>}
          </ul>
        </div>
      )}
    </Popover>
  );
}
