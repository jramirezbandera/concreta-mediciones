/* El asistente busca en las bases de referencia: el modelo pide buscar_referencia,
   la app busca sola, le devuelve los resultados en un turno automático y, con el
   id (R1), puede copiar la partida al presupuesto. */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../ai/providers/gemini', () => ({ chatRaw: vi.fn() }));
vi.mock('../../core/refdata', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/refdata')>();
  const BASE = {
    id: 'base-test',
    kind: 'base',
    name: 'BCCA de prueba',
    org: 'Test',
    chapters: [{ id: 'u', code: '1', title: 'Precios Unitarios' }],
    partidas: {
      u: [
        {
          id: 'b1',
          pos: '1.1',
          code: '01ALH00005',
          title: 'DEMOLICIÓN DE DOBLE TABIQUE A LA CAPUCHINA',
          ud: 'm2',
          precio: 13.25,
          desc: 'Con medios manuales.',
          items: [],
        },
      ],
    },
  };
  return { ...actual, REF_SOURCES: [BASE] };
});

import { chatRaw } from '../../ai/providers/gemini';
import { AsistenteChat } from './AsistenteChat';
import {
  __resetAiSettingsForTests,
  olvidarFuentes,
  useAiSettings,
  type ChatRequest,
} from '../../ai';
import { blankObraData, useObraStore } from '../../store';
import { useSessionStore } from '../../persist';

const mockChat = chatRaw as unknown as Mock;

beforeEach(() => {
  __resetAiSettingsForTests();
  olvidarFuentes();
  useAiSettings.getState().setKey('gemini', 'k');
  useSessionStore.getState().setReadonly(false);
  useObraStore.setState({
    ...blankObraData(),
    chapters: [{ id: 'c1', code: '1', title: 'Demoliciones', children: [] }],
    partidas: { c1: [] },
    active: 'c1',
  });
  mockChat.mockReset();
});

async function send(text: string): Promise<void> {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Escribe tu consulta o una orden'), text);
  await user.click(screen.getByRole('button', { name: 'Enviar' }));
}

describe('AsistenteChat · buscar en referencia', () => {
  it('busca, devuelve los resultados al modelo y copia el elegido', async () => {
    mockChat
      .mockResolvedValueOnce({
        reply: 'Busco en las bases.',
        ops: [{ op: 'buscar_referencia', consulta: 'capuchina' }],
      })
      .mockResolvedValueOnce({ reply: 'R1: 01ALH00005, 13,25 €/m2.', ops: null })
      .mockResolvedValueOnce({
        reply: 'La copio.',
        ops: [{ op: 'copiar_referencia', ref: 'R1', capitulo: '1' }],
      });
    render(<AsistenteChat />);
    await send('¿hay demolición de muro capuchina en las bases?');

    expect(await screen.findByText('R1: 01ALH00005, 13,25 €/m2.')).toBeInTheDocument();
    expect(screen.getByText(/Busqué «capuchina»: 1 resultado/)).toBeInTheDocument();
    expect(mockChat).toHaveBeenCalledTimes(2);

    // 1.ª petición: el modelo sabe qué bases hay. 2.ª: recibe los resultados.
    const req1 = mockChat.mock.calls[0]![0] as ChatRequest;
    expect(req1.system.volatile).toContain(
      'REFERENCIA (para buscar_referencia): bases de precios: BCCA de prueba',
    );
    const req2 = mockChat.mock.calls[1]![0] as ChatRequest;
    const ultimo = req2.turns[req2.turns.length - 1]!;
    expect(ultimo.role).toBe('user');
    expect(ultimo.text).toContain('R1 · BCCA de prueba · 01ALH00005');
    // El turno automático no se pinta como mensaje del usuario.
    expect(screen.queryByText(/La app ha hecho la búsqueda/)).toBeNull();

    await send('métela en el capítulo 1');
    await waitFor(() => expect(useObraStore.getState().partidas.c1).toHaveLength(1));
    const p = useObraStore.getState().partidas.c1![0]!;
    expect(p.code).toBe('01ALH00005');
    expect(p.baseSource).toBe('BCCA de prueba');
  });

  it('no encadena búsquedas sin fin', async () => {
    mockChat.mockResolvedValue({
      reply: 'Busco otra vez.',
      ops: [{ op: 'buscar_referencia', consulta: 'capuchina' }],
    });
    render(<AsistenteChat />);
    await send('busca capuchina');
    expect(await screen.findByText(/No busqué más/)).toBeInTheDocument();
    expect(mockChat).toHaveBeenCalledTimes(4); // la del usuario + 3 rondas
  });
});
