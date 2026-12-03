// Управление: свайпы (телефон), стрелки и WASD (клавиатура). Действия: left, right, jump, slide, pause.
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
  Escape: 'pause', KeyP: 'pause',
};
const SWIPE = 28; // px — короче считается тапом

export function bindInput(target, onAction) {
  const onKey = (e) => {
    const a = KEYS[e.code];
    if (!a || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea')) return;                      // ник в форме рекорда
    if (e.code === 'Space' && e.target.closest?.('button, a')) return;      // пробел нажимает кнопку, а не прыжок
    e.preventDefault();
    onAction(a);
  };
  let sx = 0, sy = 0, id = null, fired = false;
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false;
  };
  const move = (e) => {
    if (e.pointerId !== id || fired) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    fired = true; // одно действие на жест — срабатывает сразу, не на отпускании
    onAction(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'jump' : 'slide'));
  };
  const up = (e) => { if (e.pointerId === id) id = null; };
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
