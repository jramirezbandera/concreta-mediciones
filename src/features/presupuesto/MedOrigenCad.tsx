/* ===========================================================================
   MedOrigenCad — marcador de una línea medida sobre un plano DWG o DXF (B2).
   (docs/plan-medicion-agentica-planos.md §5)

   Estas líneas las escribe el agente con `medir_en_plano`: la cantidad la pone
   el dibujo y la línea guarda la consulta. El marcador es el mismo botón que el
   de las líneas del PDF (`MedOrigen`), con sus estados:

     · «?» propuesta: la midió Claude y el técnico aún no la ha dado por buena;
     · «✎» retocada: alguna casilla ya no es la que dio el plano;
     · normal: dada por buena.

   El popover dice de qué dibujo sale y con qué consulta, y deja darla por
   buena, sola o con las demás de la partida. Si ese dibujo está adjunto como
   plano de la obra (C1), «Ver en plano» lo abre en su hoja con lo que se
   contó marcado; si no, dice qué fichero adjuntar.
   =========================================================================== */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components';
import { describirConsulta } from '../../core/cadConsulta';
import { fmtNum } from '../../core/money';
import { origenCadLegible } from '../../core/planoDatos';
import { lineaRetocada } from '../../core/planoMedida';
import type { MedLine, OrigenCad } from '../../core/types';
import { useSessionStore } from '../../persist';
import { usePlanoUiStore } from '../../store/planoUiStore';
import { hojaDeOrigen, planoDeOrigen } from '../planos/cadMarcas';
import { useObraStore, useToastStore, type MedResult } from '../../store';
import { textoResultado } from '../../store/motivos';
import styles from './Presupuesto.module.css';

const UNIDAD: Record<OrigenCad['magnitud'], string> = {
  recuento: 'ud',
  longitud: 'm',
  perimetro: 'm',
  area: 'm²',
};

/** Lo medido, como se lee: «3 ud», «12,50 m²». */
function medido(o: OrigenCad): string {
  const n = o.magnitud === 'recuento' ? String(o.cantidad) : fmtNum(o.cantidad);
  return `${n} ${UNIDAD[o.magnitud]}`;
}

function parte(o: OrigenCad): string {
  if (o.parte.por === 'hoja')
    return o.parte.hoja === 0 ? 'Fuera de las hojas' : `Hoja ${o.parte.hoja}`;
  if (o.parte.por === 'elemento') return 'Un elemento';
  return o.elementos === 1 ? '1 elemento' : `${o.elementos} elementos`;
}

/** Las líneas de la partida de `lineId` que siguen como propuesta. */
function propuestasDeLaPartida(lineId: string): string[] {
  for (const ps of Object.values(useObraStore.getState().partidas))
    for (const p of ps ?? [])
      if (p.med.some((l) => l.id === lineId))
        return p.med
          .filter((l) => origenCadLegible(l.origen) && l.origen.propuesta)
          .map((l) => l.id);
  return [];
}

