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
 *
 * Con `encima: true` (la primitiva `Menu`) el desplegable se atiende ANTES que
 * nadie: escucha en `window` y en captura, y corta la propagación. Así un menú
 * abierto dentro de un diálogo se cierra él y deja el diálogo abierto; el
 * siguiente Escape ya es del diálogo.
 */
export function useEscapeClose(
  open: boolean,
  close: () => void,
  { encima = false }: { encima?: boolean } = {},
): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    abiertos += 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (encima) e.stopPropagation();
      closeRef.current();
    };
    const target: Window | Document = encima ? window : document;
    target.addEventListener('keydown', onKey as EventListener, encima);
    return () => {
      abiertos -= 1;
      target.removeEventListener('keydown', onKey as EventListener, encima);
    };
  }, [open, encima]);
}
