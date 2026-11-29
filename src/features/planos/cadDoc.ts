/* ===========================================================================
   features/planos/cadDoc — un DWG o un DXF como documento del visor (C1).
   ---------------------------------------------------------------------------
   Lee el dibujo con el lector de `vendor/cad` (el de Concreta FEM), lo aplana
   y lo sirve con el contrato de `pdfTipos`: cada hoja es una página en puntos
   de papel (`core/cadPagina`) y se pinta en un lienzo 2D, en un solo color,
   como un trazado en blanco y negro.

   · Este módulo va en un chunk aparte (`motor.ts` lo importa bajo demanda): el
     lector de DWG no entra en el arranque de la app.
   · Leer y aplanar un dibujo de 9 MB lleva alrededor de un segundo y hoy se
     hace en el hilo de la interfaz. Pasarlo a un worker queda pendiente.
   · Las referencias externas se cargan si quien abre el dibujo sabe darlas
     (`abrirCadConReferencias`): en la app, las que están adjuntas en la obra
     (`referencias.ts`). Se funden como en el agente, para que las hojas y los
     ids de los elementos sean los mismos. Las que faltan se dicen.
   =========================================================================== */
import { A_METROS, UNIDADES_DIBUJO } from '../../core/cadConsulta';
import {
  bloquesQueFaltan,
  dentroDeCaja,
  dentroDePoligono,
  fundirXrefs,
  leerDibujo,
  type DibujoCad,
  type ElementoCad,
} from '../../core/cadDibujo';
import { partesDe } from '../../core/cadLineas';
import { medir, posicionRotulo } from '../../core/cadMedir';
import { aDibujo, aPagina, mPorPunto, paginasCad, type PaginaCad } from '../../core/cadPagina';
import { TOPES_CAD } from '../../core/planoDatos';
import type { Caja } from '../../core/planoGeom';
import { desplazamientoEntreHojas } from '../../core/zonasCopiar';
import type { Punto } from '../../core/types';
import { esDwg, leerDwg } from '../../vendor/cad/dwg/lector';
import type { DibujoDxf } from '../../vendor/cad/dxf/aplanar';
import { ErrorDxf, leerDxf, type Dxf } from '../../vendor/cad/dxf/lector';
import { crearIman, type Iman } from './cadIman';
import type { CapaCad, DocCad, ElegidoCad, MarcaCad } from './cadTipos';
import { ErrorPdf, type CargarReferencia, type PaginaPdf, type TextoPdf } from './pdfTipos';

const TINTA = '#1f2933';
/** Un texto de menos píxeles de alto no se lee: no se pinta. */
const TEXTO_MIN_PX = 3;
/** Segmentos por trazo de lienzo: muchos `stroke()` pequeños van más deprisa que uno enorme. */
const POR_LOTE = 4000;
/** Un bloque es un símbolo (y no una planta pegada como bloque) si no pasa de
 *  esta parte del lado largo de la hoja. */
const SIMBOLO_MAX = 0.15;
/** Cuántos elementos de una medida se marcan en el visor. */
const TOPE_MARCAS = 3000;
/** Lo que se aparta una escala de una unidad redonda y aún es esa unidad. */
const HOLGURA_UNIDAD = 0.02;

/** La distancia de un punto a una polilínea (x0 y0 x1 y1…). */
function distanciaATrazo(t: readonly number[], x: number, y: number): number {
  let min = Infinity;
  if (t.length === 2) return Math.hypot(t[0]! - x, t[1]! - y);
  for (let i = 0; i + 3 < t.length; i += 2) {
    const dx = t[i + 2]! - t[i]!;
    const dy = t[i + 3]! - t[i + 1]!;
    const l2 = dx * dx + dy * dy;
    const u = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - t[i]!) * dx + (y - t[i + 1]!) * dy) / l2));
    min = Math.min(min, Math.hypot(t[i]! + dx * u - x, t[i + 1]! + dy * u - y));
  }
  return min;
}

/** Lo de una página, calculado la primera vez que se pide. */
interface IndicePagina {
  lineas: Uint32Array;
  curvas: Uint32Array;
  textos: number[];
}

