/* ===========================================================================
   core/cadMedir — contar y medir sobre un `DibujoCad`.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md §5 y §8, B1)

   Tres lecturas, puras:

   · `inventario`: qué hay en el dibujo (hojas, capas, bloques), para decidir
     qué medir;
   · `medir`: una consulta (recuento, longitud, área o perímetro, por capa,
     bloque, hoja y zona) y su resultado, elemento a elemento;
   · `buscarTextos`: los textos con su posición.

   Las cantidades salen en metros, metros cuadrados o unidades, redondeadas a
   dos decimales como las líneas de medición: el total es la suma de lo
   redondeado, para que cuadre con las líneas que se escriban.

   Por defecto solo cuenta lo que está en el espacio modelo o en una referencia
   externa. Lo de dentro de otros bloques (el dibujo de un símbolo, la leyenda,
   una planta pegada como bloque) se da aparte, en `enBloques`, y entra si se
   pide con `contenedores`.
   =========================================================================== */
import {
  ESPESOR_EJE,
  HUECO_CINTA,
  RADIO_ROTULO,
  centimetros,
  patron,
  type Caja,
  type Consulta,
  type QueMedir,
} from './cadConsulta';
import { ejesDeTabiques, type Cara } from './cadEjes';
import { dentroDeCaja, dentroDePoligono, type DibujoCad, type ElementoCad } from './cadDibujo';

const r2 = (x: number) => Math.round(x * 100) / 100;
const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export { patron };
const alguno = (ps: readonly string[] | undefined): ((n: string) => boolean) | null => {
  if (!ps?.length) return null;
  const fs = ps.map(patron);
  return (n) => fs.some((f) => f(n));
};

/** ¿Un nombre de bloque que no dice qué es? Pegado («A$C…») o anónimo («*U…»). */
export const sinNombre = (bloque: string) => /^A\$C/i.test(bloque) || bloque.startsWith('*');

/* ---- medir -------------------------------------------------------------- */

export { QUE_MEDIR, type Consulta, type QueMedir } from './cadConsulta';

export interface ItemMedido {
  id: string;
  hoja: number;
  x: number;
  y: number;
  capa: string;
  valor: number;
  bloque?: string;
  /** Área o perímetro: el texto de dentro del recinto («DORMITORIO»). */
  nombre?: string;
  /** Área: la superficie escrita dentro del recinto, y si no cuadra con la medida. */
  escrito?: number;
  noCuadra?: boolean;
  /** Recuento: los atributos del bloque. */
  atributos?: Record<string, string>;
  /** [v18] Con `rotulo`: el que lleva al lado ('' = ninguno cerca). */
  rotulo?: string;
  /** Recuento con `grupo`: el item es un grupo (está en su centro) y estos son
   *  los ids de los bloques que lo forman; `id` es el del primero. Con `eje`:
   *  las dos caras del tabique. */
  miembros?: string[];
  /** Con `eje`: el espesor del tabique, m. */
  espesor?: number;
}

/** Los ids de los elementos del dibujo que hay detrás de unos items (los de cada grupo). */
export const idsDeItems = (items: readonly ItemMedido[]): string[] =>
  items.flatMap((i) => i.miembros ?? [i.id]);

export interface Reparto {
  nombre: string;
  cantidad: number;
  elementos: number;
}

export interface Medida {
  que: QueMedir;
  unidad: 'ud' | 'm' | 'm2';
  cantidad: number;
  elementos: number;
  porHoja: { hoja: number; titulo: string; cantidad: number; elementos: number }[];
  /** Por capa (longitud, área, perímetro) o por bloque (recuento). */
  reparto: Reparto[];
  items: ItemMedido[];
  /** Cuántos no caben en `items`. */
  sinListar: number;
  /** Recuento con `agrupar`: cuántos grupos hay de cada tamaño. */
  grupos?: { de: number; grupos: number }[];
  /** Lo que casa con la consulta pero está dentro de un bloque: NO está contado. */
  enBloques: Reparto[];
  /** [v18] Con `rotulo`: el reparto por el rótulo de cada elemento ('' = sin rótulo). */
  porRotulo?: Reparto[];
  /** Con `eje`: el reparto por espesor («10 cm»), de más a menos. Sin el filtro de
   *  `espesor`: es lo que hay para elegir. */
  porEspesor?: (Reparto & { espesor: number })[];
  avisos: string[];
}

