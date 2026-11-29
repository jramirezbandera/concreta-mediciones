import { useEffect, useRef } from 'react';

/** Desplegables abiertos que usan `useEscapeClose`. Lo leen las guardas de atajos
 *  (`hasTransientOverlay`): varios de estos menús no llevan `role`. */
let abiertos = 0;

export function hayDesplegableAbierto(): boolean {
  return abiertos > 0;
}

/**
 * Cierra un desplegable con Escape esté donde esté el foco.
 *
 * Los menús que solo cerraban con un clic fuera (selector de obra, menú de
 * capítulo y de subcapítulo, menú de partida, IVA, selector de certificación,
 * origen de Referencia) se quedaban abiertos al pulsar Escape: el foco está en el
 * botón que los abre, no dentro, y ninguno escuchaba el teclado.
 *
 * `preventDefault` marca el Escape como gastado: el atajo global (`useAppHotkeys`)
 * no cierra además la partida abierta. Bajo un `Modal` no llega: el modal corta
 * el Escape en captura y se cierra él.
 */
export function useEscapeClose(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    abiertos += 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      abiertos -= 1;
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
}