/** Los índices de los segmentos (x0 y0 x1 y1…) que tocan la caja. */
function segmentosEn(seg: Float64Array, c: Caja): Uint32Array {
  const out: number[] = [];
  for (let i = 0; i < seg.length; i += 4) {
    const x0 = seg[i]!;
    const y0 = seg[i + 1]!;
    const x1 = seg[i + 2]!;
    const y1 = seg[i + 3]!;
    if (Math.max(x0, x1) < c[0] || Math.min(x0, x1) > c[2]) continue;
    if (Math.max(y0, y1) < c[1] || Math.min(y0, y1) > c[3]) continue;
    out.push(i >> 2);
  }
  return Uint32Array.from(out);
}

const leerCad = (datos: ArrayBuffer): Dxf => {
  const bytes = new Uint8Array(datos);
  return esDwg(bytes) ? leerDwg(bytes) : leerDxf(bytes);
};

const danado = (e: unknown) =>
  new ErrorPdf('danado', e instanceof ErrorDxf || e instanceof Error ? e.message : String(e));

/** Las referencias de un dibujo, ya leídas, por su nombre en minúsculas. */
type Referencias = ReadonlyMap<string, Dxf>;

/** Cuántas referencias dentro de referencias se siguen (como `fundirXrefs`). */
const PROFUNDIDAD_XREF = 3;

/**
 * Abre un DWG o un DXF con sus referencias externas: `cargar` da los bytes de
 * cada una por su nombre («00-BASES»), o nada si no está. Las que faltan o no
 * se pueden leer se quedan sin dibujar, y `referenciasQueFaltan` las dice.
 */
export async function abrirCadConReferencias(
  datos: ArrayBuffer,
  cargar: CargarReferencia,
): Promise<DocCad> {
  if (datos.byteLength === 0) throw new ErrorPdf('vacio');
  let leido: Dxf;
  try {
    leido = leerCad(datos);
  } catch (e) {
    throw danado(e);
  }
  const refs = new Map<string, Dxf>();
  const pedidas = new Set<string>();
  let nivel = [leido];
  for (let p = 0; p < PROFUNDIDAD_XREF && nivel.length; p++) {
    const siguiente: Dxf[] = [];
    for (const d of nivel)
      for (const nombre of bloquesQueFaltan(d)) {
        const k = nombre.toLowerCase();
        if (pedidas.has(k)) continue;
        pedidas.add(k);
        try {
          const b = await cargar(nombre);
          if (!b || b.byteLength === 0) continue;
          const x = leerCad(b);
          refs.set(k, x);
          siguiente.push(x);
        } catch {
          // una referencia que no se puede leer es una que falta
        }
      }
    nivel = siguiente;
  }
  return montar(leido, refs);
}

/** Los nombres de las referencias externas que pide un dibujo (sin leerlas).
 *  Vacío si el dibujo no se puede leer. */
export function referenciasQuePide(datos: ArrayBuffer): string[] {
  try {
    return bloquesQueFaltan(leerCad(datos));
  } catch {
    return [];
  }
}

/** Abre un DWG o un DXF, sin sus referencias externas. Lanza `ErrorPdf('danado')`
 *  si no se puede leer. */
export function abrirCad(datos: ArrayBuffer): DocCad {
  if (datos.byteLength === 0) throw new ErrorPdf('vacio');
  let leido: Dxf;
  try {
    leido = leerCad(datos);
  } catch (e) {
    throw danado(e);
  }
  return montar(leido, new Map());
}

