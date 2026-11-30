/**
 * Disposición de una lista de partidas según el ANCHO ÚTIL de su área (no el de
 * la ventana): con la barra lateral fija, o con Planos, el Asistente o
 * Referencia abiertos al lado, el contenido es estrecho aunque la ventana sea
 * ancha (auditoría de UI, apartado 3).
 *
 * - `tabla`: la tabla completa.
 * - `compacta`: la misma tabla con menos columnas.
 * - `filas`: una fila de dos líneas por partida, sin caja.
 */
export type Disposicion = 'tabla' | 'compacta' | 'filas';

export interface Cortes {
  /** Ancho mínimo de la tabla completa. */
  tabla: number;
  /** Ancho mínimo de la tabla compacta; por debajo, filas de dos líneas. */
  compacta: number;
}

/** Por debajo de este ancho útil la tabla compacta no cabe: filas de dos
 *  líneas. Es el mismo en Presupuesto y en Certificaciones. La auditoría
 *  proponía 520; con el panel de Planos abierto a 1440 px el área útil mide
 *  514, y ahí tiene que salir la tabla compacta, no las filas del móvil. */
export const ANCHO_COMPACTA = 480;

/** Por debajo de este ancho útil el detalle de una partida desplegada (líneas
 *  de medición, justificación del precio) pasa de tabla a lista: sus tablas
 *  interiores tienen seis o siete columnas y no caben en menos. */
export const ANCHO_DETALLE_TABLA = 640;

/**
 * `width` es el ancho medido del área (0 mientras no se ha medido: primer
 * render, o un entorno sin `ResizeObserver`); entonces decide `mobile`, el
 * corte por ventana que ya conoce la app.
 */
export function disposicion(width: number, mobile: boolean, cortes: Cortes): Disposicion {
  if (width <= 0) return mobile ? 'filas' : 'tabla';
  if (width >= cortes.tabla) return 'tabla';
  if (width >= cortes.compacta) return 'compacta';
  return 'filas';
}

/** ¿El detalle de la partida desplegada va en lista (y no en tabla)? */
export function detalleEnLista(width: number, disp: Disposicion): boolean {
  if (disp === 'filas') return true;
  if (disp === 'tabla') return false;
  return width > 0 && width < ANCHO_DETALLE_TABLA;
}
