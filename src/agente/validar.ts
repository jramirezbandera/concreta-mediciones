/* ===========================================================================
   agente/validar — la red de seguridad de una obra (MCP `validar`).
   ---------------------------------------------------------------------------
   · ERRORES: lo que deja la obra incoherente (referencias rotas, ids repetidos,
     números que no son números). Con el motor no deberían salir nunca; si salen,
     el fichero se tocó a mano o hay un fallo que arreglar.
   · AVISOS: lo que falta para que el presupuesto esté completo (partidas sin
     precio, sin cantidad o sin unidad, capítulos vacíos, partidas distintas con
     el mismo código, líneas medidas en un plano sin dar por buenas, precios a
     mano que no dicen de dónde salen, líneas derivadas de una partida que ya
     no está). Son el «qué queda por hacer» del agente.
     Comparar los precios con las bases necesita el disco: `agente/preciosBases`.
   Cada código sale como mucho `TOPE` veces, con el total en `cuantos`.
   =========================================================================== */
import { resumenFila } from '../core/planMedicion';
import { fuenteDePrecio, sinFuente } from '../core/precioFuente';
import {
  estadoDerivada,
  origenDerivadaLegible,
  type EstadoDerivada,
  type OrigenDerivada,
} from '../core/medDerivada';
import { origenCadLegible } from '../core/planoDatos';
import { lineaRetocada } from '../core/planoMedida';
import { flattenContainers } from '../core/tree';
import type { Chapter, MedLine, Partida } from '../core/types';
import type { ObraState } from '../store';

export interface Diagnostico {
  codigo: string;
  mensaje: string;
  /** Número de la partida en el árbol o código del contenedor. */
  ref?: string;
}

export interface ResultadoValidar {
  ok: boolean;
  errores: Diagnostico[];
  avisos: Diagnostico[];
  /** Cuántas veces salió cada código (también las que no se listan por el tope). */
  cuantos: Record<string, number>;
}

/** Diagnósticos por código que se listan como mucho. */
export const TOPE = 25;

const finito = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Por qué una línea derivada no se puede calcular (detrás de «sale de otra partida»). */
const TEXTO_DERIVADA: Record<Exclude<EstadoDerivada, 'al-dia'>, string> = {
  'sin-partida': 'que ya no está: conserva sus números, pero nadie los pone al día',
  ciclo: 'que, a su vez, sale de esta: es un círculo y no se calcula',
  desfasada: 'y sus casillas no son las que tocan: ábrela en la app o vuelve a crearla',
};

