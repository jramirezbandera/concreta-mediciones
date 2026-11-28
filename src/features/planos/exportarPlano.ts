/* ===========================================================================
   features/planos/exportarPlano — el plano con todo lo medido, en una imagen.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §10, C3: «exportar el plano marcado
   para la DF»)

   El visor enseña las medidas de UNA partida, la abierta. Para mandárselo a la
   dirección facultativa, o para repasarlo en papel, hace falta la página con
   las de TODAS, cada partida de un color, y una leyenda que diga cuál es cuál
   y cuánto suma en esta página. Sale un PNG:

     ┌──────────────────────────────┐
     │  la página, a buena resolución│  ← `doc.pintar`, PDF o dibujo CAD
     │  + lo medido, por partida     │  ← `pintarMedidas`
     ├──────────────────────────────┤
     │  obra · plano · página · fecha│  ← `pintarLeyenda`
     │  ① 1.2.3 Título      12,50 m² │
     └──────────────────────────────┘

   · `gruposDePagina` es puro: de la obra a lo que hay que pintar.
   · `pintarMedidas` y `pintarLeyenda` dibujan en un contexto 2D que se les
     pasa: se prueban sin navegador.
   · `exportarPaginaPng` junta todo en un lienzo y da el fichero.
   =========================================================================== */
import { lineParcial } from '../../core/medicion';
import { fmtNum } from '../../core/money';
import { origenCadLegible, origenLegible } from '../../core/planoDatos';
import { esResta } from '../../core/planoMedida';
import { paginaALienzo, tamanoLienzo, type VistaPagina } from '../../core/planoGeom';
import type { Chapter, Herramienta, PartidasMap, PlanoMeta, Punto } from '../../core/types';
import { esDeEstePlano, hojaDeOrigen } from './cadMarcas';
import type { MarcaCad } from './cadTipos';
import type { DocPdf, PaginaPdf } from './pdfTipos';

/** Un color por partida; con más partidas que colores, se repiten (el número no). */
export const COLORES_EXPORT = [
  '#e11d48',
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#be185d',
  '#65a30d',
  '#b45309',
  '#475569',
] as const;

/** Lado mayor de la imagen, en píxeles, y lo que ocupa como mucho. */
export const LADO_EXPORT = 3200;
export const MAX_PX_EXPORT = 16_000_000;
/** Partidas que caben en la leyenda. */
export const TOPE_LEYENDA = 40;

export interface FormaExport {
  herramienta: Herramienta;
  puntos: Punto[];
  resta: boolean;
}

