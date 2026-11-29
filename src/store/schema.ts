/* ===========================================================================
   store/schema — shape serializable de la obra + migraciones (F-04).
   ---------------------------------------------------------------------------
   Extraído de `obraStore` (F-04): reúne el estado de DOMINIO serializable
   (`ObraData`), su versión de esquema, las migraciones en cadena y las
   funciones de seed/serialización. NO depende del store (solo de `core/`), así
   la capa de persistencia (`persist/`) lo consume sin arrastrar las ~53
   acciones del store.
   =========================================================================== */
import type { Banco, Cert, Chapter, Ilegible, LineaCertificada, MedLine, Obra, PartidaBaja, PartidasMap, PlanoMeta, Rates } from '../core/types';
import { apartarIlegibles } from '../core/planoDatos';
import { numeroEdificio } from '../core/edificio';
import { apartarRcdIlegibles } from '../core/rcd/datos';
import { opcionPorDefecto, plantasEco, plantasEcoBasico } from '../core/rcd/ecoeficiencia';
import type { EstudioRcdDatos } from '../core/rcd/tipos';
import { apartarPccIlegibles } from '../core/pcc/datos';
import type { PlanCalidadDatos } from '../core/pcc/tipos';
import { apartarOfertasIlegibles, type Oferta } from '../core/ofertas';
import { apartarEssIlegible } from '../core/ess/guardado';
import { apartarPlanIlegible, type PlanMedicion } from '../core/planMedicion';
import { apartarZonasIlegibles, type Zona } from '../core/zonas';
import type { EstudioSsDatos } from '../core/ess/tipos';
import { buildRecursos, precioCuadraDescompuesto, recursoUsage } from '../core/banco';
import { CHAPTERS, DEFAULT_OBRA, DEFAULT_RATES, PARTIDAS, makeCertsInit } from '../core/seed';
import { nextAgenteId } from './base';

