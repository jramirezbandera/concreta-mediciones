import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { isTouchOnly } from '../hooks/touchOnly';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import styles from './Menu.module.css';

/* ── Entradas ─────────────────────────────────────────────────────────────── */

export interface MenuAction {
  type?: 'item';
  id: string;
  label: string;
  icon?: IconName;
  /** Marca propia en la columna inicial, en vez de un icono (el distintivo de
   *  color de un tipo de recurso). */
  lead?: ReactNode;
  /** Código en monoespaciada, en columna inicial (la unidad «m²», el «10%»).
   *  Es el único texto monoespaciado que admite un menú. */
  code?: string;
  /** Segunda línea, en secundario: lo que aclara la opción. */
  detail?: string;
  /** La segunda línea avisa de algo pendiente: va en ámbar. */
  warn?: boolean;
  /** Dato secundario a la derecha (un atajo, un importe, «actual»). */
  hint?: string;
  /** Niveles de sangría (los destinos de un árbol de capítulos). */
  indent?: number;
  /** Texto de ayuda al pasar el ratón. */
  title?: string;
  /** Opción elegida: lleva la marca azul. Si alguna entrada lo declara
   *  (`true` o `false`), el menú es de elegir uno y no de acciones. */
  selected?: boolean;
  /** Conmutador (un panel abierto o cerrado): lleva la marca cuando está
   *  puesto y no convierte el menú en uno de elegir. */
  checked?: boolean;
  /** Destructiva: roja. Va al final, tras un separador. */
  danger?: boolean;
  disabled?: boolean;
  /** No cierra el menú al elegirla (un conmutador). */
  keepOpen?: boolean;
  onSelect: () => void;
}

/** Segundo nivel: sustituye al contenido del menú, con una fila para volver. */
export interface MenuSubmenu {
  type: 'submenu';
  id: string;
  label: string;
  icon?: IconName;
  /** Lo que hay dentro es destructivo («Borrar una obra…»): roja. */
  danger?: boolean;
  items: MenuEntry[];
}

export type MenuEntry =
  | MenuAction
  | MenuSubmenu
  | { type: 'separator' }
  | { type: 'label'; label: string };

export type MenuKind = 'menu' | 'listbox';

/* ── Lista ────────────────────────────────────────────────────────────────── */

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function esElegible(e: MenuEntry): e is MenuAction | MenuSubmenu {
  return e.type === undefined || e.type === 'item' || e.type === 'submenu';
}

function primerActivo(items: MenuEntry[]): string | null {
  const vivos = items.filter(
    (e): e is MenuAction | MenuSubmenu => esElegible(e) && !(e.type !== 'submenu' && e.disabled),
  );
  const elegido = vivos.find((e) => e.type !== 'submenu' && e.selected);
  return (elegido ?? vivos[0])?.id ?? null;
}

export interface MenuListProps {
  items: MenuEntry[];
  /** Nombre accesible de la lista. */
  label: string;
  /** `menu` (acciones) o `listbox` (elegir un valor: unidad, IVA…). */
  kind?: MenuKind;
  id?: string;
  /** Filas de 44 px (hoja inferior). Con `pointer: coarse` ya lo son solas. */
  touch?: boolean;
  /** Se llamó a una acción que cierra el menú. */
  onDone: () => void;
}

/**
 * La lista de un menú, sin el envoltorio que la hace flotar: las filas, los
 * grupos, el segundo nivel y el teclado. La usan `Menu` (dentro de su
 * desplegable o de su hoja) y cualquier panel que ya tenga su propio marco.
 *
 * Teclado: ↑/↓ recorren (con vuelta), Inicio/Fin saltan, → entra en un segundo
 * nivel y ← vuelve, una letra salta a la primera fila que empieza por ella,
 * Intro o Espacio eligen. Una sola fila es tabulable (la activa).
 */