export function MedOrigenCad({
  line,
  numero,
  chip = false,
}: {
  line: MedLine;
  numero: number;
  chip?: boolean;
}) {
  const readonly = useSessionStore((s) => s.readonly);
  const planos = useObraStore((s) => s.planos);
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('pointerdown', fuera);
    return () => document.removeEventListener('pointerdown', fuera);
  }, [abierto]);

  const o = line.origen;
  if (!origenCadLegible(o)) return null;
  const propuesta = !!o.propuesta;
  const retocada = lineaRetocada(line);
  const estado = retocada
    ? 'retocada a mano'
    : propuesta
      ? 'propuesta, sin revisar'
      : 'medida en el plano';
  const accion = (hacer: () => MedResult, hecho: string) => {
    setAbierto(false);
    const r = hacer();
    if (r.ids.length) useToastStore.getState().show(hecho);
    else useToastStore.getState().show(textoResultado(r), undefined, { tone: 'error' });
  };
  const darPorBuenas = (ids: string[], hecho: string) =>
    accion(
      () =>
        useObraStore.getState().acceptCadPropuestas({
          lineIds: ids,
          expect: { docToken: useObraStore.getState().docToken },
        }),
      hecho,
    );
  const hermanas = abierto && propuesta ? propuestasDeLaPartida(line.id) : [];
  const plano = planoDeOrigen(o, planos);
  const verEnPlano = () => {
    if (!plano) return;
    setAbierto(false);
    usePlanoUiStore.getState().pedirDestacar({
      planoId: plano.id,
      pagina: Math.min(hojaDeOrigen(o), plano.paginas),
      formaId: o.medicionId,
      lineId: line.id,
    });
    useObraStore.getState().setPlanosOpen(true);
  };

  return (
    <span ref={ref} className={styles.origenWrap}>
      <button
        type="button"
        tabIndex={-1}
        className={`tcol mono ${chip ? styles.origenChip : styles.origenBtn} ${retocada ? styles.origenRetocada : ''} ${propuesta ? styles.origenPropuesta : ''}`}
        title={`Línea ${numero}: ${estado}. De dónde sale`}
        aria-label={`Línea ${numero}: ${estado}. De dónde sale`}
        aria-expanded={abierto}
        onClick={() => setAbierto((x) => !x)}
      >
        {numero}
        {retocada ? (
          <span aria-hidden="true">✎</span>
        ) : (
          propuesta && <span aria-hidden="true">?</span>
        )}
      </button>
      {abierto && (
        <div
          className={styles.origenPop}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setAbierto(false);
            }
          }}
        >
          <div className={styles.origenPopTit}>
            <Icon name="plano" size={14} /> {o.plano.nombre}
          </div>
          <div className={styles.origenPopMeta}>{describirConsulta(o.consulta)}</div>
          <div className={styles.origenPopMeta}>
            {parte(o)} · {medido(o)} · {new Date(o.at).toLocaleDateString('es-ES')}
          </div>
          {propuesta && (
            <p className={styles.origenPopTexto}>
              La midió Claude sobre el plano. Compruébala y dala por buena.
            </p>
          )}
          {retocada && (
            <p className={styles.origenPopAviso}>
              Retocada a mano: el plano dio {medido(o)} y alguna casilla ya no es esa.
            </p>
          )}
          {!plano && (
            <p className={styles.origenPopTexto}>
              Adjunta «{o.plano.nombre}» en Planos para verla marcada en el dibujo.
            </p>
          )}
          {(plano || (!readonly && (propuesta || retocada))) && (
            <div className={styles.origenPopBtns}>
              {plano && (
                <button type="button" className={styles.origenPopBtn} onClick={verEnPlano}>
                  Ver en plano
                </button>
              )}
              {!readonly && propuesta && (
                <button
                  type="button"
                  className={styles.origenPopBtn}
                  onClick={() => darPorBuenas([line.id], `Línea ${numero} dada por buena`)}
                >
                  Dar por buena
                </button>
              )}
              {!readonly && hermanas.length > 1 && (
                <button
                  type="button"
                  className={styles.origenPopBtn}
                  onClick={() =>
                    darPorBuenas(hermanas, `${hermanas.length} líneas dadas por buenas`)
                  }
                >
                  Dar por buenas las {hermanas.length} de la partida
                </button>
              )}
              {!readonly && retocada && (
                <button
                  type="button"
                  className={styles.origenPopBtn}
                  onClick={() =>
                    accion(
                      () =>
                        useObraStore.getState().unlinkLineOrigen({
                          lineId: line.id,
                          expect: {
                            docToken: useObraStore.getState().docToken,
                            valores: {
                              uds: line.uds,
                              largo: line.largo,
                              ancho: line.ancho,
                              alto: line.alto,
                            },
                          },
                        }),
                      `Línea ${numero} desvinculada del plano: conserva sus números`,
                    )
                  }
                >
                  Desvincular del plano
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
