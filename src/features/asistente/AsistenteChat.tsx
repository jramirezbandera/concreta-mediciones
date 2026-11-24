/* ===========================================================================
   features/asistente/AsistenteChat — panel del asistente de IA.
   ---------------------------------------------------------------------------
   Contenido del panel lateral (el <aside> lo monta App, compartiendo el hueco con
   Referencia). F-A3: el asistente ACTÚA sobre el presupuesto. El flujo de un turno:
     1. sella el contexto (obraId + curCert) al enviar.
     2. el modelo responde `{reply, ops}`.
     3. `planTurn` aplica las DIRECTAS (crear/agregar) ya y deja las de consecuencia
        (editar/borrar/set) como PROPUESTAS.
     4. el INFORME enumera cada op con su destino (defensa anti-alucinación); la
        PropuestaCard confirma las propuestas, que `applyProposals` aplica revalidando
        el sello. Todo lo aplicado ofrece «Deshacer» (undo global, un Ctrl+Z por lote).
   Decisiones de diseño F-A2 conservadas: filas de log compactas (la tarjeta es el
   único elemento con forma de tarjeta), cabecera de contexto, composer (Enter salto,
   Ctrl/⌘+Enter envía), estado vacío = onboarding, espera con umbral de red lenta,
   a11y (aria-live, foco). El panel lee la obra con getState() al enviar.
   =========================================================================== */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components';
import { findNode } from '../../core/tree';
import { isTouchOnly } from '../../hooks/touchOnly';
import { useSpeechDictation } from '../../hooks/useSpeechDictation';
import { useSessionStore } from '../../persist';
import {
  AI_ERROR_MESSAGES,
  AiError,
  buildChatSystem,
  buildChatTurns,
  buildObraSnapshot,
  CHAT_ENVELOPE_SCHEMA,
  currentSeal,
  IMAGE_ACCEPT_ATTR,
  MAX_IMAGES,
  MAX_IMAGES_OVERFLOW_TOAST,
  MAX_IMAGES_TOAST,
  planTurn,
  prepareImage,
  applyProposals,
  buscarReferencia,
  fuentesDisponibles,
  runChatTurn,
  textoBusqueda,
  textoFuentesDisponibles,
  selectActiveKey,
  useAiSettings,
  type AiImageAttachment,
  type ApplyResult,
  type DiscardedOp,
  type PlanResult,
  type Busqueda,
  type Proposal,
  type ResultadoRef,
  type Seal,
} from '../../ai';
import { selectTotalConIva, useObraStore, useToastStore } from '../../store';
import { undo } from '../../store/temporal';
import { AjustesIA } from './AjustesIA';
import { PropuestaCard } from './PropuestaCard';
import styles from './AsistenteChat.module.css';

/** Tono de una línea del informe: verde hecho, ámbar atención, rojo no encontrado. */
type Tone = 'ok' | 'warn' | 'danger';
interface ReportRow {
  tone: Tone;
  text: string;
  reason?: string;
}
interface Report {
  rows: ReportRow[];
  /** Texto para el modelo, si no basta con las filas (resultados de una búsqueda). */
  modelText?: string;
}

type ChatItem =
  /** `auto`: turno que manda la app sola para seguir tras una búsqueda (no se pinta). */
  | { kind: 'user'; text: string; images?: AiImageAttachment[]; auto?: true }
  | { kind: 'assistant'; reply: string; rawEnvelope: string }
  | { kind: 'report'; report: Report }
  | { kind: 'error'; message: string };

/** Imagen adjunta pendiente de enviar, con id de sesión para poder quitarla. */
interface PendingImage {
  id: number;
  attachment: AiImageAttachment;
}

/** Propuestas pendientes de confirmar en la tarjeta, con el sello de su turno. */
interface Pending {
  proposals: Proposal[];
  seal: Seal;
}

/** Rondas de búsqueda en referencia que encadena la app sola por mensaje del usuario. */
const MAX_RONDAS_BUSQUEDA = 3;
/** Texto del turno automático que sigue a una búsqueda. */
const SIGUE_BUSQUEDA = '(La app ha hecho la búsqueda: arriba tienes los resultados. Contesta al usuario con ellos.)';