/**
 * Versión del shape serializable de la obra (§0 decisión 4: schemaVersion +
 * ruta de migración desde el día uno). `fromSerializable` migra en CADENA las
 * versiones < SCHEMA_VERSION (hydrate de IndexedDB e import .json pasan ambos
 * por ahí); las > SCHEMA_VERSION se rechazan (archivo de una app más nueva).
 *
 *   v1 → v2 (2026-06-12, jerarquía N niveles): `SubChapter` pasa a ser
 *   recursivo (`children?`). Migración IDENTIDAD: un árbol de 2 niveles ya es
 *   un caso degenerado válido del recursivo; solo se sella la versión.
 *
 *   v2 → v3 (2026-07-03, tombstones de la auditoría): nuevo mapa `bajas` con
 *   el rastro (code/title/ud) de las partidas borradas que alguna cert tiene
 *   certificadas — así «Eliminado del presupuesto» las muestra CON NOMBRE.
 *   Migración: `bajas: {}` (los borrados anteriores a v3 no dejaron rastro y
 *   salen como fila genérica).
 *
 *   v3 → v4 (2026-07-04, pies de firma por rol): la firma única
 *   (`obra.redactor` + `obra.lugar` + `obra.fecha`) se sustituye por
 *   `obra.direccionFacultativa: Agente[]`. Migración: siembra un «Director de
 *   obra» desde el `redactor` si tenía nombre y BORRA los campos viejos (limpia,
 *   no datos muertos).
 *
 *   v4 → v5 (2026-08-31, costes indirectos de obra): `rates.ci` (fracción de CI
 *   sobre los costes directos, DENTRO del PEM). Migración: `ci: 0` — la obra
 *   guardada se presupuestó sin esa línea, así que su PEM no puede moverse al
 *   abrirla; quien quiera el CI lo pone en la hoja Resumen.
 *
 *   v5 → v6 (2026-09-26, medir sobre planos PDF): `planos` (los PDF adjuntos,
 *   sus escalas y etiquetas) y `MedLine.origen` (de qué plano sale cada línea).
 *   Migración: `planos: []`. v6 guarda en su propio espacio de claves
 *   (`concreta6.*`, ver persist) y trae desde ya los campos de A1 y B, así las
 *   subetapas siguientes no suben la versión. Regla: todo cambio que amplíe las
 *   formas o los valores válidos que se guardan sube `SCHEMA_VERSION`, para que
 *   el código anterior pase a solo lectura (Etapa 0) en vez de reinterpretar.
 *
 *   v6 → v7 (2026-10-16, estudio de gestión de residuos): `estudioRcd` (datos
 *   del estudio) y `Partida.rcd` (residuo de cada partida), los dos opcionales
 *   (docs/plan-estudio-residuos.md). Migración: solo sube la versión. Se sube
 *   por la regla de arriba: una pestaña con la app anterior pasa a solo lectura
 *   en vez de borrar los `rcd` al guardar. Mismo espacio de claves `concreta6.*`.
 *
 *   v7 → v8 (2026-10-26, plan de control de calidad): `planCalidad` (datos del
 *   plan) y `Partida.pcc` (control de cada partida), los dos opcionales
 *   (docs/plan-control-calidad.md §14). Migración: solo sube la versión, por la
 *   misma regla que v7. Mismo espacio de claves `concreta6.*`.
 *
 *   v8 → v9 (2026-10-27, TD2): la superficie construida y las plantas pasan a
 *   la ficha (`obra.superficieConstruida`, `plantasSobreRasante`,
 *   `plantasBajoRasante`) y las leen los dos anejos. Migración: `migrarEdificio`;
 *   si residuos y calidad no coinciden, manda residuos (calidad avisa al
 *   reabrir el plan si su Word ya salió con otro número; residuos no guarda lo
 *   emitido). Mismo espacio de claves `concreta6.*`.
 *
 *   v9 → v10 (2026-11-01, comparativo de ofertas): `ofertas` (las de las
 *   constructoras, casadas con las partidas), opcional (docs/plan-ofertas.md).
 *   Migración: solo sube la versión, por la regla de v6. Mismo espacio de
 *   claves `concreta6.*`.
 *
 *   v10 → v11 (2026-11-01, estudio de seguridad y salud): `seguridadSalud`
 *   (datos del estudio; las fichas se proponen desde las partidas y solo se
 *   guarda lo que cambia el técnico), opcional (docs/plan-seguridad-salud.md).
 *   Migración: solo sube la versión. Mismo espacio de claves `concreta6.*`.
 *
 *   v11 → v12 (2026-11-01, certificar por líneas): `Cert.lineSnap` guarda el
 *   comentario y las dimensiones de cada línea certificada al marcarla.
 *   Migración: `migrarLineSnap` lo rellena con las líneas marcadas que aún
 *   existen en la medición (las ya borradas siguen sin nombre). Mismo espacio
 *   de claves `concreta6.*`.
 *
 *   v12 → v13 (2026-11-01, emitir certificaciones, T-2): `Cert.emitidaAt` y
 *   `Cert.historial`, opcionales. Migración: solo sube la versión (las certs
 *   de antes son borradores). Mismo espacio de claves `concreta6.*`.
 *
 *   v13 → v14 (2026-11-27, plan de medición, B3): `planMedicion` (las filas de
 *   qué se mide en cada plano, su aprobación y su comprobación) y
 *   `OrigenCad.fila` (con qué fila se midió una línea), los dos opcionales
 *   (docs/plan-medicion-agentica-planos.md §6). Migración: solo sube la
 *   versión, por la regla de v6. Mismo espacio de claves `concreta6.*`.
 *
 *   v14 → v15 (2026-11-28, la fuente del precio, B4): `Partida.precioFuente`
 *   (de una base, adaptada, de una oferta o a mano, con un texto que dice de
 *   dónde), opcional (docs/plan-medicion-agentica-planos.md §7). Migración:
 *   solo sube la versión; en las partidas de antes la fuente se deduce
 *   (`core/precioFuente`). Mismo espacio de claves `concreta6.*`.
 *
 *   v15 → v16 (2026-11-28, las mediciones derivadas): `MedLine.origen` puede
 *   ser un `OrigenDerivada` (`tipo: 'derivada'`: la línea vale k veces la
 *   cantidad de otra partida; `core/medDerivada`). Migración: solo sube la
 *   versión, por la regla de v6. Mismo espacio de claves `concreta6.*`.
 *
 *   v16 → v17 (2026-11-28, las zonas con nombre): `zonas` (los rectángulos con
 *   nombre de cada plano), `Consulta.zona` y la parte `{ por: 'zona' }` de una
 *   línea medida, todos opcionales (`core/zonas`). Migración: solo sube la
 *   versión, por la regla de v6. Mismo espacio de claves `concreta6.*`.
 *
 *   v17 → v18 (2026-11-29, sombreados, rótulos y circuitos): en la consulta de
 *   una línea medida, `sombreados` y `patron` (los HATCH), `texto` (el
 *   recuento de rótulos) y `rotulo` (el que lleva cada elemento al lado), y la
 *   parte `{ por: 'rotulo' }` (una línea por circuito), todos opcionales
 *   (`core/cadConsulta`, `core/cadLineas`). Migración: solo sube la versión,
 *   por la regla de v6. Mismo espacio de claves `concreta6.*`.
 */
