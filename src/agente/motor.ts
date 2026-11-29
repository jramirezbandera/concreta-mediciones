/* ===========================================================================
   agente/motor — aplica OPERACIONES sobre la obra cargada en un store.
   ---------------------------------------------------------------------------
   Un solo motor para el asistente de la app (`ai/executor`) y para el agente de
   fuera (MCP, CLI; docs/plan-agente-carpeta.md D2). Muta SOLO llamando a las
   acciones del store, así que hace lo mismo que la interfaz: la numeración, el
   precio del descompuesto, las bajas de lo certificado, el deshacer.

   No importa nada de `persist/` ni del navegador: corre igual en la app que en
   Node, con el store que se le pase (`Tienda`). El sello de la obra y la solo
   lectura los comprueba quien llama.

   Dos capas:
     · APLICADORES (`crearCapitulo`, `agregarLineas`, `editarLineaPorId`…): una
       acción sobre un destino ya resuelto, con su POSTCONDICIÓN (se relee el
       estado: las acciones del store son no-ops silenciosos ante un destino que
       no vale) y su recibo. Los comparte el ejecutor de la app.
     · `aplicarLote`: el lote del agente, en orden. Para en la primera op que no
       se aplica, y entonces el llamador NO debe guardar nada (todo o nada).
   =========================================================================== */
import { estaCertToOrigen, prevDataOf } from '../core/certificacion';
import type { Edificio } from '../core/edificio';
import { describirConsulta } from '../core/cadConsulta';
import { prepararLineasCad } from '../core/cadLineas';
import { fmtEur, fmtNum, round2, toCents } from '../core/money';
import { descompUnit, precioCuadraDescompuesto } from '../core/banco';
import { fuenteDePrecio, textoFuente, type FuenteDada, type FuentePrecio } from '../core/precioFuente';
import { origenDerivadaLegible } from '../core/medDerivada';
import { lineParcial, partidaCantidad } from '../core/medicion';
import { cifra } from '../core/planoGeom';
import {
  findNode,
  findPartidaById,
  nextPartidaCode,
  resolveContainerRef,
  resolvePartidaRef,
  subtreeIds,
  type FoundNode,
  type PartidaHit,
} from '../core/tree';
import type { MedLine, Partida, Rates, Recurso, SubChapter } from '../core/types';
import type { NewMedLine, ObraState } from '../store';
import type { CertModo, LineaField, OpLinea, PartidaField } from '../ai/ops';
import { conIds, rawUuid } from '../core/id';
import {
  TEXTO_ESTADO_FILA,
  TOPES_PLAN,
  UNIDAD_QUE,
  cuadran,
  resumenFila,
  toleranciaDe,
  type FilaPlan,
} from '../core/planMedicion';
import { detectCollisions, type Resolution } from '../core/refdata';
import { anclar, type Ancla } from './anclas';
import { CAMPOS_OBRA_NUMERO, type OperacionAgente } from './operaciones';

/** El store sobre el que se opera (`useObraStore` en la app y en Node). */
export interface Tienda {
  getState(): ObraState;
}

/** Recibo de una op ya procesada: qué pasó, con qué destino, y por qué si falló. */
export interface OpReceipt {
  status: 'aplicada' | 'omitida' | 'no-encontrada';
  /** Destino/etiqueta ("Partida 1.2 · Excavación", "Capítulo «Albañilería»"). */
  label: string;
  /** Qué se hizo o se pretendía (lenguaje llano). */
  detail: string;
  /** Motivo, solo para omitida/no-encontrada. */
  reason?: string;
}

/** Recibo de un aplicador; `id` es el de lo que creó, si creó algo. */
export type Recibo = OpReceipt & { id?: string };

/* ---- mapas op → store ------------------------------------------------------- */

export const PARTIDA_FIELD: Record<PartidaField, 'title' | 'ud' | 'code' | 'desc'> = {
  titulo: 'title',
  ud: 'ud',
  codigo: 'code',
  descripcion: 'desc',
};
export const PARTIDA_FIELD_LABEL: Record<PartidaField, string> = {
  titulo: 'Título',
  ud: 'Unidad',
  codigo: 'Código',
  descripcion: 'Descripción',
};
export const LINEA_FIELD: Record<LineaField, keyof MedLine> = {
  comentario: 'comment',
  uds: 'uds',
  largo: 'largo',
  ancho: 'ancho',
  alto: 'alto',
};

/* ---- helpers ---------------------------------------------------------------- */

export function toNewMedLine(l: OpLinea): NewMedLine {
  const out: NewMedLine = {};
  if (typeof l.comentario === 'string') out.comment = l.comentario;
  if (typeof l.uds === 'number') out.uds = l.uds;
  if (typeof l.largo === 'number') out.largo = l.largo;
  if (typeof l.ancho === 'number') out.ancho = l.ancho;
  if (typeof l.alto === 'number') out.alto = l.alto;
  return out;
}

export function partidaLabel(pos: string, title: string): string {
  return `Partida ${pos} · ${title || '(sin título)'}`;
}

/** ¿La partida aparece certificada (con cantidad > 0) en ALGUNA cert? */
export function partidaCertificada(st: ObraState, id: string): boolean {
  return st.certs.some((c) => (c.data[id] ?? 0) > 0);
}

/** Cantidad a-origen que dejaría `certificar` en la cert en curso. */
export function certResultOrigen(
  st: ObraState,
  op: { valor: number; modo: CertModo },
  partidaId: string,
): number {
  if (op.modo === 'esta') {
    const prev = prevDataOf(st.certs, st.curCert)[partidaId] ?? 0;
    return estaCertToOrigen(prev, op.valor);
  }
  return round2(Math.max(0, op.valor));
}

const aplicada = (label: string, detail: string, id?: string): Recibo => ({
  status: 'aplicada',
  label,
  detail,
  ...(id ? { id } : {}),
});
const omitida = (label: string, detail: string, reason: string): Recibo => ({
  status: 'omitida',
  label,
  detail,
  reason,
});
const noEncontrada = (label: string, detail: string, reason: string): Recibo => ({
  status: 'no-encontrada',
  label,
  detail,
  reason,
});

/** Nº de hijos directos de un contenedor (postcondición de crear_subcapitulo). */
function countChildren(t: Tienda, containerId: string): number {
  return findNode(t.getState().chapters, containerId)?.node.children?.length ?? 0;
}

/* ---- aplicadores (destino ya resuelto; postcondición; recibo) --------------- */

export function crearCapitulo(t: Tienda, titulo: string): Recibo {
  const before = t.getState().chapters.length;
  t.getState().addChapter(titulo);
  const chapters = t.getState().chapters;
  if (chapters.length > before)
    return aplicada(`Capítulo «${titulo}»`, 'capítulo creado', chapters.at(-1)?.id);
  return omitida(`Capítulo «${titulo}»`, 'crear capítulo', 'no se pudo crear');
}

export function crearSubcapitulo(t: Tienda, padre: FoundNode, titulo: string): Recibo {
  const parentId = padre.node.id;
  const before = countChildren(t, parentId);
  t.getState().addSubchapter(parentId, titulo);
  const hijos = findNode(t.getState().chapters, parentId)?.node.children ?? [];
  if (hijos.length > before) {
    return aplicada(
      `Subcapítulo «${titulo}»`,
      `bajo ${padre.node.code} ${padre.node.title}`,
      hijos.at(-1)?.id,
    );
  }
  return omitida(`Subcapítulo «${titulo}»`, 'crear subcapítulo', 'no se pudo crear');
}

/** Datos de una partida nueva (los de `crear_partida`, sin el destino). */
export interface DatosPartida {
  codigo?: string;
  titulo: string;
  ud: string;
  precio?: number;
  /** De dónde sale el `precio` (sin decirlo, a mano). */
  fuente?: FuenteDada;
  de?: string;
  descripcion?: string;
  lineas?: OpLinea[];
}

/** La fuente de un precio que se escribe: una oferta o a mano, y quién lo dio. */
const fuenteEscrita = (d: { fuente?: FuenteDada; de?: string }): FuentePrecio => ({
  tipo: d.fuente ?? 'mano',
  ...(d.de ? { de: d.de } : {}),
});

