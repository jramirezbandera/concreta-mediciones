#!/usr/bin/env node
/* ===========================================================================
   scripts/capturas-ui — juego de capturas de referencia de la interfaz
   (auditoría de UI, fase 7). Recorre las vistas principales, los menús y los
   diálogos a 390, 820 y 1440 px, en oscuro y claro, con la obra de ejemplo
   (`core/seed`) y el plano sintético del sandbox. Sin datos de cliente.

   Uso (con el servidor de desarrollo arrancado):
     npx vite --port 5197 --strictPort
     node scripts/capturas-ui.mjs [carpeta] [--url http://localhost:5197]
                                  [--solo escena1,escena2] [--anchos 390,1440]
                                  [--temas dark,light]

   Necesita el navegador sin interfaz de gstack (`browse`): toma la ruta de
   `$B` o, si no está, de `~/.claude/skills/gstack/browse/dist/browse`. Usa su
   propio fichero de estado (`BROWSE_STATE_FILE`) para no pisar el navegador de
   otra sesión, y lo cierra al acabar.
   =========================================================================== */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (nombre, porDefecto) => {
  const i = args.indexOf(`--${nombre}`);
  return i >= 0 ? args[i + 1] : porDefecto;
};
const posicionales = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const carpeta = path.resolve(posicionales[0] ?? 'docs/auditoria-ui/final');
const url = opt('url', 'http://localhost:5197').replace(/\/$/, '');
const solo = opt('solo', '')?.split(',').filter(Boolean) ?? [];
const anchos = opt('anchos', '390,820,1440').split(',').map(Number);
const temas = opt('temas', 'dark,light').split(',');
const ALTO = { 390: 844, 820: 1180, 1440: 900 };

const B =
  process.env.B ||
  path.join(
    os.homedir(),
    '.claude/skills/gstack/browse/dist',
    process.platform === 'win32' ? 'browse.exe' : 'browse',
  );
const env = {
  ...process.env,
  BROWSE_STATE_FILE:
    process.env.BROWSE_STATE_FILE || path.join(os.tmpdir(), 'capturas-ui-browse.json'),
};
const b = (...a) =>
  execFileSync(B, a, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/* Ayudas que se inyectan en la página antes de cada preparación. */
const AYUDAS = `
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const obra = async () => (await import('/src/store/obraStore.ts')).useObraStore.getState();
  const visible = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const etiquetas = (el) =>
    [el.getAttribute('aria-label'), el.getAttribute('title'), el.textContent].filter(Boolean).map((t) => t.trim());
  const boton = (texto, exacto) =>
    [...document.querySelectorAll('button, [role=tab], [role=menuitem], [role=menuitemradio], [role=option]')]
      .filter(visible)
      .find((el) => etiquetas(el).some((t) => (exacto ? t === texto : t.startsWith(texto))));
  const pulsa = async (texto, exacto = false) => {
    const el = boton(texto, exacto);
    if (!el) throw new Error('No encuentro el botón «' + texto + '»');
    el.click();
    await espera(400);
  };
  const pulsaSel = async (sel) => {
    const el = [...document.querySelectorAll(sel)].find(visible);
    if (!el) throw new Error('No encuentro ' + sel);
    el.click();
    await espera(400);
  };
  // El «⋯» de la barra superior (o «Más» de la barra inferior en móvil).
  const abreMas = () => (innerWidth < 760 ? pulsa('Más', true) : pulsa('Más acciones'));
`;

/* Escenas. `prep` corre en la página (async) con las ayudas de arriba.
   `anchos` limita la escena a esos anchos. */
const ESCENAS = [
  { id: 'presupuesto', prep: `(await obra()).setView('presupuesto');` },
  {
    id: 'presupuesto-partida',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      await pulsa('Desplegar partida 1.1.1');`,
  },
  { id: 'resumen', prep: `(await obra()).setView('resumen');` },
  { id: 'certificaciones', prep: `(await obra()).setView('certificaciones');` },
  { id: 'ofertas', prep: `(await obra()).setView('ofertas');` },
  { id: 'anejos', prep: `(await obra()).setView('anejos');` },
  { id: 'importar', prep: `(await obra()).setView('import');` },
  {
    id: 'referencia',
    prep: `const s = await obra(); s.setView('presupuesto'); s.setRefOpen(true);`,
  },
  {
    id: 'asistente',
    prep: `const s = await obra(); s.setView('presupuesto'); s.setAsistenteOpen(true);`,
  },
  {
    id: 'planos',
    prep: `const m = await import('/src/features/planos/ejemplo.ts'); await m.abrirEjemploPlanos(); await espera(1500);`,
  },
  // Menús
  {
    id: 'menu-obra',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      const s = await obra(); await pulsa(s.obra.denominacion);`,
  },
  {
    id: 'menu-mas',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      await abreMas();`,
  },
  {
    id: 'menu-partida',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      await pulsaSel('[title="Más acciones"]:not([aria-label])');`,
  },
  // Diálogos
  {
    id: 'modal-exportar',
    prep: `(await obra()).setView('presupuesto'); await espera(200); await pulsa('Exportar');`,
  },
  {
    id: 'modal-obra',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      await abreMas(); await pulsa('Datos de la obra');`,
  },
  {
    id: 'modal-ayuda',
    prep: `(await obra()).setView('presupuesto'); await espera(200);
      await abreMas(); await pulsa('Ayuda');`,
  },
];

fs.mkdirSync(carpeta, { recursive: true });
const fallos = [];
let hechas = 0;
try {
  for (const ancho of anchos) {
    b('viewport', `${ancho}x${ALTO[ancho] ?? 900}`);
    for (const tema of temas) {
      b('goto', `${url}/`);
      b('js', `localStorage.setItem('concreta.theme', '${tema}'); 'ok'`);
      for (const e of ESCENAS) {
        if (solo.length && !solo.includes(e.id)) continue;
        if (e.anchos && !e.anchos.includes(ancho)) continue;
        const fichero = path.join(carpeta, `${e.id}-${ancho}-${tema}.png`);
        try {
          b('goto', `${url}/`);
          // Cada escena parte de la obra de ejemplo recién cargada.
          b(
            'js',
            `(async () => { ${AYUDAS} await espera(300); (await obra()).reset(); await espera(300); ${e.prep} await espera(600); return 'ok'; })()`,
          );
          b('screenshot', '--viewport', fichero);
          hechas++;
          process.stdout.write(`✓ ${path.basename(fichero)}\n`);
        } catch (err) {
          fallos.push(
            `${e.id}-${ancho}-${tema}: ${
              String(err.stderr || err.message)
                .trim()
                .split('\n')[0]
            }`,
          );
          process.stdout.write(`✗ ${e.id}-${ancho}-${tema}\n`);
        }
      }
    }
  }
} finally {
  // El ejemplo de planos deja la pestaña sin guardar; la obra de ejemplo queda
  // en IndexedDB del navegador sin interfaz, que no es el del usuario.
  try {
    b('stop');
  } catch {
    /* ya parado */
  }
}
console.log(`\n${hechas} capturas en ${carpeta}`);
if (fallos.length) {
  console.log(`Fallos (${fallos.length}):\n  ${fallos.join('\n  ')}`);
  process.exitCode = 1;
}