export const SCHEMA_VERSION = 18;

/** Estado de dominio de la obra (lo que persistiría en F6). Serializable. */
export interface ObraData {
  /** Versión del shape (para migración al cargar; ver SCHEMA_VERSION). */
  schemaVersion: number;
  chapters: Chapter[];
  partidas: PartidasMap;
  recursos: Banco;
  certs: Cert[];
  rates: Rates;
  obra: Obra;
  /** Tombstones (v3): partidas borradas con importe certificado, por id — las
   *  certs las muestran CON NOMBRE en «Eliminado del presupuesto». Ver
   *  `PartidaBaja` (core/types). */
  bajas: Record<string, PartidaBaja>;
  /** Planos adjuntos (v6): metadatos, escalas y etiquetas. Los bytes del PDF
   *  van aparte, en el almacén `concreta-planos`, por su huella. */
  planos: PlanoMeta[];
  /** Estudio de gestión de residuos (v7): los datos que no son de una partida.
   *  Ausente = la obra no tiene estudio. Ver `core/rcd/tipos`. */
  estudioRcd?: EstudioRcdDatos;
  /** Plan de control de calidad (v8): los datos que no son de una partida.
   *  Ausente = la obra no tiene plan. Ver `core/pcc/tipos`. */
  planCalidad?: PlanCalidadDatos;
  /** Ofertas de las constructoras (v10). Ausente = ninguna. Ver `core/ofertas`. */
  ofertas?: Oferta[];
  /** Estudio de seguridad y salud (v11): los datos que no salen del presupuesto.
   *  Ausente = la obra no tiene estudio. Ver `core/ess/tipos`. */
  seguridadSalud?: EstudioSsDatos;
  /** Plan de medición (v14): qué se mide en cada plano y a qué partida va.
   *  Ausente = la obra no tiene plan. Ver `core/planMedicion`. */
  planMedicion?: PlanMedicion;
  /** Las zonas con nombre de los planos (v17). Ausente = ninguna. Ver `core/zonas`. */
  zonas?: Zona[];
  /** Datos de planos que romperían el render y se apartaron al cargar, con su
   *  valor crudo y su ruta. Se escriben de vuelta tal cual (ver
   *  `core/planoDatos.apartarIlegibles`). Ausente = ninguno. */
  _ilegible?: Ilegible[];
}

/**
 * Claves MUTABLES del dominio (todo `ObraData` salvo `schemaVersion`, que es
 * constante en runtime). FUENTE ÚNICA para las tres suscripciones/vistas del
 * dominio: el autosave (`persist/sync.domainSlice`), el historial de undo
 * (`store/temporal.partialize`) y esta serialización. La auditoría 2026-07-05
 * encontró las listas divergidas (el autosave omitía `bajas`); derivarlas de
 * aquí convierte el drift en imposible.
 */
export const DOMAIN_KEYS = [
  'chapters',
  'partidas',
  'recursos',
  'certs',
  'rates',
  'obra',
  'bajas',
  'planos',
  'estudioRcd',
  'planCalidad',
  'ofertas',
  'seguridadSalud',
  'planMedicion',
  'zonas',
  '_ilegible',
] as const satisfies readonly (keyof ObraData)[];
export type DomainKey = (typeof DOMAIN_KEYS)[number];

/** Exhaustividad EN COMPILACIÓN: añadir un campo a `ObraData` sin listarlo en
 *  `DOMAIN_KEYS` (o excluirlo aquí a propósito, como `schemaVersion`) rompe el
 *  build nombrando la clave que falta — el drift silencioso era el bug. */
type MissingDomainKey = Exclude<keyof ObraData, 'schemaVersion' | DomainKey>;
const domainKeysExhaustive: MissingDomainKey extends never
  ? true
  : ['falta en DOMAIN_KEYS:', MissingDomainKey] = true;
void domainKeysExhaustive;

/**
 * Construye el estado de dominio desde `core/seed`. Clona partidas/capítulos
 * (en F2 se mutan), deriva el banco con `buildRecursos` y siembra el histórico
 * de certificaciones. Las tasas y la obra se copian (no se comparte referencia
 * con el seed para no contaminarlo entre stores/tests).
 */