/** Crea una partida en `chId`/`subId` y le pone sus datos. `contLabel` nombra el destino. */
export function crearPartidaEn(
  t: Tienda,
  chId: string,
  subId: string | null,
  contLabel: string,
  d: DatosPartida,
): Recibo {
  const id = t.getState().createPartida(chId, subId);
  if (!id)
    return omitida(`Partida «${d.titulo}»`, 'crear partida', 'el destino no admite partidas');
  const store = t.getState();
  // Sin código dictado, uno propio libre (P001…): no se inventa (ver nextPartidaCode).
  store.editPartidaField(chId, id, 'code', d.codigo ?? nextPartidaCode(store.partidas));
  store.editPartidaField(chId, id, 'title', d.titulo);
  store.editPartidaField(chId, id, 'ud', d.ud);
  if (d.descripcion) store.editPartidaField(chId, id, 'desc', d.descripcion);
  if (d.precio !== undefined) store.setPrecio(chId, id, d.precio, fuenteEscrita(d));
  if (d.lineas?.length) store.addMedLines(chId, id, d.lineas.map(toNewMedLine));

  const created = findPartidaById(t.getState().partidas, id)?.partida;
  const pos = created?.pos ?? '?';
  const bits = [`en ${contLabel}`];
  if (d.lineas?.length) bits.push(`${d.lineas.length} línea(s)`);
  if (d.precio !== undefined) bits.push(`${fmtEur(d.precio)}/${d.ud}`);
  return aplicada(partidaLabel(pos, d.titulo), bits.join(' · '), id);
}

export function agregarLineas(
  t: Tienda,
  chapterId: string,
  partidaId: string,
  pos: string,
  title: string,
  lineas: OpLinea[],
): Recibo {
  const before = findPartidaById(t.getState().partidas, partidaId)?.partida.med.length ?? 0;
  t.getState().addMedLines(chapterId, partidaId, lineas.map(toNewMedLine));
  const after = findPartidaById(t.getState().partidas, partidaId)?.partida.med.length ?? before;
  const label = partidaLabel(pos, title);
  if (after > before) return aplicada(label, `+${after - before} línea(s) de medición`);
  return omitida(label, 'añadir mediciones', 'no se añadió ninguna línea');
}

export function editarCampoPartida(
  t: Tienda,
  hit: PartidaHit,
  campo: PartidaField,
  valor: string,
  label: string,
): Recibo {
  const field = PARTIDA_FIELD[campo];
  t.getState().editPartidaField(hit.chapterId, hit.partida.id, field, valor);
  const after = findPartidaById(t.getState().partidas, hit.partida.id)?.partida;
  if (after && String(after[field] ?? '') === valor)
    return aplicada(label, `${PARTIDA_FIELD_LABEL[campo]} → ${valor}`);
  return omitida(label, `editar ${campo}`, 'no cambió');
}

export function fijarPrecio(
  t: Tienda,
  hit: PartidaHit,
  valor: number,
  label: string,
  fuente?: FuentePrecio,
): Recibo {
  t.getState().setPrecio(hit.chapterId, hit.partida.id, valor, fuente);
  const after = findPartidaById(t.getState().partidas, hit.partida.id)?.partida.precio;
  if (after !== valor) return omitida(label, 'fijar precio', 'el precio no era aplicable');
  return aplicada(label, `precio → ${fmtEur(valor)}${fuente ? ` · ${textoFuente(fuente)}` : ''}`);
}

export function fijarCantidad(t: Tienda, hit: PartidaHit, valor: number, label: string): Recibo {
  if (hit.partida.med.length > 0)
    return omitida(label, 'fijar cantidad', 'la partida tiene medición');
  t.getState().setCantidad(hit.chapterId, hit.partida.id, valor);
  const after = findPartidaById(t.getState().partidas, hit.partida.id)?.partida.cantidad;
  if (after === round2(valor)) return aplicada(label, `cantidad → ${fmtNum(valor)}`);
  return omitida(label, 'fijar cantidad', 'no cambió');
}

export function editarLineaPorId(
  t: Tienda,
  hit: PartidaHit,
  lineId: string | undefined,
  campo: LineaField,
  valor: string | number,
  label: string,
): Recibo {
  const index = hit.partida.med.findIndex((l) => l.id === lineId);
  if (index < 0) return omitida(label, `editar línea`, 'la línea ya no existe');
  const value = campo === 'comentario' ? valor : (valor as number);
  const derivada = origenDerivadaLegible(hit.partida.med[index]!.origen);
  t.getState().editMedLine(
    hit.chapterId,
    hit.partida.id,
    index,
    LINEA_FIELD[campo],
    value as never,
  );
  // Escribir encima de la cantidad que venía de otra partida la desvincula.
  const tras = findPartidaById(t.getState().partidas, hit.partida.id)?.partida.med[index];
  const suelta = derivada && !origenDerivadaLegible(tras?.origen);
  return aplicada(
    label,
    `línea ${index + 1} · ${campo} → ${valor}${suelta ? ' · la línea ya no sigue a la partida de la que salía: conserva sus números' : ''}`,
  );
}

export function borrarLineaPorId(
  t: Tienda,
  hit: PartidaHit,
  lineId: string | undefined,
  label: string,
): Recibo {
  const index = hit.partida.med.findIndex((l) => l.id === lineId);
  if (index < 0) return omitida(label, 'borrar línea', 'la línea ya no existe');
  // Sin la guarda de líneas certificadas de la UI: aquí la confirmación es la del
  // llamador (la tarjeta en la app, `forzar` en el agente).
  t.getState().deleteMedLine(hit.chapterId, hit.partida.id, index);
  const gone = !findPartidaById(t.getState().partidas, hit.partida.id)?.partida.med.some(
    (l) => l.id === lineId,
  );
  if (gone) return aplicada(label, `línea eliminada`);
  return omitida(label, 'borrar línea', 'no se eliminó');
}

export function certificarPartida(
  t: Tienda,
  hit: PartidaHit,
  op: { valor: number; modo: CertModo },
  label: string,
): Recibo {
  const st = t.getState();
  const cur = st.certs[st.curCert];
  if (!cur) return omitida(label, 'certificar', 'no hay certificación en curso');
  const esperado = certResultOrigen(st, op, hit.partida.id);
  st.onCertEdit(hit.partida.id, op.valor, op.modo);
  const after = t.getState().certs[st.curCert]?.data[hit.partida.id] ?? 0;
  if (Math.abs(after - esperado) < 0.005) {
    return aplicada(label, `certificado a origen → ${fmtNum(after)} ${hit.partida.ud}`);
  }
  return omitida(label, 'certificar', 'no se registró la cantidad');
}

/** Completa al 100 % las partidas `ids` en UN solo `set`; `importe` va al recibo. */
export function completarAl100(t: Tienda, ids: string[], label: string, importe: string): Recibo {
  if (ids.length === 0)
    return omitida(label, 'certificar al 100%', 'no había partidas que completar');
  const st = t.getState();
  if (!st.certs[st.curCert])
    return omitida(label, 'certificar al 100%', 'no hay certificación en curso');
  st.completePartidas(ids);
  const after = t.getState().certs[st.curCert]?.data ?? {};
  const done = ids.filter((id) => (after[id] ?? 0) > 0).length;
  if (done > 0) return aplicada(label, `${done} partida(s) al 100% · ${importe}`);
  return omitida(label, 'certificar al 100%', 'no se certificó ninguna');
}

export function crearCertificacion(t: Tienda, periodo?: string): Recibo {
  const before = t.getState().certs.length;
  t.getState().addCert();
  const st = t.getState();
  if (st.certs.length > before) {
    if (periodo) st.setCertField('period', periodo);
    const nueva = st.certs.at(-1);
    return aplicada(
      'Nueva certificación',
      `certificación nº ${nueva?.num}${periodo ? ` · ${periodo}` : ''} creada`,
    );
  }
  return omitida('Nueva certificación', 'crear certificación', 'no se pudo crear');
}

/* ---- ámbitos de certificación ----------------------------------------------- */

