import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Cómo se aprieta la barra superior cuando no cabe (auditoría de UI, 5.1). Cada
 * escalón quita algo más, en este orden, y solo cuando el selector de obra se
 * quedaría sin su sitio. Lo que se quita de la barra no se pierde: va al menú «⋯».
 */
export interface DisposicionBarra {
  /** El nombre «Concreta» junto al logo. */
  marca: boolean;
  /** Pestañas con menos relleno. */
  tabsJustas: boolean;
  /** «Exportar» solo con su icono. */
  exportarIcono: boolean;
  /** Planos y Referencia pasan al menú «⋯» y el asistente se queda en icono. */
  panelesEnMenu: boolean;
  /** Deshacer y Rehacer pasan al menú «⋯» (filas que no lo cierran). */
  historialEnMenu: boolean;
  /** Pestañas con la etiqueta abreviada («Presup.», «Certif.»): lo último. */
  tabsCortas: boolean;
}

export const NIVEL_MAX = 6;

export function disposicionBarra(nivel: number): DisposicionBarra {
  return {
    marca: nivel < 1,
    tabsJustas: nivel >= 2,
    exportarIcono: nivel >= 3,
    panelesEnMenu: nivel >= 4,
    historialEnMenu: nivel >= 5,
    tabsCortas: nivel >= 6,
  };
}

/** Lo que se le guarda al nombre de la obra si no cabe entero: lo bastante para
 *  leerlo («Reforma vivienda C/ Mayo…»). */
export const OBRA_MIN = 190;

/**
 * Elige el escalón midiendo la barra de verdad, no por umbrales de ventana: el
 * sitio que queda depende del nombre de la obra, de la vista, del dedo (con
 * `pointer: coarse` cada botón mide 44 px) y de la letra del sistema.
 *
 * `obra` es el hueco del selector, que cede cuando no cabe todo. Dentro, el
 * elemento marcado con `data-obra-nombre` es el nombre, que se corta con «…».
 * Tras cada pintado, si el nombre está cortado y se ven menos de `OBRA_MIN`, se
 * sube un escalón; al cambiar el ancho de la barra, lo que hay en ella (`clave`)
 * o la letra (cuando acaba de cargar la del sistema de diseño), se vuelve a
 * empezar desde arriba. Todo ocurre antes de pintar: no se ve la barra desbordada.
 *
 * Sin medidas (jsdom, o la barra aún sin ancho) se queda en `forzado ?? 0`.
 */
export function useNivelBarra(
  barra: RefObject<HTMLElement | null>,
  obra: RefObject<HTMLElement | null>,
  clave: string,
  forzado?: number,
): number {
  const [nivel, setNivel] = useState(forzado ?? 0);
  const ancho = useRef(0);
  const claveVista = useRef(clave);
  /** En este pintado se ha vuelto arriba: la medida de ahora es la vieja. */
  const reiniciado = useRef(false);
  // Volver arriba y medir. Si ya se estaba arriba, `setNivel(0)` no repintaría y
  // no se mediría: se repinta con un contador.
  const [, repinta] = useState(0);
  const desdeArriba = useCallback(() => {
    setNivel(0);
    repinta((x) => x + 1);
  }, []);

  // Cambió lo que hay en la barra: desde arriba. Va antes que la medida (los
  // efectos corren en orden) para que esta no suba sobre el escalón viejo.
  useLayoutEffect(() => {
    if (forzado !== undefined || claveVista.current === clave) return;
    claveVista.current = clave;
    reiniciado.current = true;
    desdeArriba();
  }, [clave, forzado, desdeArriba]);

  // Tras cada render: ¿cabe? Si no, un escalón más (y otro render, antes de pintar).
  // Sin dependencias a propósito: hay que medir tras cada pintado. La cadena se
  // acaba sola, como mucho en NIVEL_MAX pasos.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (forzado !== undefined) return;
    if (reiniciado.current) {
      reiniciado.current = false;
      return;
    }
    const b = barra.current;
    const o = obra.current;
    if (!b || !o || b.clientWidth === 0) return;
    const nombre = o.querySelector<HTMLElement>('[data-obra-nombre]');
    const cortado = !!nombre && nombre.scrollWidth > nombre.clientWidth + 1;
    // Además, nada puede salirse de la barra (el nombre ya no cede más).
    const desborda = b.scrollWidth > b.clientWidth + 1;
    if (((cortado && nombre.clientWidth < OBRA_MIN) || desborda) && nivel < NIVEL_MAX)
      setNivel((n) => Math.min(NIVEL_MAX, n + 1));
  });

  // Cambió el ancho (o la letra): desde arriba, en el mismo fotograma.
  useLayoutEffect(() => {
    if (forzado !== undefined) return;
    const b = barra.current;
    if (!b || typeof ResizeObserver === 'undefined') return;
    ancho.current = b.clientWidth;
    const ro = new ResizeObserver(() => {
      const w = b.clientWidth;
      if (w === ancho.current) return;
      ancho.current = w;
      flushSync(() => desdeArriba());
    });
    ro.observe(b);
    // La primera medida puede ser con la letra de reserva, más estrecha.
    const fuentes = typeof document !== 'undefined' ? document.fonts : undefined;
    const otraVez = () => flushSync(() => desdeArriba());
    fuentes?.addEventListener?.('loadingdone', otraVez);
    return () => {
      ro.disconnect();
      fuentes?.removeEventListener?.('loadingdone', otraVez);
    };
  }, [barra, forzado, desdeArriba]);

  return forzado ?? nivel;
}