export function seedObraData(): ObraData {
  const partidas = structuredClone(PARTIDAS);
  const recursos = buildRecursos(partidas);
  // §0 decisión 6: el precio de una partida semilla/importada es AUTORIDAD de la
  // fuente. La descomposición demo es ilustrativa y no siempre suma al precio
  // (p111: descompUnit 9,27 € vs precio 18,42 €). Sin marcar override, el sync de
  // recursos de F2 (precioSegunModo) colapsaría el precio al descompuesto y el PEM
  // dejaría de cuadrar. Marcamos override donde no cuadra → precio fijo y seguro;
  // la señal de override (data-driven, precio≠descompUnit) sigue saltando igual.
  for (const ps of Object.values(partidas))
    for (const p of ps) if (!precioCuadraDescompuesto(p, recursos)) p.precioManual = true;
  return {
    schemaVersion: SCHEMA_VERSION,
    chapters: structuredClone(CHAPTERS),
    partidas,
    recursos,
    certs: makeCertsInit(partidas),
    rates: { ...DEFAULT_RATES },
    obra: { ...DEFAULT_OBRA },
    bajas: {},
    planos: [],
    // Explícito (aunque sea opcional): `reset` hace Object.assign con esto y un
    // campo ausente no borraría el estudio de la obra anterior.
    estudioRcd: undefined,
    planCalidad: undefined,
    ofertas: undefined,
    seguridadSalud: undefined,
    planMedicion: undefined,
    zonas: undefined,
  };
}

/**
 * Obra EN BLANCO para "nueva obra" (multi-obra, T-10): sin capítulos/partidas/
 * recursos, una certificación vacía lista para editar, tasas por defecto. No
 * arrastra el contenido demo del seed (eso confundiría: cada obra nueva con
 * "Movimiento de tierras" de ejemplo). El usuario añade capítulos con el "+".
 */
export function blankObraData(name = 'Obra nueva'): ObraData {
  return {
    schemaVersion: SCHEMA_VERSION,
    chapters: [],
    partidas: {},
    recursos: {},
    certs: [{ id: 'c1', num: 1, period: '', retencion: 0, data: {} }],
    rates: { ...DEFAULT_RATES },
    obra: { denominacion: name, direccion: '', localidad: '' },
    bajas: {},
    planos: [],
    estudioRcd: undefined,
    planCalidad: undefined,
    ofertas: undefined,
    seguridadSalud: undefined,
    planMedicion: undefined,
    zonas: undefined,
  };
}

/** Extrae el estado de dominio serializable (sin estado de UI). Lo usa F6. */
export function toSerializable(s: ObraData): ObraData {
  // D-04 (GC conservador): fuera la BASURA de `addItem` cancelados — recursos
  // que ya no usa ninguna partida Y siguen vacíos (sin desc y precio 0). Los
  // sin uso CON datos se conservan a propósito (memoria de precios del banco).
  const usage = recursoUsage(s.partidas);
  let recursos = s.recursos;
  const junk = Object.keys(recursos).filter((code) => {
    const r = recursos[code]!;
    return !usage[code] && !r.desc && !(r.precio > 0);
  });
  if (junk.length > 0) {
    recursos = { ...recursos };
    for (const code of junk) delete recursos[code];
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    chapters: s.chapters,
    partidas: s.partidas,
    recursos,
    certs: s.certs,
    rates: s.rates,
    obra: s.obra,
    bajas: s.bajas,
    planos: s.planos ?? [],
    ...(s.estudioRcd ? { estudioRcd: s.estudioRcd } : {}),
    ...(s.planCalidad ? { planCalidad: s.planCalidad } : {}),
    ...(s.ofertas?.length ? { ofertas: s.ofertas } : {}),
    ...(s.seguridadSalud ? { seguridadSalud: s.seguridadSalud } : {}),
    ...(s.planMedicion?.filas.length ? { planMedicion: s.planMedicion } : {}),
    ...(s.zonas?.length ? { zonas: s.zonas } : {}),
    ...(s._ilegible?.length ? { _ilegible: s._ilegible } : {}),
  };
}

/**
 * Migraciones de esquema: `MIGRATIONS[v]` transforma un `ObraData` de la
 * versión `v` a la `v+1`. Se aplican en cadena hasta `SCHEMA_VERSION`.
 */