/** Filas del informe de una búsqueda (lo que ve el usuario; el modelo ve `textoBusqueda`). */
function busquedaReport(b: Busqueda): Report {
  const rows: ReportRow[] = [];
  const total = b.fuentes.reduce((n, f) => n + f.partidas, 0);
  if (!b.fuentes.length) {
    rows.push({
      tone: 'warn',
      text: 'No hay bases de precios ni otras obras donde buscar',
      reason: 'añade una base con «Añadir base de referencia…» en el panel Referencia',
    });
  }
  const porId = new Map(b.resultados.map((r) => [r.id, r]));
  for (const c of b.consultas) {
    const n = c.ids.length;
    const primero = n ? porId.get(c.ids[0]!) : undefined;
    rows.push({
      tone: n ? 'ok' : 'warn',
      text: `Busqué «${c.consulta}»: ${n ? `${n} resultado${n === 1 ? '' : 's'}` : 'nada'}`,
      reason: primero ? `p.ej. ${primero.entrada.code} ${primero.entrada.title}` : undefined,
    });
  }
  if (b.fuentes.length)
    rows.push({
      tone: 'ok',
      text: `En ${b.fuentes.length} fuente${b.fuentes.length === 1 ? '' : 's'} (${total.toLocaleString('es-ES')} partidas)`,
    });
  for (const f of b.fallidas) rows.push({ tone: 'warn', text: `No pude leer «${f}»` });
  return { rows, modelText: textoBusqueda(b) };
}

/** Umbral (ms) tras el cual la espera avisa de red lenta. */
const SLOW_MS = 8000;

/** Sugerencias del estado vacío (F-A3: mezcla de consulta y acción contextual). */
interface Chip {
  label: string;
  when?: (s: ReturnType<typeof useObraStore.getState>) => boolean;
}
const CHIPS: Chip[] = [
  { label: 'Crea una partida de excavación en m³, precio 12,50' },
  {
    label: 'Añade una línea de 3×2 a la partida abierta',
    when: (s) => s.openPartidaId != null,
  },
  {
    label: '¿Hay en las bases una demolición de muro a la capuchina?',
    when: () => fuentesDisponibles().some((f) => f.kind === 'base'),
  },
  { label: '¿Cuánto suma la obra?' },
  { label: '¿Cuánto llevo certificado?', when: (s) => s.certs.length > 0 },
];

/* ---- construcción del informe enumerado ------------------------------------ */

function planReport(plan: PlanResult, discarded: DiscardedOp[]): Report {
  const rows: ReportRow[] = [];
  if (plan.readonlyBlocked) {
    rows.push({ tone: 'warn', text: 'La pestaña es de solo lectura: no he aplicado nada. Abre la obra en modo edición.' });
    return { rows };
  }
  if (plan.sealChanged) {
    rows.push({ tone: 'warn', text: 'El contexto cambió (otra obra o certificación): no he aplicado nada para no equivocarme.' });
    return { rows };
  }
  if (plan.createdChapter) {
    rows.push({ tone: 'ok', text: `Creé el capítulo «${plan.createdChapter}» (la obra estaba vacía).` });
  }
  for (const r of plan.applied) rows.push({ tone: 'ok', text: `${r.label} — ${r.detail}` });
  for (const r of plan.skipped) rows.push({ tone: 'warn', text: `${r.label} — ${r.detail}`, reason: r.reason });
  for (const r of plan.notFound) rows.push({ tone: 'danger', text: `${r.detail}`, reason: r.reason });
  for (const d of discarded) rows.push({ tone: 'warn', text: `Operación «${d.op}» no aplicada`, reason: d.reason });
  if (plan.overflow > 0) {
    rows.push({ tone: 'warn', text: `${plan.overflow} operación(es) por encima del tope de 40 no se aplicaron; dímelas en dos veces.` });
  }
  return { rows };
}

function applyReport(apply: ApplyResult): Report {
  const rows: ReportRow[] = [];
  if (apply.readonlyBlocked) {
    rows.push({ tone: 'warn', text: 'La pestaña es de solo lectura: no he aplicado los cambios.' });
    return { rows };
  }
  if (apply.sealChanged) {
    rows.push({ tone: 'warn', text: 'El contexto cambió antes de aplicar: descarté los cambios para no equivocarme.' });
    return { rows };
  }
  for (const r of apply.applied) rows.push({ tone: 'ok', text: `${r.label} — ${r.detail}` });
  for (const r of apply.skipped) rows.push({ tone: 'warn', text: `${r.label} — ${r.detail}`, reason: r.reason });
  for (const r of apply.notFound) rows.push({ tone: 'danger', text: `${r.label} — ${r.detail}`, reason: r.reason });
  return { rows };
}

