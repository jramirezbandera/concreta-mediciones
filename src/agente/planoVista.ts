/* ===========================================================================
   agente/planoVista — una imagen del plano con lo medido marcado (Node).
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §8, `plano_vista`, D3)

   El agente mide con consultas y comprueba con números; pero hay errores que
   solo se ven: contar el símbolo de la leyenda, un recinto que es el contorno
   de la planta, una capa que trae lo de otra hoja. Esta vista pinta:

     · el dibujo, en gris (los segmentos y las cuerdas de las curvas);
     · sus rótulos, con una letra de mapa de bits (sin girar: los que no van
       en horizontal no se escriben);
     · lo que da la consulta, en color: los recintos rellenos, los trazos
       gruesos y un anillo en cada símbolo;
     · una leyenda con lo que se ha medido y cuánto da.

   El encuadre es una hoja, una zona o, si no se dice, donde cae lo marcado.
   Ningún número se lee de la imagen: sirve para mirar, no para medir.
   =========================================================================== */
import { describirConsulta, type Caja, type Consulta } from '../core/cadConsulta';
import type { DibujoCad, ElementoCad } from '../core/cadDibujo';
import { idsDeItems, medir } from '../core/cadMedir';
import { fmtNum } from '../core/money';
import { UNIDAD_QUE } from '../core/planMedicion';
import type { DibujoDxf } from '../vendor/cad/dxf/aplanar';
import { Lienzo, anchoTexto, type Color } from './lienzo';

export const ANCHO_VISTA = { defecto: 1600, min: 400, max: 2400 } as const;

const TINTA: Color = [118, 122, 130];
const ZONA: Color = [37, 99, 235];
const ROTULO: Color = [70, 86, 150];
const MARCA: Color = [225, 29, 72];
const NEGRO: Color = [20, 24, 32];
const BLANCO: Color = [255, 255, 255];

/** Textos que se escriben como mucho. */
const TOPE_TEXTOS = 4000;

export interface OpcionesVista {
  /** Encuadrar esta hoja. */
  hoja?: number;
  /** O este rectángulo, en coordenadas del dibujo. */
  vista?: Caja;
  /** Lo que se marca. Sin ella, solo el dibujo. */
  consulta?: Consulta;
  /** El ancho de la imagen, en píxeles. */
  ancho?: number;
  /** Las zonas que se pintan (con su nombre), en coordenadas del dibujo. */
  zonas?: readonly { nombre: string; hoja: number; caja: Caja }[];
}

export type Vista =
  | {
      ok: true;
      png: Buffer;
      ancho: number;
      alto: number;
      /** Lo que se ve, en coordenadas del dibujo. */
      caja: Caja;
      /** La hoja encuadrada, si es una. */
      hoja?: number;
      /** Píxeles por unidad de dibujo. */
      pxPorUnidad: number;
      /** Con consulta: lo que da y cuánto de ello cae en la imagen. */
      medido?: {
        mide: string;
        cantidad: number;
        unidad: string;
        elementos: number;
        enLaVista: number;
        fueraDeLaVista: number;
      };
      avisos: string[];
    }
  | { ok: false; mensaje: string };

const crecer = (c: Caja, f: number): Caja => {
  const mx = (c[2] - c[0]) * f || 1;
  const my = (c[3] - c[1]) * f || 1;
  return [c[0] - mx, c[1] - my, c[2] + mx, c[3] + my];
};