const MIGRATIONS: Record<number, (d: ObraData) => ObraData> = {
  // v1 → v2 (jerarquía N niveles): identidad estructural — el shape de 2
  // niveles ya es un árbol recursivo degenerado; solo sube la versión.
  1: (d) => ({ ...d, schemaVersion: 2 }),
  // v2 → v3 (tombstones): estrena `bajas` vacío (v2 no registraba borrados).
  2: (d) => ({ ...d, bajas: {}, schemaVersion: 3 }),
  // v3 → v4 (pies de firma por rol): siembra `direccionFacultativa` desde el
  // `redactor` viejo (si tenía nombre) y borra `redactor`/`lugar`/`fecha`.
  3: (d) => {
    const obra = { ...d.obra } as Record<string, unknown>;
    const redactor = obra.redactor as { nombre?: unknown; colegiado?: unknown } | undefined;
    const nombre = typeof redactor?.nombre === 'string' ? redactor.nombre : '';
    delete obra.redactor;
    delete obra.lugar;
    delete obra.fecha;
    if (nombre.trim()) {
      obra.direccionFacultativa = [
        {
          id: nextAgenteId(),
          rol: 'Director de obra',
          nombre,
          colegiado: typeof redactor?.colegiado === 'string' ? redactor.colegiado : '',
        },
      ];
    }
    return { ...d, obra: obra as unknown as Obra, schemaVersion: 4 };
  },
  // v4 → v5 (costes indirectos de obra): estrena `rates.ci` en 0 — el PEM de una
  // obra ya guardada no se mueve al abrirla (ver SCHEMA_VERSION).
  4: (d) => ({ ...d, rates: { ...d.rates, ci: 0 }, schemaVersion: 5 }),
  // v5 → v6 (planos PDF): la obra no tenía planos; sus líneas, ningún `origen`.
  5: (d) => ({ ...d, planos: [], schemaVersion: 6 }),
  // v6 → v7 (estudio de residuos): `estudioRcd` y `Partida.rcd` son opcionales.
  6: (d) => ({ ...d, schemaVersion: 7 }),
  // v7 → v8 (plan de control de calidad): `planCalidad` y `Partida.pcc` son opcionales.
  7: (d) => ({ ...d, schemaVersion: 8 }),
  // v8 → v9 (TD2): superficie construida y plantas, de los anejos a la ficha.
  8: (d) => ({ ...migrarEdificio(d), schemaVersion: 9 }),
  // v9 → v10 (comparativo de ofertas): `ofertas` es opcional.
  9: (d) => ({ ...d, schemaVersion: 10 }),
  // v10 → v11 (estudio de seguridad y salud): `seguridadSalud` es opcional.
  10: (d) => ({ ...d, schemaVersion: 11 }),
  // v11 → v12 (certificar por líneas): `Cert.lineSnap` desde la medición actual.
  11: (d) => ({ ...migrarLineSnap(d), schemaVersion: 12 }),
  // v12 → v13 (emitir certificaciones): las certs de antes son borradores.
  12: (d) => ({ ...d, schemaVersion: 13 }),
  // v13 → v14 (plan de medición): `planMedicion` y `OrigenCad.fila` son opcionales.
  13: (d) => ({ ...d, schemaVersion: 14 }),
  // v14 → v15 (la fuente del precio): `Partida.precioFuente` es opcional.
  14: (d) => ({ ...d, schemaVersion: 15 }),
  // v15 → v16 (mediciones derivadas): un `origen` nuevo de línea, opcional.
  15: (d) => ({ ...d, schemaVersion: 16 }),
  // v16 → v17 (zonas con nombre): `zonas`, `Consulta.zona` y la parte por zona, opcionales.
  16: (d) => ({ ...d, schemaVersion: 17 }),
  // v17 → v18 (sombreados, rótulos y circuitos): campos de la consulta y la parte por rótulo, opcionales.
  17: (d) => ({ ...d, schemaVersion: 18 }),
};

/**
 * v11 → v12: congela comentario y dimensiones de las líneas certificadas que
 * aún existen. Es lo que hay ahora, no lo que había al marcar, pero es lo más
 * cercano que queda y protege de un borrado futuro. Datos sin tipar: son de la
 * versión anterior, y lo que no se entienda se deja como está.
 */