const TOLERANCIA_ESCRITO = 0.02;

/** El nombre y la superficie escritos dentro de un recinto. */
function rotulo(d: DibujoCad, e: ElementoCad): { nombre?: string; escrito?: number } {
  if (!e.pts) return {};
  const dentro = d.textos.filter(
    (t) => dentroDeCaja(e.caja, t.x, t.y) && dentroDePoligono(e.pts!, t.x, t.y),
  );
  const nombres = dentro
    .filter((t) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(t.texto) && !/\bm\s?[2²]\b/i.test(t.texto))
    .sort((a, b) => b.altura - a.altura)
    .map((t) => t.texto);
  const sup = dentro
    .map((t) => /^(?:[^\d]*?)(\d{1,5}[.,]\d{1,2})\s*m\s?[2²]?\.?$/i.exec(t.texto))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => Number(m[1]!.replace(',', '.')));
  return {
    ...(nombres.length
      ? { nombre: [...new Set(nombres)].slice(0, 2).join(' / ').slice(0, 80) }
      : {}),
    // Con varias superficies escritas dentro, no se sabe cuál es la suya.
    ...(sup.length === 1 ? { escrito: sup[0]! } : {}),
  };
}

/** Grupos de puntos a menos de `dist` (encadenados): los índices de cada uno. */
function agrupar(ps: readonly { x: number; y: number }[], dist: number): number[][] {
  const padre = ps.map((_, i) => i);
  const raiz = (i: number): number => {
    while (padre[i] !== i) {
      padre[i] = padre[padre[i]!]!;
      i = padre[i]!;
    }
    return i;
  };
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++)
      if (Math.hypot(ps[i]!.x - ps[j]!.x, ps[i]!.y - ps[j]!.y) <= dist) padre[raiz(i)] = raiz(j);
  const por = new Map<number, number[]>();
  for (let i = 0; i < ps.length; i++) {
    const r = raiz(i);
    por.set(r, [...(por.get(r) ?? []), i]);
  }
  return [...por.values()];
}

/** Cuántos grupos hay de cada tamaño. */
function porTamano(grupos: readonly number[][]): { de: number; grupos: number }[] {
  const porTam = new Map<number, number>();
  for (const g of grupos) porTam.set(g.length, (porTam.get(g.length) ?? 0) + 1);
  return [...porTam.entries()].sort((a, b) => a[0] - b[0]).map(([de, n]) => ({ de, grupos: n }));
}

const TOPE_AGRUPAR = 5000;

/* ---- los rótulos contados ------------------------------------------------ */

/** El id de un rótulo contado: su posición, que no cambia aunque falte una
 *  referencia externa (el orden de los textos sí). */
export const idRotulo = (x: number, y: number) => `texto:${x.toFixed(3)},${y.toFixed(3)}`;

/** Un rótulo contado, como un elemento más (un punto). */
function elementoDeRotulo(x: number, y: number, hoja: number, capa: string, texto: string): ElementoCad {
  return {
    id: idRotulo(x, y),
    clase: 'INSERT',
    capa,
    x,
    y,
    caja: [x, y, x, y],
    nivel: 0,
    contenedor: '',
    hoja,
    bloque: texto,
  };
}

