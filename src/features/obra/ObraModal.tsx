import type { InputHTMLAttributes } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { edificioDe, type Edificio } from '../../core/edificio';
import { useObraStore } from '../../store';
import { CampoNum } from '../residuos/Campos';
import { DireccionFacultativaEditor } from './DireccionFacultativaEditor';
import { ProjectBackup } from './ProjectBackup';
import styles from './ObraModal.module.css';

/** Cómo se rellena un campo: el teclado que saca el móvil y lo que el navegador
 *  puede proponer. Un NIF o una referencia catastral no se corrigen ni se
 *  capitalizan solos. */
type Tipo = 'texto' | 'nombre' | 'empresa' | 'direccion' | 'ciudad' | 'provincia' | 'codigo' | 'tel' | 'email';

const ATRIBUTOS: Record<Tipo, InputHTMLAttributes<HTMLInputElement>> = {
  texto: {},
  nombre: { autoComplete: 'name' },
  empresa: { autoComplete: 'organization' },
  direccion: { autoComplete: 'street-address' },
  ciudad: { autoComplete: 'address-level2' },
  provincia: { autoComplete: 'address-level1' },
  codigo: { autoComplete: 'off', spellCheck: false, autoCapitalize: 'characters' },
  tel: { type: 'tel', autoComplete: 'tel', inputMode: 'tel' },
  email: { type: 'email', autoComplete: 'email', inputMode: 'email', spellCheck: false, autoCapitalize: 'none' },
};

/** Ancho del campo en la rejilla de seis columnas. */
type Ancho = 'entero' | 'medio' | 'tercio';

/** [ruta, etiqueta, tipo, ancho]. Ruta anidada → `setObraPath`. */
type FieldDef = [path: string, label: string, tipo: Tipo, ancho: Ancho];
type Section = [title: string, fields: FieldDef[]];

/** Mapa de campos (prototipo `app.jsx:146-151`). Las rutas con `.` son anidadas. */
const SECTIONS: Section[] = [
  [
    'Obra',
    [
      ['denominacion', 'Denominación', 'texto', 'entero'],
      ['direccion', 'Emplazamiento', 'texto', 'entero'],
      ['localidad', 'Localidad', 'ciudad', 'medio'],
      ['provincia', 'Provincia', 'provincia', 'medio'],
      ['refCatastral', 'Ref. catastral', 'codigo', 'medio'],
      ['expediente', 'Expediente nº', 'codigo', 'medio'],
    ],
  ],
  [
    'Promotor (propiedad)',
    [
      ['promotor.nombre', 'Nombre o razón social', 'nombre', 'entero'],
      ['promotor.nif', 'NIF / CIF', 'codigo', 'tercio'],
      ['promotor.telefono', 'Teléfono', 'tel', 'tercio'],
      ['promotor.email', 'Email', 'email', 'tercio'],
      ['promotor.direccion', 'Dirección', 'direccion', 'entero'],
    ],
  ],
  [
    'Empresa constructora',
    [
      ['constructor.nombre', 'Empresa', 'empresa', 'entero'],
      ['constructor.cif', 'CIF', 'codigo', 'tercio'],
      ['constructor.jefe', 'Jefe de obra', 'nombre', 'tercio'],
      ['constructor.telefono', 'Teléfono', 'tel', 'tercio'],
      ['constructor.direccion', 'Dirección', 'direccion', 'entero'],
    ],
  ],
];

/** Datos del edificio que leen los anejos (TD2): [campo, etiqueta, unidad, decimales, mínimo]. */
const EDIFICIO: Array<[keyof Edificio, string, string | undefined, number, number]> = [
  ['superficieConstruida', 'Superficie construida', 'm²', 2, 0],
  ['plantasSobreRasante', 'Plantas sobre rasante', undefined, 0, 1],
  ['plantasBajoRasante', 'Plantas bajo rasante', undefined, 0, 0],
];

/** Lee una ruta anidada de la obra; devuelve '' si no es un string presente. */
function getPath(obj: unknown, path: string): string {
  const v = path
    .split('.')
    .reduce<unknown>(
      (o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined),
      obj,
    );
  return typeof v === 'string' ? v : '';
}

const FORM_ID = 'obra-datos';

export interface ObraModalProps {
  open: boolean;
  onClose: () => void;
  compact?: boolean;
}

/**
 * Modal «Datos de la obra» (F6.2; auditoría de UI, fase 6): un formulario de
 * verdad. Cada bloque es un `fieldset` con su `legend`; cada campo, su etiqueta,
 * su tipo (teléfono, email) y lo que el navegador puede autocompletar; Intro
 * en cualquier campo cierra, como «Hecho». Se guarda al teclear (`setObraPath`
 * por ruta anidada), así que no hay «Cancelar» que deshaga nada: Deshacer lo hace.
 *
 * La copia de seguridad va al final, aparte: no es un dato de la obra.
 */
export function ObraModal({ open, onClose, compact }: ObraModalProps) {
  const obra = useObraStore((s) => s.obra);
  const setObraPath = useObraStore((s) => s.setObraPath);
  const setEdificio = useObraStore((s) => s.setEdificio);
  const edificio = edificioDe(obra);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Datos de la obra"
      subtitle="Personalizan los documentos exportados"
      compact={compact}
      closeOnOverlay={false}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" block={compact}>
          Hecho
        </Button>
      }
    >
      <form
        id={FORM_ID}
        className={styles.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        {SECTIONS.map(([title, fields]) => (
          <fieldset key={title} className={styles.section}>
            <legend className={`sec-head ${styles.legend}`}>{title}</legend>
            <div className={`${styles.grid} ${compact ? styles.one : ''}`}>
              {fields.map(([path, label, tipo, ancho]) => (
                <label key={path} className={`${styles.field} ${styles[ancho]}`}>
                  <span className={styles.fLabel}>{label}</span>
                  <input
                    className={styles.input}
                    name={path}
                    {...ATRIBUTOS[tipo]}
                    value={getPath(obra, path)}
                    onChange={(e) => setObraPath(path, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset className={styles.section}>
          <legend className={`sec-head ${styles.legend}`}>Edificio</legend>
          <div className={`${styles.grid} ${compact ? styles.one : ''}`}>
            {EDIFICIO.map(([k, label, unidad, dec, min]) => (
              <label key={k} className={`${styles.field} ${styles.tercio}`}>
                <span className={styles.fLabel}>{label}</span>
                <CampoNum ariaLabel={label} unidad={unidad} dec={dec} min={min} placeholder="—" value={edificio[k]} onCommit={(v) => setEdificio({ [k]: v })} />
              </label>
            ))}
          </div>
          <p className={styles.nota}>Los usan el estudio de residuos y el plan de control de calidad.</p>
        </fieldset>
        <fieldset className={styles.section}>
          <legend className={`sec-head ${styles.legend}`}>Dirección facultativa</legend>
          <DireccionFacultativaEditor compact={compact} />
        </fieldset>
        {/* Intro en un campo envía el formulario (un formulario con un solo botón
            de envío fuera de él no lo hace en todos los navegadores). */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
      <ProjectBackup onImported={onClose} />
    </Modal>
  );
}
