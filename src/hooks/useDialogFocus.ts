import { useEffect, useRef, type RefObject } from 'react';

/** Elementos enfocables para el trap de Tab (T-7, primer modal real, F6.2). */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Foco y teclado de un diálogo (`Modal`, `Sheet`): mientras está abierto, Tab
 * cicla DENTRO del panel, Escape lo cierra y, al cerrar, el foco vuelve a donde
 * estaba. Sacado de `Modal` para que la hoja inferior no lo copie.
 *
 * Al abrir enfoca `initialFocus`; si no hay, el panel mismo (que lleva
 * `tabIndex={-1}`, sin anillo). Antes iba al primer control, que es siempre el
 * botón de cerrar: abierto con teclado se quedaba con el anillo azul, como si
 * fuera el botón destacado, y un Enter de más cerraba el diálogo. Desde el panel,
 * Tab entra por el primer control. Si algo de dentro ya tiene el foco (un
 * `autoFocus`), se respeta.
 *
 * El listener va en captura para no chocar con otros handlers de teclado (el
 * Drawer) y corta la propagación del Escape: el desplegable o el atajo global de
 * debajo no lo ven.
 */
export function useDialogFocus(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocus?: RefObject<HTMLElement | null>,
): void {
  // onClose se lee de un ref para que el efecto NO dependa de su identidad: si el
  // padre pasa una flecha inline (se recrea en cada render), el efecto se
  // reejecutaría en cada tecleo y robaría el foco al primer control (bug: solo
  // dejaba escribir un carácter en los campos controlados del modal).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const panelEl = panelRef.current;
    if (initialFocus?.current) initialFocus.current.focus();
    else if (panelEl && !panelEl.contains(document.activeElement)) panelEl.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const els = focusables();
      const panel = panelRef.current;
      if (!panel) return;
      if (els.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = els[0]!;
      const last = els[els.length - 1]!;
      const active = document.activeElement;
      const inside = panel.contains(active);
      if (e.shiftKey) {
        // Desde el panel (foco inicial) Shift+Tab se saldría hacia atrás.
        if (active === first || active === panel || !inside) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !inside) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.();
    };
    // Solo al abrir/cerrar: onClose se lee por ref y los otros dos son refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialFocus: solo al abrir
  }, [open]);
}
