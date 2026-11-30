import { useEffect, useState, type ReactNode } from 'react';
import { Button, Modal, Segmented, type TabItem } from '../../components';
import { useObraStore } from '../../store';
import type { PrintTarget } from '../print';
import styles from './Exportar.module.css';

export type Formato = 'pdf' | 'docx' | 'xlsx' | 'bc3';

/** Lo que se puede exportar: un listado del presupuesto, la obra entera en
 *  .bc3, o una certificación (por su posición en `certs`). */
export type Listado =
  | 'obra'
  | 'presupuesto'
  | 'mediciones'
  | 'resumen'
  | 'cuadro1'
  | 'cuadro2'
  | 'liquidacion'
  | `cert-${number}`;

const NOMBRE_FORMATO: Record<Formato, string> = {
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  bc3: 'BC3',
};

/** Qué hace cada formato al pulsar: lo único que distingue un PDF de un Word. */
const QUE_HACE: Record<Formato, string> = {
  pdf: 'Abre el diálogo de imprimir del navegador: elige «Guardar como PDF».',
  docx: 'Descarga un .docx para retocarlo en un procesador de textos.',
  xlsx: 'Descarga un .xlsx con las cifras en celdas.',
  bc3: 'Descarga un .bc3 (FIEBDC-3), que abre cualquier programa de presupuestos.',
};

const DOCUMENTO: Formato[] = ['pdf', 'docx', 'xlsx'];

interface Fila {
  id: Listado;
  title: string;
  sub: string;
  formatos: Formato[];
}

/** El destino de impresión/documento de un listado (todos menos «obra»). */
function targetDe(id: Listado): PrintTarget {
  if (id.startsWith('cert-')) return { kind: 'cert', index: Number(id.slice(5)) };
  return { kind: id as Exclude<PrintTarget['kind'], 'cert'> } as PrintTarget;
}

/**
 * Modal Exportar (F7.1–F7.4; auditoría de UI, fase 6): una matriz listado ×
 * formato que se recorre en dos elecciones —qué listado y en qué formato— y una
 * sola acción, en vez de un botón por cada cruce (eran unos 30). Un listado que
 * no sale en un formato lo deja desactivado (la obra completa solo va en .bc3;
 * el .bc3 solo lleva la obra o las mediciones sin precios).
 *
 * `onExportPdf` monta el documento de impresión bajo demanda (→ `window.print()`
 * → «Guardar como PDF» del navegador); `onExportXlsx`/`onExportDocx` generan y
 * descargan el archivo.
 */