/** Informe en texto plano para devolvérselo al modelo (ver buildChatTurns). */
const TONE_MARK: Record<Tone, string> = { ok: '✓', warn: '✗', danger: '✗' };
function reportText(report: Report): string {
  if (report.modelText) return report.modelText;
  return report.rows.map((r) => `${TONE_MARK[r.tone]} ${r.text}${r.reason ? ` — ${r.reason}` : ''}`).join('\n');
}

/** Toast «Deshacer» cuando un lote mutó la obra (undo global lo revierte). */
function offerUndo(appliedCount: number): void {
  if (appliedCount <= 0) return;
  useToastStore
    .getState()
    .show(`${appliedCount} cambio${appliedCount === 1 ? '' : 's'} aplicado${appliedCount === 1 ? '' : 's'}`, {
      label: 'Deshacer',
      run: () => undo(),
    });
}

/* ---- fila de informe (colapsable cuando todo sale bien) --------------------- */

function InformeRows({ report }: { report: Report }) {
  const rows = report.rows;
  const allOk = rows.every((r) => r.tone === 'ok');
  const [expanded, setExpanded] = useState(!(allOk && rows.length > 5));

  if (allOk && rows.length > 5 && !expanded) {
    return (
      <button type="button" className={styles.linkBtn} onClick={() => setExpanded(true)}>
        {rows.length} operaciones aplicadas — ver detalle
      </button>
    );
  }
  return (
    <div className={styles.informe}>
      {rows.map((r, i) => (
        <div key={i} className={styles.repRow}>
          <span className={`${styles.dot} ${styles[`dot_${r.tone}`]}`} aria-hidden="true" />
          <span className={styles.repText}>
            {r.text}
            {r.reason && <span className={styles.repReason}> — {r.reason}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

export function AsistenteChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [draft, setDraft] = useState('');
  const [images, setImages] = useState<PendingImage[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [slow, setSlow] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const slowTimerRef = useRef<number | undefined>(undefined);
  const pendingTextRef = useRef('');
  const pendingImagesRef = useRef<AiImageAttachment[]>([]);
  const lastUserTextRef = useRef('');
  const imageIdRef = useRef(0);
  // Resultados de las búsquedas en referencia de esta conversación (R1, R2…): los
  // usa `copiar_referencia`. Los ids no se repiten dentro de la conversación.
  const resultadosRef = useRef(new Map<string, ResultadoRef>());
  const siguienteResultadoRef = useRef(1);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Clave de caché de prompt estable por conversación (la usa OpenAI para enrutar
  // el acierto; Gemini la ignora). Se fija una vez al montar el panel.
  const cacheKeyRef = useRef<string | null>(null);
  if (cacheKeyRef.current === null) {
    cacheKeyRef.current =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `ck-${Date.now()}`;
  }
  // Texto del composer en el instante en que arrancó el dictado: cada evento de voz
  // reescribe `base + transcrito`, así el interino se ve en vivo sin pisar lo escrito.
  const dictationBaseRef = useRef('');

  const setAsistenteOpen = useObraStore((s) => s.setAsistenteOpen);

  // Cabecera de contexto: solo campos de UI ligeros (no el dominio pesado).
  const obraName = useObraStore((s) => s.obra.denominacion);
  const active = useObraStore((s) => s.active);
  const openPartidaId = useObraStore((s) => s.openPartidaId);
  const curCert = useObraStore((s) => s.curCert);
  const certCount = useObraStore((s) => s.certs.length);
  const readonly = useSessionStore((s) => s.readonly);

  // Foco al abrir; devuelto al disparador (TopBar) al cerrar (patrón del Modal).
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      window.clearTimeout(slowTimerRef.current);
      abortRef.current?.abort();
      prev?.focus?.();
    };
  }, []);

  // Auto-scroll al pie cuando llega contenido nuevo.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items, busy, pending]);

  const runRequest = useCallback((turnItems: ChatItem[], userText: string, ronda = 0) => {
    lastUserTextRef.current = userText;
    const { activeKey } = selectActiveKey();
    if (!activeKey) {
      setItems([
        ...turnItems,
        { kind: 'error', message: 'No hay clave de IA configurada. Ábrela en ajustes (⚙).' },
      ]);
      return;
    }

    // Sella el contexto AL ENVIAR: si al llegar la respuesta la obra/cert cambió,
    // el executor no aplicará nada (una respuesta vieja no describe el estado de ahora).
    const seal = currentSeal();
    const state = useObraStore.getState();
    const snapshot = buildObraSnapshot(state, selectTotalConIva(state));
    const system = buildChatSystem(snapshot, textoFuentesDisponibles(fuentesDisponibles()));
    // Los informes de ejecución viajan como TEXTO plegado en el siguiente turno
    // user: así el modelo sabe qué ops se aplicaron de verdad y cuáles no.
    const turns = buildChatTurns(
      turnItems.map((it) => (it.kind === 'report' ? { kind: 'report', text: reportText(it.report) } : it)),
    );

    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    setBusy(true);
    setSlow(false);
    slowTimerRef.current = window.setTimeout(() => {
      if (reqIdRef.current === reqId) setSlow(true);
    }, SLOW_MS);

    runChatTurn(useAiSettings.getState().provider, activeKey, {
      system,
      schema: CHAT_ENVELOPE_SCHEMA,
      turns,
      cacheKey: cacheKeyRef.current ?? undefined,
      signal: controller.signal,
    })
      .then((env) => {
        if (reqIdRef.current !== reqId) return; // obsoleta (cancelada/superada)
        const next: ChatItem[] = [
          ...turnItems,
          {
            kind: 'assistant',
            reply: env.reply,
            rawEnvelope: JSON.stringify({ reply: env.reply, ops: env.ops }),
          },
        ];
        // Las búsquedas en referencia no tocan la obra: se resuelven aquí y sus
        // resultados vuelven al modelo en un turno automático (ver ai/referencia).
        const busquedas = (env.ops ?? []).flatMap((o) => (o.op === 'buscar_referencia' ? [o.consulta] : []));
        const ops = (env.ops ?? []).filter((o) => o.op !== 'buscar_referencia');
        if (ops.length > 0 || env.discarded.length > 0) {
          const plan = planTurn(ops, seal, resultadosRef.current);
          next.push({ kind: 'report', report: planReport(plan, env.discarded) });
          offerUndo(plan.applied.length);
          setPending(plan.proposals.length > 0 ? { proposals: plan.proposals, seal } : null);
        }
        if (busquedas.length === 0) {
          setItems(next);
          return;
        }
        if (ronda >= MAX_RONDAS_BUSQUEDA) {
          next.push({
            kind: 'report',
            report: { rows: [{ tone: 'warn', text: `No busqué más: ya van ${MAX_RONDAS_BUSQUEDA} búsquedas para este mensaje` }] },
          });
          setItems(next);
          return;
        }
        setItems(next);
        setBuscando(true);
        return buscarReferencia(busquedas, siguienteResultadoRef.current).then((b) => {
          if (reqIdRef.current !== reqId) return; // cancelada mientras buscaba
          setBuscando(false);
          for (const r of b.resultados) resultadosRef.current.set(r.id, r);
          siguienteResultadoRef.current += b.resultados.length;
          const seguir: ChatItem[] = [
            ...next,
            { kind: 'report', report: busquedaReport(b) },
            { kind: 'user', text: SIGUE_BUSQUEDA, auto: true },
          ];
          setItems(seguir);
          runRequest(seguir, userText, ronda + 1);
        });
      })
      .catch((err: unknown) => {
        if (reqIdRef.current !== reqId) return;
        if (err instanceof AiError && err.kind === 'aborted') return; // lo gestiona cancel()
        const kind = err instanceof AiError ? err.kind : 'unknown';
        setItems([...turnItems, { kind: 'error', message: AI_ERROR_MESSAGES[kind] }]);
      })
      .finally(() => {
        if (reqIdRef.current === reqId) {
          setBusy(false);
          setSlow(false);
          setBuscando(false);
          window.clearTimeout(slowTimerRef.current);
        }
      });
  }, []);

  // --- adjuntar imágenes (foto de hoja de mediciones, croquis, tabla) ---
  const addFiles = useCallback(
    async (incoming: File[]) => {
      const slots = MAX_IMAGES - images.length;
      if (slots <= 0) {
        useToastStore.getState().show(MAX_IMAGES_TOAST);
        return;
      }
      if (incoming.length > slots) useToastStore.getState().show(MAX_IMAGES_OVERFLOW_TOAST);
      for (const file of incoming.slice(0, slots)) {
        try {
          const attachment = await prepareImage(file);
          // El guard con `prev.length` cierra la carrera de varios ficheros a la vez.
          setImages((prev) =>
            prev.length >= MAX_IMAGES ? prev : [...prev, { id: ++imageIdRef.current, attachment }],
          );
        } catch (err) {
          useToastStore
            .getState()
            .show(err instanceof Error ? err.message : 'No se pudo procesar la imagen.');
        }
      }
    },
    [images.length],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = ''; // permite volver a elegir el mismo fichero
      if (files.length > 0) void addFiles(files);
    },
    [addFiles],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.clipboardData.items)
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null && f.type.startsWith('image/'));
      if (files.length > 0) {
        e.preventDefault(); // no pegar el nombre del fichero como texto
        void addFiles(files);
      }
    },
    [addFiles],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation(); // no lo trate el drop-zone de Referencia del <main>
      setDragOver(false);
      const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
      if (files.length > 0) void addFiles(files);
    },
    [addFiles],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      setDragOver(true);
    }
  }, []);

  const removeImage = useCallback((id: number) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
  }, []);

  // --- dictado por voz (Web Speech API, es-ES) ---
  const dictation = useSpeechDictation({
    onTranscript: ({ final, interim }) => setDraft(dictationBaseRef.current + final + interim),
    onError: (error) => {
      if (error === 'not-allowed' || error === 'service-not-allowed') {
        useToastStore.getState().show('No hay permiso para el micrófono. Actívalo en el navegador.');
      } else if (error === 'audio-capture') {
        useToastStore.getState().show('No se detecta ningún micrófono.');
      }
    },
  });

  // Micro del composer: alterna la escucha. Al arrancar fija como base el texto ya
  // escrito (con separador para no pegar palabras), así lo dictado se AÑADE.
  const toggleDictation = () => {
    if (dictation.listening) {
      dictation.stop();
      return;
    }
    const needsSep = draft !== '' && !/\s$/.test(draft);
    dictationBaseRef.current = needsSep ? `${draft} ` : draft;
    dictation.start();
  };

  const sendText = useCallback(
    (text: string) => {
      const t = text.trim();
      const imgs = images.map((i) => i.attachment);
      if ((!t && imgs.length === 0) || busy) return;
      pendingTextRef.current = t;
      pendingImagesRef.current = imgs;
      // Un turno nuevo descarta una propuesta sin confirmar; queda en el informe
      // para que el modelo no la dé por aplicada.
      const dropped: ChatItem[] = pending
        ? [{ kind: 'report', report: { rows: [{ tone: 'warn', text: `Descarté ${pending.proposals.length} propuesta(s) sin confirmar.` }] } }]
        : [];
      setPending(null);
      const userItem: ChatItem =
        imgs.length > 0 ? { kind: 'user', text: t, images: imgs } : { kind: 'user', text: t };
      const next: ChatItem[] = [...itemsRef.current, ...dropped, userItem];
      setItems(next);
      setDraft('');
      setImages([]);
      runRequest(next, t);
    },
    [busy, images, pending, runRequest],
  );

  // Los handlers mutan el store (applyProposals): corren en el cuerpo del handler,
  // NUNCA dentro de un updater de setState (en StrictMode se ejecutaría dos veces).
  const applyPending = useCallback(() => {
    if (!pending) return;
    const res = applyProposals(pending.proposals, pending.seal);
    setItems((prev) => [...prev, { kind: 'report', report: applyReport(res) }]);
    offerUndo(res.applied.length);
    setPending(null);
  }, [pending]);

  const discardPending = useCallback(() => {
    if (!pending) return;
    setItems((prev) => [
      ...prev,
      { kind: 'report', report: { rows: [{ tone: 'warn', text: `Descarté ${pending.proposals.length} propuesta(s).` }] } },
    ]);
    setPending(null);
  }, [pending]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    reqIdRef.current++; // invalida la petición en vuelo
    window.clearTimeout(slowTimerRef.current);
    setBusy(false);
    setSlow(false);
    setBuscando(false);
    // Cancelar la continuación de una búsqueda solo quita ese turno automático: el
    // mensaje del usuario ya tuvo respuesta, no se devuelve al composer.
    const last = itemsRef.current[itemsRef.current.length - 1];
    if (last?.kind === 'user' && last.auto) {
      setItems((prev) => prev.slice(0, -1));
      inputRef.current?.focus();
      return;
    }
    // Devuelve el texto y las imágenes del turno en vuelo al composer y quita ese
    // turno del log (para reintentar sin reescribir ni re-adjuntar).
    setItems((prev) => (prev[prev.length - 1]?.kind === 'user' ? prev.slice(0, -1) : prev));
    setDraft(pendingTextRef.current);
    setImages(pendingImagesRef.current.map((attachment) => ({ id: ++imageIdRef.current, attachment })));
    inputRef.current?.focus();
  }, []);

  const retry = useCallback(() => {
    const cleaned = itemsRef.current.filter((it) => it.kind !== 'error');
    setItems(cleaned);
    runRequest(cleaned, lastUserTextRef.current);
  }, [runRequest]);

  const onComposerKey = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        sendText(draft);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (busy) cancel();
        else setAsistenteOpen(false);
      }
      // Enter sin modificador → salto de línea (comportamiento nativo).
    },
    [draft, busy, cancel, sendText, setAsistenteOpen],
  );

  // --- cabecera de contexto ---
  const found = findNode(useObraStore.getState().chapters, active);
  const ctxParts: string[] = [];
  if (found) ctxParts.push(`${found.node.code} ${found.node.title}`);
  if (openPartidaId) {
    const st = useObraStore.getState();
    const p = st.chapters.flatMap((c) => st.partidas[c.id] ?? []).find((x) => x.id === openPartidaId);
    if (p) ctxParts.push(`partida ${p.pos}`);
  }
  if (certCount > 0) ctxParts.push(`cert. nº ${curCert + 1}`);

  const empty = items.length === 0;

  return (
    <div className={styles.panel}>
      <header className={styles.head}>
        <div className={styles.headTop}>
          <span className={styles.title}>
            <Icon name="assistant" size={15} /> Asistente
          </span>
          <div className={styles.headActions}>
            <button
              type="button"
              className="tcol icon-btn"
              title="Ajustes del asistente"
              aria-label="Ajustes del asistente"
              onClick={() => setSettingsOpen(true)}
            >
              <Icon name="settings" size={15} />
            </button>
            <button
              type="button"
              className="tcol icon-btn"
              title="Cerrar asistente"
              aria-label="Cerrar asistente"
              onClick={() => setAsistenteOpen(false)}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>
        <div className={styles.ctx} title="Contexto actual">
          <span className={styles.ctxObra}>{obraName || 'Obra sin nombre'}</span>
          {ctxParts.length > 0 && <span className={styles.ctxRest}>· {ctxParts.join(' · ')}</span>}
          {readonly && <span className={styles.ro}>solo lectura</span>}
        </div>
      </header>

      <div ref={logRef} className={`scroll-thin ${styles.log}`} role="log" aria-live="polite">
        {empty ? (
          <div className={`dot-grid ${styles.empty}`}>
            <h3 className={styles.emptyTitle}>¿Qué necesitas de esta obra?</h3>
            <p className={styles.emptyDesc}>
              Puedo resolver dudas y actuar sobre tu presupuesto: crear partidas, dictar mediciones,
              editar precios… También busco partidas en tus bases de precios y otras obras, y te traigo
              la que encaje. Puedes adjuntar una foto de tu hoja de mediciones y la leo. Los cambios
              sobre datos existentes te los muestro antes de aplicar.
            </p>
            <div className={styles.chips}>
              {CHIPS.filter((c) => !c.when || c.when(useObraStore.getState())).map((c) => (
                <button
                  key={c.label}
                  type="button"
                  className={styles.chip}
                  onClick={() => sendText(c.label)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          items.map((it, i) => {
            if (it.kind === 'user') {
              if (it.auto) return null;
              return (
                <div key={i} className={`${styles.row} ${styles.rowUser}`}>
                  <span className={styles.role}>Tú</span>
                  {it.images && it.images.length > 0 && (
                    <div className={styles.msgThumbs}>
                      {it.images.map((img, k) => (
                        <img
                          key={k}
                          className={styles.msgThumb}
                          src={`data:${img.mediaType};base64,${img.data}`}
                          alt="Imagen adjunta"
                        />
                      ))}
                    </div>
                  )}
                  {it.text && <span className={styles.msg}>{it.text}</span>}
                </div>
              );
            }
            if (it.kind === 'assistant') {
              return (
                <div key={i} className={`${styles.row} ${styles.rowAssistant}`}>
                  <span className={styles.role}>Asistente</span>
                  <span className={styles.msg}>{it.reply}</span>
                </div>
              );
            }
            if (it.kind === 'report') {
              return (
                <div key={i} className={`${styles.row} ${styles.rowReport}`}>
                  <InformeRows report={it.report} />
                </div>
              );
            }
            return (
              <div key={i} className={`${styles.row} ${styles.rowError}`}>
                <span className={styles.role}>
                  <Icon name="alert" size={13} /> Error
                </span>
                <span className={styles.msg}>
                  {it.message}
                  <button type="button" className={styles.linkBtn} onClick={retry}>
                    Reintentar
                  </button>
                </span>
              </div>
            );
          })
        )}

        {pending && (
          <PropuestaCard proposals={pending.proposals} onApply={applyPending} onDiscard={discardPending} />
        )}

        {busy && (
          <div className={styles.waiting} role="status">
            <Icon name="loader" size={14} className={styles.spin} />
            <span>
              {buscando
                ? 'Buscando en las bases de precios…'
                : slow
                  ? 'La red va lenta, sigo esperando…'
                  : 'Consultando al asistente…'}
            </span>
            <button type="button" className={styles.linkBtn} onClick={cancel}>
              Cancelar
            </button>
          </div>
        )}
      </div>

      <div
        className={`${styles.composer} ${dragOver ? styles.dropOver : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        {dictation.listening && (
          <div className={styles.dictHint} role="status">
            <span className={styles.dictDot} aria-hidden="true" />
            Escuchando… pulsa el micrófono para parar.
          </div>
        )}
        {images.length > 0 && (
          <div className={styles.thumbs}>
            {images.map((img) => (
              <div key={img.id} className={styles.thumb}>
                <img
                  src={`data:${img.attachment.mediaType};base64,${img.attachment.data}`}
                  alt="Imagen adjunta"
                />
                <button
                  type="button"
                  className={styles.thumbRemove}
                  onClick={() => removeImage(img.id)}
                  aria-label="Quitar imagen"
                >
                  <Icon name="x" size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className={styles.composerRow}>
          <button
            type="button"
            className={`tap-target ${styles.attach}`}
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || images.length >= MAX_IMAGES}
            title="Adjuntar foto (hoja de mediciones, croquis…)"
            aria-label="Adjuntar foto"
          >
            <Icon name="image" size={16} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={IMAGE_ACCEPT_ATTR}
            multiple
            onChange={handleFileChange}
            className={styles.fileInput}
            aria-hidden="true"
            tabIndex={-1}
          />
          {dictation.supported && (
            <button
              type="button"
              className={`tap-target ${styles.mic} ${dictation.listening ? styles.micActive : ''}`}
              onClick={toggleDictation}
              aria-label={dictation.listening ? 'Detener dictado' : 'Dictar por voz'}
              aria-pressed={dictation.listening}
              title={dictation.listening ? 'Detener dictado' : 'Dictar por voz (es-ES)'}
            >
              <Icon name="mic" size={16} />
            </button>
          )}
          <textarea
            ref={inputRef}
            className={`scroll-thin ${styles.textarea}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onComposerKey}
            onPaste={handlePaste}
            placeholder={
              isTouchOnly()
                ? 'Pide algo o adjunta una foto…'
                : 'Pide algo o adjunta una foto…  (Ctrl+Enter = enviar)'
            }
            rows={2}
            aria-label="Escribe tu consulta o una orden"
          />
          <button
            type="button"
            className={styles.send}
            onClick={() => sendText(draft)}
            disabled={busy || (draft.trim() === '' && images.length === 0)}
            title="Enviar (Ctrl+Enter)"
            aria-label="Enviar"
          >
            <Icon name="send" size={16} />
          </button>
        </div>
      </div>

      <AjustesIA open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
