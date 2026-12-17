// Керування: свайпи (телефон), стрілки і WASD (клавіатура), E/Shift або подвійний тап — Залізна воля.
// Один свайп — одна дія: довгий свайп не перестрибує через колію. Стрибок завжди повний.
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
  KeyE: 'ult', ShiftLeft: 'ult', ShiftRight: 'ult',
  Digit1: 'perk1', Digit2: 'perk2',
  Escape: 'pause', KeyP: 'pause',
};
const SWIPE = 24;  // px — коротше вважається тапом

export function bindInput(target, onAction) {
  const onKey = (e) => {
    const a = KEYS[e.code];
    if (!a || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea, dialog')) return;              // нік у формі рекорду; блок банки (Escape закриває його)
    if (e.code === 'Space' && e.target.closest?.('button, a')) return;      // пробіл натискає кнопку, а не стрибок
    e.preventDefault();
    onAction(a);
  };
  let sx = 0, sy = 0, id = null, fired = false, lastTapT = 0, lastTapX = 0, lastTapY = 0;
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest?.('button, a, input, dialog')) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
  };
  const move = (e) => {
    if (e.pointerId !== id || fired) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    fired = true;
    onAction(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'jump' : 'slide'));
  };
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (!fired && !e.target.closest?.('button, a, input, dialog')) {
      const now = performance.now();
      if (now - lastTapT < 280 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 36) {
        lastTapT = 0;
        onAction('ult');
      } else {
        lastTapT = now; lastTapX = e.clientX; lastTapY = e.clientY;
      }
    }
  };
  addEventListener('keydown', onKey);
  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  return () => {
    removeEventListener('keydown', onKey);
    target.removeEventListener('pointerdown', down); target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up);
  };
}
