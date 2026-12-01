/* ===========================================================================
   PlanoViewer — un plano abierto: aviso, barra de herramientas, lienzo con su
   capa, franja inferior y barra de control flotante (§5). Conecta el ciclo de
   medida (`core/planoCiclo`, reductor puro) con el ratón, el teclado y el
   store: traduce eventos y ejecuta los efectos.

   Teclado (§5.9, defensa en profundidad): la raíz lleva `data-planos-viewer`
   y `tabIndex=-1`, toma el foco al pulsar; dibujando o calibrando consume Esc,
   Enter, Retroceso, Espacio y Ctrl/⌘+Z; nombrando, las teclas de edición del
   comentario son nativas (solo se corta su propagación) y consume Enter y Esc.
   Los atajos de una tecla (§6) nunca actúan con el foco en un campo de texto.
   [A1] Las flechas encienden el cursor de teclado (§5.10): Intro pone un punto
   donde está y Mayús+Intro cierra la forma; mover el ratón lo apaga.

   [A1] Borradores (§5.8): una forma a medio medir que cambia de partida (sin
   encajar), de página, de plano, de ocupante o a pantalla estrecha se guarda
   en `planoUiStore` y se ofrece al volver ([Seguir] [Descartar], o «Borrador
   para …» [Volver] [Descartar]). Uno a la vez: empezar otra forma lo descarta.
   =========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Icon } from '../../components';
import { leerConsulta, patron, type Consulta, type UnidadDibujo } from '../../core/cadConsulta';
import { prepararLineasCad, type EntradaLineasCad, type LineasCad } from '../../core/cadLineas';
import { rawUuid } from '../../core/id';
import { centroDe, dentroDeZona, esDelPlano, type Zona } from '../../core/zonas';
import { moverCaja } from '../../core/zonasCopiar';
import { ZonasPlano } from './ZonasPlano';
import { medFormaDe, medFormaDef } from '../../core/medForma';
import { lineParcial, partidaCantidad } from '../../core/medicion';
import { resumenCantidad } from '../../core/medPaste';
import { fmtNum } from '../../core/money';
import {
  REPOSO,
  aMedio,
  cicloReducer,
  type Armada,
  type Contexto,
  type EfectoCiclo,
  type EstadoCiclo,
  type EventoCiclo,
  type FormaEnCurso,
} from '../../core/planoCiclo';
import { escalaDe, etiquetaDe, origenCadLegible, origenLegible, planoLegible } from '../../core/planoDatos';
import { ACEPTA_PLANOS } from '../../core/planoTipo';
import {
  areaLazo,
  cifra,
  dist,
  DESVIACION_MAX,
  escalaN,
  formatoPapel,
  leerEscalaTecleada,
  longitudPolilinea,
  mPorUnidadDeEscala,
  perimetroCerrado,
  rectanguloTresClics,
  redondearPunto,
  tamanoPaginaMm,
  type Caja,
} from '../../core/planoGeom';
import {
  NOMBRE_HERRAMIENTA,
  ROTULO_FACTOR,
  celdaDe,
  lineasConEscala,
  prefijoComentario,
  prepararMedida,
  rotuloFija,
  type MotivoMedida,
  type ResultadoMedida,
  type ValorFijo,
} from '../../core/planoMedida';
import type { Escala, Herramienta, MedDim, MedLine, Partida, PlanoMeta, Punto } from '../../core/types';
import { isTextField } from '../../hooks/hotkeyGuards';
import { useSessionStore } from '../../persist';
import { useObraStore, useToastStore } from '../../store';
import { nextCalRev, nextFormaId } from '../../store/base';
import { deleteLines, locatePartida } from '../../store/medLineOps';
import { useMedUiStore } from '../../store/medUiStore';
import { textoResultado } from '../../store/motivos';
import { usePlanoUiStore, type Borrador } from '../../store/planoUiStore';
import { getDomainRevision, undo } from '../../store/temporal';
import { adjuntarPlano, adjuntarRevision, usarPdfParaPlano } from './adjuntar';
import { CalibrarPasos, CampoMetros } from './CalibrarPasos';
import { AnadirTambien } from './AnadirTambien';
import { DialogoRecalcular } from './DialogoRecalcular';
import { DialogoCopiarEscala } from './CopiarEscala';
import { paginasDelMismoTamano } from './paginasIguales';
import { revisionMasNueva } from '../../core/planoRevision';
import { comentarioPropuesto, desviacionCajetin, escalaCalibrada, escalaDeclarada, etiquetaPropuesta } from '../../core/planoTexto';
import type { AnclaAyuda } from '../../layout/ayudaContent';
import { BotonAyuda } from './BotonAyuda';
import { TEXTO_DESCARTE_BORRADOR, textoEscala, textoReenlazado, textoRevisionAdjunta } from './textos';
import { cajaDe, formaEn, formasDeLineas, otrasPaginas, paginasAPrecargar, type FormaCapa } from './capa';
import {
  HERRAMIENTAS_MEDIR,
  HERRAMIENTA_DE_FORMA,
  encajaHerramienta,
  leerFactor,
  leerFija,
  motivoVisor,
  textoMotivoVisor,
  type ContextoVisor,
  type MotivoVisor,
} from './herramientas';
import { esDeEstePlano } from './cadMarcas';
import { esDocCad, type MedidaVisor } from './cadTipos';
import { CapasCad } from './CapasCad';
import { IgualesFranja } from './IgualesFranja';
import {
  FILA_QUE,
  cajaDeEsquinas,
  consultaDe,
  desgloseDe,
  elegir,
  fijasPara,
  igualesInicial,
  queInicial,
  type EstadoIguales,
} from './igualesCad';
import { PlanoLienzo, RADIO_IMAN, type Ancla, type LienzoApi, type MarcaCapa } from './PlanoLienzo';
import { PlanoToolbar } from './PlanoToolbar';
import { exportarPaginaPng, gruposDePagina, nombreExport } from './exportarPlano';
import { downloadBlob } from '../exportar/download';
import { SelectorPartida } from './SelectorPartida';
import { usePaginaPdf, usePlanoDoc, useTextosPagina } from './usePlanoDoc';
import { PAGINAS_EN_MEMORIA } from './pdfTipos';
import styles from './Planos.module.css';

const TEXTO_DESCARTE: Record<string, string> = {
  partida: 'cambiaste de partida',
  pagina: 'cambiaste de página',
  plano: 'cambiaste de plano',
  ocupante: 'cerraste el visor',
  escala: 'cambió la escala de la página',
  herramienta: 'cambiaste de herramienta',
};
const TEXTO_RECHAZO: Record<string, string> = {
  cruce: 'La forma se cruza: rehazla en orden.',
  'longitud-cero': 'La forma no tiene longitud.',
  'pocos-vertices': 'Hace falta al menos 3 puntos.',
  'area-cero': 'La superficie es 0.',
  'demasiados-puntos': 'Esta forma ya tiene 2 000 puntos: termínala.',
};
const TEXTO_SOLO_LECTURA = {
  'otra-pestana': 'Esta obra está abierta en otra pestaña: aquí solo se puede ver.',
  'sin-recargar': 'Esta obra no se pudo volver a leer: aquí solo se puede ver. Recarga la página.',
  'mas-nueva': 'Esta obra se guardó con una versión más nueva de Concreta: aquí solo se puede ver.',
} as const;

/** Flechas del cursor de teclado (§5.10): px de pantalla por pulsación. */
const FLECHAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** Motivos que se resuelven en la franja a media forma (§5.8): las fijas que
 *  pide la partida nueva o la pregunta de Superficie directa. */
const PIDE_EN_FRANJA = new Set(['falta-dimension', 'kgm-sin-resolver', 'superficie-en-sup']);

/** El aviso único de encima del lienzo (§5.2). */
type Aviso = {
  texto: string;
  tono: 'info' | 'warn' | 'error';
  acciones?: { texto: string; run: () => void }[];
  /** Lleva «?» a esta sección de la ayuda (§7.2). */
  ayuda?: AnclaAyuda;
};

const m = (v: number) => `${fmtNum(v)} m`;
const m2 = (v: number) => `${fmtNum(v)} m²`;

/** Lectura en vivo mientras se dibuja (§5.2): con la escala activa. */
function lecturaEnVivo(h: Herramienta, puntos: Punto[], cursor: Punto | null, e: Escala | null): string {
  if (h === 'recuento') return `${puntos.length} ${puntos.length === 1 ? 'punto' : 'puntos'}`;
  if (!e) return '';
  const k = e.mPorUnidad;
  const pts = cursor ? [...puntos, cursor] : puntos;
  const esc = textoEscala(e.n);
  if (h === 'longitud') return `${m(longitudPolilinea(pts) * k)} · ${esc}`;
  if (h === 'rectangulo') {
    if (pts.length < 2) return esc;
    if (pts.length === 2) return `${m(dist(pts[0]!, pts[1]!) * k)} · ${esc}`;
    const r = rectanguloTresClics(pts[0]!, pts[1]!, pts[2]!);
    return `${fmtNum(dist(r[0], r[1]) * k)} × ${fmtNum(dist(r[1], r[2]) * k)} m · ${m2(areaLazo(r) * k * k)} · ${esc}`;
  }
  if (pts.length < 3) return `${m(longitudPolilinea(pts) * k)} · ${esc}`;
  return `${m2(areaLazo(pts) * k * k)} · perímetro ${m(perimetroCerrado(pts) * k)} · ${esc}`;
}

/** Pistas de la franja mientras se dibuja (§5.2), con ratón o [A1] con el cursor de teclado. */
function pistasDibujando(h: Herramienta, teclado: boolean): string {
  if (teclado)
    return `Flechas mueven el cursor (Mayús ×10) · Intro pone un punto · Mayús+Intro ${h === 'recuento' ? 'termina' : 'cierra'} · Esc cancela`;
  return h === 'recuento'
    ? 'Clic en cada elemento · Enter termina · Retroceso quita punto · Esc cancela'
    : 'Enter cierra · Retroceso quita punto · Esc cancela · Mayús fuerza 0/45/90°';
}

