import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { huellaDe } from '../../core/sha256';
import { parseObraJson, usePersistStore, useSessionStore, type ObraMeta } from '../../persist';
import { __resetPlanosForTests, guardarPlano } from '../../persist/planos';
import { useObraStore, useToastStore } from '../../store';
import a0 from '../../test/fixtures/planos/obra-v6-a0.json';
import { useCopiaAccion } from './useCopiaAccion';

const DIA = 86_400_000;
const meta = (ultimaCopia?: string): ObraMeta => ({
  id: 'o1',
  name: 'Obra',
  savedAt: new Date().toISOString(),
  schemaVersion: 5,
  ...(ultimaCopia ? { ultimaCopia } : {}),
});
// Medio día más: el componente lee el reloj al montar, un poco antes que esto.
const haceDias = (n: number) => new Date(Date.now() - (n + 0.5) * DIA).toISOString();

beforeEach(() => {
  usePersistStore.setState({ durability: 'persisted' });
  useSessionStore.setState({ obras: [meta()], activeId: 'o1' });
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useSessionStore.setState({ obras: [], activeId: null });
});

// El recordatorio de copia vive en el menú «⋯»/«Más» (fase 4 de la auditoría
// de UI): `useCopiaAccion` da la entrada, o `null` si no toca recordarla.
describe('useCopiaAccion (Etapa 0)', () => {
  it('sin copia: lo dice, va con punto de aviso y al pulsarla descarga', () => {
    const { result } = renderHook(() => useCopiaAccion());
    expect(result.current).toMatchObject({
      texto: expect.stringMatching(/Aún no has hecho ninguna copia/),
      vencida: true,
    });
    act(() => result.current!.copiar());
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });

  it('obras protegidas y copia de hace 6 días: no aparece; de hace 8, sí', () => {
    useSessionStore.setState({ obras: [meta(haceDias(6))] });
    const { result, rerender } = renderHook(() => useCopiaAccion());
    expect(result.current).toBeNull();
    act(() => useSessionStore.setState({ obras: [meta(haceDias(8))] }));
    rerender();
    expect(result.current?.texto).toMatch(/Última copia descargada: hace 8 días/);
  });

  it('si el navegador puede borrarlas, aparece aunque la copia sea reciente', () => {
    usePersistStore.setState({ durability: 'best-effort' });
    useSessionStore.setState({ obras: [meta(haceDias(1))] });
    const { result } = renderHook(() => useCopiaAccion());
    expect(result.current).toMatchObject({
      label: 'Descargar copia (.json)',
      texto: 'Última copia descargada: ayer',
      vencida: false,
    });
  });

  it('la demo sin guardar (sin obra en el registro) no enseña nada', () => {
    useSessionStore.setState({ obras: [], activeId: null });
    usePersistStore.setState({ durability: 'best-effort' });
    const { result } = renderHook(() => useCopiaAccion());
    expect(result.current).toBeNull();
  });
});

describe('useCopiaAccion con planos [A1]', () => {
  afterEach(() => useObraStore.getState().reset());

  it('la copia es la completa (.zip) y lo dice', async () => {
    await __resetPlanosForTests();
    const bytes = new TextEncoder().encode('%PDF-1.4 recordatorio').buffer;
    const h = await huellaDe(bytes);
    const huellaA0 = (a0 as { planos: { huella: string }[] }).planos[0]!.huella;
    useObraStore.getState().loadObra(parseObraJson(JSON.stringify(a0).split(huellaA0).join(h)));
    await guardarPlano(h, bytes, 'application/pdf');
    const nombres: string[] = [];
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      nombres.push(this.download);
    });

    // (el sellado asíncrono de la copia del primer test puede haber vaciado la lista)
    useSessionStore.setState({ obras: [meta()], activeId: 'o1' });
    const { result } = renderHook(() => useCopiaAccion());
    expect(result.current?.conPlanos).toBe(true);
    act(() => result.current!.copiar());
    await waitFor(() => expect(useToastStore.getState().msg).toMatch(/^Copia completa \(/));
    expect(nombres).toEqual(['concreta-obra.zip']);
  });
});