export interface GrupoExport {
  /** 1…n, en el orden del presupuesto: es la insignia de sus medidas. */
  n: number;
  partidaId: string;
  pos: string;
  titulo: string;
  ud: string;
  color: string;
  /** Medidas hechas en el visor (PDF o dibujo). */
  formas: FormaExport[];
  /** Medidas de consulta sobre un dibujo CAD: sus trazos y sus símbolos. */
  marcas: Pick<MarcaCad, 'trazos' | 'puntos'>[];
  /** Líneas de la partida en esta página. */
  lineas: number;
  /** Lo que suman (los parciales, con su signo). */
  cantidad: number;
  /** Líneas de consulta que no se pueden dibujar (el dibujo no dio sus elementos). */
  sinDibujar: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Lo medido en una página de un plano, partida a partida y en el orden del
 * presupuesto. `marcasCad` da dónde están los elementos de un dibujo (el
 * `marcas` del documento CAD abierto); sin él, las medidas de consulta se
 * cuentan pero no se dibujan.
 */
export function gruposDePagina(a: {
  chapters: readonly Chapter[];
  partidas: PartidasMap;
  plano: PlanoMeta;
  pagina: number;
  marcasCad?: (ids: readonly string[]) => MarcaCad[];
}): GrupoExport[] {
  const out: GrupoExport[] = [];
  for (const ch of a.chapters)
    for (const p of a.partidas[ch.id] ?? []) {
      const g: GrupoExport = {
        n: 0,
        partidaId: p.id,
        pos: p.pos,
        titulo: p.title,
        ud: p.ud,
        color: '',
        formas: [],
        marcas: [],
        lineas: 0,
        cantidad: 0,
        sinDibujar: 0,
      };
      for (const l of p.med ?? []) {
        const o = l.origen;
        if (origenLegible(o)) {
          if (o.planoId !== a.plano.id || o.pagina !== a.pagina) continue;
          g.formas.push({ herramienta: o.herramienta, puntos: o.puntos, resta: esResta(l) });
        } else if (origenCadLegible(o)) {
          if (!esDeEstePlano(o, a.plano)) continue;
          if (o.ids?.length && a.marcasCad) {
            const m = a.marcasCad(o.ids).find((x) => x.pagina === a.pagina);
            if (!m) continue; // lo que midió está en otra página
            g.marcas.push({ trazos: m.trazos, puntos: m.puntos });
          } else {
            // Sin sus elementos (eran demasiados, o el dibujo no está abierto): va por su hoja.
            if (Math.min(hojaDeOrigen(o), a.plano.paginas) !== a.pagina) continue;
            g.sinDibujar++;
          }
        } else continue;
        g.lineas++;
        g.cantidad = r2(g.cantidad + lineParcial(l));
      }
      if (!g.lineas) continue;
      g.n = out.length + 1;
      g.color = COLORES_EXPORT[(g.n - 1) % COLORES_EXPORT.length]!;
      out.push(g);
    }
  return out;
}

/* ---- pintar ----------------------------------------------------------------- */

/** Lo que se usa del contexto 2D (un `CanvasRenderingContext2D` lo cumple). */
export type Ctx = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'arc'
  | 'stroke'
  | 'fill'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'setLineDash'
  | 'save'
  | 'restore'
> & {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
};

const LETRA = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

/** La insignia: un disco del color de la partida con su número. */
function insignia(ctx: Ctx, x: number, y: number, n: number, color: string, u: number): void {
  const r = 9 * u;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, y, r + 1.5 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${Math.round((n > 99 ? 8 : 10.5) * u)}px ${LETRA}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x, y + 0.5 * u);
  ctx.restore();
}

function ruta(ctx: Ctx, pts: readonly [number, number][], cerrar: boolean): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (cerrar) ctx.closePath();
}

/** El centro de una nube de puntos (donde va la insignia de un recinto). */
function centro(pts: readonly [number, number][]): [number, number] {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
}

/**
 * Pinta lo medido encima de la página. `v` es la vista con la que se pintó la
 * página; `u` es la unidad de trazo (1 en una imagen de unos 1100 px).
 */