export function MenuList({
  items,
  label,
  kind = 'menu',
  id,
  touch = false,
  onDone,
}: MenuListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [ruta, setRuta] = useState<MenuSubmenu[]>([]);
  const nivel = ruta[ruta.length - 1];
  const visibles = nivel ? nivel.items : items;
  const [activo, setActivo] = useState<string | null>(() => primerActivo(items));
  // Fila que debe recibir el foco tras cambiar de nivel (o al montar).
  const pendiente = useRef<string | null>(activo);
  const VOLVER = '__volver';

  const filas = () =>
    Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[data-menu-item]:not(:disabled)') ?? [],
    );

  useEffect(() => {
    const quiero = pendiente.current;
    pendiente.current = null;
    if (quiero == null) return;
    const el = filas().find((f) => f.dataset.menuItem === quiero) ?? filas()[0];
    el?.focus({ preventScroll: true });
  });

  function entrar(sub: MenuSubmenu) {
    const primero = primerActivo(sub.items) ?? VOLVER;
    pendiente.current = primero;
    setActivo(primero);
    setRuta((r) => [...r, sub]);
  }
  function volver() {
    if (!nivel) return;
    pendiente.current = nivel.id;
    setActivo(nivel.id);
    setRuta((r) => r.slice(0, -1));
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const fs = filas();
    if (fs.length === 0) return;
    const i = fs.indexOf(document.activeElement as HTMLButtonElement);
    const ir = (j: number) => {
      e.preventDefault();
      fs[(j + fs.length) % fs.length]!.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        return ir(i + 1);
      case 'ArrowUp':
        return ir(i < 0 ? fs.length - 1 : i - 1);
      case 'Home':
        return ir(0);
      case 'End':
        return ir(fs.length - 1);
      case 'ArrowRight': {
        const sub = visibles.find(
          (v): v is MenuSubmenu => v.type === 'submenu' && v.id === fs[i]?.dataset.menuItem,
        );
        if (sub) {
          e.preventDefault();
          entrar(sub);
        }
        return;
      }
      case 'ArrowLeft':
        if (nivel) {
          e.preventDefault();
          volver();
        }
        return;
      default:
    }
    // Salto por inicial: desde la fila siguiente a la actual, con vuelta.
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letra = sinAcentos(e.key);
      const orden = [...fs.slice(i + 1), ...fs.slice(0, i + 1)];
      const dest = orden.find((f) => sinAcentos(f.dataset.menuTexto ?? '').startsWith(letra));
      if (dest) {
        e.preventDefault();
        dest.focus();
      }
    }
  }

  return (
    <div
      ref={listRef}
      id={id}
      role={kind}
      aria-label={nivel ? nivel.label : label}
      className={`${styles.list} ${touch ? styles.touch : ''}`}
      onKeyDown={onKeyDown}
    >
      {nivel && (
        <>
          <button
            type="button"
            role={kind === 'listbox' ? 'option' : 'menuitem'}
            aria-selected={kind === 'listbox' ? false : undefined}
            aria-label={`Volver de ${nivel.label}`}
            data-menu-item={VOLVER}
            tabIndex={activo === VOLVER ? 0 : -1}
            onFocus={() => setActivo(VOLVER)}
            onClick={volver}
            className={`tcol ${styles.item} ${styles.back}`}
          >
            <span className={styles.lead}>
              <Icon name="chevronLeft" size={15} />
            </span>
            <span className={styles.text}>{nivel.label}</span>
          </button>
          <div role="separator" className={styles.sep} />
        </>
      )}
      {visibles.map((e, idx) => {
        if (e.type === 'separator')
          return <div key={`s${idx}`} role="separator" className={styles.sep} />;
        if (e.type === 'label')
          return (
            <div key={`l${idx}`} role="presentation" className={styles.group}>
              {e.label}
            </div>
          );
        if (e.type === 'submenu')
          return (
            <button
              key={e.id}
              type="button"
              role={kind === 'listbox' ? 'option' : 'menuitem'}
              aria-selected={kind === 'listbox' ? false : undefined}
              aria-haspopup={kind === 'listbox' ? undefined : 'menu'}
              data-menu-item={e.id}
              data-menu-texto={e.label}
              tabIndex={activo === e.id ? 0 : -1}
              onFocus={() => setActivo(e.id)}
              onClick={() => entrar(e)}
              className={`tcol ${styles.item} ${e.danger ? styles.danger : ''}`}
            >
              {e.icon && (
                <span className={styles.lead}>
                  <Icon name={e.icon} size={15} />
                </span>
              )}
              <span className={styles.text}>{e.label}</span>
              <Icon name="chevron" size={14} className={styles.trail} />
            </button>
          );
        const on = e.selected === true || e.checked === true;
        const rolFila =
          kind === 'listbox'
            ? 'option'
            : e.checked !== undefined
              ? 'menuitemcheckbox'
              : e.selected !== undefined
                ? 'menuitemradio'
                : 'menuitem';
        return (
          <button
            key={e.id}
            type="button"
            role={rolFila}
            aria-selected={kind === 'listbox' ? on : undefined}
            aria-checked={
              rolFila === 'menuitemradio' || rolFila === 'menuitemcheckbox' ? on : undefined
            }
            disabled={e.disabled}
            title={e.title}
            data-menu-item={e.id}
            data-menu-texto={e.label}
            tabIndex={activo === e.id ? 0 : -1}
            onFocus={() => setActivo(e.id)}
            onClick={() => {
              e.onSelect();
              if (!e.keepOpen) onDone();
            }}
            className={`tcol ${styles.item} ${e.detail ? styles.twoLine : ''} ${e.danger ? styles.danger : ''}`}
            style={e.indent ? { paddingLeft: 8 + e.indent * 14 } : undefined}
          >
            {e.code != null && <span className={`mono ${styles.code}`}>{e.code}</span>}
            {e.lead != null && <span className={styles.lead}>{e.lead}</span>}
            {e.icon && (
              <span className={styles.lead}>
                <Icon name={e.icon} size={15} />
              </span>
            )}
            {e.detail ? (
              <span className={styles.text2}>
                <span className={styles.text}>{e.label}</span>
                <span className={`${styles.detail} ${e.warn ? styles.warn : ''}`}>{e.detail}</span>
              </span>
            ) : (
              <span className={styles.text}>{e.label}</span>
            )}
            {e.hint && <span className={styles.hint}>{e.hint}</span>}
            {on && <Icon name="check" size={14} className={styles.check} />}
          </button>
        );
      })}
    </div>
  );
}

