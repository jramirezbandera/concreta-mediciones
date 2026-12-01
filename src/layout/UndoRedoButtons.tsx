import { Button } from '../components/Button';
import { redo, undo, useHistoryStore } from '../store/temporal';

/**
 * Botones Deshacer/Rehacer del TopBar (T6 del plan de undo/redo). Autocontenidos:
 * se suscriben ellos mismos al historial —el TopBar sigue siendo presentacional—
 * y a PRIMITIVOS (`s.canUndo`, no el objeto entero): con la guarda de flanco de
 * `notify()`, solo re-renderizan cuando un botón cambia de habilitado a
 * deshabilitado, nunca por pulsación (auditoría 2026-07-05).
 */
export function UndoRedoButtons() {
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);
  return (
    <>
      <Button variant="text" icon="undo" iconSize={16} title="Deshacer (Ctrl+Z)" aria-label="Deshacer" disabled={!canUndo} onClick={undo} />
      <Button variant="text" icon="redo" iconSize={16} title="Rehacer (Ctrl+Y)" aria-label="Rehacer" disabled={!canRedo} onClick={redo} />
    </>
  );
}
