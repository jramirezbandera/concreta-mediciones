/* ===========================================================================
   features/planos/deCarpeta — adjuntar los dibujos que la obra trae de su carpeta.
   ---------------------------------------------------------------------------
   El agente deja en la obra el nombre y la ruta de cada DWG con que mide
   (`core/dibujosDeObra`). Una obra en carpeta los tiene al lado: `persist/carpeta`
   los encuentra y los pasa aquí, y se adjuntan como si los hubiera adjuntado el
   técnico, pero sin abrir el visor ni dejar paso de Deshacer (no es suyo).

   · Antes que cada dibujo, sus referencias externas, de su misma carpeta: así
     llega ya con sus hojas (`referencias.ts`).
   · Un fichero que no se puede leer no para a los demás: se dice cuál.
   · En solo lectura no se adjunta nada (la otra pestaña lo hará).
   =========================================================================== */
import { useSessionStore } from '../../persist/sessionStore';
import { useToastStore } from '../../store';
import { adjuntarPlano, leerArchivo } from './adjuntar';

/** Un dibujo de la carpeta, y cómo buscar a su lado los ficheros de sus referencias. */
export interface DibujoDeCarpeta {
  fichero: File;
  /** El fichero de la referencia `nombre` («00-BASES»), en la misma carpeta, o nada. */
  vecino(nombre: string): Promise<File | undefined>;
}

export interface ResultadoDeCarpeta {
  traidos: string[];
  referencias: string[];
  fallidos: { nombre: string; motivo: string }[];
}

/** Adjunta los dibujos (y sus referencias) y lo cuenta con un aviso. */
export async function adjuntarDeCarpeta(
  dibujos: readonly DibujoDeCarpeta[],
): Promise<ResultadoDeCarpeta> {
  const r: ResultadoDeCarpeta = { traidos: [], referencias: [], fallidos: [] };
  if (!dibujos.length || useSessionStore.getState().readonly) return r;
  const { referenciasQuePide } = await import('./cadDoc');
  const vistos = new Set<string>();

  const uno = async (
    f: File,
    vecino: DibujoDeCarpeta['vecino'],
    esReferencia: boolean,
    nivel: number,
  ) => {
    const k = f.name.toLowerCase();
    if (vistos.has(k)) return;
    vistos.add(k);
    if (nivel < 3)
      for (const n of referenciasQuePide(await leerArchivo(f).catch(() => new ArrayBuffer(0)))) {
        const v = await vecino(n).catch(() => undefined);
        if (v) await uno(v, vecino, true, nivel + 1);
      }
    const a = await adjuntarPlano(f, { solo: true });
    if (a.kind === 'ok') (esReferencia ? r.referencias : r.traidos).push(f.name);
    else if (a.kind === 'error') r.fallidos.push({ nombre: f.name, motivo: a.texto });
  };
  for (const d of dibujos) await uno(d.fichero, d.vecino, false, 0);

  const aviso = textoAviso(r);
  if (aviso) useToastStore.getState().show(aviso);
  return r;
}

const lista = (xs: readonly string[]) =>
  xs.length === 1
    ? `«${xs[0]}»`
    : `${xs
        .slice(0, -1)
        .map((x) => `«${x}»`)
        .join(', ')} y «${xs.at(-1)}»`;

export function textoAviso(r: ResultadoDeCarpeta): string | null {
  const partes: string[] = [];
  if (r.traidos.length)
    partes.push(
      `Adjuntado${r.traidos.length > 1 ? 's' : ''} de la carpeta de la obra: ${lista(r.traidos)}` +
        (r.referencias.length
          ? `, con ${r.referencias.length > 1 ? 'sus referencias' : 'su referencia'} ${lista(r.referencias)}`
          : ''),
    );
  else if (r.referencias.length)
    partes.push(`Adjuntada de la carpeta de la obra la referencia ${lista(r.referencias)}`);
  for (const f of r.fallidos)
    partes.push(`No se pudo adjuntar «${f.nombre}»: ${f.motivo.replace(/\.\s*$/, '')}`);
  return partes.length ? `${partes.join('. ')}.` : null;
}