const tocan = (a: Caja, b: Caja) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export function vistaDePlano(dibujo: DibujoCad, plano: DibujoDxf, o: OpcionesVista = {}): Vista {
  const avisos: string[] = [];

  // Lo medido: todos los elementos, no los 60 que lista `medir`.
  let marcados: ElementoCad[] = [];
  let medida: ReturnType<typeof medir> | null = null;
  if (o.consulta) {
    medida = medir(dibujo, { ...o.consulta, max: Number.MAX_SAFE_INTEGER });
    const ids = new Set(idsDeItems(medida.items));
    marcados = dibujo.elementos.filter((e) => ids.has(e.id));
    avisos.push(...medida.avisos);
  }

  // El encuadre.
  let caja: Caja | null = null;
  let hoja: number | undefined;
  if (o.vista) caja = o.vista;
  else if (o.hoja !== undefined) {
    const h = dibujo.hojas.find((x) => x.n === o.hoja);
    if (!h)
      return {
        ok: false,
        mensaje: `el dibujo no tiene hoja ${o.hoja} (tiene ${dibujo.hojas.length}: míralas con plano_inventario)`,
      };
    caja = h.caja;
    hoja = h.n;
  } else if (marcados.length) {
    const hojas = new Set(marcados.map((e) => e.hoja));
    const unica = hojas.size === 1 ? dibujo.hojas.find((x) => x.n === [...hojas][0]) : undefined;
    if (unica) {
      caja = unica.caja;
      hoja = unica.n;
    } else {
      const c: Caja = [Infinity, Infinity, -Infinity, -Infinity];
      for (const e of marcados) {
        c[0] = Math.min(c[0], e.caja[0]);
        c[1] = Math.min(c[1], e.caja[1]);
        c[2] = Math.max(c[2], e.caja[2]);
        c[3] = Math.max(c[3], e.caja[3]);
      }
      caja = crecer(c, 0.06);
      if (hojas.size > 1)
        avisos.push(
          `Lo marcado está en ${hojas.size} hojas: la imagen las coge todas y se ve pequeño. Pide una con «verHoja».`,
        );
    }
  } else if (dibujo.hojas.length) {
    caja = dibujo.hojas[0]!.caja;
    hoja = dibujo.hojas[0]!.n;
    if (dibujo.hojas.length > 1 && !o.consulta)
      avisos.push(
        `El dibujo tiene ${dibujo.hojas.length} hojas: se enseña la 1. Pide otra con «verHoja».`,
      );
  } else caja = plano.extension;
  if (!caja || !(caja[2] > caja[0]) || !(caja[3] > caja[1]))
    return { ok: false, mensaje: 'no hay nada que enseñar: el dibujo o la zona están vacíos' };
  if (o.consulta && !marcados.length)
    avisos.push('La consulta no encuentra nada: la imagen es solo el dibujo.');

  // El lienzo: el ancho pedido, y el alto que toque (sin pasarse).
  const pedido = Math.round(
    Math.min(ANCHO_VISTA.max, Math.max(ANCHO_VISTA.min, o.ancho ?? ANCHO_VISTA.defecto)),
  );
  const dx = caja[2] - caja[0];
  const dy = caja[3] - caja[1];
  const s = Math.min(pedido / dx, ANCHO_VISTA.max / dy);
  const ancho = Math.max(1, Math.round(dx * s));
  const alto = Math.max(1, Math.round(dy * s));
  const l = new Lienzo(ancho, alto);
  const X = (x: number) => (x - caja[0]) * s;
  const Y = (y: number) => (caja[3] - y) * s;

  // El dibujo. Las capas apagadas no se pintan.
  const oculto = (grupo: number) => plano.capas[plano.grupos[2 * grupo]!]?.oculta === true;
  const segmentos = (v: Float64Array, grupos: Uint32Array) => {
    for (let i = 0, k = 0; i + 3 < v.length; i += 4, k++) {
      const x0 = v[i]!;
      const y0 = v[i + 1]!;
      const x1 = v[i + 2]!;
      const y1 = v[i + 3]!;
      if (
        Math.max(x0, x1) < caja[0] ||
        Math.min(x0, x1) > caja[2] ||
        Math.max(y0, y1) < caja[1] ||
        Math.min(y0, y1) > caja[3]
      )
        continue;
      if (oculto(grupos[k]!)) continue;
      l.linea(X(x0), Y(y0), X(x1), Y(y1), TINTA, 0.9);
    }
  };
  segmentos(plano.lineas, plano.grupoLineas);
  segmentos(plano.curvas, plano.grupoCurvas);

  // Los rótulos que se leen (de al menos 6 píxeles de alto y en horizontal).
  let escritos = 0;
  for (const t of plano.textos) {
    if (escritos >= TOPE_TEXTOS) break;
    if (t.x < caja[0] || t.x > caja[2] || t.y < caja[1] || t.y > caja[3]) continue;
    const alturaPx = t.altura * s;
    if (alturaPx < 6 || Math.abs(Math.sin(t.giro)) > 0.3 || oculto(t.grupo)) continue;
    const e = Math.max(1, Math.floor(alturaPx / 7));
    const w = anchoTexto(t.texto, e);
    const x = X(t.x) - (t.h === 1 ? w / 2 : t.h === 2 ? w : 0);
    const y = Y(t.y) - (t.v === 3 ? 0 : t.v === 2 ? 3.5 * e : 7 * e);
    l.texto(x, y, t.texto, ROTULO, e);
    escritos++;
  }

  // Las zonas: el contorno, a trazos, y su nombre.
  for (const z of o.zonas ?? []) {
    if (hoja !== undefined && z.hoja > 0 && z.hoja !== hoja) continue;
    if (!tocan(z.caja, caja)) continue;
    const x0 = X(z.caja[0]);
    const y0 = Y(z.caja[3]);
    const x1 = X(z.caja[2]);
    const y1 = Y(z.caja[1]);
    const lado = (ax: number, ay: number, bx: number, by: number) => {
      const largo = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d < largo; d += 14) {
        const t0 = d / largo;
        const t1 = Math.min(1, (d + 8) / largo);
        l.lineaGruesa(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, ZONA, 2);
      }
    };
    lado(x0, y0, x1, y0);
    lado(x1, y0, x1, y1);
    lado(x1, y1, x0, y1);
    lado(x0, y1, x0, y0);
    // El nombre, arriba a la derecha de la zona: arriba a la izquierda va la leyenda.
    const e = ancho >= 1200 ? 2 : 1;
    const tx = Math.min(ancho - 2, x1 - 4) - anchoTexto(z.nombre, e);
    const ty = Math.max(2, y0 + 4);
    l.caja(tx - 2, ty - 2, tx + anchoTexto(z.nombre, e) + 2, ty + 7 * e + 2, BLANCO, 0.85);
    l.texto(tx, ty, z.nombre, ZONA, e);
  }

  // Lo medido.
  const vistos = new Set<string>();
  const que = o.consulta?.que;
  for (const e of marcados) {
    if (!tocan(e.caja, caja)) continue;
    vistos.add(e.id);
    if (e.clase === 'INSERT' || !e.trazo || e.trazo.length < 4) {
      const r = Math.max(
        7,
        Math.min(22, (Math.max(e.caja[2] - e.caja[0], e.caja[3] - e.caja[1]) * s) / 2 + 4),
      );
      l.anillo(X(e.x), Y(e.y), r, MARCA, 2.5);
      l.disco(X(e.x), Y(e.y), 2, MARCA);
      continue;
    }
    const px: number[] = [];
    for (let i = 0; i + 1 < e.trazo.length; i += 2) px.push(X(e.trazo[i]!), Y(e.trazo[i + 1]!));
    if (que === 'area' && e.cerrada) l.poligono(px, MARCA, 0.22);
    for (let i = 0; i + 3 < px.length; i += 2)
      l.lineaGruesa(px[i]!, px[i + 1]!, px[i + 2]!, px[i + 3]!, MARCA, 3);
  }

  // La leyenda, arriba a la izquierda.
  let medido: Extract<Vista, { ok: true }>['medido'];
  if (o.consulta && medida) {
    const unidad = UNIDAD_QUE[medida.que];
    // Por elementos medidos: un grupo (`grupo`) es uno aunque marque varios bloques.
    const enLaVista = medida.items.filter((i) => (i.miembros ?? [i.id]).some((id) => vistos.has(id))).length;
    medido = {
      mide: describirConsulta(o.consulta),
      cantidad: medida.cantidad,
      unidad,
      elementos: medida.elementos,
      enLaVista,
      fueraDeLaVista: medida.items.length - enLaVista,
    };
    const cifra = medida.que === 'recuento' ? String(medida.cantidad) : fmtNum(medida.cantidad);
    const texto = `${medido.mide} = ${cifra} ${unidad}${
      medido.fueraDeLaVista ? ` (${enLaVista} EN LA IMAGEN)` : ''
    }`.replace(/·/g, '-');
    const e = ancho >= 1200 ? 2 : 1;
    const w = Math.min(ancho - 8, anchoTexto(texto, e) + 16 + 14 * e);
    l.caja(4, 4, 4 + w, 4 + 7 * e + 12, BLANCO, 0.92);
    l.caja(10, 10, 10 + 7 * e, 10 + 7 * e, MARCA);
    l.texto(10 + 7 * e + 8, 10, texto, NEGRO, e);
  }

  return {
    ok: true,
    png: l.png(),
    ancho,
    alto,
    caja,
    ...(hoja !== undefined ? { hoja } : {}),
    pxPorUnidad: Math.round(s * 1000) / 1000,
    ...(medido ? { medido } : {}),
    avisos,
  };
}
