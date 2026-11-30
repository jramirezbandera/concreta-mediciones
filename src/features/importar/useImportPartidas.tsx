import { useRef, type ReactNode } from 'react';
import { useToastStore } from '../../store';

/**
 * El selector de ficheros de «Importar partidas», separado de quien lo abre: la
 * barra superior lo abre con un botón y el menú «Más» con una entrada, y el
 * `<input>` tiene que seguir montado cuando el menú ya se ha cerrado (su
 * `onChange` llega después). Quien lo usa pinta `input` donde no se desmonte.
 */
export function useImportPartidas(): { elegir: () => void; input: ReactNode } {
  const inputRef = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={inputRef}
      type="file"
      accept=".bc3"
      multiple
      hidden
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        // Import dinámico: el parser FIEBDC (~117 KB) NO entra en el bundle
        // inicial; se carga solo al importar (igual que ImportarView). El
        // .catch (E-05): si el chunk no carga (offline, deploy que purgó los
        // assets de la sesión), el clic dejaba de hacer nada sin rastro.
        if (files.length > 0)
          void import('./importPartida')
            .then((m) => m.importPartidasFromFiles(files))
            .catch(() =>
              useToastStore.getState().show('No se pudo cargar el importador. Recarga la página.'),
            );
        e.target.value = ''; // permite reimportar los mismos ficheros
      }}
    />
  );
  return { elegir: () => inputRef.current?.click(), input };
}