export function ExportModal({
  open,
  onClose,
  compact,
  inicial,
  onExportPdf,
  onExportXlsx,
  onExportDocx,
  onExportBc3,
}: {
  open: boolean;
  onClose: () => void;
  compact?: boolean;
  /** Listado elegido al abrir (Ofertas abre con «Mediciones sin precios»). */
  inicial?: Listado;
  onExportPdf: (target: PrintTarget) => void;
  onExportXlsx: (target: PrintTarget) => void;
  onExportDocx: (target: PrintTarget) => void;
  /** `sinPrecios`: las mediciones para pedir ofertas (docs/plan-ofertas.md). */
  onExportBc3: (sinPrecios?: boolean) => void;
}): ReactNode {
  const certs = useObraStore((s) => s.certs);
  const [listado, setListado] = useState<Listado>(inicial ?? 'presupuesto');
  const [formato, setFormato] = useState<Formato>('pdf');
  // Al abrir, el listado que pide quien abre; el formato se recuerda.
  useEffect(() => {
    if (open) setListado(inicial ?? 'presupuesto');
  }, [open, inicial]);

  const obra: Fila[] = [
    { id: 'obra', title: 'Obra completa', sub: 'Presupuesto y mediciones, para abrirla en otro programa', formatos: ['bc3'] },
    { id: 'presupuesto', title: 'Presupuesto y mediciones', sub: 'Partidas con precio, descripción y líneas de medición', formatos: DOCUMENTO },
    {
      id: 'mediciones',
      title: 'Mediciones sin precios',
      sub: 'Para pedir ofertas: el Excel y el .bc3 llevan el precio en blanco para rellenar',
      formatos: [...DOCUMENTO, 'bc3'],
    },
    { id: 'resumen', title: 'Resumen de presupuesto', sub: 'Importes y porcentajes por capítulo', formatos: DOCUMENTO },
    { id: 'cuadro1', title: 'Cuadro de precios nº 1', sub: 'Precio de cada partida en cifra y en letra', formatos: DOCUMENTO },
    { id: 'cuadro2', title: 'Cuadro de precios nº 2', sub: 'Precio de cada partida descompuesto', formatos: DOCUMENTO },
  ];
  const certificaciones: Fila[] =
    certs.length > 0
      ? [
          {
            id: 'liquidacion',
            title: 'Liquidación final',
            sub: `Presupuestado frente a ejecutado según la certificación nº ${certs[certs.length - 1]!.num}`,
            formatos: DOCUMENTO,
          },
          ...certs.map((c, i): Fila => {
            const congelados = c.snapshotAt
              ? ` · precios congelados ${new Date(c.snapshotAt).toLocaleDateString('es-ES')}`
              : '';
            return {
              id: `cert-${i}`,
              title: `Certificación nº ${c.num}`,
              sub: `${c.period || 'sin periodo'} · a origen${congelados}`,
              formatos: DOCUMENTO,
            };
          }),
        ]
      : [];

  const filas = [...obra, ...certificaciones];
  const elegida = filas.find((f) => f.id === listado) ?? obra[1]!;
  // Si el formato recordado no vale para este listado, el primero que sí.
  const fmt = elegida.formatos.includes(formato) ? formato : elegida.formatos[0]!;

  const exportar = () => {
    onClose();
    if (fmt === 'bc3') onExportBc3(elegida.id === 'mediciones');
    else if (fmt === 'pdf') onExportPdf(targetDe(elegida.id));
    else if (fmt === 'xlsx') onExportXlsx(targetDe(elegida.id));
    else onExportDocx(targetDe(elegida.id));
  };

  const formatos: TabItem<Formato>[] = (Object.keys(NOMBRE_FORMATO) as Formato[]).map((k) => ({
    id: k,
    label: NOMBRE_FORMATO[k],
    disabled: !elegida.formatos.includes(k),
  }));

  const grupo = (titulo: string, fs: Fila[]) => (
    <fieldset className={styles.grupo}>
      <legend className={`sec-head ${styles.legend}`}>{titulo}</legend>
      {fs.map((f) => (
        <label key={f.id} className={`${styles.fila} ${f.id === elegida.id ? styles.filaOn : ''}`}>
          <input
            type="radio"
            name="export-listado"
            className={styles.radio}
            checked={f.id === elegida.id}
            onChange={() => setListado(f.id)}
          />
          <span className={styles.filaTexto}>
            <span className={styles.filaTitulo}>{f.title}</span>
            <span className={styles.filaSub}>{f.sub}</span>
          </span>
          <span className={styles.filaFormatos} aria-hidden>
            {f.formatos.map((k) => NOMBRE_FORMATO[k]).join(' · ')}
          </span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      compact={compact}
      title="Exportar"
      subtitle="Elige el listado y el formato"
      footer={
        <div className={styles.pie}>
          <div className={styles.pieFormato}>
            <Segmented ariaLabel="Formato" items={formatos} value={fmt} onChange={setFormato} />
            <span className={styles.queHace}>{QUE_HACE[fmt]}</span>
          </div>
          <Button variant="primary" icon="download" block={compact} onClick={exportar}>
            Exportar a {NOMBRE_FORMATO[fmt]}
          </Button>
        </div>
      }
    >
      {grupo('Obra', obra)}
      {certificaciones.length > 0 && grupo('Certificaciones de obra', certificaciones)}
    </Modal>
  );
}
