import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Cómo se aprieta la barra de herramientas del visor cuando no cabe (auditoría
 * de UI, P4). Cada escalón lleva algo más al menú «⋯», en este orden; lo que se
 * usa para medir es lo último que se va.
 */
export interface DisposicionToolbar {
  /** Exportar la página marcada. */
  exportarEnMenu: boolean;
  /** Alejar, acercar y ajustar a la ventana. */
  zoomEnMenu: boolean;
  /** Los conmutadores: restar e imán. */
  conmutadoresEnMenu: boolean;
  /** Calibrar. */
  calibrarEnMenu: boolean;
  /** Las herramientas de medir (Longitud, Superficie, Rectángulo, Recuento,
   *  Iguales). Mano se queda siempre. */
  medirEnMenu: boolean;
}

export const NIVEL_TOOLBAR_MAX = 5;

export function disposicionToolbar(nivel: number): DisposicionToolbar {
  return {
    exportarEnMenu: nivel >= 1,
    zoomEnMenu: nivel >= 2,
    conmutadoresEnMenu: nivel >= 3,
    calibrarEnMenu: nivel >= 4,
    medirEnMenu: nivel >= 5,
  };
}

/**
 * Elige el escalón midiendo la barra, no por umbrales de ventana (como
 * `layout/useNivelBarra`): el ancho del visor depende del panel, de «Qué
 * medir», del dedo y de lo que haya en la barra (un dibujo CAD trae capas,
 * Iguales e imán; las zonas llevan su número).
 *
 * Tras un pintado pendiente de medir, si la barra se sale de su caja se sube un
 * escalón y se vuelve a medir, hasta `max`. Al cambiar el ancho, lo que hay en
 * ella (`clave`) o la letra, se vuelve a empezar desde abajo. Todo ocurre antes
 * de pintar: no se ve la barra desbordada. Solo se mide cuando toca (el visor
 * se repinta con cada movimiento del ratón).
 *
 * Sin medidas (jsdom, o la barra aún sin ancho) se queda en 0: todo a la vista.
 */
export function useNivelToolbar(
  barra: RefObject<HTMLElement | null>,
  clave: string,
  max = NIVEL_TOOLBAR_MAX,
): number {
  const [nivel, setNivel] = useState(0);
  const [, repinta] = useState(0);
  /** Toca medir tras este pintado. */
  const pendiente = useRef(true);
  const ancho = useRef(0);
  const claveVista = useRef(clave);

  const desdeAbajo = useCallback(() => {
    pendiente.current = true;
    setNivel(0);
    repinta((x) => x + 1);
  }, []);

  // Cambió lo que hay en la barra: desde abajo (antes que la medida).
  useLayoutEffect(() => {
    if (claveVista.current === clave) return;
    claveVista.current = clave;
    desdeAbajo();
  }, [clave, desdeAbajo]);

  // Tras cada render pendiente: ¿cabe? Si no, un escalón más (otro render antes
  // de pintar). Sin dependencias a propósito; la cadena acaba en `max` pasos.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!pendiente.current) return;
    const b = barra.current;
    if (!b || b.clientWidth === 0) return;
    if (b.scrollWidth > b.clientWidth + 1 && nivel < max) {
      setNivel((n) => Math.min(max, n + 1));
      return;
    }
    pendiente.current = false;
  });

  // Cambió el ancho (o la letra): desde abajo, en el mismo fotograma.
  useLayoutEffect(() => {
    const b = barra.current;
    if (!b || typeof ResizeObserver === 'undefined') return;
    ancho.current = b.clientWidth;
    const ro = new ResizeObserver(() => {
      const w = b.clientWidth;
      if (w === ancho.current) return;
      ancho.current = w;
      flushSync(() => desdeAbajo());
    });
    ro.observe(b);
    const fuentes = typeof document !== 'undefined' ? document.fonts : undefined;
    const otraVez = () => flushSync(() => desdeAbajo());
    fuentes?.addEventListener?.('loadingdone', otraVez);
    return () => {
      ro.disconnect();
      fuentes?.removeEventListener?.('loadingdone', otraVez);
    };
  }, [barra, desdeAbajo]);

  return Math.min(nivel, max);
}
