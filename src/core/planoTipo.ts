/* ===========================================================================
   core/planoTipo — qué es el fichero de un plano, por sus bytes.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §4, C1)

   Un plano de la obra es un PDF o un dibujo CAD (DWG o DXF). Sus bytes se
   guardan por huella, y fuera del navegador (la carpeta de la obra, la copia
   .zip) llevan su extensión de verdad: `planos/<huella>.pdf`, `.dwg` o `.dxf`.
   El tipo se decide por la firma del fichero, no por su nombre.
   =========================================================================== */

export type FicheroPlano = 'pdf' | 'dwg' | 'dxf';
export const FICHEROS_PLANO: readonly FicheroPlano[] = ['pdf', 'dwg', 'dxf'];

export const MIME_PLANO: Record<FicheroPlano, string> = {
  pdf: 'application/pdf',
  dwg: 'image/vnd.dwg',
  dxf: 'image/vnd.dxf',
};

/** Lo que admite «Adjuntar plano», para el `accept` de un `<input type="file">`. */
export const ACEPTA_PLANOS = 'application/pdf,.pdf,.dwg,.dxf';
/** ¿El nombre es de un plano que se puede adjuntar? */
export const RE_NOMBRE_PLANO = /\.(pdf|dwg|dxf)$/i;

const ascii = (b: Uint8Array, desde: number, hasta: number): string => {
  let s = '';
  for (let i = desde; i < Math.min(hasta, b.length); i++) s += String.fromCharCode(b[i]!);
  return s;
};

/**
 * El tipo de un fichero de plano, o `null` si no lo parece:
 *   · PDF: «%PDF-» en el primer kilobyte (algunos traen basura delante);
 *   · DWG: empieza por su versión, «AC10xx»;
 *   · DXF: el binario empieza por «AutoCAD Binary DXF»; el de texto, por un
 *     «0» y «SECTION» (con comentarios «999» delante, a veces).
 */
export function tipoDeBytes(datos: ArrayBuffer | Uint8Array): FicheroPlano | null {
  const b = datos instanceof Uint8Array ? datos : new Uint8Array(datos);
  if (b.length < 6) return null;
  const cabeza = ascii(b, 0, 1024);
  if (/^AC1\d\.?\d/.test(cabeza)) return 'dwg';
  if (cabeza.startsWith('AutoCAD Binary DXF')) return 'dxf';
  if (cabeza.includes('%PDF-')) return 'pdf';
  // DXF de texto: pares «código / valor»; el primero es 0 / SECTION (o 999 / comentario).
  const sinBom = cabeza.replace(/^ï»¿/, '');
  if (/^\s*(999\s*\r?\n[^\n]*\r?\n\s*)*0\s*\r?\n\s*SECTION\b/.test(sinBom)) return 'dxf';
  return null;
}

/** El tipo de plano de la obra que le toca a un fichero. */
export const tipoDePlano = (f: FicheroPlano): 'pdf' | 'cad' => (f === 'pdf' ? 'pdf' : 'cad');

/** «Planta primera.pdf» o «proyecto.dwg» → «Planta primera», «proyecto». */
export function nombreSinExtension(archivo: string): string {
  return archivo.replace(RE_NOMBRE_PLANO, '').trim() || 'Plano';
}