/** Dónde está el rótulo de un id de rótulo, o `null` si no lo es. */
export function posicionRotulo(id: string): [number, number] | null {
  const m = /^texto:(-?[\d.]+),(-?[\d.]+)$/.exec(id);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Los elementos de unos ids: los del dibujo y los rótulos contados (con su texto, si sigue ahí). */
export function elementosDeIds(d: DibujoCad, ids: ReadonlySet<string>): ElementoCad[] {
  const out = d.elementos.filter((e) => ids.has(e.id));
  for (const id of ids) {
    const p = posicionRotulo(id);
    if (!p) continue;
    const t = d.textos.find((x) => Math.abs(x.x - p[0]) < 5e-4 && Math.abs(x.y - p[1]) < 5e-4);
    out.push(elementoDeRotulo(p[0], p[1], t?.hoja ?? 0, t?.capa ?? '', t?.texto.trim() ?? ''));
  }
  return out;
}

export function medir(d: DibujoCad, q: Consulta): Medida {
  const k = d.unidades.aMetros;
  const enCapa = alguno(q.capa);
  const esBloque = alguno(q.bloque);
  const cont = q.contenedores === 'todos' ? () => true : (alguno(q.contenedores) ?? (() => false));
  const avisos: string[] = [];
  if (q.hoja?.some((h) => !d.hojas.some((x) => x.n === h)))
    avisos.push(`El dibujo tiene ${d.hojas.length} hojas: alguna de las pedidas no existe.`);
  if (q.que !== 'recuento' && q.bloque?.length)
    avisos.push('«bloque» solo vale para el recuento: no se ha usado.');
  if (!d.unidades.seguro)
    avisos.push(
      `Las unidades del dibujo (${d.unidades.unidad}) son ${d.unidades.motivo}: confírmalas con el técnico.`,
    );

  // Los sombreados solo cuentan si se piden, y solo como superficie.
  const conSombreados = !!q.sombreados && (q.que === 'area' || q.que === 'perimetro');
  const dePatron = alguno(q.patron);
  if (q.sombreados && !conSombreados)
    avisos.push('«sombreados» solo vale para el área y el perímetro: no se ha usado.');
  const valor = (e: ElementoCad): number | null => {
    if (q.que === 'recuento') return e.clase === 'INSERT' ? 1 : null;
    if (e.clase === 'INSERT') return null;
    if (e.clase === 'SOMBREADO' ? !conSombreados : conSombreados && q.sombreados === 'solo')
      return null;
    if (q.que === 'longitud') return e.longitud === undefined ? null : e.longitud * k;
    if (!e.cerrada) return null;
    if (q.que === 'perimetro') return e.longitud === undefined ? null : e.longitud * k;
    return e.area === undefined ? null : e.area * k * k;
  };

  // Recuento de rótulos: cada texto que casa es un elemento más, con su texto
  // por nombre (como un bloque) y un id que no es de ningún elemento del dibujo.
  const esTexto = q.que === 'recuento' && q.texto?.length ? alguno(q.texto) : null;
  const fuente: readonly ElementoCad[] = esTexto
    ? d.textos.flatMap((t) =>
        esTexto(t.texto.trim()) ? [elementoDeRotulo(t.x, t.y, t.hoja, t.capa, t.texto.trim())] : [],
      )
    : d.elementos;
  const sueltos: { e: ElementoCad; v: number }[] = [];
  const aparte = new Map<string, Reparto>();
  for (const e of fuente) {
    const bruto = valor(e);
    if (bruto === null) continue;
    if (enCapa && !enCapa(e.capa)) continue;
    if (q.que === 'recuento' && esBloque && !esBloque(e.bloque ?? '')) continue;
    if (dePatron && e.clase === 'SOMBREADO' && !dePatron(e.patron ?? '')) continue;
    if (q.hoja?.length && !q.hoja.includes(e.hoja)) continue;
    if (q.dentro && !dentroDeCaja(q.dentro, e.x, e.y)) continue;
    if (q.fuera?.some((c) => dentroDeCaja(c, e.x, e.y))) continue;
    if (
      q.que === 'area' &&
      ((q.areaMin !== undefined && bruto < q.areaMin) ||
        (q.areaMax !== undefined && bruto > q.areaMax))
    )
      continue;
    const v = q.que === 'recuento' ? 1 : r2(bruto);
    if (e.contenedor && !cont(e.contenedor)) {
      const a = aparte.get(e.contenedor) ?? { nombre: e.contenedor, cantidad: 0, elementos: 0 };
      a.cantidad = r2(a.cantidad + v);
      a.elementos++;
      aparte.set(e.contenedor, a);
      continue;
    }
    sueltos.push({ e, v });
  }

  // Con los sombreados y lo demás, el sombreado que rellena un recinto que ya
  // cuenta (el mismo contorno) no se cuenta otra vez.
  let repetidos = 0;
  if (conSombreados && q.sombreados === 'tambien') {
    const recintos = sueltos.filter((s) => s.e.clase !== 'SOMBREADO');
    const igual = (a: ElementoCad, b: ElementoCad) => {
      const t = 1e-3 * Math.max(a.caja[2] - a.caja[0], a.caja[3] - a.caja[1]);
      return (
        a.caja.every((v, i) => Math.abs(v - b.caja[i]!) <= t) &&
        Math.abs((a.area ?? 0) - (b.area ?? 0)) <= 0.01 * Math.max(a.area ?? 0, b.area ?? 0)
      );
    };
    for (let i = sueltos.length - 1; i >= 0; i--) {
      const s = sueltos[i]!;
      if (s.e.clase === 'SOMBREADO' && recintos.some((r) => igual(r.e, s.e))) {
        sueltos.splice(i, 1);
        repetidos++;
      }
    }
  }
  if (repetidos)
    avisos.push(
      `${repetidos} sombreados rellenan un recinto que ya cuenta: no se han contado otra vez.`,
    );

  // Por el eje: las caras se emparejan y cada tabique es UN elemento, que vale
  // la longitud de su eje. Las que no tienen pareja no cuentan.
  let contadosEje: typeof sueltos | null = null;
  const espesorDe = new Map<string, number>();
  const miembrosEje = new Map<string, string[]>();
  let porEspesor: Medida['porEspesor'];
  if (q.eje && q.que === 'longitud') {
    const caras: Cara[] = [];
    let curvas = 0;
    for (const { e } of sueltos) {
      const pts = e.recorrido ?? (e.clase === 'POLILINEA' && e.cerrada ? e.pts : undefined);
      if (pts) caras.push({ id: e.id, hoja: e.hoja, capa: e.capa, pts, cerrada: !e.recorrido });
      else curvas++;
    }
    const ej = ejesDeTabiques(caras, {
      min: ESPESOR_EJE.min / k,
      max: Math.max(ESPESOR_EJE.max, q.espesor?.[1] ?? 0) / k,
      ...(q.cintaCorrida ? { hueco: HUECO_CINTA / k } : {}),
    });
    const porId = new Map(sueltos.map((x) => [x.e.id, x.e] as const));
    const [emin, emax] = q.espesor ?? [0, Infinity];
    const grupos = new Map<number, Reparto & { espesor: number }>();
    contadosEje = [];
    for (const t of ej.tabiques) {
      const mm = Math.round(t.espesor * k * 1000) / 1000;
      // El tipo, al medio centímetro: 10,05 cm es el tabique de 10.
      const esp = Math.round(t.espesor * k * 200) / 200;
      const v = r2(t.longitud * k);
      if (!(v > 0)) continue;
      const g = grupos.get(esp) ?? { nombre: centimetros(esp), espesor: esp, cantidad: 0, elementos: 0 };
      g.cantidad = r2(g.cantidad + v);
      g.elementos++;
      grupos.set(esp, g);
      if (mm < emin - 1e-6 || mm > emax + 1e-6) continue;
      const [x0, y0, x1, y1] = t.tramos.reduce((m, tr) =>
        Math.hypot(tr[2] - tr[0], tr[3] - tr[1]) > Math.hypot(m[2] - m[0], m[3] - m[1]) ? tr : m,
      );
      let id = `${t.a}+${t.b}`;
      for (let n = 2; miembrosEje.has(id); n++) id = `${t.a}+${t.b}#${n}`;
      const e0 = porId.get(t.a)!;
      espesorDe.set(id, esp);
      miembrosEje.set(id, [t.a, t.b]);
      contadosEje.push({
        e: {
          ...e0,
          id,
          x: (x0 + x1) / 2,
          y: (y0 + y1) / 2,
          caja: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)],
          longitud: t.longitud,
        },
        v,
      });
    }
    porEspesor = [...grupos.values()].sort((a, b) => b.cantidad - a.cantidad);
    if (!q.espesor && porEspesor.length > 1)
      avisos.push(
        `Hay tabiques de ${porEspesor.length} espesores (${porEspesor
          .slice(0, 4)
          .map((g) => `${g.nombre}: ${String(g.cantidad).replace('.', ',')} m`)
          .join('; ')}${porEspesor.length > 4 ? '…' : ''}): si son partidas distintas, mide cada una con «espesor».`,
      );
    const sin = r2(ej.sinPareja * k);
    if (sin > 0)
      avisos.push(
        `${String(sin).replace('.', ',')} m de líneas no tienen una paralela a menos de ${centimetros(ESPESOR_EJE.max)}: no cuentan (un muro dibujado con una línea, un tabique cuya otra cara está en otra capa). Míralo en el plano.`,
      );
    if (ej.huecos?.n)
      avisos.push(
        `A cinta corrida: ${ej.huecos.n} huecos de hasta ${String(HUECO_CINTA).replace('.', ',')} m entre tramos del mismo tabique cuentan como tabique (${String(r2(ej.huecos.longitud * k)).replace('.', ',')} m, de todos los espesores).`,
      );
    if (curvas)
      avisos.push(`${curvas} arcos o círculos no se emparejan: un tabique curvo no cuenta.`);
  }

  // Agrupar, antes de repartir: con `grupo`, cada grupo de ese tamaño es UN
  // elemento, en su centro, que vale 1 (dos bases juntas, una base doble).
  let grupos: Medida['grupos'];
  let contados = contadosEje ?? sueltos;
  const miembros = new Map<string, string[]>();
  if (q.que === 'recuento' && q.agrupar !== undefined && q.agrupar > 0) {
    if (sueltos.length > TOPE_AGRUPAR) {
      avisos.push(
        `Son ${sueltos.length} elementos: no se agrupan (el tope es ${TOPE_AGRUPAR}). Pide una hoja o una zona.`,
      );
      // Sin agrupar, contar los grupos de N sería contarlos todos: no se cuenta nada.
      if (q.grupo !== undefined) contados = [];
    } else {
      const gs = agrupar(
        sueltos.map((c) => c.e),
        q.agrupar / k,
      );
      grupos = porTamano(gs);
      if (q.grupo !== undefined)
        contados = gs
          .filter((g) => g.length === q.grupo)
          .map((g) => {
            const es = g.map((i) => sueltos[i]!.e);
            const e0 = es[0]!;
            miembros.set(e0.id, es.map((e) => e.id));
            const x = es.reduce((s, e) => s + e.x, 0) / es.length;
            const y = es.reduce((s, e) => s + e.y, 0) / es.length;
            return { e: { ...e0, x, y }, v: 1 };
          });
    }
  }

  // [v18] El rótulo de cada elemento contado: el texto que casa más cercano, en su hoja.
  const deRotulo = alguno(q.rotulo);
  let rotuloDe: ((e: ElementoCad) => string) | null = null;
  if (deRotulo) {
    const etiquetas = d.textos.filter((t) => deRotulo(t.texto.trim()));
    const radio = RADIO_ROTULO / k;
    const memo = new Map<ElementoCad, string>();
    rotuloDe = (e) => {
      let r = memo.get(e);
      if (r !== undefined) return r;
      r = '';
      let dm = radio;
      for (const t of etiquetas) {
        if (t.hoja !== e.hoja) continue;
        const dd = Math.hypot(t.x - e.x, t.y - e.y);
        if (dd <= dm) {
          dm = dd;
          r = t.texto.trim();
        }
      }
      memo.set(e, r);
      return r;
    };
  }

  const repartir = (clave: (e: ElementoCad) => string): Reparto[] => {
    const m = new Map<string, Reparto>();
    for (const { e, v } of contados) {
      const n = clave(e);
      const r = m.get(n) ?? { nombre: n, cantidad: 0, elementos: 0 };
      r.cantidad = r2(r.cantidad + v);
      r.elementos++;
      m.set(n, r);
    }
    return [...m.values()].sort((a, b) => b.cantidad - a.cantidad);
  };
  const porHoja = repartir((e) => String(e.hoja))
    .map((r) => {
      const h = Number(r.nombre);
      return {
        hoja: h,
        titulo: h ? (d.hojas[h - 1]?.titulo.join(' · ') ?? '') : 'fuera de las hojas',
        cantidad: r.cantidad,
        elementos: r.elementos,
      };
    })
    .sort((a, b) => a.hoja - b.hoja);

  const max = Math.max(0, q.max ?? 60);
  const orden = [...contados].sort((a, b) => a.e.hoja - b.e.hoja || b.e.y - a.e.y || a.e.x - b.e.x);
  const items: ItemMedido[] = orden.slice(0, max).map(({ e, v }) => {
    const rot = q.que === 'area' || q.que === 'perimetro' ? rotulo(d, e) : {};
    const noCuadra =
      q.que === 'area' &&
      rot.escrito !== undefined &&
      Math.abs(v - rot.escrito) > TOLERANCIA_ESCRITO * rot.escrito;
    return {
      id: e.id,
      hoja: e.hoja,
      x: r2(e.x),
      y: r2(e.y),
      capa: e.capa,
      valor: v,
      ...(e.bloque ? { bloque: e.bloque } : {}),
      ...(e.atributos ? { atributos: e.atributos } : {}),
      ...(miembros.has(e.id) ? { miembros: miembros.get(e.id)! } : {}),
      ...(miembrosEje.has(e.id) ? { miembros: miembrosEje.get(e.id)!, espesor: espesorDe.get(e.id)! } : {}),
      ...(rotuloDe ? { rotulo: rotuloDe(e) } : {}),
      ...rot,
      ...(noCuadra ? { noCuadra: true } : {}),
    };
  });

  const enBloques = [...aparte.values()].sort((a, b) => b.cantidad - a.cantidad);
  if (enBloques.length)
    avisos.push(
      `Hay ${enBloques.reduce((s, r) => s + r.elementos, 0)} elementos más que casan, dentro de bloques (${enBloques
        .slice(0, 3)
        .map((r) => r.nombre)
        .join(
          ', ',
        )}${enBloques.length > 3 ? '…' : ''}): no están contados. Pueden ser la leyenda o una planta pegada como bloque: míralo en «enBloques» y, si son de la obra, repite con «contenedores».`,
    );
  if (q.que === 'area' && items.some((i) => i.noCuadra))
    avisos.push(
      'Algún recinto no cuadra con la superficie escrita dentro: míralo antes de darlo por bueno.',
    );

  return {
    que: q.que,
    unidad: q.que === 'recuento' ? 'ud' : q.que === 'area' ? 'm2' : 'm',
    cantidad: r2(contados.reduce((s, c) => s + c.v, 0)),
    elementos: contados.length,
    porHoja,
    reparto: repartir(q.que === 'recuento' ? (e) => e.bloque ?? '' : (e) => e.capa),
    ...(rotuloDe ? { porRotulo: repartir(rotuloDe) } : {}),
    ...(porEspesor ? { porEspesor } : {}),
    items,
    sinListar: Math.max(0, contados.length - items.length),
    ...(grupos ? { grupos } : {}),
    enBloques,
    avisos,
  };
}

