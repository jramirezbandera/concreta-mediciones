/* ===========================================================================
   IgualesFranja — la franja de la herramienta Iguales (C1): qué se ha pinchado,
   cuántos hay, dónde se buscan y con qué comentario entran en la partida.

   No decide nada: enseña lo que le da el visor (`PlanoViewer`), que es quien
   mide (con el motor del dibujo) y quien escribe las líneas.
   =========================================================================== */
import type { ReactNode } from 'react';
import type { LineasCad } from '../../core/cadLineas';
import { lineParcial } from '../../core/medicion';
import { fmtNum } from '../../core/money';
import type { Partida } from '../../core/types';
import type { MedidaVisor } from './cadTipos';
import { NOMBRE_QUE, quesDe, textoMedida, type Ambito, type EstadoIguales, type OpcionesIguales } from './igualesCad';
import styles from './Planos.module.css';

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Lo que casa pero está dentro de otros bloques (la leyenda, una planta pegada). */
function textoEnBloques(b: MedidaVisor['enBloques']): string {
  // Un bloque pegado («A$C…») o anónimo («*U…») no tiene un nombre que decir.
  const nombres = b.nombres.filter((n) => !/^A\$C|^\*/i.test(n));
  const donde = nombres.length
    ? `${nombres.slice(0, 2).join(', ')}${nombres.length > 2 ? '…' : ''}`
    : b.nombres.length === 1
      ? 'otro bloque'
      : 'otros bloques';
  return `Hay ${b.elementos} más dentro de ${donde} (puede ser la leyenda): ${b.elementos === 1 ? 'no se cuenta' : 'no se cuentan'}.`;
}