/* ── Marco flotante ───────────────────────────────────────────────────────── */

/** Un solo flotante abierto a la vez: el que se abre cierra al anterior. */
let cerrarElAbierto: (() => void) | null = null;

export type MenuHasPopup = MenuKind | 'dialog';

export interface MenuTrigger {
  open: boolean;
  /** Se reparten tal cual sobre el `<button>` que abre el menú. */
  props: {
    ref: (el: HTMLElement | null) => void;
    onClick: (e: ReactMouseEvent) => void;
    onKeyDown: (e: ReactKeyboardEvent) => void;
    'aria-haspopup': MenuHasPopup;
    'aria-expanded': boolean;
    'aria-controls': string | undefined;
  };
}

interface MarcoProps {
  /** Nombre accesible y título de la hoja en móvil. */
  label: string;
  /** Borde del botón con el que se alinea el desplegable. */
  align?: 'start' | 'end';
  /** `auto` (por defecto): hoja inferior en móvil (< 760 px) y en tablet con
   *  dedo; desplegable en el resto. */
  presentation?: 'auto' | 'popover' | 'sheet';
  /** Ancho mínimo del desplegable, en px. */
  minWidth?: number;
  /** Al abrirse y al cerrarse. Al cerrarse dice por qué, si no fue la propia
   *  lista o el panel quien cerró: `escape` o `fuera` (clic fuera, desplazar,
   *  redimensionar, abrir otro menú). */
  onOpenChange?: (open: boolean, motivo?: MotivoCierre) => void;
  /** Abre o cierra desde fuera (p. ej. al acabar de pinchar algo en un lienzo).
   *  El menú sigue cerrándose solo; `onOpenChange` avisa para que quien lo
   *  abrió deje su estado a juego. */
  open?: boolean;
  /** `false`: un clic fuera no lo cierra (un panel que pide un dato mientras se
   *  sigue trabajando al lado). Escape sí. */
  cerrarFuera?: boolean;
  trigger: (t: MenuTrigger) => ReactNode;
}

