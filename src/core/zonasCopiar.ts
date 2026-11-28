/* ===========================================================================
   core/zonasCopiar — copiar las zonas de una hoja a otra.
   ---------------------------------------------------------------------------
   (docs/plan-medicion-agentica-planos.md, «Copiar las zonas a otra hoja»)

   Un DWG repite la misma planta en la hoja de cada oficio (distribución,
   electricidad, fontanería), y las viviendas se marcan en todas. La copia es
   la misma zona, con su nombre, movida lo que la planta se mueve de una hoja
   a la otra. Ese desplazamiento sale de dos sitios:

     · de los marcos: lo que va de la esquina de una hoja a la de la otra. Vale
       si la planta está en el mismo sitio de las dos hojas, que es lo normal;
     · del dibujo: lo que hay dentro de las zonas (muros, carpinterías,
       bloques) se busca en la otra hoja, y cada pareja de elementos iguales
       vota por lo que los separa. El desplazamiento con más votos es donde
       está la planta.

   Si el de los marcos sale también del dibujo, es ese. Si no, el más votado
   (la planta está en otro sitio de la hoja). Si el dibujo no dice nada (la
   hoja de destino no se parece), el de los marcos, y se avisa: `como: 'marco'`.
   Una hoja puede traer la planta dos veces (fontanería y saneamiento, una al
   lado de otra): las demás copias van en `otras`.

   Puro: corre en la app y en el agente.
   =========================================================================== */
import type { Caja } from './cadConsulta';
import type { DibujoCad, ElementoCad } from './cadDibujo';
import type { Zona } from './zonas';

export type Desplazamiento = [number, number];

export interface DesplazamientoHojas {
  d: Desplazamiento;
  /** De dónde sale: comprobado con el dibujo, solo de los marcos o dado a mano. */
  como: 'dibujo' | 'marco' | 'dado';
  /** Otros sitios de la hoja de destino donde está también la planta. */
  otras: Desplazamiento[];
}

export type ResultadoDesplazamiento =
  | ({ ok: true } & DesplazamientoHojas)
  | { ok: false; mensaje: string };

/** Elementos de las zonas que votan, como mucho. */
const TOPE_ELEMENTOS = 4000;
/** Una forma que está más veces que esto en la hoja de destino no dice nada (un sombreado). */
const TOPE_IGUALES = 40;
/** Votos para dar un desplazamiento por comprobado: estos, y esta parte de los elementos. */
const VOTOS_MIN = 4;
const PARTE_MIN = 0.1;
/** Otra copia de la planta: la que tiene al menos esta parte de los votos de la primera. */
const PARTE_OTRA = 0.5;
const OTRAS_MAX = 3;

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Dos elementos con la misma firma son el mismo dibujo, copiado. */
const firma = (e: ElementoCad): string =>
  `${e.clase}|${e.bloque ?? ''}|${r3(e.caja[2] - e.caja[0])}|${r3(e.caja[3] - e.caja[1])}|${r3(e.longitud ?? 0)}`;

const dentro = (c: Caja, x: number, y: number) => x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3];

export const moverCaja = (c: Caja, d: Desplazamiento): Caja => [
  r6(c[0] + d[0]),
  r6(c[1] + d[1]),
  r6(c[2] + d[0]),
  r6(c[3] + d[1]),
];

/**
 * Lo que hay que mover unas zonas de la hoja `de` (sus rectángulos, `cajas`)
 * para que caigan en el mismo sitio de la planta en la hoja `a`.
 */
