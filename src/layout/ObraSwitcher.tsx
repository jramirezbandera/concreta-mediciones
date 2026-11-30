/* ===========================================================================
   ObraSwitcher — selector de obra (multi-obra T-10, PR2). Dropdown junto al
   nombre de obra: lista las obras guardadas, conmuta entre ellas, crea una nueva
   y borra (con confirmación; nunca la última). Decisión eng-review D6: un control
   DEDICADO, separado de las pestañas de VISTA (un eje "qué obra", otro "qué
   vista"). El desplegable es la primitiva `Menu` (hoja inferior en móvil); borrar
   una obra va en un segundo nivel y pide confirmación en un diálogo.
   Conectado: lee `useSessionStore` y llama a la orquestación de `persist/sync`.
   =========================================================================== */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { Menu, MenuList, type MenuEntry } from '../components/Menu';
import { Modal } from '../components/Modal';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { deleteObraById, newObra, switchObra, useSessionStore } from '../persist';
import {
  abrirCarpeta,
  abrirObraDeCarpeta,
  dejarLaCarpeta,
  hayCarpetas,
  pasarACarpeta,
  useCarpetaStore,
  type Directorio,
  type ResultadoCarpeta,
} from '../persist/carpeta';
import { CarpetaChip } from '../features/carpeta/CarpetaChip';
import { TrabajarConClaude } from '../features/carpeta/TrabajarConClaude';
import { useObraStore, useToastStore } from '../store';
import styles from './ObraSwitcher.module.css';

/** El resultado de pasar, abrir o dejar una carpeta, en un aviso (nada si se canceló). */
const avisar = (r: ResultadoCarpeta): void => {
  if (r.mensaje) useToastStore.getState().show(r.mensaje, undefined, { tone: r.ok ? 'ok' : 'warn' });
};

/** Un fallo de persistencia (cuota llena, IndexedDB caído) al crear/conmutar/
 *  borrar rechazaba ANTES de tocar el chip de guardado: el clic simplemente no
 *  hacía nada, sin rastro (auditoría E-04/A-05). Ahora al menos avisa. */
const opFailed = (err: unknown): void => {
  console.error('Operación de obra falló:', err);
  useToastStore.getState().show('No se pudo completar la operación. Comprueba el espacio del navegador y reintenta.');
};