/** Partidas de un ámbito + su etiqueta. `found:false` = el contenedor no existe. */
export function scopePartidas(
  st: ObraState,
  ambito: 'obra' | 'capitulo' | 'subarbol',
  hit: FoundNode | null,
): { ps: Partida[]; label: string; found: boolean } {
  const all = (): Partida[] => st.chapters.flatMap((ch) => st.partidas[ch.id] ?? []);
  if (ambito === 'obra') return { ps: all(), label: 'Toda la obra', found: true };
  if (!hit) return { ps: [], label: '', found: false };
  const ch = hit.chapter;
  const chPs = st.partidas[ch.id] ?? [];
  if (ambito === 'capitulo' || hit.node === ch)
    return { ps: chPs, label: `${ch.code} ${ch.title}`, found: true };
  const ids = subtreeIds(hit.node as SubChapter);
  return {
    ps: chPs.filter((p) => p.sub != null && ids.has(p.sub)),
    label: `${hit.node.code} ${hit.node.title}`,
    found: true,
  };
}

/** Ids de las partidas de `ps` que CAMBIAN al completar al 100% (ofertada>0 y aún no al 100%). */
export function completableIds(ps: Partida[], curData: Record<string, number>): string[] {
  const ids: string[] = [];
  for (const p of ps) {
    const ofertada = partidaCantidad(p);
    if (ofertada <= 0) continue;
    if ((curData[p.id] ?? 0) >= ofertada) continue;
    ids.push(p.id);
  }
  return ids;
}

/* ---- el lote del agente ------------------------------------------------------ */

/** Recibo de una op del lote: el recibo, su posición, su tipo y lo que creó. */
export interface ReciboLote extends OpReceipt {
  indice: number;
  op: OperacionAgente['op'];
  /** Id de lo que creó (capítulo, subcapítulo, partida). */
  id?: string;
  /** Número en el árbol (`pos`) o código de lo que creó o tocó, para citarlo. */
  ref?: string;
}

/** Lo que hace falta para repetir una op aplicada sobre otra versión de la obra (F4). */
export interface PasoLote extends Ancla {
  /** Los ids que salieron al aplicarla, en orden: al repetirla salen los mismos. */
  ids: string[];
}

export interface ResultadoLote {
  /** true si se aplicaron todas. Si no, el llamador no guarda nada. */
  ok: boolean;
  recibos: ReciboLote[];
  /** Ops que no se intentaron porque el lote se paró antes. */
  sinIntentar: number;
  /** Cada op aplicada, anclada y con sus ids: lo que va al diario. */
  pasos: PasoLote[];
}

export interface OpcionesLote {
  /** Los ids que tiene que sacar cada op (por su posición en el lote). */
  ids?: readonly (readonly string[] | undefined)[];
}

/** Contenedor por código, título exacto o id. */
function contenedor(st: ObraState, ref: string): FoundNode | null {
  return resolveContainerRef(st.chapters, ref) ?? findNode(st.chapters, ref.trim());
}

const pctTxt = (n: number) => `${fmtNum(n)} %`;

/** La cert en curso, si se puede cambiar: si no, el motivo. */
function certEditable(st: ObraState): { ok: true } | { ok: false; reason: string } {
  const cur = st.certs[st.curCert];
  if (!cur)
    return {
      ok: false,
      reason: 'no hay ninguna certificación en curso (créala con crear_certificacion)',
    };
  if (cur.emitidaAt)
    return {
      ok: false,
      reason: `la certificación nº ${cur.num} está emitida: solo el técnico puede reabrirla`,
    };
  return { ok: true };
}

/** Motivo para no tocar una partida certificada sin `forzar`, o null si se puede. */
function guardaCertificada(st: ObraState, p: Partida, forzar: boolean | undefined): string | null {
  if (forzar || !partidaCertificada(st, p.id)) return null;
  const nums = st.certs.filter((c) => (c.data[p.id] ?? 0) > 0).map((c) => `nº ${c.num}`);
  return `la partida ${p.pos} está certificada (certificación ${nums.join(', ')}): repite con forzar: true solo si el técnico lo ha pedido`;
}