/* ---- inventario --------------------------------------------------------- */

export interface CapaInventario {
  capa: string;
  /** Trazos (líneas, arcos, polilíneas) y su longitud total, m. */
  trazos: number;
  longitud: number;
  /** Polilíneas cerradas y círculos, y su área total, m². */
  cerradas: number;
  area: number;
  /** Sombreados (HATCH) y su área sombreada, m². No cuentan en `cerradas` ni en
   *  `trazos`: se miden con `sombreados` en la consulta. */
  sombreados: number;
  areaSombreada: number;
  /** Los sombreados por patrón, con su superficie (m²), de más a menos. */
  patrones?: { patron: string; sombreados: number; area: number }[];
  inserciones: number;
  textos: number;
}

export interface BloqueInventario {
  bloque: string;
  /** Inserciones en el dibujo (espacio modelo y referencias externas). */
  n: number;
  /** Inserciones dentro de otros bloques (no cuentan en `n`). */
  enBloques: number;
  capas: string[];
  /** Ancho y alto de una inserción, m. */
  tamano: [number, number];
  /** Dónde hay una, para mirarla. */
  ejemplo: [number, number];
  /** Cuántas hay en cada hoja: { "12": 31 }. */
  porHoja: Record<string, number>;
  /** Las etiquetas de sus atributos. */
  atributos?: string[];
  /** Su nombre no dice qué es (pegado «A$C…» o anónimo «*U…»). */
  sinNombre?: boolean;
}