export type MotivoCierre = 'escape' | 'fuera';

interface FlotanteProps extends MarcoProps {
  haspopup: MenuHasPopup;
  /** Qué hace Tab dentro: cerrar (una lista) o ciclar entre sus controles (un panel). */
  tab: 'cierra' | 'cicla';
  children: (a: { cierra: (foco: boolean) => void; enHoja: boolean; id: string }) => ReactNode;
}

const MARGEN = 8;
const SEPARACION = 4;
const ENFOCABLES =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';

/** El marco común de `Menu` y `Popover`: abrir, cerrar, colocar y la hoja. */
function Flotante({
  label,
  align = 'start',
  presentation = 'auto',
  minWidth,
  onOpenChange,
  open: openFuera,
  cerrarFuera = true,
  trigger,
  haspopup,
  tab,
  children,
}: FlotanteProps) {
  const [open, setOpen] = useState(false);
  /** Por qué se cerró la última vez, para `onOpenChange`. */
  const motivo = useRef<MotivoCierre | undefined>(undefined);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  // Abierto desde dentro de un diálogo: va en la capa del diálogo, no en la de
  // los desplegables, que queda por debajo.
  const [sobreDialogo, setSobreDialogo] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const devolverFoco = useRef(false);
  const id = useId();
  const { isMobile, isTablet } = useBreakpoint();
  const enHoja =
    presentation === 'sheet' ||
    (presentation === 'auto' && (isMobile || (isTablet && isTouchOnly())));

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const cambia = useCallback((v: boolean) => {
    if (v) setSobreDialogo(!!triggerRef.current?.closest('[role="dialog"]'));
    setOpen(v);
    if (!v) setPos(null);
  }, []);
  const avisado = useRef(false);
  useEffect(() => {
    if (open === avisado.current) return;
    avisado.current = open;
    const m = open ? undefined : motivo.current;
    motivo.current = undefined;
    if (m) onOpenChangeRef.current?.(open, m);
    else onOpenChangeRef.current?.(open);
  }, [open]);

  /** Cierra; con `foco`, lo devuelve al botón (teclado o elección). */
  const cierra = useCallback(
    (foco: boolean) => {
      devolverFoco.current = foco;
      cambia(false);
    },
    [cambia],
  );

  // Tras cerrar (y tras la limpieza de la hoja, que intenta devolver el foco a
  // una fila ya desmontada), el foco vuelve al botón.
  useEffect(() => {
    if (open || !devolverFoco.current) return;
    devolverFoco.current = false;
    triggerRef.current?.focus();
  }, [open]);

  // Uno solo abierto.
  useEffect(() => {
    if (!open) return;
    const yo = () => {
      motivo.current = 'fuera';
      cierra(false);
    };
    cerrarElAbierto?.();
    cerrarElAbierto = yo;
    return () => {
      if (cerrarElAbierto === yo) cerrarElAbierto = null;
    };
  }, [open, cierra]);

  useEscapeClose(
    open && !enHoja,
    () => {
      motivo.current = 'escape';
      cierra(true);
    },
    { encima: true },
  );

  // Abierto o cerrado desde fuera: se sigue el valor cuando cambia.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (openFuera === undefined || openFuera === openRef.current) return;
    if (openFuera) cambia(true);
    else cierra(false);
  }, [openFuera, cambia, cierra]);

  // El desplegable cuelga de un nodo propio bajo `<body>`, no de `<body>`
  // directamente: si alguien vacía el documento con el menú abierto (una prueba,
  // una extensión), React sigue encontrando a su hijo donde lo dejó.
  const [host] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    if (!open || enHoja) return;
    document.body.appendChild(host);
    return () => host.remove();
  }, [open, enHoja, host]);

  // Sitio del desplegable: bajo el botón; encima si no cabe; nunca fuera. Se
  // recoloca si cambia de tamaño (al entrar en un segundo nivel más ancho o
  // más alto), para que tampoco entonces se salga de la ventana.
  useLayoutEffect(() => {
    if (!open || enHoja) return;
    const p = popRef.current;
    if (!p) return;
    const coloca = () => {
      const b = triggerRef.current?.getBoundingClientRect();
      if (!b) return;
      const w = p.offsetWidth;
      const h = p.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = align === 'end' ? b.right - w : b.left;
      left = Math.max(MARGEN, Math.min(left, vw - w - MARGEN));
      const debajo = b.bottom + SEPARACION;
      const encima = b.top - SEPARACION - h;
      let top = debajo;
      if (debajo + h > vh - MARGEN)
        top = encima >= MARGEN ? encima : Math.max(MARGEN, vh - h - MARGEN);
      setPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
    };
    coloca();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(coloca);
    ro.observe(p);
    return () => ro.disconnect();
  }, [open, enHoja, align]);

  // Un panel (no una lista) recibe él el foco al abrirse: sus botones se
  // alcanzan con Tab. La lista de un menú enfoca su propia fila.
  useEffect(() => {
    if (!open || enHoja || tab !== 'cicla') return;
    // Un campo marcado con `data-autofocus` (el buscador de una lista) se lleva
    // el foco; si no, el panel, y sus botones se alcanzan con Tab.
    const campo = popRef.current?.querySelector<HTMLElement>('[data-autofocus]');
    (campo ?? popRef.current)?.focus({ preventScroll: true });
  }, [open, enHoja, tab]);

  // Clic fuera, desplazamiento y cambio de tamaño.
  useEffect(() => {
    if (!open || enHoja) return;
    const dentro = (n: EventTarget | null) =>
      n instanceof Node && (!!popRef.current?.contains(n) || !!triggerRef.current?.contains(n));
    const fuera = () => {
      motivo.current = 'fuera';
      cierra(false);
    };
    const onDown = (e: MouseEvent) => {
      if (cerrarFuera && !dentro(e.target)) fuera();
    };
    const onScroll = (e: Event) => {
      if (cerrarFuera && !(e.target instanceof Node && popRef.current?.contains(e.target))) fuera();
    };
    const onResize = () => fuera();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, enHoja, cierra, cerrarFuera]);

  const t: MenuTrigger = {
    open,
    props: {
      ref: (el) => {
        triggerRef.current = el;
      },
      onClick: (e) => {
        // Los botones de menú viven en filas que también responden al clic.
        e.stopPropagation();
        if (open) cierra(false);
        else cambia(true);
      },
      onKeyDown: (e) => {
        if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          cambia(true);
        }
      },
      'aria-haspopup': haspopup,
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
    },
  };

  function onTab(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return;
    if (tab === 'cierra') {
      e.preventDefault();
      cierra(true);
      return;
    }
    const fs = Array.from(popRef.current?.querySelectorAll<HTMLElement>(ENFOCABLES) ?? []);
    if (fs.length === 0) return e.preventDefault();
    const i = fs.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    const j = e.shiftKey ? (i <= 0 ? fs.length - 1 : i - 1) : (i + 1) % fs.length;
    fs[j]!.focus();
  }

  const contenido = open ? children({ cierra, enHoja, id }) : null;

  return (
    <>
      {trigger(t)}
      {open && enHoja && (
        <Sheet
          open
          onClose={() => {
            motivo.current = 'escape';
            cierra(true);
          }}
          title={label}
          overDialog={sobreDialogo}
        >
          {contenido}
        </Sheet>
      )}
      {open &&
        !enHoja &&
        createPortal(
          <div
            ref={popRef}
            id={tab === 'cicla' ? id : undefined}
            role={tab === 'cicla' ? 'group' : undefined}
            aria-label={tab === 'cicla' ? label : undefined}
            tabIndex={tab === 'cicla' ? -1 : undefined}
            className={`no-print scroll-thin ${styles.popover} ${sobreDialogo ? styles.sobreDialogo : ''}`}
            style={{
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              // Sin sitio aún: invisible pero enfocable (con `visibility: hidden`
              // la primera fila no podría recibir el foco).
              opacity: pos ? undefined : 0,
              minWidth,
            }}
            // Dentro de un Modal el portal sigue siendo hijo suyo en React: el
            // clic no debe llegar a su velo ni a la fila de debajo.
            onClick={(e) => e.stopPropagation()}
            onKeyDown={onTab}
          >
            {contenido}
          </div>,
          host,
        )}
    </>
  );
}

