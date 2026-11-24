/* ===========================================================================
   ai/referenciaBusqueda — el índice de texto y la búsqueda en las bases de
   precios y obras de referencia, sin nada del navegador.
   ---------------------------------------------------------------------------
   Lo comparten el asistente de la app (`ai/referencia`, que lee las fuentes del
   IndexedDB) y el agente de fuera (`agente/bases`, que las lee de un .bc3 o de
   otra obra en el disco). Puro: ni `persist/` ni Node.
   =========================================================================== */
import type { RefSource } from '../core/refdata';

/** Una fuente de referencia: dónde buscar (sin cargarla). */
export interface FuenteRef {
  /** `obra:<id>` (obras guardadas), el id de una base estática o, en el agente,
   *  la ruta del fichero. */
  id: string;
  name: string;
  /** Base de precios o presupuesto de otra obra. */
  kind: 'base' | 'presupuesto';
  /** Sello de la versión guardada: si cambia, el índice se rehace. */
  version: string;
}

/** Tope de consultas por ronda. */
export const MAX_CONSULTAS = 4;

/** Minúsculas, sin tildes y con todo lo que no es letra o cifra a espacio. */
export function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/** Palabras vacías que no ayudan a encontrar una partida. */
const VACIAS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'o',
  'a',
  'al',
  'en',
  'con',
  'sin',
  'para',
  'por',
  'un',
  'una',
  'unos',
  'unas',
  'su',
  'sus',
  'que',
  'se',
  'incluso',
  'tipo',
  'partida',
]);

/** Términos de una consulta: sin vacías y con el plural recortado («muros» → «muro»). */
export function terminos(consulta: string): string[] {
  const out: string[] = [];
  for (const w of normalizar(consulta).split(' ')) {
    if (w.length < 2 || VACIAS.has(w)) continue;
    const t =
      w.length > 4 && w.endsWith('es')
        ? w.slice(0, -2)
        : w.length > 3 && w.endsWith('s')
          ? w.slice(0, -1)
          : w;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** Una partida de la fuente, en el índice de texto. */
export interface EntradaRef {
  /** Id de la partida dentro de la fuente. */
  pid: string;
  code: string;
  title: string;
  ud: string;
  precio: number;
  /** «Capítulo › Subcapítulo › …» de la fuente. */
  ruta: string;
  /** Trozo de la descripción larga, para que el asistente distinga variantes. */
  desc: string;
  /** Código + título normalizados. */
  t: string;
  /** Descripción normalizada. */
  d: string;
}

export interface IndiceRef {
  fuente: FuenteRef;
  entradas: EntradaRef[];
}

const DESC_CORTA = 220;

/** Índice de texto de una fuente (una pasada; la ruta sale del árbol). */
export function indexarFuente(fuente: FuenteRef, src: RefSource): IndiceRef {
  type Nodo = { id: string; title: string; children?: Nodo[] };
  const rutas = new Map<string, string>();
  const walk = (n: Nodo, ruta: string) => {
    const r = ruta ? `${ruta} › ${n.title}` : n.title;
    rutas.set(n.id, r);
    for (const c of n.children ?? []) walk(c, r);
  };
  for (const ch of src.chapters) walk(ch, '');
  const entradas: EntradaRef[] = [];
  for (const ch of src.chapters)
    for (const p of src.partidas[ch.id] ?? []) {
      const desc = (p.desc ?? '').replace(/\s+/g, ' ').trim();
      entradas.push({
        pid: p.id,
        code: p.code,
        title: p.title,
        ud: p.ud,
        precio: p.precio,
        ruta: rutas.get(p.sub ?? ch.id) ?? ch.title,
        desc: desc.length > DESC_CORTA ? `${desc.slice(0, DESC_CORTA)}…` : desc,
        t: normalizar(`${p.code} ${p.title}`),
        d: normalizar(desc),
      });
    }
  return { fuente, entradas };
}

/** Un acierto de una consulta. */
export interface Acierto {
  fuente: FuenteRef;
  entrada: EntradaRef;
  /** Términos de la consulta que casan (en título o descripción). */
  casan: number;
  /** De cuántos términos consta la consulta. */
  de: number;
  puntos: number;
}

/** Tope de aciertos por consulta. */
export const ACIERTOS_POR_CONSULTA = 8;

/**
 * Busca `consulta` en los índices. Cuenta los términos que casan (en el título
 * valen más que en la descripción). Si alguna partida los tiene TODOS, solo se
 * devuelven esas; si ninguna, las que fallan en uno (con 2 términos o más): así
 * «demolición muro capuchina» encuentra «DEMOLICIÓN DE DOBLE TABIQUE A LA
 * CAPUCHINA», que no dice «muro». Cada término pesa más cuanto más raro es en
 * las fuentes: entre las que fallan en uno, primero las que tienen «capuchina»
 * (dos partidas) que las que tienen «muro» (cientos).
 */
export function buscarEnIndices(
  indices: IndiceRef[],
  consulta: string,
  cap = ACIERTOS_POR_CONSULTA,
): Acierto[] {
  const ts = terminos(consulta);
  if (!ts.length) return [];
  // 1.ª pasada: dónde casa cada término (3 = título, 1 = descripción) y en cuántas.
  const df = ts.map(() => 0);
  let total = 0;
  const casados: { fuente: FuenteRef; entrada: EntradaRef; pesos: number[] }[] = [];
  for (const ix of indices)
    for (const e of ix.entradas) {
      total += 1;
      let alguno = false;
      const pesos = ts.map((t, i) => {
        const w = e.t.includes(t) ? 3 : e.d.includes(t) ? 1 : 0;
        if (w) {
          df[i]! += 1;
          alguno = true;
        }
        return w;
      });
      if (alguno) casados.push({ fuente: ix.fuente, entrada: e, pesos });
    }
  const idf = df.map((n) => Math.log(1 + total / (1 + n)));
  // 2.ª pasada: puntos ponderados por rareza.
  const todos: Acierto[] = [];
  let mejor = 0;
  for (const c of casados) {
    let casan = 0;
    let puntos = 0;
    c.pesos.forEach((w, i) => {
      if (!w) return;
      casan += 1;
      puntos += w * idf[i]!;
    });
    if (casan > mejor) mejor = casan;
    todos.push({ fuente: c.fuente, entrada: c.entrada, casan, de: ts.length, puntos });
  }
  const minimo =
    mejor === ts.length ? ts.length : ts.length >= 2 ? Math.max(1, ts.length - 1) : ts.length;
  return todos
    .filter((a) => a.casan >= minimo)
    .sort(
      (a, b) =>
        b.casan - a.casan ||
        b.puntos - a.puntos ||
        (a.fuente.kind === b.fuente.kind ? 0 : a.fuente.kind === 'base' ? -1 : 1) ||
        a.entrada.title.length - b.entrada.title.length,
    )
    .slice(0, cap);
}