export interface Inventario {
  version: string | null;
  unidades: DibujoCad['unidades'];
  /** En unidades de dibujo. */
  extension: Caja | null;
  hojas: { n: number; titulo: string[]; caja: Caja; elementos: number }[];
  capas: CapaInventario[];
  capasSinListar: number;
  bloques: BloqueInventario[];
  bloquesSinListar: number;
  textos: number;
  cotas: number;
  xrefs: DibujoCad['xrefs'];
  noLeido: Record<string, number>;
  avisos: string[];
}

export function inventario(d: DibujoCad, o: { hoja?: number; max?: number } = {}): Inventario {
  const k = d.unidades.aMetros;
  const max = Math.max(1, o.max ?? 50);
  const enHoja = (h: number) => o.hoja === undefined || h === o.hoja;
  const capas = new Map<string, CapaInventario>();
  const capa = (n: string) => {
    let c = capas.get(n);
    if (!c)
      capas.set(
        n,
        (c = {
          capa: n,
          trazos: 0,
          longitud: 0,
          cerradas: 0,
          area: 0,
          sombreados: 0,
          areaSombreada: 0,
          inserciones: 0,
          textos: 0,
        }),
      );
    return c;
  };
  const bloques = new Map<string, BloqueInventario & { caps: Set<string>; atr: Set<string> }>();
  const patronesDe = new Map<string, Map<string, { patron: string; sombreados: number; area: number }>>();
  for (const e of d.elementos) {
    if (!enHoja(e.hoja)) continue;
    if (e.clase === 'INSERT') {
      const n = e.bloque ?? '';
      let b = bloques.get(n);
      if (!b)
        bloques.set(
          n,
          (b = {
            bloque: n,
            n: 0,
            enBloques: 0,
            capas: [],
            tamano: [r2((e.caja[2] - e.caja[0]) * k), r2((e.caja[3] - e.caja[1]) * k)],
            ejemplo: [r2(e.x), r2(e.y)],
            porHoja: {},
            caps: new Set(),
            atr: new Set(),
          }),
        );
      if (e.contenedor) b.enBloques++;
      else {
        b.n++;
        b.porHoja[String(e.hoja)] = (b.porHoja[String(e.hoja)] ?? 0) + 1;
        b.caps.add(e.capa);
        capa(e.capa).inserciones++;
      }
      for (const a of Object.keys(e.atributos ?? {})) b.atr.add(a);
      continue;
    }
    // Lo de dentro de los bloques (el dibujo de cada símbolo) no es del inventario de capas.
    if (e.contenedor) continue;
    const c = capa(e.capa);
    if (e.clase === 'SOMBREADO') {
      c.sombreados++;
      c.areaSombreada += (e.area ?? 0) * k * k;
      const ps = (patronesDe.get(e.capa) ?? patronesDe.set(e.capa, new Map()).get(e.capa)!);
      const p = ps.get(e.patron ?? '') ?? { patron: e.patron ?? '', sombreados: 0, area: 0 };
      p.sombreados++;
      p.area += (e.area ?? 0) * k * k;
      ps.set(p.patron, p);
      continue;
    }
    c.trazos++;
    c.longitud += (e.longitud ?? 0) * k;
    if (e.cerrada) {
      c.cerradas++;
      c.area += (e.area ?? 0) * k * k;
    }
  }
  let textos = 0;
  for (const t of d.textos)
    if (enHoja(t.hoja)) {
      textos++;
      capa(t.capa).textos++;
    }
  const listaCapas = [...capas.values()]
    .map((c) => ({
      ...c,
      longitud: r2(c.longitud),
      area: r2(c.area),
      areaSombreada: r2(c.areaSombreada),
      ...(patronesDe.has(c.capa)
        ? {
            patrones: [...patronesDe.get(c.capa)!.values()]
              .map((p) => ({ ...p, area: r2(p.area) }))
              .sort((a, b) => b.area - a.area),
          }
        : {}),
    }))
    .sort(
      (a, b) =>
        b.trazos + b.inserciones + b.textos + b.sombreados -
        (a.trazos + a.inserciones + a.textos + a.sombreados),
    );
  const listaBloques = [...bloques.values()]
    .map(({ caps, atr, ...b }) => ({
      ...b,
      capas: [...caps].slice(0, 4),
      ...(atr.size ? { atributos: [...atr] } : {}),
      ...(sinNombre(b.bloque) ? { sinNombre: true } : {}),
    }))
    .sort((a, b) => b.n - a.n || b.enBloques - a.enBloques);
  const elementosHoja = new Map<number, number>();
  for (const e of d.elementos)
    if (!e.contenedor) elementosHoja.set(e.hoja, (elementosHoja.get(e.hoja) ?? 0) + 1);
  return {
    version: d.version,
    unidades: d.unidades,
    extension: d.extension ? (d.extension.map(r2) as Caja) : null,
    hojas: d.hojas
      .filter((h) => enHoja(h.n))
      .map((h) => ({
        n: h.n,
        titulo: h.titulo,
        caja: h.caja.map(r2) as Caja,
        elementos: elementosHoja.get(h.n) ?? 0,
      })),
    capas: listaCapas.slice(0, max),
    capasSinListar: Math.max(0, listaCapas.length - max),
    bloques: listaBloques.slice(0, max),
    bloquesSinListar: Math.max(0, listaBloques.length - max),
    textos,
    cotas: d.cotas.filter((c) => enHoja(c.hoja)).length,
    xrefs: d.xrefs,
    noLeido: d.noLeido,
    avisos: d.avisos,
  };
}