/* ── Menú ─────────────────────────────────────────────────────────────────── */

export interface MenuProps extends MarcoProps {
  items: MenuEntry[];
  kind?: MenuKind;
  /** Contenido propio bajo la lista (p. ej. el campo «Otra unidad…»). Si es una
   *  función, recibe cómo cerrar el menú. */
  footer?: ReactNode | ((cerrar: () => void) => ReactNode);
}

/**
 * Menú único de la app (auditoría de UI, fases 1 y 3): desplegable anclado al
 * botón con ratón, hoja inferior en móvil. Resuelve aquí lo que cada menú hacía
 * (o no) por su cuenta:
 *
 * - **Cierre:** Escape (antes que el diálogo que lo contenga), clic fuera,
 *   desplazar o redimensionar la página, Tab, y abrir otro menú.
 * - **Foco:** al abrir va a la opción elegida o a la primera; al cerrar con
 *   teclado o al elegir vuelve al botón.
 * - **Sitio:** portal a `<body>` con posición fija calculada desde el botón, para
 *   que no lo recorte una tabla con `overflow` ni lo descoloque un `transform`.
 *   Si no cabe debajo, sale encima. Capa `--z-popover`; abierto desde un
 *   diálogo, justo encima de él.
 *
 * El aspecto es uno: redonda de 13 px, filas de 32 px (44 con dedo), todo
 * neutro, azul solo en la marca de lo elegido y rojo solo en lo destructivo.
 */
