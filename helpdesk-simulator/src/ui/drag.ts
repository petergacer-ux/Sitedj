/**
 * Fenêtres déplaçables en attrapant leur barre de titre (souris, trackpad ou doigt).
 * La fenêtre reste dans les limites de son conteneur ; double-clic / double-tap sur la barre = recentrer.
 */
export interface DragPos {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Applique une position mémorisée (la fenêtre passe en positionnement absolu). */
export function applyPos(win: HTMLElement, pos: DragPos | null | undefined): void {
  if (!pos) return;
  win.classList.add('dragged');
  Object.assign(win.style, { position: 'absolute', margin: '0', left: `${pos.left}px`, top: `${pos.top}px`, width: `${pos.width}px`, height: `${pos.height}px` });
}

export function makeDraggable(win: HTMLElement, handle: HTMLElement, container: HTMLElement, onMove: (pos: DragPos | null) => void): void {
  handle.style.cursor = 'move';
  handle.style.touchAction = 'none';
  let start: { x: number; y: number; left: number; top: number; id: number } | null = null;
  let lastTap = 0;

  handle.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    const now = Date.now();
    if (now - lastTap < 350) {
      // Double-tap : on recentre
      win.classList.remove('dragged');
      for (const k of ['position', 'margin', 'left', 'top', 'width', 'height'] as const) win.style[k] = '';
      onMove(null);
      lastTap = 0;
      return;
    }
    lastTap = now;
    const c = container.getBoundingClientRect();
    const r = win.getBoundingClientRect();
    applyPos(win, { left: r.left - c.left, top: r.top - c.top, width: r.width, height: r.height });
    start = { x: e.clientX, y: e.clientY, left: r.left - c.left, top: r.top - c.top, id: e.pointerId };
    handle.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });

  handle.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const c = container.getBoundingClientRect();
    const w = win.offsetWidth;
    // On garde au moins 80 px de la fenêtre (et toute la barre de titre) à l'intérieur
    const left = Math.min(c.width - 80, Math.max(80 - w, start.left + e.clientX - start.x));
    const top = Math.min(c.height - 30, Math.max(0, start.top + e.clientY - start.y));
    win.style.left = `${left}px`;
    win.style.top = `${top}px`;
  });

  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    start = null;
    onMove({ left: win.offsetLeft, top: win.offsetTop, width: win.offsetWidth, height: win.offsetHeight });
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}
