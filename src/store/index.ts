/* Barrel del store de la obra: estado + acciones + selectores derivados. */
export {
  ALL,
  SCHEMA_VERSION,
  useObraStore,
  tiendaAparte,
  seedObraData,
  blankObraData,
  toSerializable,
  fromSerializable,
  copyTargetOf,
} from './obraStore';
export type {
  CertMode,
  CopyTarget,
  CowChoice,
  Lateral,
  MedResult,
  NewMedLine,
  ObraData,
  ObraState,
} from './obraStore';
export {
  selectCertChapterRows,
  selectCertTotals,
  selectChapterTotals,
  selectCiPropuesto,
  selectCopyContra,
  selectCopyTarget,
  selectCostesDirectos,
  selectCostesIndirectos,
  selectCounts,
  selectPec,
  selectPem,
  selectPreciosPorFuente,
  selectRecursoUsage,
  selectResumen,
  selectRetenidoAcumulado,
  selectTotalConIva,
} from './selectors';
export type { Counts } from './selectors';
export { useClipboardStore } from './clipboardStore';
export { useToastStore, type ToastAction, type ToastTone } from './toastStore';
export { setBloqueoEdicion, permitirCarga } from './soloLectura';