/** Aplica una op del agente. Devuelve su recibo (sin índice). */
function aplicarUna(t: Tienda, op: OperacionAgente): Omit<ReciboLote, 'indice' | 'op'> {
  const st = t.getState();

  // Las que cuelgan de una partida: se resuelve antes, y la guarda de certificadas.
  const partida = (ref: string, que: string): { hit: PartidaHit; label: string } | Recibo => {
    const hit = resolvePartidaRef(st.partidas, ref);
    if (!hit)
      return noEncontrada(
        `Partida ${ref}`,
        que,
        `no encuentro la partida ${ref} (usa su número en el árbol, «1.2.3», o su id)`,
      );
    return { hit, label: partidaLabel(hit.partida.pos, hit.partida.title) };
  };
  const conRef = (r: Recibo, p?: Partida): Omit<ReciboLote, 'indice' | 'op'> => {
    const pos = p ? findPartidaById(t.getState().partidas, p.id)?.partida.pos : undefined;
    return { ...r, ...(pos ? { ref: pos } : {}) };
  };

  switch (op.op) {
    case 'crear_capitulo': {
      const r = crearCapitulo(t, op.titulo);
      const ch = r.id ? t.getState().chapters.find((c) => c.id === r.id) : undefined;
      return { ...r, ...(ch ? { ref: ch.code } : {}) };
    }
    case 'crear_subcapitulo': {
      const padre = contenedor(st, op.padre);
      if (!padre)
        return noEncontrada(
          `Subcapítulo «${op.titulo}»`,
          'crear subcapítulo',
          `no encuentro el contenedor «${op.padre}»`,
        );
      const r = crearSubcapitulo(t, padre, op.titulo);
      const node = r.id ? findNode(t.getState().chapters, r.id)?.node : undefined;
      return { ...r, ...(node ? { ref: node.code } : {}) };
    }
    case 'crear_partida': {
      const hit = contenedor(st, op.capitulo);
      if (!hit)
        return noEncontrada(
          `Partida «${op.titulo}»`,
          'crear partida',
          `no encuentro el capítulo «${op.capitulo}»`,
        );
      const subId = hit.node === hit.chapter ? null : hit.node.id;
      const r = crearPartidaEn(t, hit.chapter.id, subId, `${hit.node.code} ${hit.node.title}`, op);
      const pos = r.id ? findPartidaById(t.getState().partidas, r.id)?.partida.pos : undefined;
      return { ...r, ...(pos ? { ref: pos } : {}) };
    }
    case 'agregar_lineas': {
      const x = partida(op.ref, 'añadir mediciones');
      if ('status' in x) return x;
      const guarda = guardaCertificada(st, x.hit.partida, op.forzar);
      if (guarda) return omitida(x.label, 'añadir mediciones', guarda);
      const p = x.hit.partida;
      return conRef(agregarLineas(t, x.hit.chapterId, p.id, p.pos, p.title, op.lineas), p);
    }
    case 'editar_partida': {
      const x = partida(op.ref, `editar ${op.campo}`);
      if ('status' in x) return x;
      return conRef(editarCampoPartida(t, x.hit, op.campo, op.valor, x.label), x.hit.partida);
    }
    case 'editar_linea':
    case 'borrar_linea': {
      const que = `${op.op === 'editar_linea' ? 'editar' : 'borrar'} línea ${op.indice}`;
      const x = partida(op.ref, que);
      if ('status' in x) return x;
      const p = x.hit.partida;
      const guarda = guardaCertificada(st, p, op.forzar);
      if (guarda) return omitida(x.label, que, guarda);
      const line = p.med[op.indice - 1];
      if (!line) return omitida(x.label, que, `la partida solo tiene ${p.med.length} línea(s)`);
      const r =
        op.op === 'editar_linea'
          ? editarLineaPorId(t, x.hit, line.id, op.campo, op.valor, x.label)
          : borrarLineaPorId(t, x.hit, line.id, x.label);
      return conRef(r, p);
    }
    case 'borrar_lineas': {
      const que = `borrar ${op.indices.length} línea(s)`;
      const x = partida(op.ref, que);
      if ('status' in x) return x;
      const p = x.hit.partida;
      const guarda = guardaCertificada(st, p, op.forzar);
      if (guarda) return omitida(x.label, que, guarda);
      const fuera = op.indices.filter((i) => !p.med[i - 1]);
      if (fuera.length)
        return omitida(
          x.label,
          que,
          `la partida solo tiene ${p.med.length} línea(s); no existe la ${fuera.join(', ')}`,
        );
      const ids = op.indices.map((i) => p.med[i - 1]!.id);
      t.getState().deleteMedLines(x.hit.chapterId, p.id, ids);
      const quedan = findPartidaById(t.getState().partidas, p.id)?.partida.med ?? [];
      if (ids.some((id) => quedan.some((l) => l.id === id)))
        return omitida(x.label, que, 'no se eliminaron');
      return conRef(aplicada(x.label, `${ids.length} línea(s) eliminada(s)`), p);
    }
    case 'set_precio': {
      const x = partida(op.ref, 'fijar precio');
      if ('status' in x) return x;
      return conRef(fijarPrecio(t, x.hit, op.valor, x.label, fuenteEscrita(op)), x.hit.partida);
    }
    case 'descompuesto_agregar':
    case 'descompuesto_editar':
    case 'descompuesto_quitar':
    case 'precio_descompuesto': {
      const x = partida(op.ref, QUE_DESCOMPUESTO[op.op]);
      if ('status' in x) return x;
      const r =
        op.op === 'descompuesto_agregar'
          ? descompuestoAgregar(t, x.hit, x.label, op)
          : op.op === 'descompuesto_editar'
            ? descompuestoEditar(t, x.hit, x.label, op)
            : op.op === 'descompuesto_quitar'
              ? descompuestoQuitar(t, x.hit, x.label, op)
              : precioDelDescompuesto(t, x.hit, x.label);
      return conRef(r, x.hit.partida);
    }
    case 'zona': {
      const z = op.leida;
      const que = op.zona ? 'cambiar la zona' : 'marcar una zona';
      if (!z) return noEncontrada(`Zona «${op.nombre}»`, que, `no se ha leído el plano ${op.plano}`);
      const antes = (st.zonas ?? []).find((x) => x.id === z.id);
      const r = st.ponerZona(z);
      if (!r.ok) return omitida(`Zona «${z.nombre}»`, que, r.mensaje);
      const dondeHoja = z.hoja ? `hoja ${z.hoja} de ${z.plano.nombre}` : z.plano.nombre;
      return aplicada(
        `Zona «${z.nombre}»`,
        `${antes ? (antes.nombre !== z.nombre ? `antes «${antes.nombre}» · ` : 'cambiada · ') : ''}${dondeHoja} · [${z.caja.map((v) => cifra(v)).join('; ')}]`,
        z.id,
      );
    }
    case 'zona_borrar': {
      const todas = st.zonas ?? [];
      const porId = todas.find((x) => x.id === op.zona);
      const porNombre = todas.filter((x) => x.nombre.trim().toLowerCase() === op.zona.toLowerCase());
      if (!porId && porNombre.length > 1)
        return omitida(
          `Zona «${op.zona}»`,
          'quitar la zona',
          `hay ${porNombre.length} zonas con ese nombre: quítala por su id (${porNombre.map((z) => `${z.id} en ${z.plano.nombre}${z.hoja ? `, hoja ${z.hoja}` : ''}`).join('; ')})`,
        );
      const z = porId ?? porNombre[0];
      if (!z) return noEncontrada(`Zona «${op.zona}»`, 'quitar la zona', 'no hay ninguna zona con ese id o ese nombre (míralas con zonas)');
      st.quitarZona(z.id);
      return aplicada(`Zona «${z.nombre}»`, `quitada de ${z.plano.nombre} · las medidas hechas con ella conservan su rectángulo`);
    }
    case 'zonas_copiar': {
      const etiqueta = `Zonas de la hoja ${op.de}`;
      const que = 'copiar las zonas a otra hoja';
      if (!op.leidas?.length) return noEncontrada(etiqueta, que, `no se ha leído el plano ${op.plano}`);
      const r = st.ponerZonas(op.leidas);
      const saltadas = r.saltadas.map((s) => `«${s.nombre}»: ${s.mensaje}`).join('; ');
      if (!r.puestas) return omitida(etiqueta, que, saltadas);
      return aplicada(etiqueta, `${op.detalle ?? ''}${saltadas ? ` · sin copiar: ${saltadas}` : ''}`);
    }
    case 'linea_derivada': {
      const que = 'añadir una línea derivada';
      const x = partida(op.ref, que);
      if ('status' in x) return x;
      const guarda = guardaCertificada(st, x.hit.partida, op.forzar);
      if (guarda) return omitida(x.label, que, guarda);
      return conRef(lineaDerivada(t, x.hit, x.label, op), x.hit.partida);
    }
    case 'set_cantidad': {
      const x = partida(op.ref, 'fijar cantidad');
      if ('status' in x) return x;
      const guarda = guardaCertificada(st, x.hit.partida, op.forzar);
      if (guarda) return omitida(x.label, 'fijar cantidad', guarda);
      if (x.hit.partida.med.length > 0) {
        return omitida(
          x.label,
          'fijar cantidad',
          'la partida tiene medición; su cantidad sale de las líneas',
        );
      }
      return conRef(fijarCantidad(t, x.hit, op.valor, x.label), x.hit.partida);
    }
    case 'certificar': {
      const x = partida(op.ref, 'certificar');
      if ('status' in x) return x;
      const ed = certEditable(st);
      if (!ed.ok) return omitida(x.label, 'certificar', ed.reason);
      return conRef(certificarPartida(t, x.hit, op, x.label), x.hit.partida);
    }
    case 'certificar_100': {
      const ed = certEditable(st);
      if (!ed.ok) return omitida('Certificar al 100%', 'certificar', ed.reason);
      const hit = op.ref ? contenedor(st, op.ref) : null;
      const { ps, label, found } = scopePartidas(st, op.ambito, hit);
      if (!found)
        return noEncontrada(
          'Certificar al 100%',
          'certificar',
          `no encuentro el contenedor «${op.ref ?? ''}»`,
        );
      const ids = completableIds(ps, st.certs[st.curCert]!.data);
      if (ids.length === 0)
        return omitida(
          label,
          'certificar al 100%',
          'ya está todo certificado al 100% (o sin partidas)',
        );
      return completarAl100(t, ids, label, `${ids.length} partida(s)`);
    }
    case 'crear_certificacion':
      return crearCertificacion(t, op.periodo);
    case 'renombrar': {
      const hit = contenedor(st, op.ref);
      if (!hit)
        return noEncontrada(
          `Contenedor ${op.ref}`,
          'renombrar',
          `no encuentro el capítulo o subcapítulo «${op.ref}»`,
        );
      const label = `${hit.node === hit.chapter ? 'Capítulo' : 'Subcapítulo'} ${hit.node.code}`;
      t.getState().editChapterTitle(hit.node.id, op.titulo);
      const after = findNode(t.getState().chapters, hit.node.id)?.node.title;
      if (after === op.titulo.trim())
        return { ...aplicada(label, `título → ${after}`), ref: hit.node.code };
      return omitida(label, 'renombrar', 'no cambió');
    }
    case 'borrar_contenedor': {
      const hit = contenedor(st, op.ref);
      if (!hit)
        return noEncontrada(
          `Contenedor ${op.ref}`,
          'borrar',
          `no encuentro el capítulo o subcapítulo «${op.ref}»`,
        );
      const esCapitulo = hit.node === hit.chapter;
      const label = `${esCapitulo ? 'Capítulo' : 'Subcapítulo'} ${hit.node.code} · ${hit.node.title}`;
      const chPs = st.partidas[hit.chapter.id] ?? [];
      const dentro = esCapitulo
        ? chPs
        : chPs.filter((p) => p.sub != null && subtreeIds(hit.node as SubChapter).has(p.sub));
      if (dentro.length > 0) {
        return omitida(
          label,
          'borrar',
          `tiene ${dentro.length} partida(s): bórralas o muévelas antes (borrar_partida, mover_partida)`,
        );
      }
      if ((hit.node.children?.length ?? 0) > 0)
        return omitida(label, 'borrar', 'tiene subcapítulos: bórralos antes');
      if (esCapitulo) t.getState().deleteChapter(hit.chapter.id);
      else t.getState().deleteSubchapter(hit.chapter.id, hit.node.id);
      if (findNode(t.getState().chapters, hit.node.id))
        return omitida(label, 'borrar', 'no se borró');
      return aplicada(label, 'borrado');
    }
    case 'borrar_partida': {
      const x = partida(op.ref, 'borrar partida');
      if ('status' in x) return x;
      const guarda = guardaCertificada(st, x.hit.partida, op.forzar);
      if (guarda) return omitida(x.label, 'borrar partida', guarda);
      t.getState().deletePartida(x.hit.chapterId, x.hit.partida.id);
      if (findPartidaById(t.getState().partidas, x.hit.partida.id))
        return omitida(x.label, 'borrar partida', 'no se borró');
      return aplicada(x.label, 'partida borrada');
    }
    case 'duplicar_partida': {
      const x = partida(op.ref, 'duplicar partida');
      if ('status' in x) return x;
      const id = t.getState().duplicarPartida(x.hit.chapterId, x.hit.partida.id);
      const copia = id ? findPartidaById(t.getState().partidas, id)?.partida : undefined;
      if (!copia) return omitida(x.label, 'duplicar partida', 'no se duplicó');
      return { ...aplicada(x.label, `duplicada como ${copia.pos}`, id), ref: copia.pos };
    }
    case 'mover_partida': {
      const x = partida(op.ref, 'mover partida');
      if ('status' in x) return x;
      const dest = contenedor(st, op.destino);
      if (!dest)
        return noEncontrada(x.label, 'mover partida', `no encuentro el capítulo «${op.destino}»`);
      const toSub = dest.node === dest.chapter ? null : dest.node.id;
      t.getState().movePartida(x.hit.chapterId, x.hit.partida.id, dest.chapter.id, toSub);
      const after = findPartidaById(t.getState().partidas, x.hit.partida.id);
      if (!after || after.chapterId !== dest.chapter.id || (after.partida.sub ?? null) !== toSub) {
        return omitida(x.label, 'mover partida', 'no se movió');
      }
      return {
        ...aplicada(
          x.label,
          `movida a ${dest.node.code} ${dest.node.title} como ${after.partida.pos}`,
        ),
        ref: after.partida.pos,
      };
    }
    case 'set_porcentajes': {
      const patch: Partial<Rates> = {};
      const bits: string[] = [];
      for (const k of ['gg', 'bi', 'iva', 'ci'] as const) {
        const v = op[k];
        if (v === undefined) continue;
        patch[k] = round2(v) / 100;
        bits.push(`${k.toUpperCase()} → ${pctTxt(v)}`);
      }
      t.getState().setRates(patch);
      const r = t.getState().rates;
      const mal = (Object.keys(patch) as (keyof Rates)[]).filter(
        (k) => Math.abs(r[k] - patch[k]!) > 1e-9,
      );
      if (mal.length)
        return omitida('Porcentajes', 'fijar porcentajes', `no cambió: ${mal.join(', ')}`);
      return aplicada('Porcentajes', bits.join(' · '));
    }
    case 'set_coef_k': {
      t.getState().setRates({ coefK: op.valor });
      if (Math.abs(t.getState().rates.coefK - op.valor) > 1e-9)
        return omitida('Coeficiente K', 'fijar K', 'no cambió');
      return aplicada('Coeficiente K', `K → ${fmtNum(op.valor)}`);
    }
    case 'copiar_de_base':
      return copiarDeBase(t, op);
    case 'medir_en_plano': {
      const que = 'medir en el plano';
      const x = partida(op.ref, que);
      if ('status' in x) return x;
      const guarda = guardaCertificada(st, x.hit.partida, op.forzar);
      if (guarda) return omitida(x.label, que, guarda);
      return conRef(medirEnPlano(t, x.hit, x.label, op), x.hit.partida);
    }
    case 'plan_fila':
      return planFila(t, op);
    case 'plan_borrar_fila': {
      const f = filaDelPlan(st, op.fila);
      if (!f) return sinFila(op.fila, 'quitar la fila del plan');
      const r = resumenFila(f, st.partidas);
      t.getState().quitarFilaPlan(f.id);
      return aplicada(
        etiquetaFila(f),
        `fila quitada del plan${r.lineas ? ` · sus ${r.lineas} línea(s) medidas siguen en la partida` : ''}`,
      );
    }
    case 'medir_fila':
      return medirFila(t, op);
    case 'comprobar':
      return comprobarFila(t, op);
    case 'editar_obra': {
      const label = `Ficha · ${op.campo}`;
      if ((CAMPOS_OBRA_NUMERO as readonly string[]).includes(op.campo)) {
        const campo = op.campo as (typeof CAMPOS_OBRA_NUMERO)[number];
        const patch: Partial<Edificio> = { [campo]: op.valor };
        t.getState().setEdificio(patch);
        const after = t.getState().obra[campo];
        const esperado = op.valor === null ? undefined : op.valor;
        if (op.valor !== null && after == null)
          return omitida(label, 'editar ficha', 'el valor no vale para ese campo');
        return aplicada(label, `→ ${esperado ?? '(vacío)'}`);
      }
      t.getState().setObraPath(op.campo, String(op.valor ?? ''));
      return aplicada(label, `→ ${op.valor || '(vacío)'}`);
    }
  }
}

