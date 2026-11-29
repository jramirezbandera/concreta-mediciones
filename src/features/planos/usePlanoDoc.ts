/* Abre el PDF de un plano (bytes del almacén + motor de PDF) y su página.
   Cada apertura lleva un número de generación: un documento que llega tarde
   (se pidió otro entretanto) se cierra y no se usa (§8.1). */
import { useEffect, useRef, useState } from 'react';
import { planoLegible } from '../../core/planoDatos';
import { leerBytes } from '../../persist/planos';
import { useSessionStore } from '../../persist/sessionStore';
import { useObraStore } from '../../store';
import { usePlanoUiStore } from '../../store/planoUiStore';
import type { PlanoMeta } from '../../core/types';
import { esDocCad } from './cadTipos';
import { motorDe } from './motor';
import { ErrorPdf, type DocPdf, type PaginaPdf, type TextoPdf } from './pdfTipos';
import { claveReferencias, cuadrarConElDibujo, referenciasDeLaObra } from './referencias';

export type EstadoDoc =
  | { estado: 'cargando' }
  | { estado: 'no-disponible' }
  | { estado: 'error'; texto: string }
  | { estado: 'listo'; doc: DocPdf };

export function usePlanoDoc(
  huella: string,
  archivo: string,
  intento = 0,
  tipo: PlanoMeta['tipo'] = 'pdf',
): EstadoDoc {
  const [e, setE] = useState<EstadoDoc>({ estado: 'cargando' });
  const gen = useRef(0);
  // Un dibujo CAD se vuelve a abrir cuando llega (o se va) otro de la obra: puede
  // ser una referencia externa suya.
  const refs = useObraStore((s) => (tipo === 'cad' ? claveReferencias(s.planos, archivo) : ''));
  useEffect(() => {
    const mia = ++gen.current;
    const ac = new AbortController();
    let doc: DocPdf | null = null;
    setE({ estado: 'cargando' });
    void (async () => {
      let bytes: ArrayBuffer | undefined;
      try {
        bytes = await leerBytes(huella);
      } catch {
        bytes = undefined;
      }
      if (mia !== gen.current) return;
      usePlanoUiStore.getState().setDisponible(huella, !!bytes);
      if (!bytes) {
        setE({ estado: 'no-disponible' });
        return;
      }
      try {
        let d = await motorDe(tipo).abrir(
          tipo === 'cad' ? bytes.slice(0) : bytes,
          tipo === 'cad'
            ? { signal: ac.signal, referencia: referenciasDeLaObra(archivo) }
            : { signal: ac.signal },
        );
        if (mia !== gen.current || ac.signal.aborted) {
          d.cerrar(); // llegó tarde
          return;
        }
        if (esDocCad(d)) {
          // Las hojas de ahora (con las referencias que haya) frente a las apuntadas.
          // En solo lectura no se toca la obra: se lee como estaba apuntado.
          const soloLectura = useSessionStore.getState().readonly;
          const apuntadas = useObraStore
            .getState()
            .planos.find(
              (p): p is PlanoMeta => planoLegible(p) && p.huella === huella && !p.quitado,
            )?.paginas;
          const c =
            soloLectura && apuntadas !== undefined && apuntadas !== d.paginas
              ? ({ tipo: 'con-lineas', apuntadas } as const)
              : soloLectura
                ? ({ tipo: 'igual' } as const)
                : cuadrarConElDibujo(huella, d);
          if (c.tipo === 'con-lineas') {
            // Se midió a mano con otras hojas: se lee sin referencias, como entonces.
            const faltan = d.referenciasQueFaltan();
            d.cerrar();
            d = await motorDe(tipo).abrir(bytes, { signal: ac.signal });
            if (mia !== gen.current || ac.signal.aborted) {
              d.cerrar();
              return;
            }
            if (d.paginas !== c.apuntadas) {
              d.cerrar();
              setE({
                estado: 'error',
                texto: faltan.length
                  ? `«${archivo}» se midió con su referencia externa «${faltan[0]}», que ya no está en la obra: vuelve a adjuntar ${faltan[0]}.dwg.`
                  : `«${archivo}» tiene ahora otras hojas (${d.paginas}, y se midió con ${c.apuntadas}): han cambiado sus referencias externas.`,
              });
              return;
            }
          }
        }
        doc = d;
        setE({ estado: 'listo', doc: d });
      } catch (err) {
        if (mia !== gen.current || (err instanceof ErrorPdf && err.tipo === 'cancelado')) return;
        const causa = err instanceof ErrorPdf ? (err.tipo === 'contrasena' ? 'tiene contraseña' : (err.causa ?? err.tipo)) : String(err);
        setE({ estado: 'error', texto: `No se pudo abrir «${archivo}»: ${causa}.` });
      }
    })();
    return () => {
      ac.abort();
      doc?.cerrar();
    };
  }, [huella, archivo, intento, tipo, refs]);
  return e;
}

export function usePaginaPdf(doc: DocPdf | null, n: number): PaginaPdf | null {
  const [info, setInfo] = useState<{ doc: DocPdf; n: number; info: PaginaPdf } | null>(null);
  useEffect(() => {
    if (!doc) return;
    let vivo = true;
    doc.pagina(n).then(
      (i) => {
        if (vivo) setInfo({ doc, n, info: i });
      },
      () => undefined,
    );
    return () => {
      vivo = false;
    };
  }, [doc, n]);
  return info && info.doc === doc && info.n === n ? info.info : null;
}

/** Textos de una página (el motor los cachea mientras el plano está abierto).
 *  Si no se pueden leer, vacío: sin propuestas ni cajetín, y sin aviso (§7.1). */
export function useTextosPagina(doc: DocPdf | null, n: number): TextoPdf[] | null {
  const [t, setT] = useState<{ doc: DocPdf; n: number; textos: TextoPdf[] } | null>(null);
  useEffect(() => {
    if (!doc) return;
    let vivo = true;
    doc.textos(n).then(
      (textos) => vivo && setT({ doc, n, textos }),
      () => vivo && setT({ doc, n, textos: [] }),
    );
    return () => {
      vivo = false;
    };
  }, [doc, n]);
  return t && t.doc === doc && t.n === n ? t.textos : null;
}