export function Menu({ items, kind = 'menu', footer, ...marco }: MenuProps) {
  return (
    <Flotante {...marco} haspopup={kind} tab="cierra">
      {({ cierra, enHoja, id }) => (
        <>
          <MenuList
            id={id}
            items={items}
            label={marco.label}
            kind={kind}
            touch={enHoja}
            onDone={() => cierra(true)}
          />
          {footer && (
            <div className={styles.footer}>
              {typeof footer === 'function' ? footer(() => cierra(true)) : footer}
            </div>
          )}
        </>
      )}
    </Flotante>
  );
}

/* ── Panel flotante ───────────────────────────────────────────────────────── */

export interface PopoverProps extends MarcoProps {
  /** El contenido; recibe cómo cerrar el panel (devolviendo el foco al botón). */
  children: (cerrar: () => void) => ReactNode;
}

/**
 * Panel flotante de contenido libre (la ficha «de dónde sale» de una línea de
 * medición): un texto y unos botones, no una lista de opciones. Comparte con
 * `Menu` el marco, el sitio, la capa y el cierre; Tab recorre sus controles. En
 * móvil sale como hoja inferior con su título.
 */
export function Popover({ children, ...marco }: PopoverProps) {
  return (
    <Flotante {...marco} haspopup="dialog" tab="cicla">
      {({ cierra, enHoja }) => (
        <div className={`${styles.panel} ${enHoja ? styles.panelHoja : ''}`}>
          {children(() => cierra(true))}
        </div>
      )}
    </Flotante>
  );
}
