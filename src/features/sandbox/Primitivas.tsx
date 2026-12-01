import { useState, type ReactNode } from 'react';
import {
  Button,
  EmptyState,
  IvaSelect,
  Menu,
  type MenuEntry,
  Modal,
  Popover,
  Segmented,
  Sheet,
  Tabs,
  tabIds,
  TypeSelect,
  UdSelect,
} from '../../components';
import styles from './Sandbox.module.css';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <span className="sec-head">{title}</span>
      </div>
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}

const UNIDADES: [string, string][] = [
  ['ud', 'Unidad'],
  ['m', 'Metro lineal'],
  ['m²', 'Superficie'],
  ['m³', 'Volumen'],
  ['kg', 'Kilogramo'],
];

type Vista = 'medicion' | 'precio' | 'notas';
type Modo = 'origen' | 'parcial';

/**
 * Primitivas de la fase 1 de la auditoría de UI (`Button`, `Menu`, `Sheet`,
 * `Tabs`, `Segmented`), en su entrada del Sandbox: se ven y se prueban en los
 * dos temas con el conmutador de la barra de arriba.
 */
export function Primitivas() {
  const [ultima, setUltima] = useState('—');
  const [ud, setUd] = useState('m²');
  const [hoja, setHoja] = useState(false);
  const [dialogo, setDialogo] = useState(false);
  const [ivaDemo, setIvaDemo] = useState(0.1);
  const [udDemo, setUdDemo] = useState('m²');
  const [vista, setVista] = useState<Vista>('medicion');
  const [modo, setModo] = useState<Modo>('origen');

  const acciones: MenuEntry[] = [
    {
      id: 'subir',
      label: 'Subir',
      icon: 'arrowUp',
      hint: 'Alt ↑',
      onSelect: () => setUltima('Subir'),
    },
    {
      id: 'bajar',
      label: 'Bajar',
      icon: 'arrowDown',
      hint: 'Alt ↓',
      onSelect: () => setUltima('Bajar'),
    },
    { type: 'separator' },
    { id: 'copiar', label: 'Copiar partida', icon: 'copy', onSelect: () => setUltima('Copiar') },
    {
      id: 'duplicar',
      label: 'Duplicar con medición',
      icon: 'duplicate',
      onSelect: () => setUltima('Duplicar'),
    },
    { id: 'pegar', label: 'Pegar', icon: 'paste', disabled: true, onSelect: () => {} },
    {
      type: 'submenu',
      id: 'mover',
      label: 'Mover a…',
      icon: 'move',
      items: [
        { type: 'label', label: 'Capítulo de destino' },
        { id: 'c1', label: '1. Movimiento de tierras', onSelect: () => setUltima('Mover a 1') },
        { id: 'c2', label: '2. Cimentación', onSelect: () => setUltima('Mover a 2') },
        { id: 'c3', label: '3. Estructura', onSelect: () => setUltima('Mover a 3') },
      ],
    },
    { type: 'separator' },
    {
      id: 'borrar',
      label: 'Eliminar partida',
      icon: 'trash',
      danger: true,
      onSelect: () => setUltima('Eliminar'),
    },
  ];

  const unidades: MenuEntry[] = UNIDADES.map(([u, label]) => ({
    id: u,
    code: u,
    label,
    selected: u === ud,
    onSelect: () => setUd(u),
  }));

  const ids = tabIds('sandbox-partida', vista);

  return (
    <>
      <Section title="Botón · variantes y tamaños">
        <Button variant="primary">Exportar</Button>
        <Button>Cancelar</Button>
        <Button variant="text">Ver detalle</Button>
        <Button variant="primary" icon="plus">
          Añadir partida
        </Button>
        <Button icon="download">Descargar copia</Button>
        <Button icon="settings" aria-label="Ajustes" />
        <Button disabled>Desactivado</Button>
        <Button variant="primary" size="sm">
          Emitir
        </Button>
        <Button size="sm" icon="paste">
          Pegar
        </Button>
        <Button size="sm" variant="text" icon="pencil" aria-label="Editar" />
        <Button danger>Eliminar obra</Button>
        <Button danger variant="primary">
          Eliminar
        </Button>
        <Button danger variant="text" size="sm" icon="trash">
          Quitar
        </Button>
      </Section>

      <Section title="Menú · acciones, grupos, segundo nivel">
        <Menu
          label="Acciones de la partida"
          items={acciones}
          presentation="popover"
          trigger={({ props }) => (
            <Button {...props} icon="dots">
              Desplegable
            </Button>
          )}
        />
        <Menu
          label="Acciones de la partida"
          items={acciones}
          presentation="sheet"
          trigger={({ props }) => (
            <Button {...props} icon="dots">
              Hoja inferior
            </Button>
          )}
        />
        <Menu
          label="Acciones de la partida"
          items={acciones}
          align="end"
          trigger={({ props }) => (
            <Button {...props} icon="dots" aria-label="Automático: hoja en móvil" />
          )}
        />
        <span className={styles.nota}>Última acción: {ultima}</span>
      </Section>

      <Section title="Menú · dentro de un diálogo, y panel de contenido libre">
        <Button onClick={() => setDialogo(true)}>Abrir un diálogo con selectores</Button>
        <Popover
          label="De dónde sale"
          trigger={({ props }) => <Button {...props}>Panel (Popover)</Button>}
        >
          {(cerrar) => (
            <>
              <b>Planta baja · rev. B</b>
              <span>Página 2 · 1:50 · Superficie</span>
              <span className={styles.filaBtns}>
                <Button size="sm" onClick={cerrar}>
                  Ver en plano
                </Button>
                <Button size="sm" onClick={cerrar}>
                  Volver a medir
                </Button>
              </span>
            </>
          )}
        </Popover>
        <Modal
          open={dialogo}
          onClose={() => setDialogo(false)}
          title="Menús sobre un diálogo"
          subtitle="Se abren por encima; Escape cierra primero el menú"
        >
          <div className={styles.filaMuestra}>
            <IvaSelect rate={ivaDemo} onChange={setIvaDemo} />
            <UdSelect value={udDemo} onCommit={setUdDemo} ariaLabel="Unidad" />
            <TypeSelect value="MAT" onCommit={() => {}} ariaLabel="Tipo de recurso" />
            <Menu
              label="Acciones de la partida"
              items={acciones}
              trigger={({ props }) => (
                <Button {...props} icon="dots">
                  Acciones
                </Button>
              )}
            />
          </div>
        </Modal>
      </Section>

      <Section title="Menú · elegir un valor (código en columna)">
        <Menu
          label="Unidad de medida"
          kind="listbox"
          items={unidades}
          trigger={({ props }) => (
            <Button {...props} size="sm">
              <span className="mono">{ud}</span>
            </Button>
          )}
        />
      </Section>

      <Section title="Hoja inferior · contenido libre">
        <Button onClick={() => setHoja(true)}>Abrir hoja</Button>
        <Sheet
          open={hoja}
          onClose={() => setHoja(false)}
          title="Filtrar partidas"
          footer={
            <>
              <Button block onClick={() => setHoja(false)}>
                Cancelar
              </Button>
              <Button block variant="primary" onClick={() => setHoja(false)}>
                Aplicar
              </Button>
            </>
          }
        >
          <p className={styles.hojaTexto}>
            La hoja admite cualquier contenido. Tab no sale de ella, Escape y el toque fuera la
            cierran, y el foco vuelve al botón que la abrió.
          </p>
        </Sheet>
      </Section>

      <Section title="Pestañas (subrayado) · cambiar de sección">
        <div className={styles.tabsDemo}>
          <Tabs<Vista>
            id="sandbox-partida"
            ariaLabel="Secciones de la partida"
            value={vista}
            onChange={setVista}
            items={[
              { id: 'medicion', label: 'Medición', count: 2 },
              { id: 'precio', label: 'Justificación de precio', count: 1, countTone: 'warn' },
              { id: 'notas', label: 'Notas', disabled: true },
            ]}
          />
          <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} className={styles.tabPanel}>
            {vista === 'medicion'
              ? 'Líneas de medición de la partida.'
              : 'Descompuesto del precio.'}
          </div>
        </div>
        <Tabs<Vista>
          ariaLabel="Secciones (pequeñas)"
          size="sm"
          value={vista}
          onChange={setVista}
          items={[
            { id: 'medicion', label: 'Medición', icon: 'ruler' },
            { id: 'precio', label: 'Precio', icon: 'list' },
          ]}
        />
      </Section>

      <Section title="Segmentado · alternar un modo">
        <Segmented<Modo>
          ariaLabel="Qué se muestra"
          value={modo}
          onChange={setModo}
          items={[
            { id: 'origen', label: 'A origen' },
            { id: 'parcial', label: 'Esta certificación' },
          ]}
        />
        <Segmented<Modo>
          ariaLabel="Qué se muestra (pequeño)"
          size="sm"
          value={modo}
          onChange={setModo}
          items={[
            { id: 'origen', label: 'A origen' },
            { id: 'parcial', label: 'Esta certificación' },
          ]}
        />
      </Section>

      <Section title="Estado vacío · en línea y primera vez">
        <div className={styles.muestraVacios}>
          <EmptyState
            title="Comparativo de ofertas"
            actions={
              <>
                <Button variant="primary" icon="upload">
                  Añadir oferta (.bc3 o Excel)
                </Button>
                <Button icon="download">Exportar mediciones sin precios</Button>
              </>
            }
          >
            <p>Una frase con lo que sale aquí y por qué aún no hay nada; la acción que lo desbloquea, debajo.</p>
          </EmptyState>
          <div className={styles.muestraPrimera}>
            <EmptyState
              variant="first"
              title="Empieza la obra"
              actions={
                <>
                  <Button variant="primary" icon="upload">
                    Importar un .bc3
                  </Button>
                  <Button icon="plus">Empezar en blanco</Button>
                </>
              }
            >
              <p>Solo la obra vacía: título grande y las maneras de empezar, sobre la rejilla de puntos.</p>
            </EmptyState>
          </div>
        </div>
      </Section>
    </>
  );
}