/**
 * `copiar_de_base`: la partida de la base (ya leída: `op.copia`) al capítulo,
 * como la copia el panel Referencia: con su descompuesto, el precio de la base y
 * el chip BASE. Si un recurso suyo ya está en la obra a otro precio o con otra
 * unidad, no se elige en silencio: sin `colision` se dice cuáles y se para.
 */
function copiarDeBase(
  t: Tienda,
  op: Extract<OperacionAgente, { op: 'copiar_de_base' }>,
): Omit<ReciboLote, 'indice' | 'op'> {
  const st = t.getState();
  const label = `«${op.copia?.partida.title ?? op.partida}»`;
  if (!op.copia) return noEncontrada(label, 'copiar de base', `no se ha leído la base ${op.base}`);
  const que = `copiar de ${op.copia.sourceName}`;
  const hit = contenedor(st, op.capitulo);
  if (!hit) return noEncontrada(label, que, `no encuentro el capítulo «${op.capitulo}»`);
  const items = [op.copia];
  const choques = detectCollisions(items, st.recursos);
  if (choques.length && !op.colision) {
    const lista = choques
      .map(
        (c) =>
          `${c.code} (en la obra ${fmtEur(c.existing.precio)}/${c.existing.ud || 'ud'}, en la base ${fmtEur(c.incoming.precio)}/${c.incoming.ud || 'ud'})`,
      )
      .join('; ');
    return omitida(
      label,
      que,
      `${choques.length === 1 ? 'un recurso ya está' : `${choques.length} recursos ya están`} en la obra con otro precio o unidad: ${lista}. ` +
        'Pregunta al técnico y repite con colision: "fusionar" (se quedan los de la obra) o "aparte" (los de la base, con otro código)',
    );
  }
  const resolucion: Resolution | undefined = choques.length
    ? Object.fromEntries(choques.map((c) => [c.code, op.colision === 'aparte' ? 'fork' : 'merge']))
    : undefined;
  const chId = hit.chapter.id;
  const subId = hit.node === hit.chapter ? null : hit.node.id;
  const antes = new Set((st.partidas[chId] ?? []).map((p) => p.id));
  t.getState().copyRefPartidas(items, { chId, subId }, false, resolucion, 'base');
  const nueva = (t.getState().partidas[chId] ?? []).find((p) => !antes.has(p.id));
  if (!nueva) return omitida(label, que, 'la copia no tuvo efecto');
  return {
    ...aplicada(
      partidaLabel(nueva.pos, nueva.title),
      `copiada de ${op.copia.sourceName} a ${hit.node.code} ${hit.node.title} (${fmtEur(nueva.precio)}/${nueva.ud || 'ud'})`,
      nueva.id,
    ),
    ref: nueva.pos,
  };
}

/* ---- el descompuesto (B4) ---------------------------------------------------- */

const QUE_DESCOMPUESTO = {
  descompuesto_agregar: 'añadir un recurso al descompuesto',
  descompuesto_editar: 'cambiar un recurso del descompuesto',
  descompuesto_quitar: 'quitar un recurso del descompuesto',
  precio_descompuesto: 'sacar el precio del descompuesto',
} as const;

const mismoPrecio = (a: number, b: number) => Math.abs(a - b) < 0.005;
const mismaUd = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const rendTxt = (n: number) => fmtNum(n, 3);

/**
 * Cómo queda el precio de la partida tras tocar su descompuesto. Si está fijado
 * a mano no se mueve, y se dice: el cambio no llega al presupuesto hasta que el
 * precio vuelva a salir del descompuesto.
 */
