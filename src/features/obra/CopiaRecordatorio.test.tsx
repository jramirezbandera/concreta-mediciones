import 'fake-indexeddb/auto';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { huellaDe } from '../../core/sha256';
import { parseObraJson, usePersistStore, useSessionStore, type ObraMeta } from '../../persist';
import { __resetPlanosForTests, guardarPlano } from '../../persist/planos';
import { useObraStore, useToastStore } from '../../store';
import a0 from '../../test/fixtures/planos/obra-v6-a0.json';
import { CopiaRecordatorio } from './CopiaRecordatorio';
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

describe('CopiaRecordatorio (Etapa 0)', () => {
  it('sin copia: botón con el texto en la etiqueta y punto de aviso; al pulsarlo descarga', () => {
    render(<CopiaRecordatorio />);
    const btn = screen.getByRole('button', { name: /Aún no has hecho ninguna copia/ });
    fireEvent.click(btn);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });

  it('obras protegidas y copia de hace 6 días: no aparece; de hace 8, sí', () => {
    useSessionStore.setState({ obras: [meta(haceDias(6))] });
    const { rerender } = render(<CopiaRecordatorio />);
    expect(screen.queryByRole('button')).toBeNull();
    act(() => useSessionStore.setState({ obras: [meta(haceDias(8))] }));
    rerender(<CopiaRecordatorio />);
    expect(
      screen.getByRole('button', { name: /Última copia descargada: hace 8 días/ }),
    ).toBeInTheDocument();
  });

  it('si el navegador puede borrarlas, aparece aunque la copia sea reciente', () => {
    usePersistStore.setState({ durability: 'best-effort' });
    useSessionStore.setState({ obras: [meta(haceDias(1))] });
    // La acción que el menú «Más» pinta como una entrada suya.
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
    render(<CopiaRecordatorio />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('CopiaRecordatorio con planos [A1]', () => {
  afterEach(() => useObraStore.getState().reset());

  it('la copia es la completa (.zip) y lo dice', async () => {
    await __resetPlanosForTests();
    const bytes = new TextEncoder().encode('%PDF-1.4 recordatorio').buffer;
    const h = await huellaDe(bytes);
    const huellaA0 = (a0 as { planos: { huella: string }[] }).planos[0]!.huella;
    useObraStore.getState().loadObra(parseObraJson(JSON.stringify(a0).split(huellaA0).join(h)));
    await guardarPlano(h, bytes, 'application/pdf');
    const nombres: string[] = [];
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      nombres.push(this.download);
    });

    // (el sellado asíncrono de la copia del primer test puede haber vaciado la lista)
    useSessionStore.setState({ obras: [meta()], activeId: 'o1' });
    render(<CopiaRecordatorio />);
    fireEvent.click(screen.getByRole('button', { name: /Descargar copia completa de la obra, con sus planos \(\.zip\)/ }));
    await waitFor(() => expect(useToastStore.getState().msg).toMatch(/^Copia completa \(/));
    expect(nombres).toEqual(['concreta-obra.zip']);
  });
});