export function validarObra(st: ObraState): ResultadoValidar {
  const errores: Diagnostico[] = [];
  const avisos: Diagnostico[] = [];
  const cuantos: Record<string, number> = {};
  const anota = (lista: Diagnostico[], d: Diagnostico) => {
    cuantos[d.codigo] = (cuantos[d.codigo] ?? 0) + 1;
    if (cuantos[d.codigo]! <= TOPE) lista.push(d);
  };
  const error = (d: Diagnostico) => anota(errores, d);
  const aviso = (d: Diagnostico) => anota(avisos, d);

  // Contenedores: ids únicos.
  const idsCont = new Set<string>();
  const contenedoresDe = new Map<string, Set<string>>();
  for (const ch of st.chapters as Chapter[]) {
    const subs = new Set<string>();
    for (const id of [ch.id, ...flattenContainers(ch).map((f) => f.sub.id)]) {
      if (idsCont.has(id))
        error({
          codigo: 'contenedor/id-repetido',
          mensaje: `hay dos contenedores con el id ${id}`,
          ref: ch.code,
        });
      idsCont.add(id);
      if (id !== ch.id) subs.add(id);
    }
    contenedoresDe.set(ch.id, subs);
  }

  // Partidas huérfanas: una lista sin capítulo no la pinta nadie, pero sumaría.
  for (const chId of Object.keys(st.partidas)) {
    if (!contenedoresDe.has(chId) && (st.partidas[chId]?.length ?? 0) > 0) {
      error({
        codigo: 'partidas/capitulo-inexistente',
        mensaje: `hay ${st.partidas[chId]!.length} partida(s) de un capítulo que no existe (${chId})`,
      });
    }
  }

  const idsPartida = new Set<string>();
  const idsLinea = new Set<string>();
  const codigos = new Map<string, Partida[]>();
  for (const ch of st.chapters) {
    const lista: Partida[] = st.partidas[ch.id] ?? [];
    if (lista.length === 0 && !ch.children?.length)
      aviso({
        codigo: 'capitulo/vacio',
        mensaje: `el capítulo ${ch.code} ${ch.title} no tiene partidas`,
        ref: ch.code,
      });
    for (const p of lista) {
      const ref = p.pos;
      if (idsPartida.has(p.id))
        error({
          codigo: 'partida/id-repetido',
          mensaje: `hay dos partidas con el id ${p.id}`,
          ref,
        });
      idsPartida.add(p.id);
      if (p.sub != null && !contenedoresDe.get(ch.id)!.has(p.sub)) {
        error({
          codigo: 'partida/sub-inexistente',
          mensaje: `la partida ${ref} cuelga de un subcapítulo que no está en su capítulo`,
          ref,
        });
      }
      if (!finito(p.precio) || p.precio < 0)
        error({
          codigo: 'partida/precio-invalido',
          mensaje: `el precio de la partida ${ref} no es un número válido`,
          ref,
        });
      if (p.cantidad !== undefined && (!finito(p.cantidad) || p.cantidad < 0)) {
        error({
          codigo: 'partida/cantidad-invalida',
          mensaje: `la cantidad fija de la partida ${ref} no es un número válido`,
          ref,
        });
      }
      p.med.forEach((l, i) => {
        if (idsLinea.has(l.id))
          error({
            codigo: 'linea/id-repetido',
            mensaje: `la línea ${i + 1} de la partida ${ref} repite un id`,
            ref,
          });
        idsLinea.add(l.id);
        for (const d of ['uds', 'largo', 'ancho', 'alto'] as const) {
          const v = l[d];
          if (v !== '' && !finito(v))
            error({
              codigo: 'linea/numero-invalido',
              mensaje: `la línea ${i + 1} de la partida ${ref} tiene «${d}» que no es un número`,
              ref,
            });
        }
      });
      for (const it of p.items) {
        if (!st.recursos[it.code])
          error({
            codigo: 'partida/recurso-inexistente',
            mensaje: `el descompuesto de la partida ${ref} usa el recurso ${it.code}, que no está en el banco`,
            ref,
          });
      }

      const propuestas = p.med.filter((l) => origenCadLegible(l.origen) && l.origen.propuesta);
      if (propuestas.length)
        aviso({
          codigo: 'medicion/propuesta',
          mensaje: `la partida ${ref} ${p.title} tiene ${propuestas.length} línea(s) medidas en el plano que el técnico no ha dado por buenas (se revisan en la app)`,
          ref,
        });
      const retocadas = p.med.filter((l) => origenCadLegible(l.origen) && lineaRetocada(l));
      if (retocadas.length)
        aviso({
          codigo: 'medicion/retocada',
          mensaje: `la partida ${ref} ${p.title} tiene ${retocadas.length} línea(s) medidas en el plano con alguna casilla cambiada a mano`,
          ref,
        });

      // Las líneas derivadas que no se pueden calcular: se quedan con sus números.
      for (const [i, l] of p.med.entries()) {
        if (!origenDerivadaLegible(l.origen)) continue;
        const estado = estadoDerivada(st.partidas, p.id, l as MedLine & { origen: OrigenDerivada });
        if (estado === 'al-dia') continue;
        aviso({
          codigo: `derivada/${estado}`,
          mensaje: `la línea ${i + 1} de la partida ${ref} ${p.title} sale de otra partida ${TEXTO_DERIVADA[estado]}`,
          ref,
        });
      }

      if (!p.ud.trim())
        aviso({ codigo: 'partida/sin-unidad', mensaje: `la partida ${ref} no tiene unidad`, ref });
      if (!(p.precio > 0))
        aviso({
          codigo: 'partida/sin-precio',
          mensaje: `la partida ${ref} ${p.title} no tiene precio`,
          ref,
        });
      const fuente = fuenteDePrecio(p, st.recursos);
      if (sinFuente(fuente))
        aviso({
          codigo: 'precio/sin-fuente',
          mensaje: `la partida ${ref} ${p.title} tiene el precio ${fuente.tipo === 'oferta' ? 'de una oferta' : 'puesto a mano'} y no dice de dónde sale`,
          ref,
        });
      if (p.med.length === 0 && !((p.cantidad ?? 0) > 0)) {
        aviso({
          codigo: 'partida/sin-cantidad',
          mensaje: `la partida ${ref} ${p.title} no tiene medición ni cantidad`,
          ref,
        });
      }
      const code = p.code.trim();
      if (code && code !== '——') codigos.set(code, [...(codigos.get(code) ?? []), p]);
    }
  }
  // Homónimas DISTINTAS: el .bc3 las exporta renombradas (`core/bc3export`, D2).
  // Las idénticas (la misma partida en dos sitios) comparten concepto: no se avisa.
  const firma = (p: Partida) =>
    JSON.stringify([
      p.title,
      p.ud,
      p.precio,
      p.desc,
      p.items.map((it) => [it.code, it.type, it.cantidad]),
    ]);
  for (const [code, ps] of codigos) {
    if (ps.length > 1 && new Set(ps.map(firma)).size > 1) {
      const refs = ps.map((p) => p.pos);
      aviso({
        codigo: 'partida/codigo-repetido',
        mensaje: `el código ${code} lo llevan ${ps.length} partidas distintas (${refs.join(', ')}): al exportar a .bc3 se renombran ${code}.2, ${code}.3…`,
        ref: refs[0],
      });
    }
  }

  // El plan de medición: lo que falta por aprobar, por medir y por comprobar.
  const resumenes = (st.planMedicion?.filas ?? []).map((f) => resumenFila(f, st.partidas));
  const sinAprobar = resumenes.filter((r) => r.estado === 'sin-aprobar');
  if (sinAprobar.length)
    aviso({
      codigo: 'plan/sin-aprobar',
      mensaje: `el plan de medición tiene ${sinAprobar.length} fila(s) sin aprobar (${sinAprobar
        .slice(0, 5)
        .map((r) => r.fila.id)
        .join(', ')}${sinAprobar.length > 5 ? '…' : ''}): las aprueba el técnico en la app`,
    });
  for (const r of resumenes) {
    const ref = r.partida?.pos;
    const cual = `la fila ${r.fila.id} (${r.fila.que})`;
    if (!r.partida)
      aviso({ codigo: 'plan/sin-partida', mensaje: `${cual} no tiene partida a la que ir` });
    if (r.estado === 'pendiente')
      aviso({ codigo: 'plan/pendiente', mensaje: `${cual} está aprobada y sin medir`, ...(ref ? { ref } : {}) });
    else if (r.estado === 'medida')
      aviso({
        codigo: 'plan/sin-comprobar',
        mensaje: `${cual} está medida y sin comprobar por otro método`,
        ...(ref ? { ref } : {}),
      });
    else if (r.estado === 'no-cuadra' && r.fila.comprobacion)
      aviso({
        codigo: 'plan/no-cuadra',
        mensaje: `${cual} no cuadra: ${r.fila.comprobacion.medido} ${r.unidad} por la consulta y ${r.fila.comprobacion.otro} por ${r.fila.comprobacion.metodo}`,
        ...(ref ? { ref } : {}),
      });
  }
  // Con plan, lo medido a mano se dice: nadie puede repetirlo sobre el plano.
  if (resumenes.length) {
    const aMano = Object.values(st.partidas)
      .flat()
      .filter((p) => p.med.length > 0 && !p.med.some((l) => l.origen !== undefined));
    if (aMano.length)
      aviso({
        codigo: 'medicion/sin-origen',
        mensaje: `${aMano.length} partida(s) tienen la medición escrita a mano, sin plano del que salga (${aMano
          .slice(0, 5)
          .map((p) => p.pos)
          .join(', ')}${aMano.length > 5 ? '…' : ''})`,
      });
  }

  return { ok: errores.length === 0, errores, avisos, cuantos };
}