export function ObraSwitcher() {
  const obras = useSessionStore((s) => s.obras);
  const activeId = useSessionStore((s) => s.activeId);
  const switching = useSessionStore((s) => s.switching);
  // Nombre vivo de la obra en pantalla (cubre la demo nueva aún sin registrar).
  const liveName = useObraStore((s) => s.obra.denominacion);
  const setView = useObraStore((s) => s.setView);

  const bp = useBreakpoint();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Prompt de nombre al crear una obra nueva: en vez de crearla en silencio con
  // "Obra nueva", pregunta el nombre antes (el usuario suele quererlo nombrado ya).
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');
  const carpetas = useCarpetaStore((s) => s.carpetas);
  const enCarpeta = !!(activeId && carpetas[activeId]);
  const [conClaude, setConClaude] = useState(false);
  /** «Abrir carpeta» con varias obras dentro: cuál. */
  const [eligiendo, setEligiendo] = useState<{ dir: Directorio; ficheros: string[] } | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Enfoca el input del prompt. Este efecto (del padre) corre DESPUÉS del que el
  // Modal usa para enfocar su botón de cierre, así que gana y deja el cursor listo.
  useEffect(() => {
    if (naming) nameInputRef.current?.focus();
  }, [naming]);

  const activeName = obras.find((o) => o.id === activeId)?.name || liveName;
  // El selector lista solo obras de TRABAJO; las de solo-referencia (importadas
  // para copiar) viven en el panel de Referencia, no aquí.
  const workObras = obras.filter((o) => o.kind !== 'reference');

  const startNaming = () => {
    setNewName('');
    setNaming(true);
  };

  const confirmNaming = () => {
    newObra(newName.trim() || undefined).catch(opFailed); // vacío → nombre por defecto
    setNaming(false);
  };

  const onAbrirCarpeta = () => {
    abrirCarpeta()
      .then((r) => {
        if ('varias' in r) setEligiendo({ dir: r.dir, ficheros: r.ficheros });
        else avisar(r);
      })
      .catch(opFailed);
  };
  const onPasarACarpeta = () => {
    pasarACarpeta().then(avisar).catch(opFailed);
  };
  const onDejarCarpeta = () => {
    dejarLaCarpeta()
      .then(() =>
        useToastStore.getState().show('La obra ya no usa su carpeta: sigue en el navegador, y el fichero, en la carpeta.'),
      )
      .catch(opFailed);
  };

  const porBorrar = workObras.find((o) => o.id === confirmId);

  const items: MenuEntry[] = [
    ...(workObras.length > 0
      ? workObras.map(
          (o): MenuEntry => ({
            id: o.id,
            label: o.name,
            detail: carpetas[o.id] ? `En la carpeta ${carpetas[o.id]!.carpeta}` : undefined,
            selected: o.id === activeId,
            onSelect: () => {
              if (o.id !== activeId) switchObra(o.id).catch(opFailed);
            },
          }),
        )
      : [{ type: 'label', label: 'Aún no hay obras guardadas' } as const]),
    { type: 'separator' },
    { id: 'nueva', label: 'Nueva obra', icon: 'plus', onSelect: startNaming },
    // La vista Importar ya no es una pestaña (se usa una vez por obra): se llega
    // aquí y desde el presupuesto vacío.
    {
      id: 'importar',
      label: 'Importar obra (.bc3)…',
      detail: 'Presto, Arquímedes o CYPE. Sustituye la obra abierta',
      icon: 'upload',
      onSelect: () => setView('import'),
    },
    ...(hayCarpetas()
      ? [
          { id: 'abrir-carpeta', label: 'Abrir carpeta…', icon: 'folder', onSelect: onAbrirCarpeta } as const,
          enCarpeta
            ? ({ id: 'dejar-carpeta', label: 'Dejar de usar la carpeta', icon: 'x', onSelect: onDejarCarpeta } as const)
            : ({ id: 'pasar-carpeta', label: 'Pasar a una carpeta…', icon: 'upload', onSelect: onPasarACarpeta } as const),
        ]
      : []),
    { id: 'claude', label: 'Trabajar con Claude…', icon: 'assistant', onSelect: () => setConClaude(true) },
    ...(workObras.length > 0
      ? ([
          { type: 'separator' },
          {
            type: 'submenu',
            id: 'borrar',
            label: 'Borrar una obra…',
            icon: 'trash',
            danger: true,
            items: workObras.map((o) => ({
              id: `borrar-${o.id}`,
              label: `Borrar ${o.name}`,
              icon: 'trash',
              danger: true,
              onSelect: () => setConfirmId(o.id),
            })),
          },
        ] satisfies MenuEntry[])
      : []),
  ];

  return (
    <div className={styles.wrap}>
      <Menu
        label="Obras"
        minWidth={260}
        items={items}
        trigger={({ props }) => (
          <button
            type="button"
            {...props}
            disabled={switching}
            title="Cambiar de obra"
            className={`tcol tap-target ${styles.trigger}`}
          >
            <Icon name="folder" size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
            <span className={styles.triggerName} data-obra-nombre="">
              {activeName}
            </span>
            <Icon name="chevronDown" size={14} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
          </button>
        )}
      />
      <CarpetaChip />

      {porBorrar && (
        <Modal
          open
          onClose={() => setConfirmId(null)}
          compact={bp.isMobile}
          icon="trash"
          title="¿Borrar la obra?"
          subtitle={porBorrar.name}
          footer={
            <>
              <Button variant="text" onClick={() => setConfirmId(null)}>
                Cancelar
              </Button>
              <Button
                danger
                onClick={() => {
                  deleteObraById(porBorrar.id).catch(opFailed);
                  setConfirmId(null);
                }}
              >
                Borrar
              </Button>
            </>
          }
        >
          <p className={styles.borrarTexto}>
            Se borra de este navegador con sus mediciones y certificaciones. No se puede deshacer.
          </p>
        </Modal>
      )}

      {conClaude && <TrabajarConClaude compact={bp.isMobile} onClose={() => setConClaude(false)} />}

      {eligiendo && (
        <Modal
          open
          onClose={() => setEligiendo(null)}
          compact={bp.isMobile}
          icon="folder"
          title="¿Qué obra abres?"
          subtitle={`La carpeta ${eligiendo.dir.name} tiene ${eligiendo.ficheros.length} obras`}
        >
          <MenuList
            label="Obras de la carpeta"
            onDone={() => setEligiendo(null)}
            items={eligiendo.ficheros.map((f) => ({
              id: f,
              label: f,
              icon: 'doc',
              onSelect: () => abrirObraDeCarpeta(eligiendo.dir, f).then(avisar).catch(opFailed),
            }))}
          />
        </Modal>
      )}

      {naming && (
        <Modal
          open
          onClose={() => setNaming(false)}
          closeOnOverlay={false}
          compact={bp.isMobile}
          icon="folder"
          title="Nueva obra"
          subtitle="Ponle un nombre para identificarla en el selector"
          footer={
            <>
              <button
                type="button"
                onClick={() => setNaming(false)}
                className={`tcol ${styles.nameCancel}`}
              >
                Cancelar
              </button>
              <button type="button" onClick={confirmNaming} className={styles.nameCreate}>
                Crear obra
              </button>
            </>
          }
        >
          <label className={styles.nameField}>
            <span className={`caps ${styles.nameLabel}`}>Nombre de la obra</span>
            <input
              ref={nameInputRef}
              className={styles.nameInput}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmNaming();
              }}
              placeholder="Obra nueva"
            />
          </label>
        </Modal>
      )}
    </div>
  );
}
