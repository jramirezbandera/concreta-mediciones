import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportModal } from './ExportModal';
import { useObraStore } from '../../store';

beforeEach(() => {
  useObraStore.getState().reset();
});

const noop = () => {};
const abierto = (over: Partial<Parameters<typeof ExportModal>[0]> = {}) => (
  <ExportModal
    open
    onClose={noop}
    onExportPdf={noop}
    onExportXlsx={noop}
    onExportDocx={noop}
    onExportBc3={noop}
    {...over}
  />
);

/** Elige el listado y el formato y pulsa la única acción del pie. */
function exportar(listado: string, formato: 'PDF' | 'Word' | 'Excel' | 'BC3') {
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${listado}`) }));
  fireEvent.click(screen.getByRole('radio', { name: formato }));
  fireEvent.click(screen.getByRole('button', { name: `Exportar a ${formato}` }));
}

describe('ExportModal — matriz listado × formato (auditoría de UI, fase 6)', () => {
  it('lista la obra completa, los documentos y una fila por certificación', () => {
    render(abierto());
    expect(screen.getByText('Obra completa')).toBeInTheDocument();
    expect(screen.getByText('Presupuesto y mediciones')).toBeInTheDocument();
    expect(screen.getByText('Resumen de presupuesto')).toBeInTheDocument();
    expect(screen.getByText('Cuadro de precios nº 1')).toBeInTheDocument();
    expect(screen.getByText('Cuadro de precios nº 2')).toBeInTheDocument();
    expect(screen.getByText('Certificaciones de obra')).toBeInTheDocument();
    expect(screen.getByText('Certificación nº 1')).toBeInTheDocument();
    expect(screen.getByText('Certificación nº 3')).toBeInTheDocument();
  });

  it('una sola acción en vez de un botón por cruce', () => {
    render(abierto());
    // 6 listados de obra + liquidación + 3 certificaciones del seed = 10 radios de
    // listado, 4 de formato, y un único botón de exportar.
    expect(screen.getAllByRole('radio')).toHaveLength(14);
    expect(screen.getAllByRole('button', { name: /^Exportar a / })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Exportar «/ })).toBeNull();
  });

  it('abre en «Presupuesto y mediciones» y en PDF', () => {
    render(abierto());
    expect(screen.getByRole('radio', { name: /^Presupuesto y mediciones/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'PDF' })).toHaveAttribute('aria-checked', 'true');
  });

  it('`inicial` elige el listado al abrir (Ofertas → mediciones sin precios)', () => {
    render(abierto({ inicial: 'mediciones' }));
    expect(screen.getByRole('radio', { name: /^Mediciones sin precios/ })).toBeChecked();
  });

  it('el BC3 solo vale para la obra completa y las mediciones sin precios', () => {
    render(abierto());
    expect(screen.getByRole('radio', { name: 'BC3' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /^Mediciones sin precios/ }));
    expect(screen.getByRole('radio', { name: 'BC3' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: /^Obra completa/ }));
    // La obra completa solo sale en .bc3: los demás formatos, fuera.
    expect(screen.getByRole('radio', { name: 'PDF' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Exportar a BC3' })).toBeInTheDocument();
  });

  it('obra completa → onExportBc3(false) y cierra', () => {
    const onClose = vi.fn();
    const onExportBc3 = vi.fn();
    render(abierto({ onClose, onExportBc3 }));
    fireEvent.click(screen.getByRole('radio', { name: /^Obra completa/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Exportar a BC3' }));
    expect(onExportBc3).toHaveBeenCalledWith(false);
    expect(onClose).toHaveBeenCalled();
  });

  it('las mediciones sin precios salen en .bc3 y en Excel (plan de ofertas, O1)', () => {
    const onExportBc3 = vi.fn();
    const onExportXlsx = vi.fn();
    render(abierto({ onExportBc3, onExportXlsx }));
    exportar('Mediciones sin precios', 'BC3');
    expect(onExportBc3).toHaveBeenCalledWith(true);
    exportar('Mediciones sin precios', 'Excel');
    expect(onExportXlsx).toHaveBeenCalledWith({ kind: 'mediciones' });
  });

  it('PDF dispara onExportPdf con su destino y cierra', () => {
    const onClose = vi.fn();
    const onExportPdf = vi.fn();
    render(abierto({ onClose, onExportPdf }));
    exportar('Resumen de presupuesto', 'PDF');
    expect(onExportPdf).toHaveBeenCalledWith({ kind: 'resumen' });
    expect(onClose).toHaveBeenCalled();
    exportar('Certificación nº 2', 'PDF');
    expect(onExportPdf).toHaveBeenCalledWith({ kind: 'cert', index: 1 });
  });

  it('Excel dispara onExportXlsx con su destino (F7.2)', () => {
    const onExportXlsx = vi.fn();
    render(abierto({ onExportXlsx }));
    exportar('Presupuesto y mediciones', 'Excel');
    expect(onExportXlsx).toHaveBeenCalledWith({ kind: 'presupuesto' });
    exportar('Certificación nº 1', 'Excel');
    expect(onExportXlsx).toHaveBeenCalledWith({ kind: 'cert', index: 0 });
  });

  it('Word dispara onExportDocx con su destino (F7.3)', () => {
    const onExportDocx = vi.fn();
    render(abierto({ onExportDocx }));
    exportar('Cuadro de precios nº 2', 'Word');
    expect(onExportDocx).toHaveBeenCalledWith({ kind: 'cuadro2' });
    exportar('Certificación nº 3', 'Word');
    expect(onExportDocx).toHaveBeenCalledWith({ kind: 'cert', index: 2 });
  });

  it('el formato elegido se recuerda al cambiar de listado', () => {
    render(abierto());
    fireEvent.click(screen.getByRole('radio', { name: 'Word' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Cuadro de precios nº 1/ }));
    expect(screen.getByRole('button', { name: 'Exportar a Word' })).toBeInTheDocument();
  });

  it('la fila de cert estampa la fecha del snapshot de precios (F7.0)', () => {
    useObraStore.getState().addCert(); // nace congelada, con snapshotAt
    render(abierto());
    expect(screen.getByText(/precios congelados/)).toBeInTheDocument();
  });
});

describe('ExportModal — liquidación final', () => {
  it('sale con las certificaciones y lleva su destino', () => {
    const onExportPdf = vi.fn();
    render(abierto({ onExportPdf }));
    expect(screen.getByText(/según la certificación nº 3/)).toBeInTheDocument();
    exportar('Liquidación final', 'PDF');
    expect(onExportPdf).toHaveBeenCalledWith({ kind: 'liquidacion' });
  });

  it('sin certificaciones no sale', () => {
    useObraStore.setState({ certs: [] });
    render(abierto());
    expect(screen.queryByText('Liquidación final')).toBeNull();
    expect(screen.queryByText('Certificaciones de obra')).toBeNull();
  });
});