export function PlanoViewer({
  plano,
  estrecha,
  onCerrarVisor,
  paginasConMedidas,
  navPagina,
}: {
  plano: PlanoMeta;
  /** En móvil, página y escala van al principio de la barra de herramientas
   *  (la cabecera se queda para el nombre del plano). */
  navPagina?: ReactNode;
  /** Por debajo de 1024 px solo se ve: medir está deshabilitado. */
  estrecha: boolean;
  onCerrarVisor: () => void;
  /** Páginas de este plano con líneas medidas (de cualquier partida). */
  paginasConMedidas?: readonly number[];
}) {

  const partidas = useObraStore((s) => s.partidas);
  const openPartidaId = useObraStore((s) => s.openPartidaId);
  const coefK = useObraStore((s) => s.rates.coefK);
  const readonlyMotivo = useSessionStore((s) => (s.readonly ? (s.readonlyMotivo ?? 'otra-pestana') : null));
  const soloLectura = readonlyMotivo ? TEXTO_SOLO_LECTURA[readonlyMotivo] : null;

  const paginaUi = usePlanoUiStore((s) => s.pagina);
  const pagina = Math.min(Math.max(1, paginaUi), plano.paginas);
  const restar = usePlanoUiStore((s) => s.restar);
  const destacar = usePlanoUiStore((s) => s.destacar);
  const remedir = usePlanoUiStore((s) => s.remedir);
  const pantallaCompleta = usePlanoUiStore((s) => s.pantallaCompleta);

  const [intentoDoc, setIntentoDoc] = useState(0);
  const docE = usePlanoDoc(plano.huella, plano.archivo, intentoDoc, plano.tipo);
  const doc = docE.estado === 'listo' ? docE.doc : null;
  const info = usePaginaPdf(doc, pagina);
  // [C1] Un dibujo CAD: sus capas (las ocultas no se pintan) y los títulos de sus hojas.
  const docCad = esDocCad(doc) ? doc : null;
  const capasCad = useMemo(() => docCad?.capas() ?? [], [docCad]);
  const [capasOcultas, setCapasOcultas] = useState<{ doc: unknown; ocultas: Set<string>; rev: number } | null>(null);
  const ocultas = useMemo(
    () =>
      capasOcultas && capasOcultas.doc === docCad
        ? capasOcultas.ocultas
        : new Set(capasCad.filter((c) => c.oculta).map((c) => c.nombre)),
    [capasOcultas, docCad, capasCad],
  );
  const revisionPintado = capasOcultas && capasOcultas.doc === docCad ? capasOcultas.rev : 0;
  const cambiarCapas = useCallback(
    (nuevas: Set<string>) => {
      if (!docCad) return;
      docCad.ocultar(nuevas);
      setCapasOcultas((x) => ({ doc: docCad, ocultas: nuevas, rev: (x?.rev ?? 0) + 1 }));
    },
    [docCad],
  );
  useEffect(() => {
    if (docCad) usePlanoUiStore.getState().setTitulos(plano.id, docCad.titulos());
  }, [docCad, plano.id]);
  // Texto de la página [A1]: escala del cajetín y propuestas de etiqueta y comentario.
  const textosPagina = useTextosPagina(doc, pagina);
  // En un dibujo CAD la escala sale del dibujo: el cajetín no opina.
  const cajetin = useMemo(
    () => (textosPagina && plano.tipo !== 'cad' ? escalaDeclarada(textosPagina) : null),
    [textosPagina, plano.tipo],
  );
  const declarada = cajetin?.tipo === 'una' ? cajetin.n : null;
  const etiquetaSugerida = useMemo(() => (textosPagina ? etiquetaPropuesta(textosPagina) : null), [textosPagina]);
  const escala = escalaDe(plano, pagina);

  /* ---- [v17] las zonas con nombre ---------------------------------------------------- */
  const zonasObra = useObraStore((s) => s.zonas);
  /** Marcar una zona: las dos esquinas y, después, su nombre. */
  const [zonaUi, setZonaUi] = useState<{ fase: 'marcando'; a: Punto | null } | { fase: 'nombrando'; caja: Caja } | null>(null);
  /** Las zonas de esta página, con su rectángulo en puntos de página. */
  const zonasPagina = useMemo(() => {
    const out: { zona: Zona; caja: Caja }[] = [];
    for (const z of zonasObra ?? []) {
      if (!esDelPlano(z, plano)) continue;
      if (z.tipo === 'pdf') {
        if (z.hoja === pagina) out.push({ zona: z, caja: z.caja });
      } else if (docCad) {
        const hoja = docCad.hoja(pagina);
        if (hoja === null || z.hoja === hoja) out.push({ zona: z, caja: docCad.cajaPagina(pagina, z.caja) });
      }
    }
    return out;
  }, [zonasObra, plano, pagina, docCad]);
  /** La zona en la que cae una medida de la página (su centro), para su comentario. */
  const zonaDeMedida = (puntos: readonly Punto[]): string | null => {
    const c = centroDe(puntos);
    return c ? (zonasPagina.find((z) => dentroDeZona(z, c[0], c[1]))?.zona.nombre ?? null) : null;
  };
  /** Guarda la zona pinchada con su nombre. Devuelve el problema, o `null`. */
  function guardarZonaNueva(nombre: string): string | null {
    if (zonaUi?.fase !== 'nombrando') return 'Marca antes la zona en el plano.';
    const c = zonaUi.caja;
    const enDibujo = docCad ? docCad.cajaDibujo(pagina, [c[0], c[1]], [c[2], c[3]]) : c;
    const r = useObraStore.getState().ponerZona({
      id: `z${rawUuid().replace(/-/g, '').slice(0, 8)}`,
      nombre: nombre.trim(),
      plano: { nombre: plano.archivo, huella: plano.huella },
      tipo: docCad ? 'cad' : 'pdf',
      hoja: docCad ? (docCad.hoja(pagina) ?? 0) : pagina,
      caja: enDibujo,
    });
    if (!r.ok) return r.mensaje.charAt(0).toUpperCase() + r.mensaje.slice(1) + '.';
    setZonaUi(null);
    setMensaje(null);
    useToastStore.getState().show(`Zona «${nombre.trim()}» marcada`);
    return null;
  }
  function renombrarZona(z: Zona, nombre: string): string | null {
    const r = useObraStore.getState().ponerZona({ ...z, nombre: nombre.trim() });
    return r.ok ? null : r.mensaje.charAt(0).toUpperCase() + r.mensaje.slice(1) + '.';
  }
  function quitarZona(z: Zona): void {
    useObraStore.getState().quitarZona(z.id);
    useToastStore.getState().show(`Zona «${z.nombre}» quitada. Las medidas hechas con ella no cambian`);
  }
  /** Las otras páginas del plano, con su título: a dónde se copian las zonas de esta. */
  const destinosZonas = useMemo(() => {
    if (docCad && docCad.hoja(pagina) === null) return [];
    const titulos = docCad?.titulos() ?? [];
    return Array.from({ length: plano.paginas }, (_, i) => ({ n: i + 1, titulo: titulos[i] ?? '' })).filter(
      (d) => d.n !== pagina,
    );
  }, [docCad, pagina, plano.paginas]);
  /**
   * Copia las zonas de esta página a otras. En un dibujo, movidas lo que la
   * planta se mueve de una hoja a otra (`core/zonasCopiar`); en un PDF, en el
   * mismo sitio de la página. Devuelve el problema, o `null`.
   */
  function copiarZonasA(paginasDestino: number[]): string | null {
    const origen = zonasPagina.map((z) => z.zona);
    if (!origen.length || !paginasDestino.length) return 'No hay nada que copiar.';
    const hoja = docCad ? 'hoja' : 'página';
    const copias: Zona[] = [];
    const sinComprobar: number[] = [];
    const repetida: number[] = [];
    for (const n of paginasDestino) {
      let d: [number, number] = [0, 0];
      if (docCad) {
        const r = docCad.desplazamientoZonas(origen.map((z) => z.caja), pagina, n);
        if (!r) return `En la hoja ${n} caen fuera: es de otro tamaño. Quítala de la lista.`;
        d = r.d;
        if (r.como === 'marco') sinComprobar.push(n);
        if (r.otras) repetida.push(n);
      }
      for (const z of origen)
        copias.push({
          id: `z${rawUuid().replace(/-/g, '').slice(0, 8)}`,
          nombre: z.nombre,
          plano: { nombre: plano.archivo, huella: plano.huella },
          tipo: z.tipo,
          hoja: n,
          caja: moverCaja(z.caja, d),
        });
    }
    const r = useObraStore.getState().ponerZonas(copias);
    if (!r.puestas)
      return paginasDestino.length > 1
        ? `Esas ${hoja}s ya tienen zonas con esos nombres.`
        : `Esa ${hoja} ya tiene zonas con esos nombres.`;
    const lista = (ns: number[]) => ns.join(', ');
    const frases = [
      `${r.puestas === 1 ? '1 zona copiada' : `${r.puestas} zonas copiadas`} a ${
        paginasDestino.length === 1 ? `la ${hoja} ${paginasDestino[0]}` : `${paginasDestino.length} ${hoja}s`
      }`,
    ];
    if (r.saltadas.length)
      frases.push(`${r.saltadas.length === 1 ? '1 ya estaba' : `${r.saltadas.length} ya estaban`}`);
    if (sinComprobar.length)
      frases.push(
        `en la ${lista(sinComprobar)} no está el mismo dibujo: van en el mismo sitio de la hoja, míralas`,
      );
    if (repetida.length)
      frases.push(`la ${lista(repetida)} trae la planta más de una vez: van en la primera`);
    useToastStore.getState().show(frases.join(' · '));
    return null;
  }
  /** Un clic en el plano marcando una zona: la primera esquina o la segunda. */
  function clicZona(p: Punto): void {
    if (zonaUi?.fase !== 'marcando') return;
    if (!zonaUi.a) setZonaUi({ fase: 'marcando', a: p });
    else {
      const c = cajaDeEsquinas(zonaUi.a, p);
      if (c[2] - c[0] < 1 || c[3] - c[1] < 1) return; // dos clics en el mismo sitio
      setZonaUi({ fase: 'nombrando', caja: c });
    }
  }


  // [C3] Exportar la página con lo medido en TODAS las partidas (no solo la abierta).
  const exportandoRef = useRef(false);
  const exportar = useCallback(async () => {
    if (!doc || !info || exportandoRef.current) return;
    exportandoRef.current = true;
    const toast = useToastStore.getState();
    try {
      const st = useObraStore.getState();
      const grupos = gruposDePagina({
        chapters: st.chapters,
        partidas: st.partidas,
        plano,
        pagina,
        ...(docCad ? { marcasCad: (ids) => docCad.marcas(ids) } : {}),
      });
      const etiqueta = etiquetaDe(plano, pagina) ?? `Pág. ${pagina}`;
      const titulo = docCad?.titulos()[pagina - 1] ?? '';
      toast.show('Preparando la imagen del plano…');
      const r = await exportarPaginaPng({
        doc,
        n: pagina,
        info,
        grupos,
        zonas: zonasPagina.map((z) => ({ nombre: z.zona.nombre, caja: z.caja })),
        cabecera: {
          obra: st.obra.denominacion ?? '',
          plano: plano.nombre,
          pagina: [etiqueta, titulo].filter(Boolean).join(' · '),
          escala: escala ? textoEscala(escala.n) : '',
          fecha: new Date().toLocaleDateString('es-ES'),
        },
      });
      if (!r.ok) {
        toast.show(r.mensaje, undefined, { tone: 'error' });
        return;
      }
      downloadBlob(r.blob, nombreExport(plano.nombre, etiqueta));
      toast.show(
        grupos.length
          ? `Plano exportado con las medidas de ${grupos.length} ${grupos.length === 1 ? 'partida' : 'partidas'}`
          : 'Plano exportado. Esta página no tiene medidas',
      );
    } finally {
      exportandoRef.current = false;
    }
  }, [doc, info, plano, pagina, docCad, escala, zonasPagina]);

  // Partida abierta: la única fuente del destino (§5.4).
  const loc = useMemo(() => {
    if (!openPartidaId) return null;
    for (const [chapterId, ps] of Object.entries(partidas)) {
      const partida = ps.find((p) => p.id === openPartidaId);
      if (partida) return { chapterId, partida };
    }
    return null;
  }, [partidas, openPartidaId]);
  const partida = loc?.partida ?? null;
  const partidaId = partida?.id ?? null;

  const fijasTexto = usePlanoUiStore((s) => (partidaId ? s.fijas[partidaId] : undefined));
  const factorTexto = usePlanoUiStore((s) => (partidaId ? s.factor[partidaId] : undefined));
  const supDirecta = usePlanoUiStore((s) => (partidaId ? (s.supDirecta[partidaId] ?? null) : null));

  // Propuesta de fijas y factor: los de la última línea medida de la partida (§3.3).
  useEffect(() => {
    if (!partida) return;
    const ui = usePlanoUiStore.getState();
    const ultima = [...partida.med].reverse().find((l) => origenLegible(l.origen));
    if (!ultima || !origenLegible(ultima.origen)) return;
    const o = ultima.origen;
    for (const [slot, v] of Object.entries(o.fijas ?? {}) as [MedDim, number][])
      if (ui.fijas[partida.id]?.[slot] === undefined) ui.setFija(partida.id, slot, ultima.expr?.[slot] ?? fmtNum(v, 3).replace(/\.(?=\d{3})/g, ''));
    if (o.factor !== undefined && ui.factor[partida.id] === undefined) ui.setFactor(partida.id, fmtNum(o.factor, 2));
  }, [partida]);

  const fijas = useMemo(() => {
    const out: Partial<Record<MedDim, ValorFijo>> = {};
    for (const [k, t] of Object.entries(fijasTexto ?? {})) {
      const v = leerFija(t);
      if (v) out[k as MedDim] = v;
    }
    return out;
  }, [fijasTexto]);
  const factor = leerFactor(factorTexto);

  const [pintado, setPintado] = useState<{ estado: 'pintando' | 'listo' | 'error'; causa?: string }>({ estado: 'pintando' });
  const ctx: ContextoVisor = {
    partida,
    escala,
    fijas,
    factor,
    supDirecta,
    soloLectura,
    estrecha,
    pintada: pintado.estado === 'listo',
  };
  const motivos = Object.fromEntries(HERRAMIENTAS_MEDIR.map((h) => [h, motivoVisor(h, ctx)])) as Record<
    Herramienta,
    MotivoVisor | null
  >;
  const motivoCalibrar = soloLectura ?? (estrecha ? 'Para calibrar, usa una pantalla más ancha.' : null);

  /* ---- mensajes (aviso único y aria-live) ----------------------------------------- */
  const [mensaje, setMensaje] = useState<{
    texto: string;
    tono: 'info' | 'warn' | 'error';
    n: number;
    /** Lleva «?» a esta sección de la ayuda (calibración y «no encaja», §7.2). */
    ayuda?: AnclaAyuda;
  } | null>(null);
  const [pista, setPista] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState({ texto: '', n: 0 });
  const decir = useCallback((texto: string) => setAnuncio((a) => ({ texto, n: a.n + 1 })), []);
  const avisar = useCallback(
    (texto: string, tono: 'info' | 'warn' | 'error' = 'warn', ayuda?: AnclaAyuda) => {
      setMensaje((x) => ({ texto, tono, n: (x?.n ?? 0) + 1, ayuda }));
      decir(texto);
    },
    [decir],
  );
  useEffect(() => {
    if (!mensaje) return;
    const t = setTimeout(() => setMensaje(null), 7000);
    return () => clearTimeout(t);
  }, [mensaje]);

  /* ---- el ciclo ---------------------------------------------------------------------- */
  const [estado, setEstado] = useState<EstadoCiclo>(REPOSO);
  const estadoRef = useRef(estado);
  const efectosRef = useRef<(efs: EfectoCiclo[], nuevo: EstadoCiclo, antes: EstadoCiclo) => void>(() => undefined);
  const dispatch = useCallback((ev: EventoCiclo) => {
    const antes = estadoRef.current;
    const paso = cicloReducer(antes, ev);
    estadoRef.current = paso.estado;
    setEstado(paso.estado);
    efectosRef.current(paso.efectos, paso.estado, antes);
  }, []);

  const lienzoApi = useRef<LienzoApi | null>(null);
  const raizRef = useRef<HTMLDivElement>(null);
  const comentarioRef = useRef<HTMLInputElement>(null);
  const [espacio, setEspacio] = useState(false);
  const [cursor, setCursor] = useState<Punto | null>(null);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [destacada, setDestacada] = useState<string | null>(null);
  const [etiqueta, setEtiqueta] = useState('');
  /** «Escala del plano» al calibrar: con ella basta una cota de control. */
  const [escalaTexto, setEscalaTexto] = useState('');
  /** Calibración nueva de una página con líneas, pendiente de la pregunta de recalcular. */
  const [recalculo, setRecalculo] = useState<{ escala: Escala; etiqueta: string; detalle: string; verbo: string } | null>(null);
  /** «Añadir también a…» abierto para esta línea (A1). */
  const [anadir, setAnadir] = useState<string | null>(null);
  /** «Usar 1:50 en otras páginas»: la página desde la que se copia. */
  const [copiarDesde, setCopiarDesde] = useState<number | null>(null);
  const comentarioSugeridoRef = useRef(false);
  const formaIdRef = useRef<string>('');
  const atRef = useRef<string>('');
  /** [A1] Dónde empezó la forma en curso: lo que guarda su borrador (§5.8). */
  const origenForma = useRef<{ docToken: string; partidaId: string | null; pagina: number; calRev: string | null } | null>(
    null,
  );
  /** [A1] Cursor de teclado (§5.10), en coordenadas de página; `null` = apagado. */
  const [cursorTec, setCursorTec] = useState<Punto | null>(null);
  const cursorTecRef = useRef<Punto | null>(null);
  const ponerCursorTec = (p: Punto | null) => {
    cursorTecRef.current = p;
    setCursorTec(p);
  };

  const prefijo = prefijoComentario(plano, pagina);

  /* ---- [C1] el imán e Iguales, sobre un dibujo CAD ----------------------------------- */
  const [imanOn, setImanOn] = useState(true);
  const iman = useMemo(
    () => (docCad && imanOn ? (p: Punto, radio: number) => docCad.iman(pagina, p, radio) : null),
    [docCad, imanOn, pagina],
  );
  const [igualesSt, setIguales] = useState<EstadoIguales | null>(null);
  const iguales = docCad ? igualesSt : null;
  const hojaCad = docCad ? docCad.hoja(pagina) : null;
  const igElegido = iguales?.elegido ?? null;
  const igOp = iguales?.op ?? null;
  const igZona = iguales?.zona ?? null;
  /** Lo que da el dibujo para lo elegido, o por qué no se puede medir. */
  const igual = useMemo((): { consulta: Consulta; medida: MedidaVisor } | { problema: string } | null => {
    if (!igElegido || !igOp || !docCad) return null;
    if (igOp.ambito === 'zona' && !igZona) return { problema: 'Marca la zona en la que se busca.' };
    const dentro =
      igOp.ambito === 'zona' && igZona ? docCad.cajaDibujo(pagina, [igZona[0], igZona[1]], [igZona[2], igZona[3]]) : null;
    const leida = leerConsulta(consultaDe(igElegido, igOp, hojaCad, dentro));
    if (!leida.ok) return { problema: `Eso no se puede medir así: ${leida.mensaje}.` };
    // Sin unidades seguras, una longitud sale de la escala con la que se calibró la página.
    let unidades: UnidadDibujo | undefined;
    if (igOp.que !== 'recuento' && !docCad.unidades().seguro) {
      if (!escala) return { problema: textoMotivoVisor({ motivo: 'sin-calibrar' }) };
      unidades = docCad.unidadDe(pagina, escala.mPorUnidad) ?? undefined;
      if (!unidades)
        return {
          problema: 'Con esta escala el dibujo no está en metros, centímetros ni milímetros: mídelo con Longitud o Superficie.',
        };
    }
    return { consulta: leida.consulta, medida: docCad.medir(leida.consulta, desgloseDe(igOp, hojaCad !== null), unidades) };
  }, [igElegido, igOp, igZona, docCad, pagina, hojaCad, escala]);
  const igualMedida = igual && 'medida' in igual ? igual : null;

  // Medida preparada (NOMBRANDO): la vista previa, la confirmación y el store usan
  // la MISMA función (§4.2).
  const preparada = useMemo<ResultadoMedida | null>(() => {
    if (estado.fase !== 'nombrando' || !partida) return null;
    return prepararMedida({
      herramienta: estado.armada,
      puntos: estado.puntos,
      plano,
      pagina,
      escala,
      partida,
      fijas,
      factor,
      restar,
      comentario: `${prefijo}${estado.texto}`,
      aceptaSupDirecta: supDirecta ?? undefined,
      formaId: formaIdRef.current,
      at: atRef.current,
      coefK,
    });
  }, [estado, partida, plano, pagina, escala, fijas, factor, restar, prefijo, supDirecta, coefK]);

  /* ---- [C1] Iguales: de la medida a las líneas ---------------------------------------- */
  const motivoIgual = igOp && igualMedida ? motivoVisor(FILA_QUE[igOp.que], ctx) : null;
  const motivoIgualClave = motivoIgual?.motivo ?? null;
  const igTexto = iguales?.texto ?? '';
  /** Lo que se le pide a `core/cadLineas`: lo mismo en la vista previa y al añadir. */
  const entradaIgual = useCallback(
    (m: MedidaVisor, consulta: Consulta, p: Partida, id: string, at: string): EntradaLineasCad => ({
      medida: {
        id,
        at,
        plano: { nombre: plano.archivo, huella: plano.huella },
        unidades: m.unidades,
        ...(m.unidadesDadas ? { unidadesDadas: true } : {}),
        que: m.que,
        cantidad: m.cantidad,
        elementos: m.elementos,
        partes: m.partes,
        avisos: [],
      },
      consulta,
      partida: p,
      comentario: `${prefijo}${igTexto.trim()}`.replace(/ · $/, ''),
      restar,
      ...fijasPara(m.que, p, fijas, factor),
      superficieDirecta: supDirecta === true,
      // Las mide el técnico, que las está viendo: no son propuestas.
      propuesta: false,
    }),
    [plano.archivo, plano.huella, prefijo, igTexto, restar, fijas, factor, supDirecta],
  );
  const lineasIgual = useMemo((): LineasCad | null => {
    if (!igualMedida || !partida || motivoIgualClave) return null;
    return prepararLineasCad(entradaIgual(igualMedida.medida, igualMedida.consulta, partida, 'previa', ''));
  }, [igualMedida, partida, motivoIgualClave, entradaIgual]);
  /** Lo que se va a medir, marcado en la página antes de añadirlo. */
  const previaIgual = useMemo((): MarcaCapa | null => {
    if (!docCad || !igualMedida) return null;
    const m = docCad.marcas(igualMedida.medida.ids).find((x) => x.pagina === pagina);
    return m ? { lineId: '·previa', trazos: m.trazos, puntos: m.puntos, propuesta: false, previa: true } : null;
  }, [docCad, igualMedida, pagina]);

  /** Un clic en el plano con Iguales: una esquina de la zona, o lo que se elige. */
  function clicIguales(p: Punto, px: number): void {
    if (!docCad || !iguales) return;
    if (iguales.marcando) {
      const a = iguales.marcando.a;
      if (!a) setIguales({ ...iguales, marcando: { a: p } });
      else setIguales({ ...iguales, zona: cajaDeEsquinas(a, p), marcando: null, op: { ...iguales.op, ambito: 'zona' } });
      return;
    }
    const el = docCad.elementoEn(pagina, p, RADIO_IMAN / px);
    if (!el) {
      avisar('Ahí no hay nada que medir: pincha un símbolo, una línea o un sombreado del dibujo.', 'info');
      return;
    }
    setIguales(elegir(iguales, el, partida ? medFormaDe(partida) : null));
    setMensaje(null);
  }

  /** Esc con Iguales: deja de marcar la zona, suelta lo elegido o sale. */
  function retrocederIguales(): void {
    if (!iguales) return;
    if (iguales.marcando) setIguales({ ...iguales, marcando: null });
    else if (iguales.elegido) setIguales({ ...iguales, elegido: null, texto: '' });
    else setIguales(null);
  }

  function alternarIguales(): void {
    if (!docCad) return;
    if (iguales) {
      setIguales(null);
      return;
    }
    if (soloLectura || estrecha) {
      avisar(soloLectura ?? 'Para medir, usa una pantalla más ancha.');
      return;
    }
    const fase = estadoRef.current.fase;
    if (fase !== 'reposo' && fase !== 'creada') {
      avisar('Termina o descarta antes la forma que estás midiendo.');
      return;
    }
    dispatch({ tipo: 'herramienta', armada: 'mano' });
    setIguales(igualesInicial(hojaCad !== null));
    if (!partida) setSelectorAbierto(true);
  }

  function crearIguales(): void {
    if (!iguales?.elegido || iguales.marcando || !igualMedida) return;
    if (motivoIgual) {
      atenderMotivo(motivoIgual);
      return;
    }
    if (!loc) return;
    const r = prepararLineasCad(
      entradaIgual(
        igualMedida.medida,
        igualMedida.consulta,
        loc.partida,
        rawUuid().replace(/-/g, '').slice(0, 12),
        new Date().toISOString(),
      ),
    );
    if (!r.ok) {
      avisar(r.mensaje.charAt(0).toUpperCase() + r.mensaje.slice(1));
      return;
    }
    const antes = new Set(loc.partida.med.map((l) => l.id));
    useObraStore.getState().addCadLines(loc.chapterId, loc.partida.id, r.lineas, r.cambioForma);
    const p = locatePartida(loc.partida.id)?.partida;
    const nuevas = p ? p.med.filter((l) => !antes.has(l.id)) : [];
    if (!nuevas.length) {
      avisar('No se han podido añadir las líneas.', 'error');
      return;
    }
    usePlanoUiStore.getState().usarPartida(plano.id, loc.partida.id);
    const total = nuevas.reduce((s, l) => s + lineParcial(l), 0);
    const texto = `${nuevas.length === 1 ? 'Línea añadida' : `${nuevas.length} líneas añadidas`} a ${loc.partida.pos}: ${fmtNum(total)} ${loc.partida.ud}${
      r.cambioForma ? ' · la partida se mide ahora por Superficie directa' : ''
    }`;
    const rev = getDomainRevision();
    useToastStore.getState().show(
      texto,
      {
        label: 'Deshacer',
        run: () => {
          if (getDomainRevision() === rev) undo();
        },
      },
      { rev },
    );
    decir(texto);
    setIguales({ ...iguales, elegido: null, texto: '' });
    const ultima = nuevas[nuevas.length - 1]!.id;
    requestAnimationFrame(() =>
      document.querySelector(`[data-lineid="${ultima}"]`)?.scrollIntoView?.({ block: 'nearest' }),
    );
    raizRef.current?.focus();
  }

  /** Punto de inserción (§5.3): tras la línea con el foco o al final; avanza con
   *  cada línea creada desde el visor. */
  function afterIdPara(p: Partida): string | null {
    const ui = usePlanoUiStore.getState();
    if (ui.insercion?.partidaId === p.id && (ui.insercion.afterId === null || p.med.some((l) => l.id === ui.insercion!.afterId)))
      return ui.insercion.afterId;
    const mu = useMedUiStore.getState();
    const foco = mu.partidaId === p.id ? mu.lastFocusedLineId : null;
    return foco && p.med.some((l) => l.id === foco) ? foco : null;
  }

  function crear(): void {
    const e = estadoRef.current;
    if (e.fase !== 'nombrando' || !loc || !preparada?.ok) return;
    const store = useObraStore.getState();
    const expect = { docToken: store.docToken, planoId: plano.id, huella: plano.huella, pagina, calRev: escala?.rev ?? null };
    const forma = medFormaDe(loc.partida);
    let res;
    if (e.sustituye) {
      const hit = loc.partida.med.find((l) => l.id === e.sustituye);
      if (!hit) {
        dispatch({ tipo: 'esc' });
        return;
      }
      const base = {
        lineId: e.sustituye,
        preparada: preparada.lineas[0]!,
        expect: {
          ...expect,
          expectForma: forma,
          expectUd: loc.partida.ud,
          valores: { comment: hit.comment, uds: hit.uds, largo: hit.largo, ancho: hit.ancho, alto: hit.alto },
        },
      };
      res = store.remeasureLine(base);
      if (res.reason === 'certificada') {
        if (!window.confirm(`${textoResultado(res)}\n\n¿Sustituir igualmente su medida?`)) return;
        res = store.remeasureLine({ ...base, expect: { ...base.expect, certificadaOk: true } });
      }
    } else {
      res = store.addPlanoLines({
        destinos: [
          {
            chapterId: loc.chapterId,
            partidaId: loc.partida.id,
            lineas: preparada.lineas,
            ...(preparada.cambioForma ? { medForma: preparada.cambioForma } : {}),
            afterId: afterIdPara(loc.partida),
            expectForma: forma,
            expectUd: loc.partida.ud,
          },
        ],
        expect,
      });
    }
    const id = res.ids[0];
    if (!id) {
      if (res.reason === 'stale') dispatch({ tipo: 'stale' });
      avisar(textoResultado(res), 'error');
      return;
    }
    const ui = usePlanoUiStore.getState();
    if (!e.sustituye) ui.setInsercion({ partidaId: loc.partida.id, afterId: id });
    ui.usarPartida(plano.id, loc.partida.id);
    const p = locatePartida(loc.partida.id)?.partida;
    const n = (p?.med.findIndex((l) => l.id === id) ?? -1) + 1;
    const l = p?.med.find((x) => x.id === id);
    const ud = p?.ud ?? '';
    decir(`Línea ${n} ${e.sustituye ? 'medida de nuevo' : 'creada'}: ${l?.comment ?? ''}, ${fmtNum(l ? lineParcial(l) : 0)} ${ud}`);
    if (preparada.cambioForma) {
      const rev = getDomainRevision();
      useToastStore.getState().show(
        'Esta partida se mide ahora por Superficie directa',
        {
          label: 'Deshacer',
          run: () => {
            if (getDomainRevision() === rev) undo();
          },
        },
        { rev },
      );
    }
    dispatch({ tipo: 'creada', lineId: id });
    // La línea se lleva a la vista SIN mover el foco (sigue en el visor).
    requestAnimationFrame(() =>
      document.querySelector(`[data-lineid="${id}"]`)?.scrollIntoView?.({ block: 'nearest' }),
    );
    raizRef.current?.focus();
  }

  function guardarCalibracion(datos: Extract<EfectoCiclo, { tipo: 'calibrada' }>['datos'], et = etiqueta.trim()): void {
    if (!info) return;
    const store = useObraStore.getState();
    const r = redondearPunto;
    const esc: Escala = {
      rev: nextCalRev(),
      mPorUnidad: datos.mPorUnidad,
      n: escalaN(datos.mPorUnidad, info.userUnit),
      ...(datos.ref ? { ref: { ...datos.ref, a: r(datos.ref.a), b: r(datos.ref.b) } } : {}),
      ...(datos.comprobacion ? { comprobacion: { ...datos.comprobacion } } : {}),
      ...(datos.escalaDeclarada ? { escalaDeclarada: datos.escalaDeclarada } : {}),
      ...(datos.ajustada ? { ajustada: true } : {}),
      at: new Date().toISOString(),
    };
    const nCota = escalaCalibrada(esc, info.userUnit)?.n;
    const detalle = !datos.ref
      ? `a la escala del plano${papel ? ` sobre ${papel}` : ''}`
      : datos.comprobacion && nCota !== undefined
        ? `la cota cuadra (daba ${textoEscala(nCota)})`
        : datos.nMedida !== undefined
          ? `ajustada (la cota daba ${textoEscala(datos.nMedida)})`
          : 'con la cota';
    // Con líneas medidas, la pregunta «¿La escala anterior estaba mal?» (§2, §4.4).
    if (lineasConEscala(store.partidas, plano.id, pagina) > 0) {
      setRecalculo({ escala: esc, etiqueta: et, detalle, verbo: 'recalibrada' });
      return;
    }
    const res = store.setPlanoPageScale({ planoId: plano.id, pagina, escala: esc, expect: { docToken: store.docToken } });
    if (!res.ids.length) {
      avisar(textoResultado(res), 'error');
      return;
    }
    rematarCalibracion(esc, et, detalle);
  }

  /** Tras guardar una escala: la etiqueta de la página y el aviso. */
  function rematarCalibracion(esc: Escala, et: string, detalle: string, verbo = 'calibrada'): void {
    const store = useObraStore.getState();
    if (et !== (etiquetaDe(plano, pagina) ?? ''))
      store.setPlanoPageLabel({ planoId: plano.id, pagina, etiqueta: et, expect: { docToken: store.docToken } });
    const texto = `${et || `Pág. ${pagina}`} ${verbo} ${textoEscala(esc.n)} · ${detalle}`;
    useToastStore.getState().show(texto);
    decir(texto);
    ofrecerCopia(texto, esc.n);
  }

  /** Si hay otras páginas sin escala del mismo tamaño, el aviso de la
   *  calibración ofrece usarla también allí (§2). */
  function ofrecerCopia(texto: string, n: number): void {
    if (!doc || motivoCalibrar) return;
    const desde = pagina;
    const planoId = plano.id;
    // Sigue en esa página y ningún otro aviso ha ocupado el hueco (el de la
    // calibración pudo irse ya: un PDF largo tarda en recorrerse).
    const vivo = () => {
      const ui = usePlanoUiStore.getState();
      const msg = useToastStore.getState().msg;
      return ui.planoId === planoId && ui.pagina === desde && (msg === texto || msg === null);
    };
    void (async () => {
      const p = useObraStore.getState().planos.find((x) => planoLegible(x) && x.id === planoId) as PlanoMeta | undefined;
      if (!p) return;
      const iguales = await paginasDelMismoTamano(doc, p, desde, vivo);
      if (!iguales.length || !vivo()) return;
      useToastStore.getState().show(texto, { label: `Usar ${textoEscala(n)} en otras páginas…`, run: () => setCopiarDesde(desde) });
    })();
  }

  /** La página a la escala que dice su texto, sin pasar por calibrar (§2). */
  function usarEscalaDelPlano(n: number): void {
    if (!info) return;
    if (motivoCalibrar) {
      avisar(motivoCalibrar);
      return;
    }
    guardarCalibracion(
      { mPorUnidad: mPorUnidadDeEscala(n, info.userUnit), n, escalaDeclarada: n },
      etiquetaDe(plano, pagina) || etiquetaSugerida || '',
    );
  }

  // Los efectos se leen con los cierres de ESTE render.
  efectosRef.current = (efs, nuevo, antes) => {
    // [A1] Una forma que empieza (o se retoma): se anota dónde, para su
    // borrador. Si había otro guardado, se descarta con aviso (uno a la vez).
    if (aMedio(nuevo) && !aMedio(antes)) {
      origenForma.current = { docToken: useObraStore.getState().docToken, partidaId, pagina, calRev: escala?.rev ?? null };
      if (usePlanoUiStore.getState().borrador) {
        usePlanoUiStore.getState().quitarBorrador();
        avisar('Borrador descartado: empezaste otra forma.', 'info');
      }
    }
    for (const ef of efs) {
      switch (ef.tipo) {
        case 'seleccionar':
          break; // la selección vive en el estado del ciclo
        case 'borrar': {
          if (!partidaId) break;
          deleteLines(partidaId, [ef.forma], { toast: true });
          dispatch({ tipo: 'contexto', que: 'partida' }); // cierra el popover
          break;
        }
        case 'motivo':
          atenderMotivo(ef.motivo as MotivoVisor);
          break;
        case 'rechazo':
          setPista(TEXTO_RECHAZO[ef.razon] ?? null);
          decir(TEXTO_RECHAZO[ef.razon] ?? '');
          break;
        case 'preparar':
          if (antes.fase === 'dibujando') {
            formaIdRef.current = nextFormaId();
            atRef.current = new Date().toISOString();
            comentarioSugeridoRef.current = false;
            // [A1] En Superficie y Rectángulo, el texto de la página dentro del
            // polígono entra seleccionado: lo que se teclea lo sustituye.
            if (
              nuevo.fase === 'nombrando' &&
              !nuevo.sustituye &&
              (nuevo.armada === 'superficie' || nuevo.armada === 'rectangulo') &&
              textosPagina
            ) {
              const sugerido = comentarioPropuesto(textosPagina, nuevo.puntos);
              if (sugerido) {
                comentarioSugeridoRef.current = true;
                const zona = zonaDeMedida(nuevo.puntos);
                estadoRef.current = { ...nuevo, texto: zona ? `${zona} · ${sugerido}` : sugerido };
                setEstado(estadoRef.current);
              }
            }
            // [v17] Si cae en una zona con nombre, la zona va en el comentario.
            if (nuevo.fase === 'nombrando' && !nuevo.sustituye && !comentarioSugeridoRef.current) {
              const zona = zonaDeMedida(nuevo.puntos);
              if (zona) {
                comentarioSugeridoRef.current = true;
                estadoRef.current = { ...nuevo, texto: zona };
                setEstado(estadoRef.current);
              }
            }
            // «Volver a medir»: el comentario de la línea sin su prefijo.
            if (nuevo.fase === 'nombrando' && nuevo.sustituye && partida) {
              const l = partida.med.find((x) => x.id === nuevo.sustituye);
              if (l) {
                const texto = l.comment.startsWith(prefijo) ? l.comment.slice(prefijo.length) : l.comment;
                estadoRef.current = { ...nuevo, texto };
                setEstado(estadoRef.current);
              }
            }
          }
          setPista(null);
          break;
        case 'crear':
          crear();
          break;
        case 'escReposo':
          if (usePlanoUiStore.getState().pantallaCompleta) usePlanoUiStore.getState().setPantallaCompleta(false);
          else onCerrarVisor();
          break;
        case 'descartada':
          avisar(`Forma descartada: ${TEXTO_DESCARTE[ef.que] ?? 'cambió el contexto'}.`, 'info');
          break;
        case 'borrador':
          guardarBorrador(ef.forma, ef.que === 'partida' ? 'partida' : 'vista');
          break;
        case 'restaurar':
          break;
        case 'calibrada':
          guardarCalibracion(ef.datos);
          break;
      }
    }
  };

  /** Qué hace el visor con un motivo: decirlo y, si lo hay, su arreglo (§7.2). */
  function atenderMotivo(mo: MotivoVisor | MotivoMedida): void {
    avisar(
      textoMotivoVisor(mo),
      'warn',
      mo.motivo === 'no-encaja'
        ? 'planos-herramientas'
        : mo.motivo === 'sin-calibrar'
          ? 'planos-calibrar'
          : undefined,
    );
    if (mo.motivo === 'no-encaja') dispatch({ tipo: 'herramienta', armada: mo.usa });
    else if (mo.motivo === 'sin-partida') setSelectorAbierto(true);
    else if (mo.motivo === 'falta-dimension' || mo.motivo === 'kgm-sin-resolver')
      requestAnimationFrame(() =>
        raizRef.current
          ?.querySelector<HTMLInputElement>(`[data-fija="${mo.motivo === 'falta-dimension' ? mo.slot : 'ancho'}"]`)
          ?.focus(),
      );
  }

  /* ---- cambios de contexto bajo una forma a medio dibujar (§5.3, [A1] §5.8) ---- */
  const docToken = useObraStore((s) => s.docToken);
  const borrador = usePlanoUiStore((s) => s.borrador);
  /** ¿El borrador es de esta página y sigue valiendo (misma obra y escala)? */
  const esDeAqui = (b: Borrador) =>
    b.planoId === plano.id && b.pagina === pagina && b.docToken === docToken && b.calRev === (escala?.rev ?? null);
  const puedeSeguir = !soloLectura && !estrecha;

  /** Guarda la forma en curso como borrador de donde empezó. */
  function guardarBorrador(forma: FormaEnCurso, espera: Borrador['espera']): void {
    const o = origenForma.current;
    if (!o?.partidaId) return;
    const ui = usePlanoUiStore.getState();
    ui.guardarBorrador({ ...o, partidaId: o.partidaId, planoId: plano.id, restar: ui.restar, forma, espera });
  }

  /** La forma pasa a la partida abierta: dilo, con lo que le falte. */
  function avisarPaso(h: Herramienta): void {
    if (!partida) return;
    const mo = motivos[h];
    avisar(`La forma pasa a ${partida.pos} ${partida.title}.${mo && PIDE_EN_FRANJA.has(mo.motivo) ? ` ${textoMotivoVisor(mo)}` : ''}`, 'info');
  }

  /** [Seguir]: retoma el borrador en la partida abierta. */
  function seguirBorrador(b: Borrador): void {
    const ui = usePlanoUiStore.getState();
    ui.quitarBorrador();
    ui.setRestar(b.restar);
    if (b.forma.fase === 'nombrando') {
      formaIdRef.current = nextFormaId();
      atRef.current = new Date().toISOString();
      comentarioSugeridoRef.current = false;
    }
    dispatch({ tipo: 'seguir', forma: b.forma });
    if (b.partidaId !== partidaId) avisarPaso(b.forma.armada);
    raizRef.current?.focus();
  }

  const previo = useRef({ partidaId, pagina, planoId: plano.id, rev: escala?.rev ?? null });
  const alCambiar = useRef<(que: Contexto) => void>(() => undefined);
  alCambiar.current = (que) => {
    const e = estadoRef.current;
    // [C1] Iguales: lo elegido y la zona son de la página; en otra partida, lo
    // elegido se vuelve a interpretar con su forma de medir.
    if (que === 'pagina' || que === 'plano')
      setIguales((x) =>
        x
          ? {
              ...x,
              elegido: null,
              zona: null,
              marcando: null,
              texto: '',
              op: { ...x.op, ambito: x.op.ambito === 'zona' ? 'hoja' : x.op.ambito },
            }
          : x,
      );
    else if (que === 'partida')
      setIguales((x) =>
        x?.elegido
          ? { ...x, op: { ...x.op, que: queInicial(x.elegido, partida ? medFormaDe(partida) : null) } }
          : x,
      );
    if (que === 'pagina') ponerCursorTec(null); // sus coordenadas eran de la otra página
    if (que === 'partida' && aMedio(e)) {
      // Si su herramienta encaja en la partida nueva, la forma pasa a ella; si
      // no, queda como borrador de la suya.
      const encaja = !e.sustituye && encajaHerramienta(e.armada, partida, supDirecta);
      if (encaja && origenForma.current) {
        origenForma.current = { ...origenForma.current, partidaId };
        avisarPaso(e.armada);
      }
      dispatch({ tipo: 'contexto', que, encaja });
      return;
    }
    dispatch({ tipo: 'contexto', que });
    // De vuelta a la partida de un borrador en espera, en su página: se retoma solo.
    const b = usePlanoUiStore.getState().borrador;
    if (que === 'partida' && b?.espera === 'partida' && b.partidaId === partidaId && esDeAqui(b) && puedeSeguir) seguirBorrador(b);
  };
  useEffect(() => {
    const p = previo.current;
    const que =
      p.planoId !== plano.id
        ? 'plano'
        : p.pagina !== pagina
          ? 'pagina'
          : p.partidaId !== partidaId
            ? 'partida'
            : p.rev !== (escala?.rev ?? null)
              ? 'escala'
              : null;
    previo.current = { partidaId, pagina, planoId: plano.id, rev: escala?.rev ?? null };
    if (que) alCambiar.current(que);
  }, [partidaId, pagina, plano.id, escala?.rev]);

  // [A1] La ventana pasa a estrecha (< 1024 px, donde no se mide): la forma
  // queda como borrador y se ofrece al volver a ensanchar.
  useEffect(() => {
    if (estrecha && aMedio(estadoRef.current)) dispatch({ tipo: 'contexto', que: 'vista' });
  }, [estrecha, dispatch]);

  // Solo ver (estrecha o solo lectura): la barra ya no pinta las herramientas de
  // medir, así que la que quedara armada vuelve a Mano (con nada a medias).
  const soloVer = !!soloLectura || estrecha;
  useEffect(() => {
    if (!soloVer) return;
    setIguales(null);
    const e = estadoRef.current;
    if (e.fase === 'reposo' && !e.sustituye && e.armada !== 'mano') dispatch({ tipo: 'herramienta', armada: 'mano' });
  }, [soloVer, estado.fase, dispatch]);

  // [A1] Al desmontar (otro plano, cerrar el visor, Deshacer que quita el
  // plano) la forma en curso queda como borrador; si cambió la obra, se
  // descarta con aviso.
  useEffect(() => {
    const planoId = plano.id;
    return () => {
      const e = estadoRef.current;
      const o = origenForma.current;
      if (!aMedio(e) || !o?.partidaId) return;
      if (useObraStore.getState().docToken !== o.docToken) {
        useToastStore.getState().show(`Forma descartada: ${TEXTO_DESCARTE_BORRADOR.obra}.`);
        return;
      }
      const ui = usePlanoUiStore.getState();
      ui.guardarBorrador({ ...o, partidaId: o.partidaId, planoId, restar: ui.restar, forma: e, espera: 'vista' });
    };
  }, [plano.id]);

  // Etiqueta al calibrar: la actual o, si no hay, la propuesta desde el texto (A1).
  useEffect(() => {
    if (estado.fase === 'calibrando') setEtiqueta((t) => t || etiquetaDe(plano, pagina) || etiquetaSugerida || '');
    else setEtiqueta('');
  }, [estado.fase, plano, pagina, etiquetaSugerida]);
  // Escala del plano al calibrar: la que ya tenía la página o la del cajetín.
  const escalaPrevia = escala?.escalaDeclarada ?? declarada;
  useEffect(() => {
    if (estado.fase === 'calibrando') setEscalaTexto((t) => t || (escalaPrevia ? cifra(escalaPrevia) : ''));
    else setEscalaTexto('');
  }, [estado.fase, escalaPrevia]);
  const escalaPlano = leerEscalaTecleada(escalaTexto);
  const papel = useMemo(() => {
    if (!info) return null;
    const t = tamanoPaginaMm(info.vista, info.userUnit);
    const [an, al] = info.rotacion === 90 || info.rotacion === 270 ? [t.alto, t.ancho] : [t.ancho, t.alto];
    const f = formatoPapel(an, al);
    return `${f ? `${f} · ` : ''}${Math.round(an)} × ${Math.round(al)} mm`;
  }, [info]);

  /* ---- peticiones de la cabecera: chip de escala y menú ⋯ (A1) ---------------------- */
  const pedido = usePlanoUiStore((s) => s.pedido);
  /** [C2] Lo que hace el visor cuando «Qué medir» elige una partida (más abajo). */
  const prepararPartida = useRef<(medir: boolean) => void>(() => undefined);
  useEffect(() => {
    if (!pedido) return;
    usePlanoUiStore.getState().limpiarPedido();
    if (pedido.que === 'copiarEscala' && escala && doc) setCopiarDesde(pagina);
    else if (pedido.que === 'medir') prepararPartida.current(true);
    else if (pedido.que === 'mirar') prepararPartida.current(false);
  }, [pedido, escala, doc, pagina]);
  /** [C2] La línea que se está revisando sigue destacada mientras se mira. */
  const revisando = usePlanoUiStore((s) => s.revision?.actual ?? null);

  /* ---- «Ver en plano» y «Volver a medir» pedidos desde el presupuesto ---------- */
  useEffect(() => {
    if (!destacar || destacar.planoId !== plano.id || destacar.pagina !== pagina || pintado.estado !== 'listo') return;
    const l = partida?.med.find((x) => x.id === destacar.lineId);
    const o = l?.origen;
    if (!origenLegible(o)) return;
    lienzoApi.current?.encuadrar(cajaDe(o.puntos));
    setDestacada(destacar.lineId);
    // [A1] Medida con el PDF anterior del plano («Usar este PDF para este plano»).
    if (o.huella !== plano.huella) avisar('Esta línea se midió sobre otra versión del PDF.', 'info');
    const t = setTimeout(() => setDestacada(null), 1500);
    return () => clearTimeout(t);
  }, [destacar, plano.id, plano.huella, pagina, pintado.estado, partida, avisar]);

  // [C1] «Ver en plano» de una línea que midió el agente sobre el dibujo: va a su
  // hoja, encuadra lo que contó y lo destaca.
  useEffect(() => {
    if (!destacar || destacar.planoId !== plano.id || !docCad || pintado.estado !== 'listo') return;
    const l = partida?.med.find((x) => x.id === destacar.lineId);
    const o = l?.origen;
    if (!l || !origenCadLegible(o)) return;
    const ms = o.ids?.length ? docCad.marcas(o.ids) : [];
    usePlanoUiStore.getState().setEnHojas(
      ms.length > 1
        ? { lineId: l.id, hojas: ms.map((x) => ({ pagina: x.pagina, n: x.puntos.length + x.trazos.length })) }
        : null,
    );
    if (!ms.length) {
      avisar(
        o.ids?.length
          ? 'Lo que midió esta línea no está en este dibujo: puede ser otra versión.'
          : 'Esta línea midió demasiados elementos para marcarlos uno a uno.',
        'info',
      );
      return;
    }
    const m = ms.find((x) => x.pagina === pagina) ?? ms[0]!;
    if (m.pagina !== pagina) {
      usePlanoUiStore.getState().setPagina(m.pagina); // al pintarse esa hoja, este efecto vuelve
      return;
    }
    // Un solo símbolo, con algo de su alrededor: sin lo de al lado no se sabe dónde está.
    const lado = info ? Math.min(info.vista[2] - info.vista[0], info.vista[3] - info.vista[1]) / 8 : 0;
    const dx = Math.max(0, lado - (m.caja[2] - m.caja[0])) / 2;
    const dy = Math.max(0, lado - (m.caja[3] - m.caja[1])) / 2;
    lienzoApi.current?.encuadrar([m.caja[0] - dx, m.caja[1] - dy, m.caja[2] + dx, m.caja[3] + dy]);
    setDestacada(l.id);
    if (o.plano.huella !== plano.huella) avisar('Esta línea se midió sobre otra versión del dibujo.', 'info');
    const t = setTimeout(() => setDestacada(null), 1500);
    return () => clearTimeout(t);
  }, [destacar, plano.id, plano.huella, pagina, pintado.estado, partida, avisar, docCad, info]);

  useEffect(() => {
    if (!remedir || !partida) return;
    const l = partida.med.find((x) => x.id === remedir.lineId);
    const o = l?.origen;
    usePlanoUiStore.getState().limpiarRemedir();
    if (!l || !origenLegible(o) || o.planoId !== plano.id) return;
    if (o.pagina !== pagina) usePlanoUiStore.getState().setPagina(o.pagina);
    usePlanoUiStore.getState().setRestar(typeof l.uds === 'number' && l.uds < 0);
    dispatch({ tipo: 'volverAMedir', lineId: l.id, herramienta: o.herramienta });
    raizRef.current?.focus();
  }, [remedir, partida, plano.id, pagina, dispatch]);

  /* ---- herramientas ------------------------------------------------------------------ */
  function elegirHerramienta(h: Armada): void {
    setIguales(null);
    if (h === 'mano') {
      dispatch({ tipo: 'herramienta', armada: 'mano' });
      return;
    }
    const mo = motivos[h];
    if (!mo || mo.motivo === 'falta-dimension' || mo.motivo === 'superficie-en-sup' || mo.motivo === 'pintando') {
      dispatch({ tipo: 'herramienta', armada: h });
      if (mo && mo.motivo !== 'superficie-en-sup') atenderMotivo(mo);
      return;
    }
    if (mo.motivo === 'sin-calibrar') {
      // Se calibra y, al terminar, queda armada la herramienta elegida.
      if (!motivoCalibrar) dispatch({ tipo: 'herramienta', armada: h });
      empezarCalibrar();
      return;
    }
    atenderMotivo(mo);
  }

  /** Superficie en una partida L×A (§3.2): Superficie directa o Rectángulo. */
  function elegirSupDirecta(v: boolean): void {
    if (!partidaId) return;
    usePlanoUiStore.getState().setSupDirecta(partidaId, v);
    if (!v) {
      setIguales(null);
      dispatch({ tipo: 'herramienta', armada: 'rectangulo' });
    }
  }

  function empezarCalibrar(): void {
    if (motivoCalibrar) {
      avisar(motivoCalibrar);
      return;
    }
    setIguales(null);
    // Con líneas medidas también se calibra: al terminar, la pregunta de recalcular.
    dispatch({ tipo: 'calibrar' });
  }

  // [C2] «Qué medir» ha elegido la partida abierta: en un dibujo se encienden las
  // capas con las que se midió y, si está pendiente, queda armada su herramienta.
  prepararPartida.current = (medir) => {
    const quieto = estadoRef.current.fase === 'reposo' || estadoRef.current.fase === 'creada';
    if (!medir) {
      // La revisión: se mira, con Mano.
      if (quieto && (iguales || estadoRef.current.armada !== 'mano')) elegirHerramienta('mano');
      return;
    }
    if (!partida) return;
    if (docCad) {
      const casan = partida.med
        .flatMap((l) => (origenCadLegible(l.origen) && esDeEstePlano(l.origen, plano) ? (l.origen.consulta.capa ?? []) : []))
        .map(patron);
      const nuevas = new Set([...ocultas].filter((n) => !casan.some((f) => f(n))));
      if (nuevas.size !== ocultas.size) cambiarCapas(nuevas);
    }
    if (soloLectura || estrecha || !quieto) return;
    if (partida.med.length > 0 || partidaCantidad(partida) !== 0) return;
    const forma = medFormaDe(partida);
    // En un dibujo, lo que se cuenta se cuenta pinchando un símbolo.
    if (docCad && forma === 'ud') {
      if (!iguales) alternarIguales();
      return;
    }
    const h = HERRAMIENTA_DE_FORMA[forma];
    const mo = motivos[h];
    if (!mo || mo.motivo === 'falta-dimension' || mo.motivo === 'superficie-en-sup') elegirHerramienta(h);
  };

  const armada = estado.armada;
  const armadaMide = armada !== 'mano' && estado.fase !== 'calibrando';
  const motivoArmada = armadaMide ? motivos[armada as Herramienta] : null;

  /* ---- teclado --------------------------------------------------------------------------- */
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    const fase = estadoRef.current.fase;
    const enCampo = isTextField(e.target);
    const consumir = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const mod = e.ctrlKey || e.metaKey;
    if (enCampo) {
      if (fase === 'nombrando' && (e.target as HTMLElement).dataset.comentario !== undefined) {
        if (e.key === 'Enter') {
          consumir();
          intentarCrear(e.nativeEvent.isComposing);
        } else if (e.key === 'Escape') {
          consumir();
          dispatch({ tipo: 'esc' });
          raizRef.current?.focus();
        } else e.stopPropagation(); // edición nativa: Retroceso, Ctrl+Z… no llegan a los atajos
        return;
      }
      if (e.key === 'Escape') {
        consumir();
        if (fase !== 'reposo') dispatch({ tipo: 'esc' });
        (e.target as HTMLElement).blur();
        raizRef.current?.focus();
        return;
      }
      if (e.key === 'Enter' && fase === 'calibrando') {
        consumir();
        confirmarCalibracion();
        return;
      }
      e.stopPropagation();
      return;
    }
    const ocupado = fase === 'dibujando' || fase === 'calibrando';
    // [v17] Marcando una zona, Esc deja de marcar.
    if (zonaUi && e.key === 'Escape') {
      consumir();
      setZonaUi(null);
      setMensaje(null);
      return;
    }
    // [C1] Iguales: Esc retrocede un paso (no cierra el visor) e Intro añade.
    if (iguales && e.key === 'Escape') {
      consumir();
      retrocederIguales();
      return;
    }
    if (iguales?.elegido && !iguales.marcando && e.key === 'Enter' && !cursorTecRef.current) {
      consumir();
      crearIguales();
      return;
    }
    // [A1] Cursor de teclado (§5.10): las flechas lo encienden y lo mueven;
    // con él, Intro pone un punto donde está y Mayús+Intro cierra la forma.
    const flecha = FLECHAS[e.key];
    if (flecha && !mod && !e.altKey) {
      consumir();
      moverCursorTec(flecha, e.shiftKey ? 10 : 1);
      return;
    }
    if (e.key === 'Enter' && cursorTecRef.current && fase !== 'nombrando') {
      consumir();
      if (!e.shiftKey) clicTeclado(cursorTecRef.current);
      else if (fase === 'dibujando') dispatch({ tipo: 'enter' });
      else if (fase === 'calibrando') confirmarCalibracion();
      return;
    }
    if (e.key === 'Escape') {
      consumir();
      dispatch({ tipo: 'esc' });
      return;
    }
    if (e.key === 'Enter') {
      if (fase === 'dibujando') {
        consumir();
        dispatch({ tipo: 'enter' });
      } else if (fase === 'calibrando') {
        consumir();
        confirmarCalibracion();
      } else if (fase === 'nombrando') {
        consumir();
        intentarCrear(false);
      }
      return;
    }
    if (e.key === 'Backspace' || (mod && !e.shiftKey && e.key.toLowerCase() === 'z')) {
      if (fase === 'dibujando') {
        consumir();
        dispatch({ tipo: 'retroceso' });
      } else if (ocupado) consumir();
      return; // en reposo, Ctrl+Z llega al deshacer global
    }
    if (e.key === ' ') {
      consumir();
      if (!e.repeat) setEspacio(true);
      return;
    }
    if (e.key === 'Delete') {
      consumir();
      dispatch({ tipo: 'supr' });
      return;
    }
    if (mod || e.altKey) return;
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      consumir();
      const n = pagina + (e.key === 'PageDown' ? 1 : -1);
      if (n >= 1 && n <= plano.paginas) usePlanoUiStore.getState().setPagina(n);
      return;
    }
    const k = e.key.toLowerCase();
    const atajo: Record<string, () => void> = {
      m: () => elegirHerramienta('mano'),
      l: () => elegirHerramienta('longitud'),
      s: () => elegirHerramienta('superficie'),
      r: () => elegirHerramienta('rectangulo'),
      n: () => elegirHerramienta('recuento'),
      c: () => empezarCalibrar(),
      d: () => usePlanoUiStore.getState().setRestar(!usePlanoUiStore.getState().restar),
      f: () => lienzoApi.current?.ajustar(),
      ...(docCad ? { g: alternarIguales, i: () => setImanOn((x) => !x) } : {}),
      '+': () => lienzoApi.current?.zoom(1.25),
      '=': () => lienzoApi.current?.zoom(1.25),
      '-': () => lienzoApi.current?.zoom(1 / 1.25),
    };
    const fn = atajo[k];
    if (fn) {
      consumir();
      fn();
    }
  }

  /** [A1] Enciende o mueve el cursor de teclado `k` px de pantalla. */
  function moverCursorTec([dx, dy]: [number, number], k: number): void {
    const api = lienzoApi.current;
    if (!api) return;
    const c = cursorTecRef.current;
    if (!c) decir('Cursor de teclado: las flechas lo mueven, Intro pone un punto y Mayús+Intro cierra la forma.');
    ponerCursorTec(api.moverCursor(c ?? inicioCursorTec(api), dx * k, dy * k));
  }

  /** Dónde se enciende: en el último punto de la forma o de la cota, donde
   *  estaba el ratón o en el centro de la vista. */
  function inicioCursorTec(api: LienzoApi): Punto {
    const e = estadoRef.current;
    if (aMedio(e)) return e.puntos[e.puntos.length - 1]!;
    if (e.fase === 'calibrando') {
      const ultimo = e.cota.b ?? e.cota.a;
      if (ultimo) return ultimo;
    }
    return cursor ?? api.centro();
  }

  /** Intro con el cursor de teclado: un clic donde está (con Mano, sobre la
   *  forma que haya debajo). */
  function clicTeclado(p: Punto): void {
    const px = lienzoApi.current?.escala() ?? 1;
    if (iguales) {
      clicIguales(p, px);
      return;
    }
    const mano = !(armadaMide || estadoRef.current.fase === 'calibrando');
    // [C1] El imán también vale para el cursor de teclado.
    const q = mano ? p : (iman?.(p, RADIO_IMAN / px)?.p ?? p);
    dispatch({ tipo: 'clic', p: q, px, detalle: 1, forma: mano ? (formaEn(formas, p, px)?.lineId ?? null) : null, motivo: motivoArmada });
  }

  function intentarCrear(componiendo: boolean): void {
    if (componiendo) {
      dispatch({ tipo: 'enter', componiendo: true });
      return;
    }
    const r = preparada;
    if (!r) return;
    dispatch({ tipo: 'enter', motivo: r.ok ? null : (r as MotivoMedida) });
  }

  function confirmarCalibracion(): void {
    dispatch({ tipo: 'confirmar', ...medidaCal() });
  }

  /** Lo que el ciclo necesita para cerrar la calibración: zoom, unidad y escala del plano. */
  function medidaCal(): { px: number; userUnit: number; declarada: number | null } {
    return { px: lienzoApi.current?.escala() ?? 1, userUnit: info?.userUnit ?? 1, declarada: escalaPlano };
  }

  /** Otras partidas con líneas de la misma forma (`formaId`), para el popover. */
  function tambienEn(l: MedLine): string[] {
    const o = l.origen;
    if (!origenLegible(o)) return [];
    const out: string[] = [];
    for (const ps of Object.values(partidas))
      for (const p of ps)
        if (p.med.some((x) => x.id !== l.id && origenLegible(x.origen) && x.origen.formaId === o.formaId)) out.push(`${p.pos} ${p.title}`);
    return out;
  }
  const anadirLinea = anadir && partida ? (partida.med.find((l) => l.id === anadir && origenLegible(l.origen)) ?? null) : null;

  /* ---- capa ------------------------------------------------------------------------------ */
  const formas: FormaCapa[] = useMemo(
    () => (partida ? formasDeLineas(partida.med, plano.id, pagina) : []),
    [partida, plano.id, pagina],
  );
  // [C1] Lo que midió el agente sobre este dibujo con las líneas de la partida abierta.
  const marcas: MarcaCapa[] = useMemo(() => {
    if (!docCad || !partida) return [];
    return partida.med.flatMap((l, i) => {
      const o = l.origen;
      if (!origenCadLegible(o) || !o.ids?.length || !esDeEstePlano(o, plano)) return [];
      const m = docCad.marcas(o.ids).find((x) => x.pagina === pagina);
      return m
        ? [{ lineId: l.id, numero: i + 1, trazos: m.trazos, puntos: m.puntos, propuesta: !!o.propuesta }]
        : [];
    });
  }, [docCad, partida, plano, pagina]);
  // Tras pintar, en reposo: las vecinas y las páginas con escala o medidas.
  const precarga = useMemo(
    () =>
      paginasAPrecargar(
        pagina,
        plano.paginas,
        [...Object.keys(plano.escalas).map(Number), ...(paginasConMedidas ?? [])],
        PAGINAS_EN_MEMORIA - 1,
      ),
    [pagina, plano.paginas, plano.escalas, paginasConMedidas],
  );
  const vacioOtras = useMemo(
    () => (partida && !formas.length ? otrasPaginas(partida.med, plano.id, pagina) : []),
    [partida, formas.length, plano.id, pagina],
  );
  const seleccion = estado.fase === 'reposo' ? estado.seleccion : null;
  const atenuada =
    (estado.fase === 'reposo' || estado.fase === 'dibujando' || estado.fase === 'nombrando') && estado.sustituye
      ? estado.sustituye
      : null;

  const anclas: Ancla[] = [];
  if (estado.fase === 'calibrando') {
    const t = estado.cota;
    if (t.a && t.b)
      anclas.push({
        key: 'metros-cota',
        p: [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2],
        nodo: (
          <CampoMetros
            valor={t.metros}
            autoFocus
            onCambio={(texto) => dispatch({ tipo: 'metros', texto })}
            onConfirmar={confirmarCalibracion}
          />
        ),
      });
  }
  if (seleccion && partida) {
    const f = formas.find((x) => x.lineId === seleccion);
    const l = partida.med.find((x) => x.id === seleccion);
    if (f && l)
      anclas.push({
        key: 'popover-forma',
        p: f.puntos[0]!,
        nodo: (
          <PopoverForma
            linea={l}
            numero={f.numero}
            partida={partida}
            tambienEn={tambienEn(l)}
            onAnadir={() => setAnadir(l.id)}
            soloLectura={!!soloLectura || estrecha}
            onVerLinea={() => document.querySelector(`[data-lineid="${l.id}"]`)?.scrollIntoView?.({ block: 'center' })}
            onRemedir={() => {
              const o = l.origen;
              if (!origenLegible(o)) return;
              usePlanoUiStore.getState().setRestar(typeof l.uds === 'number' && l.uds < 0);
              dispatch({ tipo: 'volverAMedir', lineId: l.id, herramienta: o.herramienta });
            }}
            onBorrar={() => dispatch({ tipo: 'supr' })}
          />
        ),
      });
  }

  const dibujo =
    estado.fase === 'dibujando' || estado.fase === 'nombrando'
      ? {
          herramienta: estado.armada,
          puntos: estado.puntos,
          cruce: estado.fase === 'dibujando' && estado.cruce,
          resta: restar,
          cerrada: estado.fase === 'nombrando',
        }
      : null;

  /** [A1] El aviso de un borrador de esta página (§5.8): [Seguir] si su
   *  herramienta sirve en la partida abierta; si no, «Borrador para …» [Volver]. */
  function avisoBorrador(b: Borrador): Aviso {
    const f = b.forma;
    const n = f.puntos.length;
    const que = `${NOMBRE_HERRAMIENTA[f.armada]}, ${n} ${n === 1 ? 'punto' : 'puntos'}`;
    const descartar = { texto: 'Descartar', run: () => usePlanoUiStore.getState().quitarBorrador() };
    const pasa = b.partidaId === partidaId || (!f.sustituye && encajaHerramienta(f.armada, partida, supDirecta));
    if (pasa || !puedeSeguir)
      return {
        texto: `Forma a medio medir: ${que}.`,
        tono: 'info',
        acciones: puedeSeguir ? [{ texto: 'Seguir', run: () => seguirBorrador(b) }, descartar] : [descartar],
      };
    const suya = locatePartida(b.partidaId);
    if (!suya) return { texto: `Forma a medio medir para una partida que ya no está: ${que}.`, tono: 'info', acciones: [descartar] };
    const volver = () => useObraStore.getState().revealPartida(suya.partida.id, suya.chapterId, suya.partida.sub ?? null);
    return {
      texto: `Borrador para ${suya.partida.pos} ${suya.partida.title}: ${que}.`,
      tono: 'info',
      acciones: [{ texto: 'Volver', run: volver }, descartar],
    };
  }

  /* ---- aviso único (§5.2): el más prioritario ------------------------------------------ */
  const ilegibles = useObraStore((s) => s._ilegible?.length ?? 0);
  const planosObra = useObraStore((s) => s.planos);
  const masNueva = revisionMasNueva(planosObra, plano.id);
  let aviso: Aviso | null = mensaje ? { texto: mensaje.texto, tono: mensaje.tono, ayuda: mensaje.ayuda } : null;
  // [A1] El borrador de esta página va el primero: es trabajo del usuario a
  // medio hacer y el aviso es su única salida (§5.8).
  const borradorAqui = borrador && (estado.fase === 'reposo' || estado.fase === 'creada') && esDeAqui(borrador) ? borrador : null;
  if (!aviso && borradorAqui) aviso = avisoBorrador(borradorAqui);
  // [A1] Revisión más nueva: sale también con el PDF no disponible (el cuerpo
  // explica eso) porque abrir la nueva es la salida más corta.
  if (!aviso && masNueva)
    aviso = {
      texto: `Hay una revisión más nueva: ${masNueva.revision ?? masNueva.nombre}.`,
      tono: 'info',
      acciones: [{ texto: 'Abrir', run: () => usePlanoUiStore.getState().abrirPlano(masNueva.id, Math.min(pagina, masNueva.paginas)) }],
    };
  if (!aviso && docE.estado === 'no-disponible') aviso = null; // lo explica el cuerpo
  if (
    !aviso &&
    docE.estado === 'listo' &&
    escala?.escalaDeclarada &&
    escala.ref &&
    !escala.ajustada &&
    info &&
    desviacionCajetin(escalaCalibrada(escala, info.userUnit)!.n, escala.escalaDeclarada) > DESVIACION_MAX &&
    estado.fase !== 'calibrando'
  )
    aviso = {
      texto: 'La calibración no cuadra con la escala del plano: ¿el PDF está a otro tamaño?',
      tono: 'warn',
      ayuda: 'planos-calibrar',
      acciones: motivoCalibrar ? undefined : [{ texto: 'Calibrar', run: empezarCalibrar }],
    };
  if (!aviso && docE.estado === 'listo' && !escala && estado.fase !== 'calibrando')
    aviso =
      declarada && info
        ? {
            // El texto de la página trae su escala: se usa con un clic (§2).
            texto: `El plano dice ${textoEscala(declarada)}${papel ? ` (${papel})` : ''}: úsala para medir longitudes y superficies.`,
            tono: 'info',
            acciones: motivoCalibrar
              ? undefined
              : [
                  { texto: `Usar ${textoEscala(declarada)}`, run: () => usarEscalaDelPlano(declarada) },
                  { texto: 'Calibrar', run: empezarCalibrar },
                ],
          }
        : {
            texto: 'Calibra esta página para medir longitudes y superficies. Recuento funciona sin escala.',
            tono: 'info',
            acciones: motivoCalibrar ? undefined : [{ texto: 'Calibrar', run: empezarCalibrar }],
          };
  if (!aviso && ilegibles > 0)
    aviso = { texto: `${ilegibles} datos de planos no se pueden leer; las líneas conservan sus números.`, tono: 'warn' };

  const ariaLienzo = `Plano ${etiquetaDe(plano, pagina) ?? `página ${pagina}`}, ${escala ? textoEscala(escala.n) : 'sin calibrar'}, herramienta ${
    estado.fase === 'calibrando' ? 'Calibrar' : iguales ? 'Iguales' : armada === 'mano' ? 'Mano' : armada
  }`;

  return (
    <div
      ref={raizRef}
      className={styles.visor}
      data-planos-viewer=""
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === ' ') setEspacio(false);
      }}
      onPointerDown={(e) => {
        const t = e.target as HTMLElement;
        if (!t.closest('input, button, textarea, select, [data-no-foco]')) raizRef.current?.focus();
      }}
    >
      <div className={`${styles.aviso} ${aviso ? styles[`aviso_${aviso.tono}`] : ''}`} role={aviso ? 'status' : undefined}>
        {aviso && (
          <>
            <Icon name={aviso.tono === 'info' ? 'crosshair' : 'alert'} size={14} />
            <span className={styles.avisoTexto}>{aviso.texto}</span>
            {aviso.ayuda && <BotonAyuda seccion={aviso.ayuda} />}
            {aviso.acciones?.map((a) => (
              <Button key={a.texto} size="sm" onClick={a.run}>
                {a.texto}
              </Button>
            ))}
          </>
        )}
      </div>

      <PlanoToolbar
        armada={armada}
        calibrando={estado.fase === 'calibrando'}
        motivos={motivos}
        motivoCalibrar={motivoCalibrar}
        restar={restar}
        soloVer={soloVer}
        claveExtra={`${docCad ? ocultas.size : ''}-${doc && info ? zonasPagina.length : ''}-${navPagina ? `${pagina}-${escala?.n ?? ''}` : ''}`}
        inicio={navPagina}
        onHerramienta={elegirHerramienta}
        onCalibrar={empezarCalibrar}
        onRestar={() => usePlanoUiStore.getState().setRestar(!restar)}
        onZoom={(f) => lienzoApi.current?.zoom(f)}
        onAjustar={() => lienzoApi.current?.ajustar()}
        extra={
          <>
            {docCad && <CapasCad capas={capasCad} ocultas={ocultas} onCambio={cambiarCapas} />}
            {doc && info && (
              <ZonasPlano
                zonas={zonasPagina.map((z) => z.zona)}
                marcando={zonaUi?.fase === 'marcando'}
                nombrando={zonaUi?.fase === 'nombrando'}
                soloLectura={!!soloLectura}
                onMarcar={() => {
                  setIguales(null);
                  if (estadoRef.current.fase !== 'reposo') dispatch({ tipo: 'esc' });
                  setZonaUi({ fase: 'marcando', a: null });
                  avisar('Pincha las dos esquinas de la zona en el plano (Esc cancela).', 'info');
                }}
                onCancelar={() => {
                  setZonaUi(null);
                  setMensaje(null);
                }}
                onGuardarNueva={guardarZonaNueva}
                onRenombrar={renombrarZona}
                onQuitar={quitarZona}
                destinos={destinosZonas}
                deHojas={!!docCad}
                onCopiar={copiarZonasA}
              />
            )}
          </>
        }
        iguales={docCad ? { on: !!iguales, onClick: alternarIguales } : undefined}
        iman={docCad ? { on: imanOn, onCambio: () => setImanOn((x) => !x) } : undefined}
        onExportar={doc && info ? () => void exportar() : undefined}
      />

      <div className={styles.lienzoWrap}>
        {docE.estado === 'cargando' && <div className={styles.estadoLienzo}>Abriendo el plano…</div>}
        {docE.estado === 'error' && (
          <div className={styles.estadoLienzo} role="alert">
            <p>{docE.texto}</p>
            <Button size="sm" onClick={() => setIntentoDoc((x) => x + 1)}>
              Reintentar
            </Button>
          </div>
        )}
        {docE.estado === 'no-disponible' && <NoDisponible plano={plano} soloLectura={!!soloLectura} />}
        {doc && info && (
          <PlanoLienzo
            apiRef={lienzoApi}
            doc={doc}
            n={pagina}
            info={info}
            formas={formas}
            seleccion={seleccion}
            destacada={destacada ?? revisando}
            atenuada={atenuada}
            dibujo={dibujo}
            calibrar={estado.fase === 'calibrando' ? estado.cota : null}
            anclas={anclas}
            modo={armadaMide || estado.fase === 'calibrando' || iguales || zonaUi?.fase === 'marcando' ? 'medir' : 'mano'}
            espacio={espacio}
            ariaLabel={ariaLienzo}
            onClic={(p, meta) =>
              zonaUi?.fase === 'marcando'
                ? clicZona(p)
                : iguales
                ? clicIguales(p, meta.px)
                : dispatch({ tipo: 'clic', p, px: meta.px, mayus: meta.mayus, detalle: meta.detalle, forma: meta.forma, motivo: motivoArmada })
            }
            onDobleClic={() => {
              if (!iguales) dispatch({ tipo: 'dobleClic' });
            }}
            onMoverVertice={(i, p) => dispatch({ tipo: 'moverVertice', i, p })}
            onMoverCota={(cual, p) => dispatch({ tipo: 'moverPunto', cual, p, px: lienzoApi.current?.escala() })}
            onCursor={(p) => {
              setCursor(p);
              if (p && cursorTecRef.current) ponerCursorTec(null); // mover el ratón lo apaga
            }}
            cursorTeclado={cursorTec}
            borrador={
              borradorAqui
                ? { herramienta: borradorAqui.forma.armada, puntos: borradorAqui.forma.puntos, cerrada: borradorAqui.forma.fase === 'nombrando' }
                : null
            }
            onPintado={(est, causa) => setPintado({ estado: est, causa })}
            precargar={precarga}
            marcas={previaIgual ? [...marcas, previaIgual] : marcas}
            revision={revisionPintado}
            iman={iguales ? null : iman}
            zonas={zonasPagina.map((z) => ({ id: z.zona.id, nombre: z.zona.nombre, caja: z.caja }))}
            zona={
              zonaUi
                ? zonaUi.fase === 'nombrando'
                  ? zonaUi.caja
                  : zonaUi.a && cursor
                    ? cajaDeEsquinas(zonaUi.a, cursor)
                    : null
                : !iguales
                ? null
                : iguales.marcando
                  ? iguales.marcando.a && cursor
                    ? cajaDeEsquinas(iguales.marcando.a, cursor)
                    : null
                  : iguales.op.ambito === 'zona'
                    ? iguales.zona
                    : null
            }
          />
        )}
        {doc && pintado.estado === 'pintando' && <div className={styles.pintando}>Pintando…</div>}
        {doc && pintado.estado === 'error' && (
          <div className={styles.estadoLienzo} role="alert">
            <p>
              No se pudo pintar esta página de «{plano.archivo}»{pintado.causa ? `: ${pintado.causa}` : ''}.
            </p>
            <Button size="sm" onClick={() => lienzoApi.current?.reintentar()}>
              Reintentar
            </Button>
          </div>
        )}
        {doc && partida && !formas.length && vacioOtras.length > 0 && estado.fase === 'reposo' && (
          <div className={styles.vacioCapa}>
            Esta partida tiene medidas en{' '}
            {vacioOtras.map((n, i) => (
              <span key={n}>
                {i > 0 && (i === vacioOtras.length - 1 ? ' y ' : ', ')}
                <button type="button" className={styles.enlace} onClick={() => usePlanoUiStore.getState().setPagina(n)}>
                  {etiquetaDe(plano, n) ?? `Pág. ${n}`}
                </button>
              </span>
            ))}
          </div>
        )}
        {estado.fase === 'dibujando' && (
          <div className={styles.control} data-no-foco="">
            <button type="button" className={`${styles.btnControl} ${styles.btnControlPrimario}`} onClick={() => dispatch({ tipo: 'terminar' })}>
              Terminar ({estado.puntos.length})
            </button>
            <button type="button" className={styles.btnControl} onClick={() => dispatch({ tipo: 'retroceso' })}>
              Deshacer punto
            </button>
            <button type="button" className={styles.btnControl} onClick={() => dispatch({ tipo: 'esc' })}>
              Cancelar
            </button>
          </div>
        )}
      </div>

      <div className={styles.franja}>
        <div className={styles.franjaFila1}>
          <SelectorPartida
            planoId={plano.id}
            partida={partida}
            abierto={selectorAbierto}
            onAbierto={setSelectorAbierto}
          />
          <span className={styles.toolFill} />
          {partida && <TotalPartida p={partida} coefK={coefK} />}
        </div>
        <div className={styles.franjaFila2}>
          {estado.fase === 'calibrando' ? (
            <CalibrarPasos
              estado={estado}
              px={lienzoApi.current?.escala() ?? 1}
              etiqueta={etiqueta}
              onEtiqueta={setEtiqueta}
              onConfirmar={confirmarCalibracion}
              onQuitarCota={() => dispatch({ tipo: 'rehacerCota' })}
              onEsCorrecta={() => dispatch({ tipo: 'esCorrecta', ...medidaCal() })}
              onUsar={(cual) => dispatch({ tipo: 'usar', cual, ...medidaCal() })}
              declarada={escalaPlano}
              escalaPlano={escalaTexto}
              onEscalaPlano={setEscalaTexto}
              papel={papel}
              userUnit={info?.userUnit ?? 1}
              onCancelar={() => dispatch({ tipo: 'esc' })}
            />
          ) : iguales ? (
            <IgualesFranja
              estado={iguales}
              hayHojas={hojaCad !== null}
              partida={partida}
              prefijo={prefijo}
              medida={igualMedida?.medida ?? null}
              problema={
                igual && 'problema' in igual
                  ? igual.problema
                  : motivoIgual && motivoIgual.motivo !== 'superficie-en-sup'
                    ? textoMotivoVisor(motivoIgual)
                    : null
              }
              lineas={lineasIgual}
              pide={
                partida && igOp && igualMedida ? (
                  motivoIgual?.motivo === 'superficie-en-sup' ? (
                    <PreguntaSupDirecta onSupDirecta={elegirSupDirecta} />
                  ) : (
                    <CamposFijas armada={FILA_QUE[igOp.que]} partida={partida} supDirecta={supDirecta} motivo={null} aMedio />
                  )
                ) : null
              }
              onOp={(op) => setIguales({ ...iguales, op: { ...iguales.op, ...op } })}
              onTexto={(texto) => setIguales({ ...iguales, texto })}
              onZona={() => setIguales({ ...iguales, marcando: { a: null } })}
              onCrear={crearIguales}
              onSoltar={() => {
                setIguales({ ...iguales, elegido: null, texto: '' });
                raizRef.current?.focus();
              }}
            />
          ) : estado.fase === 'dibujando' ? (
            <div className={styles.aMedio}>
              <div className={styles.lectura}>
                <span className="mono">{lecturaEnVivo(estado.armada, estado.puntos, cursorTec ?? cursor, escala)}</span>
                <span className={styles.pistas}>{pista ?? pistasDibujando(estado.armada, !!cursorTec)}</span>
              </div>
              {partida && motivoArmada && PIDE_EN_FRANJA.has(motivoArmada.motivo) && (
                <PideEnFranja
                  armada={estado.armada}
                  partida={partida}
                  motivo={motivoArmada}
                  supDirecta={supDirecta}
                  onSupDirecta={elegirSupDirecta}
                />
              )}
            </div>
          ) : estado.fase === 'nombrando' ? (
            <Nombrando
              prefijo={prefijo}
              texto={estado.texto}
              preparada={preparada}
              partida={partida}
              inputRef={comentarioRef}
              seleccionar={comentarioSugeridoRef.current}
              onTexto={(texto) => dispatch({ tipo: 'texto', texto })}
              onCrear={() => intentarCrear(false)}
              onCancelar={() => {
                dispatch({ tipo: 'esc' });
                raizRef.current?.focus();
              }}
              pide={
                partida && preparada && !preparada.ok && PIDE_EN_FRANJA.has((preparada as MotivoMedida).motivo) ? (
                  <PideEnFranja
                    armada={estado.armada}
                    partida={partida}
                    motivo={preparada as MotivoMedida}
                    supDirecta={supDirecta}
                    onSupDirecta={elegirSupDirecta}
                  />
                ) : null
              }
            />
          ) : estado.fase === 'creada' ? (
            <Creada lineId={estado.lineId} partida={partida} onAnadir={soloLectura || estrecha ? undefined : () => setAnadir(estado.lineId)} />
          ) : (
            <Reposo
              armada={armada}
              estrecha={estrecha}
              soloLectura={!!soloLectura}
              partida={partida}
              motivo={motivoArmada}
              supDirecta={supDirecta}
              onSupDirecta={elegirSupDirecta}
            />
          )}
        </div>
      </div>
      <div className={styles.srOnly} aria-live="polite">
        {anuncio.texto}
        {anuncio.n % 2 ? ' ' : ''}
      </div>
      {pantallaCompleta && <span hidden data-pantalla-completa="" />}
      {recalculo && (
        <DialogoRecalcular
          plano={plano}
          pagina={pagina}
          nombrePagina={recalculo.etiqueta || etiquetaDe(plano, pagina) || `Pág. ${pagina}`}
          escala={recalculo.escala}
          onCancelar={() => {
            setRecalculo(null);
            raizRef.current?.focus();
          }}
          onHecho={(n) => {
            const r = recalculo;
            setRecalculo(null);
            raizRef.current?.focus();
            rematarCalibracion(r.escala, r.etiqueta, `${r.detalle} · ${n} ${n === 1 ? 'línea recalculada' : 'líneas recalculadas'}`, r.verbo);
          }}
        />
      )}
      {anadirLinea && partida && (
        <AnadirTambien
          plano={plano}
          pagina={pagina}
          linea={anadirLinea}
          partidaOrigenId={partida.id}
          onCerrar={() => {
            setAnadir(null);
            raizRef.current?.focus();
          }}
          onHecho={(texto) => {
            setAnadir(null);
            raizRef.current?.focus();
            useToastStore.getState().show(texto);
            decir(texto);
          }}
        />
      )}
      {copiarDesde !== null && doc && (
        <DialogoCopiarEscala
          doc={doc}
          plano={plano}
          pagina={copiarDesde}
          onCerrar={() => {
            setCopiarDesde(null);
            raizRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/* ---- piezas de la franja --------------------------------------------------------------- */

function TotalPartida({ p, coefK }: { p: Partida; coefK: number }) {
  const r = resumenCantidad(p, coefK);
  const n = p.med.length;
  // Una partida vacía no tiene «cantidad fija»: aún no tiene nada.
  const que = r.fija ? (n === 0 && r.cantidad === 0 ? 'sin líneas' : 'cantidad fija') : `${n} ${n === 1 ? 'línea' : 'líneas'}`;
  return (
    <span className={`mono ${styles.total}`}>
      {que} · {fmtNum(r.cantidad)} {p.ud}
    </span>
  );
}

/** EN REPOSO: dimensiones fijas de la herramienta armada, por partida (§3.3). */
function Reposo({
  armada,
  estrecha,
  soloLectura,
  partida,
  motivo,
  supDirecta,
  onSupDirecta,
}: {
  armada: Armada;
  estrecha: boolean;
  /** Pestaña de solo lectura: no hay herramientas que elegir (P5). */
  soloLectura: boolean;
  partida: Partida | null;
  motivo: MotivoVisor | null;
  supDirecta: boolean | null;
  onSupDirecta: (v: boolean) => void;
}) {
  if (estrecha)
    return <p className={styles.franjaTexto}>Aquí solo se ve el plano: para medir, usa una pantalla más ancha.</p>;
  if (soloLectura) return <p className={styles.franjaTexto}>Mano: arrastra para moverte, clic en una forma para verla.</p>;
  if (!partida) return <p className={styles.franjaTexto}>Abre una partida para medir: elígela en «Midiendo en».</p>;
  if (armada === 'mano')
    return <p className={styles.franjaTexto}>Mano: arrastra para moverte, clic en una forma para verla. Elige una herramienta para medir.</p>;
  if (motivo?.motivo === 'superficie-en-sup' && supDirecta === null) return <PreguntaSupDirecta onSupDirecta={onSupDirecta} />;
  return <CamposFijas armada={armada} partida={partida} supDirecta={supDirecta} motivo={motivo} />;
}

/** [A1] A media forma, lo que pide la partida a la que pasó (§5.8): sus
 *  dimensiones fijas o la pregunta de Superficie directa. */
function PideEnFranja({
  armada,
  partida,
  motivo,
  supDirecta,
  onSupDirecta,
}: {
  armada: Herramienta;
  partida: Partida;
  motivo: MotivoVisor;
  supDirecta: boolean | null;
  onSupDirecta: (v: boolean) => void;
}) {
  if (motivo.motivo === 'superficie-en-sup') return <PreguntaSupDirecta onSupDirecta={onSupDirecta} />;
  return <CamposFijas armada={armada} partida={partida} supDirecta={supDirecta} motivo={null} aMedio />;
}

function PreguntaSupDirecta({ onSupDirecta }: { onSupDirecta: (v: boolean) => void }) {
  return (
    <div className={styles.pregunta}>
      <span>Esta partida se mide por Longitud × Anchura.</span>
      <Button variant="primary" size="sm" onClick={() => onSupDirecta(true)}>
        Medir esta partida por Superficie directa
      </Button>
      <Button size="sm" onClick={() => onSupDirecta(false)}>
        Usar Rectángulo
      </Button>
    </div>
  );
}

/** Dimensiones fijas de una herramienta en una partida (§3.3). `aMedio` ([A1]
 *  §5.8): solo los campos, sin textos, para la franja de una forma en curso. */
function CamposFijas({
  armada,
  partida,
  supDirecta,
  motivo,
  aMedio = false,
}: {
  armada: Herramienta;
  partida: Partida;
  supDirecta: boolean | null;
  motivo: MotivoVisor | null;
  aMedio?: boolean;
}) {
  const fijas = usePlanoUiStore((s) => s.fijas[partida.id]);
  const factor = usePlanoUiStore((s) => s.factor[partida.id]);
  const forma = medFormaDe(partida);
  const celda = celdaDe(armada, TABLA_SUP(forma, armada, supDirecta));
  if (celda.encaja !== true) return motivo && !aMedio ? <p className={styles.franjaTexto}>{textoMotivoVisor(motivo)}</p> : null;
  const formaFinal = TABLA_SUP(forma, armada, supDirecta);
  const campos: { slot: MedDim | 'factor'; rotulo: string; obligatoria: boolean }[] = [
    ...celda.fijas.map((s) => ({
      slot: s,
      rotulo: rotuloFija(formaFinal, s, celda.magnitud),
      obligatoria: !(formaFinal === 'peso' && s === 'ancho'),
    })),
    ...(celda.factor ? [{ slot: 'factor' as const, rotulo: ROTULO_FACTOR, obligatoria: true }] : []),
  ];
  if (!campos.length)
    return aMedio ? null : (
      <p className={styles.franjaTexto}>
        {motivo ? textoMotivoVisor(motivo) : `Clic en el plano para empezar a medir por ${medFormaDef(formaFinal).nombre.toLowerCase()}.`}
      </p>
    );
  return (
    <div className={styles.fijas}>
      {campos.map((c) => {
        const valor = c.slot === 'factor' ? (factor ?? '') : (fijas?.[c.slot] ?? '');
        const falta = c.obligatoria && !(c.slot === 'factor' ? leerFactor(valor) : leerFija(valor));
        return (
          <label key={c.slot} className={`${styles.fija} ${falta ? styles.fijaFalta : ''}`}>
            <span>{c.rotulo}</span>
            <input
              className="mono"
              value={valor}
              inputMode="decimal"
              data-fija={c.slot}
              placeholder={c.slot === 'ancho' && formaFinal === 'peso' ? 'kg/m o IPE 300' : '0,00'}
              aria-label={c.rotulo}
              aria-invalid={falta || undefined}
              onChange={(e) =>
                c.slot === 'factor'
                  ? usePlanoUiStore.getState().setFactor(partida.id, e.target.value)
                  : usePlanoUiStore.getState().setFija(partida.id, c.slot, e.target.value)
              }
            />
          </label>
        );
      })}
      {!aMedio && motivo && motivo.motivo !== 'falta-dimension' && <span className={styles.pistas}>{textoMotivoVisor(motivo)}</span>}
    </div>
  );
}

/** Superficie en L×A: con la decisión tomada (o sin líneas) se rotula como Superficie directa. */
function TABLA_SUP(forma: ReturnType<typeof medFormaDe>, armada: Armada, supDirecta: boolean | null) {
  return forma === 'sup' && armada === 'superficie' && supDirecta !== false ? 'area' : forma;
}

/** NOMBRANDO: prefijo fijo + comentario + vista previa (§5.2). */
function Nombrando({
  prefijo,
  texto,
  preparada,
  partida,
  inputRef,
  seleccionar,
  onTexto,
  onCrear,
  onCancelar,
  pide,
}: {
  prefijo: string;
  texto: string;
  preparada: ResultadoMedida | null;
  partida: Partida | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** El texto es una propuesta: entra seleccionado. */
  seleccionar: boolean;
  onTexto: (t: string) => void;
  onCrear: () => void;
  onCancelar: () => void;
  /** [A1] Lo que pide la partida (sus fijas), si le falta algo (§5.8). */
  pide?: React.ReactNode;
}) {
  const seleccionarAlEntrar = useRef(seleccionar);
  useEffect(() => {
    inputRef.current?.focus();
    if (seleccionarAlEntrar.current) inputRef.current?.select();
  }, [inputRef]);
  let previa: React.ReactNode = null;
  if (preparada?.ok && partida) {
    const l = preparada.lineas[0]!;
    const casillas = (['uds', 'largo', 'ancho', 'alto'] as const)
      .filter((s) => l[s] !== '' && (s !== 'uds' || l.uds !== 1))
      .map((s) => `${s} ${l.expr?.[s] ?? fmtNum(Number(l[s]))}`)
      .join(' · ');
    const r = preparada.resumen;
    previa = (
      <span className="mono">
        {casillas} → parcial {fmtNum(r.parcial)} {partida.ud}
        {r.antes.fija && r.antes.cantidad > 0 && ` · fija ${fmtNum(r.antes.cantidad)} → medida ${fmtNum(r.despues.cantidad)}`}
        {preparada.cambioForma && ' · la partida pasa a Superficie directa'}
      </span>
    );
  } else if (preparada && !preparada.ok) {
    previa = <span className={styles.previaMotivo}>{textoMotivoVisor(preparada as MotivoMedida)}</span>;
  }
  return (
    <div className={styles.nombrando}>
      <span className={styles.prefijo}>{prefijo.replace(/ · $/, '')}</span>
      <input
        ref={inputRef}
        data-comentario=""
        className={styles.comentario}
        value={texto}
        placeholder="Comentario (Salón, Tabique cocina…)"
        aria-label="Comentario de la línea"
        onChange={(e) => onTexto(e.target.value)}
      />
      <span className={styles.previa}>{previa}</span>
      {pide}
      <div className={styles.nombrandoAcciones}>
        <Button size="sm" onClick={onCancelar}>
          Descartar
        </Button>
        <Button variant="primary" size="sm" onClick={onCrear}>
          Crear línea
        </Button>
      </div>
    </div>
  );
}

/** CREADA: «✓ Línea 7 · 18,40 m²» y [Ver línea], hasta el siguiente vértice. */
function Creada({ lineId, partida, onAnadir }: { lineId: string; partida: Partida | null; onAnadir?: () => void }) {
  const i = partida?.med.findIndex((l) => l.id === lineId) ?? -1;
  const l = i >= 0 ? partida!.med[i]! : null;
  if (!l || !partida) return null;
  return (
    <div className={styles.creada}>
      <span className={styles.creadaOk}>
        <Icon name="check" size={14} /> Línea {i + 1} · {fmtNum(lineParcial(l))} {partida.ud}
      </span>
      <Button
        size="sm"
        onClick={() => document.querySelector(`[data-lineid="${l.id}"]`)?.scrollIntoView?.({ block: 'center' })}
      >
        Ver línea
      </Button>
      {onAnadir && (
        <Button size="sm" onClick={onAnadir}>
          Añadir también a…
        </Button>
      )}
      <span className={styles.pistas}>Clic para la siguiente medida · Esc termina</span>
    </div>
  );
}

/** Popover de una forma seleccionada con Mano (§5.6). */
function PopoverForma({
  linea,
  numero,
  partida,
  tambienEn,
  soloLectura,
  onVerLinea,
  onRemedir,
  onBorrar,
  onAnadir,
}: {
  linea: MedLine;
  numero: number;
  partida: Partida;
  /** Otras partidas con la misma forma («2.3 Rodapié»). */
  tambienEn: string[];
  soloLectura: boolean;
  onVerLinea: () => void;
  onRemedir: () => void;
  onBorrar: () => void;
  onAnadir: () => void;
}) {
  const dims = (['uds', 'largo', 'ancho', 'alto'] as const)
    .filter((s) => linea[s] !== '')
    .map((s) => fmtNum(Number(linea[s])))
    .join(' × ');
  return (
    <div className={styles.popForma} data-no-foco="" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className={styles.popFormaTit}>
        <span className="mono">{numero}</span> {linea.comment || 'Sin comentario'}
      </div>
      <div className={`mono ${styles.popFormaDims}`}>
        {dims} = {fmtNum(lineParcial(linea))} {partida.ud}
      </div>
      {tambienEn.length > 0 && <div className={styles.franjaTexto}>También en: {tambienEn.join(', ')}</div>}
      <div className={styles.popFormaBtns}>
        <Button size="sm" onClick={onVerLinea}>
          Ver línea
        </Button>
        {!soloLectura && (
          <>
            <Button size="sm" onClick={onRemedir}>
              Volver a medir
            </Button>
            <Button size="sm" onClick={onAnadir}>
              Añadir también a…
            </Button>
            <Button size="sm" danger onClick={onBorrar}>
              Borrar
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Plano no disponible: sus bytes no están en este navegador (§7.2). [A1] Si
 *  el PDF que se adjunta no es el original, ofrece «Usar este PDF para este
 *  plano» (si encaja en sus páginas) o «Adjuntar como revisión nueva» (§9.3). */
function NoDisponible({ plano, soloLectura }: { plano: PlanoMeta; soloLectura: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otro, setOtro] = useState<{ file: File; encaja: boolean } | null>(null);
  const toast = (texto: string) => useToastStore.getState().show(texto);
  const empezar = () => {
    setBusy(true);
    setError(null);
  };
  async function elegido(f: File) {
    empezar();
    setOtro(null);
    const r = await adjuntarPlano(f, { destino: plano.id });
    setBusy(false);
    if (r.kind === 'no-identico') setOtro({ file: f, encaja: r.encaja });
    else if (r.kind === 'error') setError(r.texto);
    else if (r.kind === 'reenlazado') toast(`Plano reenlazado: ${plano.nombre}`);
  }
  async function usarEste(f: File) {
    empezar();
    const r = await usarPdfParaPlano(f, { planoId: plano.id });
    setBusy(false);
    setOtro(null);
    if (r.kind === 'ok') toast(textoReenlazado(r.lineas));
    else if (r.kind === 'no-encaja') setError('Este PDF no tiene las mismas páginas: adjúntalo como revisión nueva.');
    else if (r.kind === 'error') setError(r.texto);
  }
  async function comoRevision(f: File) {
    empezar();
    const r = await adjuntarRevision(f, { sustituye: plano.id });
    setBusy(false);
    setOtro(null);
    if (r.kind === 'ok') toast(textoRevisionAdjunta(r.revision, plano));
    else if (r.kind === 'error') setError(r.texto);
  }
  return (
    <div className={styles.estadoLienzo}>
      <p>
        No está el PDF de «{plano.archivo}» ({fmtNum(plano.tamano / 1048576, 1)} MB) en este navegador. Vuelve a
        adjuntarlo: las líneas y la escala se recuperan solas.
      </p>
      {otro ? (
        <div className={styles.otroPdf} role="alert">
          <p>
            Este PDF no es idéntico al original.{' '}
            {otro.encaja
              ? 'Tiene sus mismas páginas: puedes usarlo para este plano (conserva escalas y líneas) o adjuntarlo como revisión nueva.'
              : 'No tiene sus mismas páginas: solo puede entrar como revisión nueva, y las líneas siguen en este plano.'}{' '}
            <BotonAyuda seccion="planos-revisiones" />
          </p>
          <div className={styles.popoverAcciones}>
            {otro.encaja && (
              <Button variant="primary" size="sm" disabled={busy} onClick={() => void usarEste(otro.file)}>
                Usar este PDF para este plano
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => void comoRevision(otro.file)}>
              Adjuntar como revisión nueva
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setOtro(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="primary"
          size="sm"
          disabled={busy || soloLectura}
          onClick={() => ref.current?.click()}
        >
          Adjuntar PDF
        </Button>
      )}
      <input
        ref={ref}
        type="file"
        accept={ACEPTA_PLANOS}
        hidden
        aria-label="Adjuntar el PDF de este plano"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void elegido(f);
        }}
      />
      {error && (
        <p className={styles.errorTexto} role="alert">
          {error} <BotonAyuda seccion="planos-revisiones" />
        </p>
      )}
    </div>
  );
}
