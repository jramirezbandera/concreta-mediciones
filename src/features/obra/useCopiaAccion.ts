import { planoLegible } from '../../core/planoDatos';
import { descargarCopia, descargarCopiaZip } from '../../persist';
import { useObraStore, useToastStore } from '../../store';
import { textoCopiaHecha } from './copiaTextos';
import { useEstadoCopia } from './recordatorioCopia';

/** Lo que hace falta para ofrecer la copia: en la barra o en el menú «Más». */
export interface CopiaAccion {
  /** «Descargar copia (.json)» o la completa, con planos. */
  label: string;
  /** «Última copia descargada: hace N días». */
  texto: string;
  vencida: boolean;
  conPlanos: boolean;
  copiar: () => void;
}

/**
 * Recordatorio de copia FUERA del modal de obra (Etapa 0): «Última copia
 * descargada: hace N días» con el botón que la descarga. Solo aparece cuando
 * hace falta (ver `mostrarRecordatorio`); con la copia vencida, lleva un punto
 * de aviso. La fecha la sella `descargarCopia`.
 *
 * [A1] Con planos, la copia es la completa (.zip, §9.2). Si no cabe o falla,
 * descarga la .json y lo dice: los PDF se guardan desde «Datos de la obra».
 *
 * `useCopiaAccion` da la acción (o `null` si no toca recordarla); el menú «Más»
 * la pinta como una entrada suya y `CopiaRecordatorio`, como botón de la barra.
 */
export function useCopiaAccion(): CopiaAccion | null {
  const { visible, texto, vencida } = useEstadoCopia();
  const conPlanos = useObraStore((s) => s.planos.some((p) => planoLegible(p) && !p.quitado));
  if (!visible) return null;
  const copiar = async () => {
    if (!conPlanos) return descargarCopia();
    const toast = useToastStore.getState();
    toast.show('Preparando la copia completa…');
    const r = await descargarCopiaZip();
    if (r.kind === 'ok') return toast.show(textoCopiaHecha(r));
    descargarCopia();
    toast.show(
      `${r.kind === 'no-cabe' ? r.motivo : 'No se pudo hacer la copia completa.'} Se ha descargado el presupuesto (.json); guarda los PDF desde «Datos de la obra».`,
    );
  };
  return {
    label: conPlanos ? 'Descargar copia completa (.zip)' : 'Descargar copia (.json)',
    texto,
    vencida,
    conPlanos,
    copiar: () => void copiar(),
  };
}