export function pintarMedidas(
  ctx: Ctx,
  grupos: readonly GrupoExport[],
  v: VistaPagina,
  u: number,
): void {
  const px = (p: Punto) => paginaALienzo(p, v);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const g of grupos) {
    ctx.strokeStyle = g.color;
    ctx.fillStyle = g.color;
    for (const f of g.formas) {
      const pts = f.puntos.map(px);
      if (!pts.length) continue;
      if (f.herramienta === 'recuento') {
        for (const [x, y] of pts) {
          ctx.globalAlpha = 0.25;
          ctx.beginPath();
          ctx.arc(x, y, 7 * u, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.lineWidth = 2 * u;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(x, y, 7 * u, 0, Math.PI * 2);
          ctx.stroke();
        }
        insignia(ctx, pts[0]![0] + 13 * u, pts[0]![1] - 13 * u, g.n, g.color, u);
        continue;
      }
      const cerrada = f.herramienta !== 'longitud';
      if (cerrada) {
        ctx.globalAlpha = f.resta ? 0.1 : 0.22;
        ruta(ctx, pts, true);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = (cerrada ? 2 : 3) * u;
      // Lo que resta, a trazos.
      ctx.setLineDash(f.resta ? [8 * u, 5 * u] : []);
      ruta(ctx, pts, cerrada);
      ctx.stroke();
      const [ix, iy] = cerrada
        ? centro(pts)
        : [(pts[0]![0] + pts[1 % pts.length]![0]) / 2, (pts[0]![1] + pts[1 % pts.length]![1]) / 2];
      insignia(ctx, ix, iy, g.n, g.color, u);
    }
    for (const m of g.marcas) {
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      ctx.lineWidth = 3 * u;
      for (const t of m.trazos) {
        if (t.length < 2) continue;
        ruta(ctx, t.map(px), false);
        ctx.stroke();
      }
      ctx.lineWidth = 2 * u;
      for (const p of m.puntos) {
        const [x, y] = px(p);
        ctx.beginPath();
        ctx.arc(x, y, 7 * u, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Una insignia por medida: en su primer símbolo o al empezar su primer trazo.
      const ancla = m.puntos[0] ?? m.trazos.find((t) => t.length)?.[0];
      if (ancla) {
        const [x, y] = px(ancla);
        insignia(ctx, x + 13 * u, y - 13 * u, g.n, g.color, u);
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

/** Las zonas con nombre: el contorno a trazos y su nombre, debajo de lo medido. */
export function pintarZonas(
  ctx: Ctx,
  zonas: readonly { nombre: string; caja: [number, number, number, number] }[],
  v: VistaPagina,
  u: number,
): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.5 * u;
  ctx.setLineDash([10 * u, 5 * u]);
  for (const z of zonas) {
    const pts = (
      [
        [z.caja[0], z.caja[1]],
        [z.caja[2], z.caja[1]],
        [z.caja[2], z.caja[3]],
        [z.caja[0], z.caja[3]],
      ] as Punto[]
    ).map((p) => paginaALienzo(p, v));
    ruta(ctx, pts, true);
    ctx.stroke();
    const x = Math.min(...pts.map((p) => p[0]));
    const y = Math.min(...pts.map((p) => p[1]));
    ctx.font = `600 ${Math.round(12 * u)}px ${LETRA}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const w = ctx.measureText(z.nombre).width;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x + 4 * u, y + 4 * u, w + 8 * u, 18 * u);
    ctx.fillStyle = '#2563eb';
    ctx.fillText(z.nombre, x + 8 * u, y + 7 * u);
  }
  ctx.restore();
}

export interface CabeceraExport {
  obra: string;
  plano: string;
  /** «P1 · Planta baja», «Pág. 3». */
  pagina: string;
  /** «1:100», o '' sin calibrar. */
  escala: string;
  fecha: string;
}

/** Lo que mide la leyenda de `n` partidas, en píxeles. */
export function altoLeyenda(n: number, u: number): number {
  const filas = Math.min(n, TOPE_LEYENDA) + (n > TOPE_LEYENDA ? 1 : 0);
  return Math.round((62 + Math.max(1, filas) * 22 + 18) * u);
}

/** Recorta un texto para que quepa en `ancho`, con «…». */
function recortar(ctx: Ctx, s: string, ancho: number): string {
  if (ctx.measureText(s).width <= ancho) return s;
  let a = 0;
  let b = s.length;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (ctx.measureText(`${s.slice(0, m)}…`).width <= ancho) a = m;
    else b = m - 1;
  }
  return `${s.slice(0, a).trimEnd()}…`;
}

/** La leyenda, en la franja que empieza en `y0`: la cabecera y una fila por partida. */
export function pintarLeyenda(
  ctx: Ctx,
  grupos: readonly GrupoExport[],
  c: CabeceraExport,
  y0: number,
  ancho: number,
  u: number,
): void {
  const alto = altoLeyenda(grupos.length, u);
  const m = 20 * u;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, y0, ancho, alto);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, y0, ancho, Math.max(1, Math.round(u)));
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `600 ${Math.round(15 * u)}px ${LETRA}`;
  ctx.fillText(recortar(ctx, c.obra || 'Obra', ancho - 2 * m), m, y0 + 26 * u);
  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(12 * u)}px ${LETRA}`;
  const sub = [c.plano, c.pagina, c.escala, `Medido a ${c.fecha}`].filter(Boolean).join('  ·  ');
  ctx.fillText(recortar(ctx, sub, ancho - 2 * m), m, y0 + 46 * u);

  let y = y0 + 62 * u;
  if (!grupos.length) {
    ctx.fillText('No hay ninguna medida en esta página.', m, y + 15 * u);
    ctx.restore();
    return;
  }
  for (const g of grupos.slice(0, TOPE_LEYENDA)) {
    insignia(ctx, m + 9 * u, y + 11 * u, g.n, g.color, u);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 ${Math.round(12.5 * u)}px ${LETRA}`;
    const cant = `${fmtNum(g.cantidad)} ${g.ud || 'ud'}`;
    ctx.fillText(cant, ancho - m, y + 15.5 * u);
    const hueco = ancho - 2 * m - 30 * u - ctx.measureText(cant).width - 16 * u;
    ctx.textAlign = 'left';
    ctx.font = `${Math.round(12.5 * u)}px ${LETRA}`;
    const nota = g.sinDibujar ? `  (${g.sinDibujar} sin dibujar)` : '';
    ctx.fillText(
      recortar(ctx, `${g.pos}  ${g.titulo || '(sin título)'}${nota}`, hueco),
      m + 30 * u,
      y + 15.5 * u,
    );
    y += 22 * u;
  }
  if (grupos.length > TOPE_LEYENDA) {
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.fillText(`… y ${grupos.length - TOPE_LEYENDA} partidas más`, m + 30 * u, y + 15.5 * u);
  }
  ctx.restore();
}

/* ---- el fichero ------------------------------------------------------------- */

/** Los píxeles por unidad de página de la imagen: el lado mayor en `LADO_EXPORT`, sin pasarse de área. */
export function escalaDeExport(info: Pick<PaginaPdf, 'vista'>): number {
  const w = Math.abs(info.vista[2] - info.vista[0]);
  const h = Math.abs(info.vista[3] - info.vista[1]);
  if (!(w > 0) || !(h > 0)) return 1;
  return Math.min(LADO_EXPORT / Math.max(w, h), Math.sqrt(MAX_PX_EXPORT / (w * h)));
}

/** «Plano marcado - A01 Plantas - P2.png», sin lo que no vale en un nombre de fichero. */
export function nombreExport(plano: string, pagina: string): string {
  const limpio = (s: string) =>
    s
      .replace(/\.(pdf|dwg|dxf)$/i, '')
      .replace(/[\\/:*?"<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return ['Plano marcado', limpio(plano), limpio(pagina)].filter(Boolean).join(' - ') + '.png';
}

export type PlanoExportado =
  | { ok: true; blob: Blob; ancho: number; alto: number }
  | { ok: false; mensaje: string };

/** La página `n` con lo medido y su leyenda, en un PNG. */
export async function exportarPaginaPng(a: {
  doc: DocPdf;
  n: number;
  info: PaginaPdf;
  grupos: readonly GrupoExport[];
  /** [v17] Las zonas con nombre de la página, en puntos de página. */
  zonas?: readonly { nombre: string; caja: [number, number, number, number] }[];
  cabecera: CabeceraExport;
  signal?: AbortSignal;
}): Promise<PlanoExportado> {
  const s = escalaDeExport(a.info);
  const v: VistaPagina = { caja: a.info.vista, rotacion: a.info.rotacion, pxPorUnidad: s };
  const pagina = document.createElement('canvas');
  try {
    await a.doc.pintar(a.n, pagina, a.info.vista, s, a.signal ?? new AbortController().signal);
  } catch (e) {
    return { ok: false, mensaje: `No se pudo pintar la página: ${(e as Error)?.message ?? e}` };
  }
  const [w, h] = tamanoLienzo(v).map((x) => Math.max(1, Math.round(x))) as [number, number];
  const u = Math.max(1, Math.max(w, h) / 1100);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(w, pagina.width);
  lienzo.height = Math.max(h, pagina.height) + altoLeyenda(a.grupos.length, u);
  const ctx = lienzo.getContext('2d');
  if (!ctx) return { ok: false, mensaje: 'Este navegador no deja dibujar la imagen.' };
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(pagina, 0, 0);
  pintarZonas(ctx, a.zonas ?? [], v, u);
  pintarMedidas(ctx, a.grupos, v, u);
  pintarLeyenda(ctx, a.grupos, a.cabecera, Math.max(h, pagina.height), lienzo.width, u);
  pagina.width = pagina.height = 0; // suelta su memoria
  const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/png'));
  const dims = { ancho: lienzo.width, alto: lienzo.height };
  lienzo.width = lienzo.height = 0;
  if (!blob) return { ok: false, mensaje: 'No se pudo crear la imagen (es demasiado grande).' };
  return { ok: true, blob, ...dims };
}
