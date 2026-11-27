/* ===========================================================================
   CapasCad — encender y apagar las capas de un dibujo CAD en el visor (C1).

   Un botón de la barra de herramientas con el número de capas ocultas y un
   popover con la lista: un buscador (un proyecto trae más de cien capas),
   «Todas» y «Ninguna», y una casilla por capa con sus entidades. Lo que está
   oculto no se pinta; no cambia nada de la obra.
   =========================================================================== */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components';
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
  const [abierto, setAbierto] = useState(false);
  const [filtro, setFiltro] = useState('');
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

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
    <span ref={ref} className={styles.capasWrap}>
      <button
        type="button"
        className={`tcol ${styles.tool} ${styles.toolAncha} ${n ? styles.toolMarcada : ''}`}
        aria-expanded={abierto}
        aria-label={n ? `Capas: ${n} ocultas` : 'Capas'}
        title={n ? `Capas del dibujo (${n} ocultas)` : 'Capas del dibujo'}
        onClick={() => setAbierto((x) => !x)}
      >
        <Icon name="layers" size={16} />
        {n > 0 && <span className={styles.toolCuenta}>{n}</span>}
      </button>
      {abierto && (
        <div
          className={styles.capasPop}
          role="dialog"
          aria-label="Capas del dibujo"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setAbierto(false);
            }
          }}
        >
          <input
            type="search"
            className={styles.capasFiltro}
            placeholder={`Buscar entre ${capas.length} capas`}
            aria-label="Buscar capa"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            autoFocus
          />
          <div className={styles.capasAcciones}>
            <button type="button" className={styles.capasBtn} onClick={() => todas(true)}>
              Todas
            </button>
            <button type="button" className={styles.capasBtn} onClick={() => todas(false)}>
              Ninguna
            </button>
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
            {vistas.length === 0 && (
              <li className={styles.capasVacio}>Ninguna capa con ese nombre.</li>
            )}
          </ul>
        </div>
      )}
    </span>
  );
}