function efectoEnPrecio(t: Tienda, antes: Partida): string {
  const st = t.getState();
  const p = findPartidaById(st.partidas, antes.id)?.partida;
  if (!p) return '';
  const ud = p.ud || 'ud';
  if (p.items.length && !precioCuadraDescompuesto(p, st.recursos))
    return `AVISO: el precio de la partida sigue en ${fmtEur(p.precio)}/${ud}: está fijado y no sale del descompuesto, que suma ${fmtEur(descompUnit(p.items, st.recursos))}. Con precio_descompuesto vuelve a salir de él`;
  const fuente = textoFuente(fuenteDePrecio(p, st.recursos));
  return toCents(p.precio) === toCents(antes.precio)
    ? `el precio de la partida no cambia (${fmtEur(p.precio)}/${ud})`
    : `precio de la partida: ${fmtEur(antes.precio)} → ${fmtEur(p.precio)}/${ud} · ${fuente}`;
}

/** La línea del descompuesto de `p` con el recurso `codigo`, o por qué no. */
function lineaDescompuesto(
  p: Partida,
  codigo: string,
  label: string,
  que: string,
): { i: number } | Recibo {
  let is = p.items.flatMap((it, i) => (it.code === codigo ? [i] : []));
  if (!is.length) {
    const c = codigo.toLowerCase();
    is = p.items.flatMap((it, i) => (it.code.toLowerCase() === c ? [i] : []));
  }
  if (!is.length)
    return noEncontrada(
      label,
      que,
      p.items.length
        ? `el descompuesto de la partida no tiene el recurso «${codigo}» (tiene: ${p.items.map((it) => it.code).join(', ')})`
        : 'la partida no tiene descompuesto',
    );
  if (is.length > 1)
    return omitida(
      label,
      que,
      `el recurso «${codigo}» está ${is.length} veces en el descompuesto: que el técnico lo arregle en la app`,
    );
  return { i: is[0]! };
}

/**
 * `descompuesto_agregar`: un recurso más en el descompuesto, con su rendimiento.
 * De una base (ya leído: `op.leido`), de la propia obra o nuevo. Si ya está en
 * la obra con otro precio o unidad, no se elige en silencio (como `copiar_de_base`).
 */
function descompuestoAgregar(
  t: Tienda,
  hit: PartidaHit,
  label: string,
  op: Extract<OperacionAgente, { op: 'descompuesto_agregar' }>,
): Recibo {
  const que = QUE_DESCOMPUESTO.descompuesto_agregar;
  const st = t.getState();
  const p = hit.partida;
  let code: string;
  let recurso: Recurso | undefined;
  let origen: string;
  if (op.nuevo) {
    code = op.nuevo.codigo ?? '';
    recurso = { type: op.nuevo.tipo, desc: op.nuevo.descripcion, ud: op.nuevo.ud, precio: op.nuevo.precio };
    origen = `precio de ${op.de}`;
  } else if (op.base) {
    if (!op.leido) return noEncontrada(label, que, `no se ha leído la base ${op.base}`);
    code = op.leido.codigo;
    recurso = op.leido.recurso;
    origen = `de ${op.leido.fuente}`;
  } else {
    const dado = op.recurso ?? '';
    const c =
      st.recursos[dado] !== undefined
        ? dado
        : Object.keys(st.recursos).find((k) => k.toLowerCase() === dado.toLowerCase());
    if (c === undefined)
      return noEncontrada(
        label,
        que,
        `no hay ningún recurso «${dado}» en la obra: si es de una base, da también «base»`,
      );
    code = c;
    origen = 'ya estaba en la obra';
  }
  const ya = code ? st.recursos[code] : undefined;
  const choque =
    !!recurso && !!ya && (!mismoPrecio(ya.precio, recurso.precio) || !mismaUd(ya.ud, recurso.ud));
  if (choque && !op.colision)
    return omitida(
      label,
      que,
      `el recurso ${code} ya está en la obra con otro precio o unidad (en la obra ${fmtEur(ya!.precio)}/${ya!.ud || 'ud'}, aquí ${fmtEur(recurso!.precio)}/${recurso!.ud || 'ud'}). ` +
        'Pregunta al técnico y repite con colision: "fusionar" (se queda el de la obra) o "aparte" (este, con otro código)',
    );
  const aparte = choque && op.colision === 'aparte';
  if (!aparte && code && p.items.some((it) => it.code === code))
    return omitida(
      label,
      que,
      `la partida ya tiene el recurso ${code}: cambia su rendimiento con descompuesto_editar`,
    );
  const puesto = t
    .getState()
    .agregarItem(hit.chapterId, p.id, { code, cantidad: op.rendimiento, recurso, aparte });
  const r = puesto ? t.getState().recursos[puesto] : undefined;
  if (!puesto || !r) return omitida(label, que, 'no se añadió');
  const bits = [
    `+ ${puesto} ${r.desc}: ${rendTxt(op.rendimiento)} ${r.ud || 'ud'} × ${fmtEur(r.precio)}`,
    choque && !aparte ? `${origen}, con el precio que ya tenía en la obra` : origen,
    efectoEnPrecio(t, p),
  ];
  return aplicada(label, bits.filter(Boolean).join(' · '));
}

/**
 * `descompuesto_editar`: el rendimiento de un recurso en esta partida, o su
 * precio. El precio es del banco: si el recurso está en más partidas, hay que
 * decir si cambia en todas o solo aquí (con una copia), como pregunta la app.
 */
function descompuestoEditar(
  t: Tienda,
  hit: PartidaHit,
  label: string,
  op: Extract<OperacionAgente, { op: 'descompuesto_editar' }>,
): Recibo {
  const que = QUE_DESCOMPUESTO.descompuesto_editar;
  const st = t.getState();
  const p = hit.partida;
  const l = lineaDescompuesto(p, op.recurso, label, que);
  if ('status' in l) return l;
  const it = p.items[l.i]!;
  const esPct = it.type === '%CI';
  const bits: string[] = [];
  let code = it.code;
  if (op.precio !== undefined) {
    if (esPct)
      return omitida(label, que, `${it.code} es un porcentaje: no tiene precio; su «rendimiento» es el tanto por ciento`);
    const rec = st.recursos[code];
    if (!rec) return omitida(label, que, `el recurso ${code} no está en el banco de la obra`);
    if (!mismoPrecio(rec.precio, op.precio)) {
      const otras = Object.values(st.partidas)
        .flat()
        .filter((q) => q.id !== p.id && q.items.some((x) => x.code === code && x.type !== '%CI'));
      if (otras.length && !op.alcance)
        return omitida(
          label,
          que,
          `el recurso ${code} está también en ${otras.length} partida(s) más (${otras
            .slice(0, 5)
            .map((q) => q.pos)
            .join(', ')}${otras.length > 5 ? '…' : ''}). Pregunta al técnico y repite con alcance: "todas" (cambia en todas) o "aparte" (una copia del recurso, solo para esta partida)`,
        );
      const precios = new Map(otras.map((q) => [q.id, q.precio]));
      if (otras.length && op.alcance === 'aparte')
        code = t.getState().forkResource(hit.chapterId, p.id, l.i);
      t.getState().editRecurso(code, 'precio', op.precio);
      const tras = t.getState();
      if (!mismoPrecio(tras.recursos[code]?.precio ?? -1, op.precio))
        return omitida(label, que, 'el precio del recurso no cambió');
      const movidas = Object.values(tras.partidas)
        .flat()
        .filter((q) => precios.has(q.id) && toCents(q.precio) !== toCents(precios.get(q.id)!));
      bits.push(
        `${code}: ${fmtEur(rec.precio)} → ${fmtEur(op.precio)}/${rec.ud || 'ud'} (precio de ${op.de})`,
        code !== it.code
          ? `con una copia del recurso (${code}); las otras ${otras.length} partida(s) siguen con ${it.code}`
          : otras.length
            ? `cambia también el precio de ${movidas.length} partida(s) más (${movidas
                .slice(0, 5)
                .map((q) => q.pos)
                .join(', ')}${movidas.length > 5 ? '…' : ''})`
            : '',
      );
    }
  }
  if (op.rendimiento !== undefined && op.rendimiento !== it.cantidad) {
    t.getState().editItemCantidad(hit.chapterId, p.id, l.i, op.rendimiento);
    const tras = findPartidaById(t.getState().partidas, p.id)?.partida.items[l.i];
    if (tras?.cantidad !== op.rendimiento) return omitida(label, que, 'el rendimiento no cambió');
    bits.push(
      esPct
        ? `${code}: ${fmtNum(it.cantidad)} % → ${fmtNum(op.rendimiento)} %`
        : `${code}: rendimiento ${rendTxt(it.cantidad)} → ${rendTxt(op.rendimiento)}`,
    );
  }
  if (!bits.length) return omitida(label, que, `el recurso ${code} ya estaba así`);
  bits.push(efectoEnPrecio(t, p));
  return aplicada(label, bits.filter(Boolean).join(' · '));
}