function migrarLineSnap(d: ObraData): ObraData {
  if (!Array.isArray(d.certs) || !d.partidas || typeof d.partidas !== 'object') return d;
  const lineas = new Map<string, Map<string, MedLine>>();
  for (const ps of Object.values(d.partidas))
    for (const p of Array.isArray(ps) ? ps : [])
      if (p && Array.isArray(p.med)) lineas.set(p.id, new Map(p.med.filter(Boolean).map((l) => [l.id, l])));
  const certs = d.certs.map((c) => {
    if (!c || !c.lineQty || typeof c.lineQty !== 'object') return c;
    const snap: Record<string, Record<string, LineaCertificada>> = {};
    for (const [pid, qs] of Object.entries(c.lineQty)) {
      for (const lid of Object.keys(qs ?? {})) {
        const l = lineas.get(pid)?.get(lid);
        if (l) (snap[pid] ??= {})[lid] = { comment: l.comment ?? '', dims: [l.uds, l.largo, l.ancho, l.alto] };
      }
    }
    return Object.keys(snap).length ? { ...c, lineSnap: snap } : c;
  });
  return { ...d, certs };
}

/**
 * v8 → v9: la superficie construida y las plantas de los anejos pasan a la
 * ficha de la obra. Ningún anejo cambia su cálculo salvo que no coincidan, y
 * entonces manda residuos:
 *   · superficie: la de los ratios de residuos; si no hay, la del plan.
 *   · bajo rasante: la de residuos (calidad no la tenía).
 *   · sobre rasante: las plantas del plan menos las de bajo rasante (el plan
 *     contaba todas las de la estructura), solo si caen en el tramo de
 *     ECO-eficiencia que ya tenía residuos; si no, queda vacía y residuos
 *     sigue con su tramo.
 * Lee los anejos como datos sin tipar: son de la versión anterior.
 */
function migrarEdificio(d: ObraData): ObraData {
  const rec = (x: unknown): Record<string, unknown> | null =>
    x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  const estudio = rec(d.estudioRcd);
  const ratios = rec(estudio?.ratios);
  const plan = rec(d.planCalidad);
  if (!ratios && !plan) return d;

  const superficie = numeroEdificio(ratios?.superficieConstruida) ?? numeroEdificio(plan?.superficieConstruida);
  const bajo = numeroEdificio(ratios?.plantasBajoRasante);
  const totales = numeroEdificio(plan?.plantas);
  let sobre = totales != null ? totales - (bajo ?? 0) : null;
  if (sobre != null && sobre < 1) sobre = null;
  if (sobre != null && ratios?.metodo === 'ecoeficiencia') {
    const tenia =
      ratios.nivel === 'basico' ? (ratios.plantasBasico ?? '1') : (rec(ratios.opciones)?.plantas ?? opcionPorDefecto('plantas'));
    const sale = ratios.nivel === 'basico' ? plantasEcoBasico(sobre) : plantasEco(sobre);
    if (tenia !== sale) sobre = null;
  }

  const obra: Obra = { ...d.obra };
  if (superficie != null) obra.superficieConstruida = superficie;
  if (sobre != null) obra.plantasSobreRasante = sobre;
  if (bajo != null) obra.plantasBajoRasante = bajo;
  const out: ObraData = { ...d, obra };
  if (estudio && ratios) {
    const r = { ...ratios };
    delete r.superficieConstruida;
    delete r.plantasBajoRasante;
    out.estudioRcd = { ...estudio, ratios: r } as unknown as EstudioRcdDatos;
  }
  if (plan) {
    const p = { ...plan };
    delete p.superficieConstruida;
    delete p.plantas;
    out.planCalidad = p as unknown as PlanCalidadDatos;
  }
  return out;
}

/**
 * Valida/migra un `ObraData` cargado (hydrate de IndexedDB e import .json).
 * Migra en cadena las versiones antiguas; rechaza las desconocidas (más nuevas
 * que la app, o tan viejas que no hay ruta). Después aparta a `_ilegible` los
 * datos de planos que romperían el render (sin guardar nada: se escriben con el
 * siguiente guardado real) y deja opaco en su sitio lo demás.
 */
export function fromSerializable(data: ObraData): ObraData {
  let d = data;
  while (d.schemaVersion < SCHEMA_VERSION) {
    const mig = MIGRATIONS[d.schemaVersion];
    if (!mig) break; // sin ruta → cae al rechazo de abajo
    d = mig(d);
  }
  if (d.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(
      `schemaVersion ${data.schemaVersion} no soportada (esperada ≤ ${SCHEMA_VERSION}); sin ruta de migración.`,
    );
  }
  return apartarZonasIlegibles(apartarPlanIlegible(
    apartarEssIlegible(apartarOfertasIlegibles(apartarPccIlegibles(apartarRcdIlegibles(apartarIlegibles(d))))),
  ));
}
