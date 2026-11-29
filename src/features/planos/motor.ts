/* Motor de documentos en uso: el de PDF es el real (pdf.js) salvo en tests, que
   ponen el doble. El de CAD (DWG y DXF) lee el dibujo con el lector de
   `vendor/cad`, en un chunk que se carga la primera vez que hace falta. */
import type { PlanoMeta } from '../../core/types';
import { pdfAdapter } from './pdfAdapter';
import { ErrorPdf, type PdfAdapter } from './pdfTipos';

let actual: PdfAdapter = pdfAdapter;

export function motorPdf(): PdfAdapter {
  return actual;
}

/** Tests: usa otro motor (`null` vuelve al real). */
export function __setMotorPdfForTests(a: PdfAdapter | null): void {
  actual = a ?? pdfAdapter;
}

/** El motor de los dibujos CAD. Cumple el mismo contrato; lo que da es un `DocCad`. */
export const motorCad: PdfAdapter = {
  async abrir(datos, { signal, referencia }) {
    let m: typeof import('./cadDoc');
    try {
      m = await import('./cadDoc');
    } catch (e) {
      throw new ErrorPdf('worker', (e as Error)?.message);
    }
    if (signal.aborted) throw new ErrorPdf('cancelado');
    if (!referencia) return m.abrirCad(datos);
    const doc = await m.abrirCadConReferencias(datos, referencia);
    if (signal.aborted) {
      doc.cerrar();
      throw new ErrorPdf('cancelado');
    }
    return doc;
  },
};

/** El motor que abre un plano, según su tipo. */
export function motorDe(tipo: PlanoMeta['tipo']): PdfAdapter {
  return tipo === 'cad' ? motorCad : motorPdf();
}
