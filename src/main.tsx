import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { watchDurability } from './persist/durability';
import { armarCarpeta, hayCarpetas, ponerAdjuntadorDeDibujos } from './persist/carpeta';
import { hydrate } from './persist/sync';
import { useObraStore } from './store';
import { initHistory } from './store/temporal';
import { UpdatePrompt, startUpdateWatcher } from './update';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el elemento #root');

// F6.1: hidratar la obra persistida ANTES del primer render (los hooks correrían
// tras render → parpadeo demo→obra). `hydrate` muta el store si hay datos sanos;
// el render ve ya la obra correcta. Pase lo que pase (vacío/corrupto/IDB caído)
// arrancamos: la demo en memoria es el peor caso. El boundary (E-03) evita la
// pantalla en blanco + autosave del estado roto si un render lanza.
void hydrate().finally(() => {
  // Arranca el historial de Deshacer/Rehacer DESPUÉS de hidratar: la obra cargada
  // es la línea base y no se registra como una edición.
  initHistory(useObraStore);
  // Que el navegador no borre las obras por su cuenta: se pide con el primer
  // guardado de la sesión, nunca al cargar (Firefox pregunta al usuario).
  watchDurability();
  // La obra en su carpeta (Chrome y Edge): la sincroniza con su fichero mientras
  // es la activa, en los dos sentidos (docs/plan-agente-carpeta.md F3).
  if (hayCarpetas()) {
    // Los DWG que nombra la obra y están en su carpeta se adjuntan solos, con el
    // código del visor de planos, que se carga aparte.
    ponerAdjuntadorDeDibujos((d) =>
      import('./features/planos/deCarpeta').then((m) => m.adjuntarDeCarpeta(d)),
    );
    armarCarpeta();
  }
  createRoot(root).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
      {/* FUERA del boundary: un chunk purgado por un deploy tumba la App entera
          (lazy sin cargar), y justo entonces el aviso tiene que seguir ahí. */}
      <UpdatePrompt />
    </StrictMode>,
  );
  // Aviso de versión nueva: solo en el build publicado (en dev no hay version.json).
  if (import.meta.env.PROD) startUpdateWatcher();
});