export function IgualesFranja({
  estado,
  hayHojas,
  partida,
  prefijo,
  medida,
  problema,
  lineas,
  pide,
  onOp,
  onTexto,
  onZona,
  onCrear,
  onSoltar,
}: {
  estado: EstadoIguales;
  hayHojas: boolean;
  partida: Partida | null;
  prefijo: string;
  /** Lo que da el dibujo para lo elegido. */
  medida: MedidaVisor | null;
  /** Por qué no se puede medir o escribir (unidades, la partida no lo admite…). */
  problema: string | null;
  lineas: LineasCad | null;
  /** Lo que pide la partida (sus dimensiones fijas, la superficie directa). */
  pide?: ReactNode;
  onOp: (op: Partial<OpcionesIguales>) => void;
  onTexto: (t: string) => void;
  /** Marcar (o volver a marcar) la zona. */
  onZona: () => void;
  onCrear: () => void;
  /** Soltar lo elegido para pinchar otra cosa. */
  onSoltar: () => void;
}) {
  const el = estado.elegido;
  if (estado.marcando)
    return (
      <p className={styles.franjaTexto}>
        {estado.marcando.a
          ? 'Pincha la esquina contraria de la zona.'
          : 'Pincha una esquina de la zona en la que se busca.'}{' '}
        Esc lo deja.
      </p>
    );
  if (!el)
    return (
      <p className={styles.franjaTexto}>
        {partida
          ? 'Iguales: pincha un símbolo para contar todos los que hay, o una línea para medir las de su capa.'
          : 'Abre una partida para medir: elígela en «Midiendo en».'}
      </p>
    );
  const ques = quesDe(el);
  const { op } = estado;
  const ok = lineas?.ok ? lineas : null;
  const n = ok?.lineas.length ?? 0;
  const total = ok ? ok.lineas.reduce((s, l) => s + lineParcial(l), 0) : 0;
  const aviso =
    problema ??
    (lineas && !lineas.ok ? mayuscula(lineas.mensaje) : null) ??
    (medida?.noCuadran
      ? `${medida.noCuadran} ${medida.noCuadran === 1 ? 'recinto no cuadra' : 'recintos no cuadran'} con la superficie escrita dentro.`
      : null) ??
    (medida?.enBloques.elementos ? textoEnBloques(medida.enBloques) : null);
  return (
    <div className={styles.iguales}>
      <div className={styles.igualesFila}>
        <strong className={styles.igualesQue} data-iguales-medida="">
          {medida ? textoMedida(medida, el) : el.clase === 'bloque' ? el.bloque : el.capa}
        </strong>
        {ques.length > 1 && (
          <label className={styles.igualesOpcion}>
            <span className={styles.srOnly}>Qué se mide</span>
            <select
              aria-label="Qué se mide"
              value={op.que}
              onChange={(e) => onOp({ que: e.target.value as OpcionesIguales['que'] })}
            >
              {ques.map((q) => (
                <option key={q} value={q}>
                  {NOMBRE_QUE[q]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={styles.igualesOpcion}>
          <span className={styles.srOnly}>Dónde se busca</span>
          <select
            aria-label="Dónde se busca"
            value={!hayHojas && op.ambito === 'hoja' ? 'todo' : op.ambito}
            onChange={(e) => {
              const a = e.target.value as Ambito;
              if (a === 'zona') onZona();
              else onOp({ ambito: a });
            }}
          >
            {hayHojas && <option value="hoja">En esta hoja</option>}
            <option value="zona">En una zona…</option>
            <option value="todo">En todo el dibujo</option>
          </select>
        </label>
        {op.ambito === 'zona' && (
          <button type="button" className={styles.btn} onClick={onZona}>
            Cambiar la zona
          </button>
        )}
        {el.clase === 'bloque' && (
          <label className={styles.igualesCasilla}>
            <input type="checkbox" checked={op.soloCapa} onChange={(e) => onOp({ soloCapa: e.target.checked })} />
            Solo en la capa {el.capa}
          </label>
        )}
        {(op.que === 'area' || op.que === 'perimetro') && (
          <label className={styles.igualesCasilla}>
            <input type="checkbox" checked={op.porElemento} onChange={(e) => onOp({ porElemento: e.target.checked })} />
            Una línea por recinto
          </label>
        )}
        {(op.que === 'area' || op.que === 'perimetro') && el.capaConSombreados && (
          <label
            className={styles.igualesCasilla}
            title={
              el.sombreado
                ? 'Lo pinchado es un sombreado: cuenta siempre'
                : 'Las superficies que solo están sombreadas en esta capa. El sombreado que rellena un recinto no se cuenta dos veces'
            }
          >
            <input
              type="checkbox"
              checked={op.sombreados || !!el.sombreado}
              disabled={!!el.sombreado}
              onChange={(e) => onOp({ sombreados: e.target.checked })}
            />
            Con los sombreados
          </label>
        )}
        {aviso && <span className={`${styles.previa} ${styles.previaMotivo}`}>{aviso}</span>}
      </div>
      <div className={styles.igualesFila}>
        {prefijo && <span className={styles.prefijo}>{prefijo.replace(/ · $/, '')}</span>}
        <input
          data-comentario-iguales=""
          className={styles.comentario}
          value={estado.texto}
          placeholder="Comentario (Enchufes, Tabique de 7…)"
          aria-label="Comentario de las líneas"
          onChange={(e) => onTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            onCrear();
          }}
        />
        {ok && partida && (
          <span className={`mono ${styles.previa}`}>
            {n === 1 ? '1 línea' : `${n} líneas`} → {fmtNum(total)} {partida.ud}
            {ok.cambioForma && ' · la partida pasa a Superficie directa'}
          </span>
        )}
        {pide}
        <div className={styles.nombrandoAcciones}>
          <button type="button" className={styles.btn} onClick={onSoltar}>
            Descartar
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimario}`} disabled={!ok} onClick={onCrear}>
            {n > 1 ? `Añadir ${n} líneas` : 'Añadir la línea'}
          </button>
        </div>
      </div>
    </div>
  );
}