/* ---- textos ------------------------------------------------------------- */

export interface ConsultaTextos {
  /** Lo que tiene que contener (sin distinguir mayúsculas ni acentos). */
  buscar?: string;
  hoja?: number[];
  dentro?: Caja;
  /** Los más cercanos a este punto, a menos de `radio` (unidades de dibujo). */
  cerca?: [number, number];
  radio?: number;
  capa?: string[];
  max?: number;
}

export interface TextoEncontrado {
  texto: string;
  x: number;
  y: number;
  /** Altura de letra, m. */
  altura: number;
  capa: string;
  hoja: number;
  /** Con `cerca`: a qué distancia está, en unidades de dibujo. */
  distancia?: number;
}

export function buscarTextos(
  d: DibujoCad,
  q: ConsultaTextos = {},
): { textos: TextoEncontrado[]; sinListar: number } {
  const k = d.unidades.aMetros;
  const aguja = q.buscar ? sinAcentos(q.buscar) : null;
  const enCapa = alguno(q.capa);
  const max = Math.max(1, q.max ?? 80);
  let ts = d.textos.filter(
    (t) =>
      (!aguja || sinAcentos(t.texto).includes(aguja)) &&
      (!q.hoja?.length || q.hoja.includes(t.hoja)) &&
      (!q.dentro || dentroDeCaja(q.dentro, t.x, t.y)) &&
      (!enCapa || enCapa(t.capa)),
  );
  let con: { t: (typeof ts)[number]; dist?: number }[];
  if (q.cerca) {
    const [cx, cy] = q.cerca;
    con = ts
      .map((t) => ({ t, dist: Math.hypot(t.x - cx, t.y - cy) }))
      .filter((x) => q.radio === undefined || x.dist <= q.radio)
      .sort((a, b) => a.dist - b.dist);
  } else {
    ts = [...ts].sort((a, b) => a.hoja - b.hoja || b.y - a.y || a.x - b.x);
    con = ts.map((t) => ({ t }));
  }
  return {
    textos: con.slice(0, max).map(({ t, dist }) => ({
      texto: t.texto.slice(0, 200),
      x: r2(t.x),
      y: r2(t.y),
      altura: r2(t.altura * k),
      capa: t.capa,
      hoja: t.hoja,
      ...(dist !== undefined ? { distancia: r2(dist) } : {}),
    })),
    sinListar: Math.max(0, con.length - max),
  };
}