export function desplazamientoEntreHojas(
  d: Pick<DibujoCad, 'elementos' | 'hojas'>,
  cajas: readonly Caja[],
  de: number,
  a: number,
): ResultadoDesplazamiento {
  const hDe = d.hojas.find((h) => h.n === de);
  const hA = d.hojas.find((h) => h.n === a);
  if (!hDe || !hA)
    return {
      ok: false,
      mensaje: `el dibujo no tiene hoja ${!hDe ? de : a} (tiene ${d.hojas.length})`,
    };
  if (de === a) return { ok: false, mensaje: 'la hoja de destino es la misma' };
  const marco: Desplazamiento = [r6(hA.caja[0] - hDe.caja[0]), r6(hA.caja[1] - hDe.caja[1])];

  // Lo que hay en las zonas, y lo de la hoja de destino por su forma.
  const mias: ElementoCad[] = [];
  const porFirma = new Map<string, ElementoCad[]>();
  for (const e of d.elementos) {
    if (e.hoja === a) {
      const f = firma(e);
      const l = porFirma.get(f);
      if (l) l.push(e);
      else porFirma.set(f, [e]);
    } else if (
      e.hoja === de &&
      mias.length < TOPE_ELEMENTOS &&
      cajas.some((c) => dentro(c, e.x, e.y))
    )
      mias.push(e);
  }

  // Cada pareja de iguales vota por lo que la separa, en casillas de `q`.
  const q = Math.max(hDe.caja[2] - hDe.caja[0], hDe.caja[3] - hDe.caja[1]) / 2000 || 1;
  // Una planta copiada a mano no cae al milímetro: el desplazamiento se da al
  // paso redondo de por debajo de la casilla (1 cm en una hoja de 40 m).
  const paso = 10 ** Math.floor(Math.log10(q));
  const redondo = (v: number) => r6(Math.round(v / paso) * paso);
  type Casilla = { i: number; j: number; n: number; sx: number; sy: number; usada?: boolean };
  const casillas = new Map<string, Casilla>();
  for (const m of mias) {
    const iguales = porFirma.get(firma(m));
    if (!iguales || iguales.length > TOPE_IGUALES) continue;
    for (const o of iguales) {
      const dx = o.x - m.x;
      const dy = o.y - m.y;
      const i = Math.round(dx / q);
      const j = Math.round(dy / q);
      const k = `${i},${j}`;
      const c = casillas.get(k);
      if (c) {
        c.n++;
        c.sx += dx;
        c.sy += dy;
      } else casillas.set(k, { i, j, n: 1, sx: dx, sy: dy });
    }
  }
  // Un desplazamiento en el borde de una casilla reparte sus votos con la de al lado: se juntan.
  const candidatos: { d: Desplazamiento; n: number }[] = [];
  for (const c of [...casillas.values()].sort((x, y) => y.n - x.n)) {
    if (c.usada) continue;
    let { n, sx, sy } = c;
    c.usada = true;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const v = casillas.get(`${c.i + di},${c.j + dj}`);
        if (!v || v.usada) continue;
        v.usada = true;
        n += v.n;
        sx += v.sx;
        sy += v.sy;
      }
    candidatos.push({ d: [sx / n, sy / n], n });
  }
  candidatos.sort((x, y) => y.n - x.n);
  const mejor = candidatos[0];
  if (!mejor || mejor.n < Math.max(VOTOS_MIN, PARTE_MIN * mias.length))
    return { ok: true, d: marco, como: 'marco', otras: [] };

  const firmes = candidatos
    .filter((c) => c.n >= Math.max(VOTOS_MIN, PARTE_OTRA * mejor.n))
    .slice(0, OTRAS_MAX + 1)
    .map((c) => ({ ...c, d: [redondo(c.d[0]), redondo(c.d[1])] as Desplazamiento }));
  const esMarco = (c: { d: Desplazamiento }) =>
    Math.abs(c.d[0] - marco[0]) <= 1.5 * q && Math.abs(c.d[1] - marco[1]) <= 1.5 * q;
  const delMarco = firmes.find(esMarco);
  const elegido = delMarco ?? firmes[0]!;
  return {
    ok: true,
    // El de los marcos, si el dibujo lo confirma, va exacto.
    d: delMarco ? marco : elegido.d,
    como: 'dibujo',
    otras: firmes.filter((c) => c !== elegido).map((c) => c.d),
  };
}

export type CopiaDeZonas =
  | ({ ok: true; copias: Zona[] } & DesplazamientoHojas)
  | { ok: false; mensaje: string };

/**
 * Las zonas `origen` (todas de la hoja `de`), copiadas a la hoja `a`. Con
 * `desplazamiento` no se calcula: es ese. Cada copia lleva un id nuevo, el
 * nombre de la suya (más `sufijo`) y el plano `plano`. Que el nombre no esté
 * ya en la hoja de destino lo mira quien las guarda.
 */
export function copiarZonasAHoja(
  d: Pick<DibujoCad, 'elementos' | 'hojas'>,
  origen: readonly Zona[],
  de: number,
  a: number,
  o: {
    id: () => string;
    plano?: Zona['plano'];
    desplazamiento?: Desplazamiento;
    sufijo?: string;
  },
): CopiaDeZonas {
  const hA = d.hojas.find((h) => h.n === a);
  if (!hA) return { ok: false, mensaje: `el dibujo no tiene hoja ${a} (tiene ${d.hojas.length})` };
  let r: DesplazamientoHojas;
  if (o.desplazamiento) r = { d: o.desplazamiento, como: 'dado', otras: [] };
  else {
    const x = desplazamientoEntreHojas(
      d,
      origen.map((z) => z.caja),
      de,
      a,
    );
    if (!x.ok) return x;
    r = { d: x.d, como: x.como, otras: x.otras };
  }
  const copias: Zona[] = [];
  for (const z of origen) {
    const caja = moverCaja(z.caja, r.d);
    if (!dentro(hA.caja, (caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2))
      return {
        ok: false,
        mensaje: `con ese desplazamiento, «${z.nombre}» cae fuera de la hoja ${a}`,
      };
    copias.push({
      id: o.id(),
      nombre: `${z.nombre}${o.sufijo ?? ''}`.trim(),
      plano: o.plano ?? z.plano,
      tipo: 'cad',
      hoja: a,
      caja,
    });
  }
  return { ok: true, copias, ...r };
}