/** `descompuesto_quitar`: fuera un recurso del descompuesto (el banco no se toca). */
function descompuestoQuitar(
  t: Tienda,
  hit: PartidaHit,
  label: string,
  op: Extract<OperacionAgente, { op: 'descompuesto_quitar' }>,
): Recibo {
  const que = QUE_DESCOMPUESTO.descompuesto_quitar;
  const p = hit.partida;
  const l = lineaDescompuesto(p, op.recurso, label, que);
  if ('status' in l) return l;
  const it = p.items[l.i]!;
  t.getState().deleteItem(hit.chapterId, p.id, l.i);
  const tras = findPartidaById(t.getState().partidas, p.id)?.partida;
  if (!tras || tras.items.length !== p.items.length - 1) return omitida(label, que, 'no se quitó');
  const bits = [
    `− ${it.code} ${t.getState().recursos[it.code]?.desc ?? it.desc ?? ''}`.trim(),
    tras.items.length ? efectoEnPrecio(t, p) : `la partida se queda sin descompuesto, con su precio (${fmtEur(tras.precio)})`,
  ];
  return aplicada(label, bits.filter(Boolean).join(' · '));
}

/** `precio_descompuesto`: el precio de la partida vuelve a salir de su descompuesto. */
function precioDelDescompuesto(t: Tienda, hit: PartidaHit, label: string): Recibo {
  const que = QUE_DESCOMPUESTO.precio_descompuesto;
  const st = t.getState();
  const p = hit.partida;
  if (!p.items.length)
    return omitida(label, que, 'la partida no tiene descompuesto: móntalo antes con descompuesto_agregar');
  if (!p.precioManual && precioCuadraDescompuesto(p, st.recursos))
    return omitida(label, que, `el precio ya sale de su descompuesto (${fmtEur(p.precio)})`);
  t.getState().seguirDescompuesto(hit.chapterId, p.id);
  const tras = findPartidaById(t.getState().partidas, p.id)?.partida;
  if (!tras || tras.precioManual || !precioCuadraDescompuesto(tras, t.getState().recursos))
    return omitida(label, que, 'no cambió');
  return aplicada(label, efectoEnPrecio(t, p));
}

/**
 * `linea_derivada`: una línea de la partida que vale `factor` veces la cantidad
 * de otra. El store la pone al día cuando esa cantidad cambia.
 */
function lineaDerivada(
  t: Tienda,
  hit: PartidaHit,
  label: string,
  op: Extract<OperacionAgente, { op: 'linea_derivada' }>,
): Recibo {
  const que = 'añadir una línea derivada';
  const st = t.getState();
  const fuente = resolvePartidaRef(st.partidas, op.partida);
  if (!fuente)
    return noEncontrada(
      label,
      que,
      `no encuentro la partida ${op.partida}, de la que tiene que salir (usa su número en el árbol o su id)`,
    );
  const p = hit.partida;
  const r = st.addDerivadaLine(hit.chapterId, p.id, {
    partida: fuente.partida.id,
    factor: op.factor,
    comentario: op.comentario,
  });
  if (!r.ok) return omitida(label, que, r.mensaje);
  const tras = findPartidaById(t.getState().partidas, p.id)?.partida;
  const linea = tras?.med.find((l) => l.id === r.id);
  if (!tras || !linea) return omitida(label, que, 'no se añadió la línea');
  const f = fuente.partida;
  return aplicada(
    label,
    [
      `+1 línea derivada: ${fmtNum(partidaCantidad(f))} ${f.ud} de la partida ${f.pos} ${f.title} × ${cifra(op.factor)} = ${fmtNum(lineParcial(linea))} ${tras.ud}`,
      `sigue a la partida ${f.pos}: cambia sola cuando cambie su cantidad`,
      `la partida queda en ${fmtNum(partidaCantidad(tras))} ${tras.ud}`,
    ].join(' · '),
  );
}

/**
 * `medir_en_plano`: la medida del dibujo (ya leída: `op.medida`) a líneas de
 * la partida, con su origen y marcadas «propuesta». Las casillas las decide la
 * forma de medir de la partida, como en el visor de planos; si la medida no
 * encaja, se dice por qué y no se escribe nada.
 */
function medirEnPlano(
  t: Tienda,
  hit: PartidaHit,
  label: string,
  op: Extract<OperacionAgente, { op: 'medir_en_plano' }>,
): Recibo {
  const que = 'medir en el plano';
  const m = op.medida;
  if (!m) return noEncontrada(label, que, `no se ha leído el plano ${op.plano}`);
  const p = hit.partida;
  const r = prepararLineasCad({
    medida: m,
    consulta: op.consulta,
    partida: p,
    comentario: op.comentario,
    restar: op.restar,
    fijas: op.fijas,
    factor: op.factor,
    alturas: op.alturas,
    superficieDirecta: op.superficieDirecta,
  });
  if (!r.ok) return omitida(label, que, r.mensaje);
  const antes = p.med.length;
  t.getState().addCadLines(hit.chapterId, p.id, r.lineas, r.cambioForma);
  const tras = findPartidaById(t.getState().partidas, p.id)?.partida;
  const nuevas = (tras?.med.length ?? antes) - antes;
  if (nuevas !== r.lineas.length) return omitida(label, que, 'no se añadió ninguna línea');
  const ud = m.que === 'recuento' ? 'ud' : m.que === 'area' ? 'm²' : 'm';
  const bits = [
    `+${nuevas} línea(s) propuesta(s)`,
    `${op.restar ? '−' : ''}${m.que === 'recuento' ? m.cantidad : fmtNum(m.cantidad)} ${ud} en ${m.elementos} elemento(s) de ${m.plano.nombre}`,
    describirConsulta(op.consulta),
  ];
  if (r.cambioForma) bits.push('la partida pasa a medirse por Superficie directa');
  if (tras) bits.push(`la partida queda en ${fmtNum(partidaCantidad(tras))} ${tras.ud}`);
  for (const a of m.avisos) bits.push(`AVISO: ${a}`);
  return aplicada(label, bits.join(' · '));
}

/* ---- el plan de medición (B3) ---------------------------------------------- */

const filaDelPlan = (st: ObraState, id: string): FilaPlan | undefined =>
  st.planMedicion?.filas.find((f) => f.id === id);

const etiquetaFila = (f: Pick<FilaPlan, 'id' | 'que'>) => `Fila ${f.id} · ${f.que || '(sin nombre)'}`;

const sinFila = (id: string, que: string): Recibo =>
  noEncontrada(
    `Fila ${id}`,
    que,
    `no hay ninguna fila «${id}» en el plan de medición (míralo con plan_medicion)`,
  );

const cifraDe = (que: FilaPlan['consulta']['que'], v: number) =>
  `${que === 'recuento' ? v : fmtNum(v)} ${UNIDAD_QUE[que]}`;

