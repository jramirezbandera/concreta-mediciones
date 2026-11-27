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
   · Las referencias externas no se cargan: en el navegador solo está el
     fichero adjunto. Se avisa de las que faltan.
   =========================================================================== */
import { fundirXrefs, leerDibujo, type DibujoCad, type ElementoCad } from '../../core/cadDibujo';
import { aPagina, mPorPunto, paginasCad, type PaginaCad } from '../../core/cadPagina';
import type { Caja } from '../../core/planoGeom';
import type { Punto } from '../../core/types';
import { esDwg, leerDwg } from '../../vendor/cad/dwg/lector';
import type { DibujoDxf } from '../../vendor/cad/dxf/aplanar';
import { ErrorDxf, leerDxf } from '../../vendor/cad/dxf/lector';
import type { CapaCad, DocCad, MarcaCad } from './cadTipos';
import { ErrorPdf, type PaginaPdf, type TextoPdf } from './pdfTipos';

const TINTA = '#1f2933';
/** Un texto de menos píxeles de alto no se lee: no se pinta. */
const TEXTO_MIN_PX = 3;
/** Segmentos por trazo de lienzo: muchos `stroke()` pequeños van más deprisa que uno enorme. */
const POR_LOTE = 4000;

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

/** Abre un DWG o un DXF. Lanza `ErrorPdf('danado')` si no se puede leer. */
export function abrirCad(datos: ArrayBuffer): DocCad {
  if (datos.byteLength === 0) throw new ErrorPdf('vacio');
  let dibujo: DibujoCad;
  let plano: DibujoDxf;
  try {
    const bytes = new Uint8Array(datos);
    const leido = esDwg(bytes) ? leerDwg(bytes) : leerDxf(bytes);
    const { dxf, xrefs } = fundirXrefs(leido, () => null);
    ({ dibujo, plano } = leerDibujo(dxf, xrefs, { trazos: true }));
  } catch (e) {
    throw new ErrorPdf(
      'danado',
      e instanceof ErrorDxf || e instanceof Error ? e.message : String(e),
    );
  }
  if (!plano.extension)
    throw new ErrorPdf('danado', 'el dibujo no tiene nada en el espacio modelo');

  const paginas = paginasCad(dibujo);
  const indices = new Map<number, IndicePagina>();
  let porId: Map<string, ElementoCad> | null = null;
  // Un grupo es un par (capa efectiva, capa de la entidad del modelo): oculto si lo está alguna.
  const grupoOculto = new Uint8Array(plano.grupos.length / 2);
  const ocultar = (nombres: ReadonlySet<string>) => {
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
    marcas(ids): MarcaCad[] {
      porId ??= new Map(dibujo.elementos.map((e) => [e.id, e]));
      const por = new Map<number, MarcaCad>();
      for (const id of ids) {
        const e = porId.get(id);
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
  };
}