function montar(leido: Dxf, refs: Referencias): DocCad {
  let dibujo: DibujoCad;
  let plano: DibujoDxf;
  let faltan: string[];
  try {
    // Como el agente (`agente/planosCad`): cada referencia se funde una vez.
    const vistas = new Set<string>();
    const { dxf, xrefs } = fundirXrefs(leido, (nombre) => {
      const k = nombre.toLowerCase();
      if (vistas.has(k)) return null;
      vistas.add(k);
      return refs.get(k) ?? null;
    });
    faltan = xrefs.filter((x) => !x.cargada).map((x) => x.nombre);
    ({ dibujo, plano } = leerDibujo(dxf, xrefs, { trazos: true }));
  } catch (e) {
    throw danado(e);
  }
  if (!plano.extension)
    throw new ErrorPdf('danado', 'el dibujo no tiene nada en el espacio modelo');

  const paginas = paginasCad(dibujo);
  const indices = new Map<number, IndicePagina>();
  const imanes = new Map<number, Iman>();
  const enPagina = new Map<number, ElementoCad[]>();
  let porId: Map<string, ElementoCad> | null = null;
  const elemento = (id: string) =>
    (porId ??= new Map(dibujo.elementos.map((e) => [e.id, e]))).get(id);
  let capasOcultas: ReadonlySet<string> = new Set();
  // Un grupo es un par (capa efectiva, capa de la entidad del modelo): oculto si lo está alguna.
  const grupoOculto = new Uint8Array(plano.grupos.length / 2);
  const ocultar = (nombres: ReadonlySet<string>) => {
    capasOcultas = new Set(nombres);
    for (let g = 0; g < grupoOculto.length; g++) {
      const a = plano.capas[plano.grupos[2 * g]!]?.nombre ?? '';
      const b = plano.capas[plano.grupos[2 * g + 1]!]?.nombre ?? '';
      grupoOculto[g] = nombres.has(a) || nombres.has(b) ? 1 : 0;
    }
  };
  ocultar(new Set(plano.capas.filter((c) => c.oculta).map((c) => c.nombre)));

  const pagina = (n: number): PaginaCad => {
    const p = paginas[n - 1];
    if (!p) throw new ErrorPdf('danado', `el dibujo no tiene la hoja ${n}`);
    return p;
  };
  const indice = (p: PaginaCad): IndicePagina => {
    let i = indices.get(p.n);
    if (!i) {
      const c = p.caja;
      i = {
        lineas: segmentosEn(plano.lineas, c),
        curvas: segmentosEn(plano.curvas, c),
        textos: plano.textos.flatMap((t, k) =>
          t.x >= c[0] && t.x <= c[2] && t.y >= c[1] && t.y <= c[3] ? [k] : [],
        ),
      };
      indices.set(p.n, i);
    }
    return i;
  };

  const info = (p: PaginaCad): PaginaPdf => ({ vista: p.vista, rotacion: 0, userUnit: 1 });

  return {
    cad: true,
    paginas: paginas.length,
    async pagina(n) {
      return info(pagina(n));
    },
    async pintar(n, lienzo, region, escala, signal) {
      if (signal.aborted) throw new ErrorPdf('cancelado');
      const p = pagina(n);
      const idx = indice(p);
      const w = Math.max(1, Math.ceil((region[2] - region[0]) * escala));
      const h = Math.max(1, Math.ceil((region[3] - region[1]) * escala));
      lienzo.width = w;
      lienzo.height = h;
      const ctx = lienzo.getContext('2d');
      if (!ctx) return; // sin lienzo 2D (pruebas): nada que pintar
      // Del dibujo al lienzo: k px por unidad de dibujo, con la y hacia abajo.
      const k = p.f * escala;
      const ox = p.caja[0] + region[0] / p.f;
      const oy = p.caja[1] + region[3] / p.f;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = TINTA;
      ctx.fillStyle = TINTA;
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      const trazar = (seg: Float64Array, grupos: Uint32Array, cuales: Uint32Array) => {
        let enLote = 0;
        ctx.beginPath();
        for (const j of cuales) {
          if (grupoOculto[grupos[j]!]) continue;
          const i = j * 4;
          const x0 = (seg[i]! - ox) * k;
          const y0 = (oy - seg[i + 1]!) * k;
          const x1 = (seg[i + 2]! - ox) * k;
          const y1 = (oy - seg[i + 3]!) * k;
          if ((x0 < 0 && x1 < 0) || (x0 > w && x1 > w) || (y0 < 0 && y1 < 0) || (y0 > h && y1 > h))
            continue;
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          if (++enLote === POR_LOTE) {
            ctx.stroke();
            ctx.beginPath();
            enLote = 0;
          }
        }
        if (enLote) ctx.stroke();
      };
      trazar(plano.lineas, plano.grupoLineas, idx.lineas);
      trazar(plano.curvas, plano.grupoCurvas, idx.curvas);
      for (const j of idx.textos) {
        const t = plano.textos[j]!;
        if (grupoOculto[t.grupo]) continue;
        const px = t.altura * k;
        if (px < TEXTO_MIN_PX) continue;
        const x = (t.x - ox) * k;
        const y = (oy - t.y) * k;
        if (x < -w || x > 2 * w || y < -h || y > 2 * h) continue;
        ctx.save();
        ctx.translate(x, y);
        if (t.giro) ctx.rotate(-t.giro);
        ctx.font = `${px.toFixed(1)}px Arial, Helvetica, sans-serif`;
        ctx.textAlign = t.h === 1 ? 'center' : t.h === 2 ? 'right' : 'left';
        ctx.textBaseline =
          t.v === 3 ? 'top' : t.v === 2 ? 'middle' : t.v === 1 ? 'bottom' : 'alphabetic';
        t.texto.split('\n').forEach((linea, i) => ctx.fillText(linea, 0, i * px * 1.5));
        ctx.restore();
      }
    },
    async precargar() {
      // Todo el dibujo está ya en memoria.
    },
    async textos(n): Promise<TextoPdf[]> {
      const p = pagina(n);
      return indice(p).textos.flatMap((j) => {
        const t = plano.textos[j]!;
        if (grupoOculto[t.grupo] || !t.texto.trim()) return [];
        const [x, y] = aPagina(p, t.x, t.y);
        const alto = t.altura * p.f;
        // El ancho, a ojo: 0,6 de la altura por letra. Vale para saber qué texto cae dónde.
        const ancho = alto * 0.6 * t.texto.length;
        const x0 = t.h === 1 ? x - ancho / 2 : t.h === 2 ? x - ancho : x;
        return [
          {
            texto: t.texto,
            caja: [x0, y, x0 + ancho, y + alto] as Caja,
            tamano: alto,
            dir: [Math.cos(t.giro), Math.sin(t.giro)] as [number, number],
          },
        ];
      });
    },
    cerrar() {
      indices.clear();
      imanes.clear();
      enPagina.clear();
      porId = null;
    },

    capas(): CapaCad[] {
      return plano.capas
        .filter((c) => c.entidades > 0 || c.oculta)
        .map((c) => ({ nombre: c.nombre, oculta: c.oculta, entidades: c.entidades }));
    },
    ocultar,
    escalas() {
      if (!dibujo.unidades.seguro) return null;
      return paginas.map((p) => ({ mPorUnidad: mPorPunto(p.escalaN), n: p.escalaN }));
    },
    titulos: () => paginas.map((p) => p.titulo),
    unidades: () => ({
      unidad: dibujo.unidades.unidad,
      motivo: dibujo.unidades.motivo,
      seguro: dibujo.unidades.seguro,
    }),
    avisos: () => [...dibujo.avisos],
    referenciasQueFaltan: () => [...faltan],
    hojaEn: (x, y) => dibujo.hojas.find((h) => dentroDeCaja(h.caja, x, y))?.n ?? 0,
    marcas(ids): MarcaCad[] {
      const por = new Map<number, MarcaCad>();
      for (const id of ids) {
        // Un rótulo contado: su punto, en la hoja que lo contiene.
        const r = posicionRotulo(id);
        const e: ElementoCad | undefined = r
          ? {
              id,
              clase: 'INSERT',
              capa: '',
              x: r[0],
              y: r[1],
              caja: [r[0], r[1], r[0], r[1]],
              nivel: 0,
              contenedor: '',
              hoja: dibujo.hojas.find((h) => dentroDeCaja(h.caja, r[0], r[1]))?.n ?? 0,
            }
          : elemento(id);
        if (!e) continue;
        // Sin hojas hay una sola página; lo que cae fuera de todas va a la primera.
        const p = paginas[Math.max(0, (dibujo.hojas.length ? e.hoja : 1) - 1)] ?? paginas[0]!;
        let m = por.get(p.n);
        if (!m) {
          m = {
            pagina: p.n,
            trazos: [],
            puntos: [],
            caja: [Infinity, Infinity, -Infinity, -Infinity],
          };
          por.set(p.n, m);
        }
        const a = aPagina(p, e.caja[0], e.caja[1]);
        const b = aPagina(p, e.caja[2], e.caja[3]);
        m.caja = [
          Math.min(m.caja[0], a[0]),
          Math.min(m.caja[1], a[1]),
          Math.max(m.caja[2], b[0]),
          Math.max(m.caja[3], b[1]),
        ];
        if (e.clase === 'INSERT' || !e.trazo) m.puntos.push(aPagina(p, e.x, e.y));
        else {
          const t: Punto[] = [];
          for (let i = 0; i < e.trazo.length; i += 2)
            t.push(aPagina(p, e.trazo[i]!, e.trazo[i + 1]!));
          m.trazos.push(t);
        }
      }
      return [...por.values()].sort((x, y) => x.pagina - y.pagina);
    },

    iman(n, q, radio) {
      const p = paginas[n - 1];
      if (!p) return null;
      let im = imanes.get(n);
      if (!im) imanes.set(n, (im = crearIman(plano, p.caja, indice(p))));
      const [x, y] = aDibujo(p, q);
      const r = im(x, y, radio / p.f, grupoOculto);
      return r ? { p: aPagina(p, r.x, r.y), tipo: r.tipo } : null;
    },
    elementoEn(n, q, radio): ElegidoCad | null {
      const p = paginas[n - 1];
      if (!p) return null;
      const c = p.caja;
      let lista = enPagina.get(n);
      if (!lista) {
        lista = dibujo.elementos.filter(
          (e) => e.caja[2] >= c[0] && e.caja[0] <= c[2] && e.caja[3] >= c[1] && e.caja[1] <= c[3],
        );
        enPagina.set(n, lista);
      }
      const [x, y] = aDibujo(p, q);
      const r = radio / p.f;
      const lado = SIMBOLO_MAX * Math.max(c[2] - c[0], c[3] - c[1]);
      const esSimbolo = (e: ElementoCad) =>
        e.clase === 'INSERT' && Math.max(e.caja[2] - e.caja[0], e.caja[3] - e.caja[1]) <= lado;
      let trazo: ElementoCad | null = null;
      let dTrazo = r;
      let simbolo: ElementoCad | null = null;
      let aSimbolo = Infinity;
      for (const e of lista) {
        const b = e.caja;
        if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
        if (capasOcultas.has(e.capa)) continue;
        if (e.clase === 'INSERT') {
          if (!esSimbolo(e)) continue;
          // Hay que pinchar dentro de su caja; si en pantalla es más pequeño que el
          // radio (de lejos es un punto), basta con pinchar cerca.
          const holgura = Math.max(b[2] - b[0], b[3] - b[1]) < 2 * r ? r : 0;
          if (x < b[0] - holgura || x > b[2] + holgura || y < b[1] - holgura || y > b[3] + holgura)
            continue;
          const a = (b[2] - b[0]) * (b[3] - b[1]);
          if (a < aSimbolo) {
            simbolo = e;
            aSimbolo = a;
          }
        } else if (e.trazo) {
          const d = distanciaATrazo(e.trazo, x, y);
          // El borde de un sombreado suele ser el de su recinto: a igual distancia, el recinto.
          if (e.clase === 'SOMBREADO' ? d < dTrazo : d <= dTrazo) {
            trazo = e;
            dTrazo = d;
          }
        }
      }
      // Lejos de toda línea, dentro de un sombreado: el sombreado (el más pequeño que lo tenga).
      if (!simbolo && !trazo) {
        let aSombreado = Infinity;
        for (const e of lista) {
          if (e.clase !== 'SOMBREADO' || !e.pts || capasOcultas.has(e.capa)) continue;
          const b = e.caja;
          if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
          if (dentroDePoligono(e.pts, x, y) && (e.area ?? Infinity) < aSombreado) {
            trazo = e;
            aSombreado = e.area ?? Infinity;
          }
        }
      }
      // Lo que está dentro de un símbolo es el símbolo: el más exterior que lo
      // contenga (una silla de un conjunto de mesa y sillas es el conjunto).
      const exterior = (e: ElementoCad): ElementoCad => {
        const partes = e.id.split('/');
        for (let i = 1; i < partes.length; i++) {
          const a = elemento(partes.slice(0, i).join('/'));
          if (a && esSimbolo(a)) return a;
        }
        return e;
      };
      // Un símbolo gana a la línea que pasa por él: un enchufe se dibuja sobre el
      // muro, y quien lo pincha quiere el enchufe. El muro se pincha en otro tramo.
      const hit = simbolo ? exterior(simbolo) : trazo ? exterior(trazo) : null;
      if (!hit) return null;
      const conSombreados =
        hit.clase !== 'INSERT' && lista.some((e) => e.clase === 'SOMBREADO' && e.capa === hit.capa);
      return {
        id: hit.id,
        clase: hit.clase === 'INSERT' ? 'bloque' : 'trazo',
        ...(hit.clase === 'SOMBREADO' ? { sombreado: true, ...(hit.patron ? { patron: hit.patron } : {}) } : {}),
        ...(conSombreados ? { capaConSombreados: true } : {}),
        ...(hit.bloque !== undefined ? { bloque: hit.bloque } : {}),
        capa: hit.capa,
        cerrada: hit.clase !== 'INSERT' && !!hit.cerrada,
        contenedor: hit.contenedor,
      };
    },
    hoja: (n) => (dibujo.hojas.length && paginas[n - 1] ? n : null),
    desplazamientoZonas(cajas, de, a) {
      if (!dibujo.hojas.length) return null;
      const r = desplazamientoEntreHojas(dibujo, cajas, de, a);
      if (!r.ok || r.como === 'dado') return null;
      // Una hoja de otro tamaño (la leyenda): si alguna cae fuera, no se copian.
      const h = dibujo.hojas.find((x) => x.n === a)!.caja;
      const cabe = cajas.every((c) => {
        const x = (c[0] + c[2]) / 2 + r.d[0];
        const y = (c[1] + c[3]) / 2 + r.d[1];
        return x >= h[0] && x <= h[2] && y >= h[1] && y <= h[3];
      });
      return cabe ? { d: r.d, como: r.como, otras: r.otras.length } : null;
    },
    cajaPagina(n, caja) {
      const p = pagina(n);
      const a = aPagina(p, caja[0], caja[1]);
      const b = aPagina(p, caja[2], caja[3]);
      return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    },
    cajaDibujo(n, a, b) {
      const p = pagina(n);
      const [x0, y0] = aDibujo(p, a);
      const [x1, y1] = aDibujo(p, b);
      return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    },
    unidadDe(n, mPorUnidad) {
      // Metros por punto × puntos por unidad de dibujo = metros por unidad de dibujo.
      const k = mPorUnidad * pagina(n).f;
      return (
        UNIDADES_DIBUJO.find((u) => Math.abs(k / A_METROS[u] - 1) <= HOLGURA_UNIDAD) ?? null
      );
    },
    medir(consulta, desglose, unidades) {
      const d: DibujoCad = unidades
        ? {
            ...dibujo,
            unidades: {
              unidad: unidades,
              aMetros: A_METROS[unidades],
              motivo: 'por la escala de la página',
              seguro: true,
            },
          }
        : dibujo;
      const m = medir(d, { ...consulta, max: Number.MAX_SAFE_INTEGER });
      const des =
        desglose === 'elemento' && m.elementos > TOPES_CAD.lineasPorMedicion ? 'total' : desglose;
      return {
        que: m.que,
        cantidad: m.cantidad,
        elementos: m.elementos,
        desglose: des,
        partes: partesDe(m, des),
        ids: m.items.slice(0, TOPE_MARCAS).map((i) => i.id),
        unidades: d.unidades.unidad,
        ...(unidades ? { unidadesDadas: true as const } : {}),
        enBloques: {
          elementos: m.enBloques.reduce((s, r) => s + r.elementos, 0),
          nombres: m.enBloques.map((r) => r.nombre),
        },
        noCuadran: m.items.filter((i) => i.noCuadra).length,
      };
    },
  };
}