/** `plan_fila`: crea una fila del plan o la cambia. La aprueba el técnico, no el agente. */
function planFila(t: Tienda, op: Extract<OperacionAgente, { op: 'plan_fila' }>): Recibo {
  const que = op.fila ? 'cambiar la fila del plan' : 'añadir una fila al plan';
  const st = t.getState();
  const antes = op.fila ? filaDelPlan(st, op.fila) : undefined;
  if (op.fila && !antes) return sinFila(op.fila, que);
  if (!op.planoFila) return noEncontrada('Plan de medición', que, `no se ha leído el plano ${op.plano}`);
  const filas = st.planMedicion?.filas ?? [];
  if (!antes && filas.length >= TOPES_PLAN.filas)
    return omitida('Plan de medición', que, `el plan ya tiene ${TOPES_PLAN.filas} filas, que es el tope`);
  let partidaId: string | undefined;
  let destino = 'sin partida todavía';
  if (op.partida) {
    const hit = resolvePartidaRef(st.partidas, op.partida);
    if (!hit)
      return noEncontrada(
        `Partida ${op.partida}`,
        que,
        `no encuentro la partida ${op.partida} (usa su número en el árbol, «1.2.3», o su id)`,
      );
    partidaId = hit.partida.id;
    destino = `→ ${hit.partida.pos} ${hit.partida.title}`;
  }
  let id = antes?.id;
  while (!id) {
    const nuevo = `f${rawUuid().replace(/-/g, '').slice(0, 6)}`;
    if (!filas.some((x) => x.id === nuevo)) id = nuevo;
  }
  t.getState().ponerFilaPlan({
    id,
    que: op.que,
    plano: op.planoFila,
    consulta: op.consulta,
    ...(op.desglose ? { desglose: op.desglose } : {}),
    ...(partidaId ? { partidaId } : {}),
    ...(op.aprox !== undefined ? { aprox: op.aprox } : {}),
    ...(op.criterio ? { criterio: op.criterio } : {}),
  });
  const tras = filaDelPlan(t.getState(), id);
  if (!tras) return omitida('Plan de medición', que, 'la fila no se guardó');
  const bits = [
    describirConsulta(op.consulta),
    op.planoFila.nombre,
    destino,
    ...(op.aprox !== undefined ? [`se esperan unas ${cifraDe(op.consulta.que, op.aprox)}`] : []),
    tras.aprobada
      ? 'sigue aprobada'
      : 'SIN APROBAR: la aprueba el técnico en la app (Planos → Qué medir) antes de medirla',
  ];
  return aplicada(etiquetaFila(tras), bits.join(' · '), id);
}

/** `medir_fila`: la medida de una fila aprobada (ya leída: `op.medida`), a su partida. */
function medirFila(t: Tienda, op: Extract<OperacionAgente, { op: 'medir_fila' }>): Recibo {
  const que = 'medir la fila del plan';
  const st = t.getState();
  const f = filaDelPlan(st, op.fila);
  if (!f) return sinFila(op.fila, que);
  const label = etiquetaFila(f);
  if (!f.aprobada)
    return omitida(
      label,
      que,
      'la fila no está aprobada: la aprueba el técnico en la app (Planos → Qué medir). Sin aprobar no se mide',
    );
  if (!op.medida || !op.consulta) return noEncontrada(label, que, 'no se ha leído el plano de la fila');
  if (JSON.stringify(op.consulta) !== JSON.stringify(f.consulta))
    return omitida(label, que, 'la fila cambió mientras se medía: vuelve a intentarlo');
  const r0 = resumenFila(f, st.partidas);
  if (r0.lineas > 0)
    return omitida(
      label,
      que,
      `la fila ya está medida (${r0.lineas} línea(s), ${cifraDe(f.consulta.que, r0.medido)}): con remedir se ve si el plano ha cambiado; para medirla de nuevo, borra antes sus líneas`,
    );
  const hit = f.partidaId ? findPartidaById(st.partidas, f.partidaId) : null;
  if (!hit)
    return omitida(
      label,
      que,
      'la fila no tiene partida (o ya no está en la obra): dásela con plan_fila; el técnico la aprueba de nuevo',
    );
  const guarda = guardaCertificada(st, hit.partida, op.forzar);
  if (guarda) return omitida(label, que, guarda);
  const p = hit.partida;
  const m = op.medida;
  const r = prepararLineasCad({
    medida: m,
    consulta: f.consulta,
    partida: p,
    comentario: op.comentario ?? f.que,
    restar: op.restar,
    fijas: op.fijas,
    factor: op.factor,
    alturas: op.alturas,
    superficieDirecta: op.superficieDirecta,
    fila: f.id,
  });
  if (!r.ok) return omitida(label, que, r.mensaje);
  const antes = p.med.length;
  t.getState().addCadLines(hit.chapterId, p.id, r.lineas, r.cambioForma);
  const tras = findPartidaById(t.getState().partidas, p.id)?.partida;
  if ((tras?.med.length ?? antes) - antes !== r.lineas.length)
    return omitida(label, que, 'no se añadió ninguna línea');
  const bits = [
    `+${r.lineas.length} línea(s) propuesta(s) en ${p.pos} ${p.title}`,
    `${op.restar ? '−' : ''}${cifraDe(m.que, m.cantidad)} en ${m.elementos} elemento(s) de ${m.plano.nombre}`,
    describirConsulta(f.consulta),
  ];
  if (f.aprox !== undefined && !cuadran(m.cantidad, f.aprox, 0.1))
    bits.push(`AVISO: se esperaban unas ${cifraDe(m.que, f.aprox)}: míralo antes de seguir`);
  if (r.cambioForma) bits.push('la partida pasa a medirse por Superficie directa');
  if (tras) bits.push(`la partida queda en ${fmtNum(partidaCantidad(tras))} ${tras.ud}`);
  for (const a of m.avisos) bits.push(`AVISO: ${a}`);
  bits.push('falta comprobarla por otro método (comprobar)');
  return { ...aplicada(label, bits.join(' · ')), id: f.id };
}

/**
 * `comprobar`: las dos medidas de una fila (ya leídas: `op.resultado`). Si cuadran
 * lo decide esto, no quien llama: es lo que escribe «comprobada» o «no cuadra».
 */
function comprobarFila(t: Tienda, op: Extract<OperacionAgente, { op: 'comprobar' }>): Recibo {
  const que = 'comprobar la fila por otro método';
  const st = t.getState();
  const f = filaDelPlan(st, op.fila);
  if (!f) return sinFila(op.fila, que);
  const label = etiquetaFila(f);
  const res = op.resultado;
  if (!res) return noEncontrada(label, que, 'no se ha leído el plano de la fila');
  const r = resumenFila(f, st.partidas);
  if (!r.lineas)
    return omitida(label, que, 'la fila no está medida todavía: mídela antes con medir_fila');
  const q = f.consulta.que;
  if (Math.abs(res.medido - r.medido) >= 0.005)
    return omitida(
      label,
      que,
      `lo medido en la obra (${cifraDe(q, r.medido)}) no es lo que da hoy el plano (${cifraDe(q, res.medido)}): míralo con remedir antes de comprobar`,
    );
  const tolerancia = op.tolerancia ?? toleranciaDe(q);
  const cuadra = cuadran(res.medido, res.otro, tolerancia);
  t.getState().ponerComprobacionFila(f.id, {
    at: res.at,
    metodo: res.metodo,
    medido: res.medido,
    otro: res.otro,
    tolerancia,
    cuadra,
  });
  const tras = filaDelPlan(t.getState(), f.id);
  const estado = tras ? resumenFila(tras, t.getState().partidas).estado : 'medida';
  return aplicada(
    label,
    cuadra
      ? `${TEXTO_ESTADO_FILA[estado]}: ${cifraDe(q, res.medido)} por la consulta y ${cifraDe(q, res.otro)} por ${res.metodo}`
      : `NO CUADRA: ${cifraDe(q, res.medido)} por la consulta y ${cifraDe(q, res.otro)} por ${res.metodo}. Queda apuntado; míralo con el técnico antes de darlo por bueno`,
  );
}

/**
 * Aplica un lote del agente, en orden. Para en la primera op que no se aplica
 * (todo o nada: el llamador no guarda si `ok` es false). Las siguientes no se
 * intentan, porque podían depender de ella.
 */
export function aplicarLote(
  t: Tienda,
  ops: OperacionAgente[],
  opciones: OpcionesLote = {},
): ResultadoLote {
  const recibos: ReciboLote[] = [];
  const pasos: PasoLote[] = [];
  for (let indice = 0; indice < ops.length; indice++) {
    const op = ops[indice]!;
    const ancla = anclar(t.getState(), op);
    const { valor: r, ids } = conIds(opciones.ids?.[indice], () => aplicarUna(t, op));
    recibos.push({ ...r, indice, op: op.op });
    if (r.status !== 'aplicada')
      return { ok: false, recibos, sinIntentar: ops.length - indice - 1, pasos };
    pasos.push({ ...ancla, ids });
  }
  return { ok: true, recibos, sinIntentar: 0, pasos };
}
