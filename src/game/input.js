// Керування: свайпи (телефон), стрілки і WASD (клавіатура). Дії: left, right, jump, jumpUp, slide, pause.
// jumpUp — відпустив стрибок: коротке натискання = нижчий стрибок, утримання = повний.
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
  Escape: 'pause', KeyP: 'pause',
};
const SWIPE = 24;  // px — коротше вважається тапом
const HOLD = 140;  // мс: палець після свайпу вгору тримається довше — повний стрибок

export function bindInput(target, onAction) {
  const onKey = (e) => {
    const a = KEYS[e.code];
    if (!a || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea')) return;                      // нік у формі рекорду
    if (e.code === 'Space' && e.target.closest?.('button, a')) return;      // пробіл натискає кнопку, а не стрибок
    e.preventDefault();
    onAction(a);
  };
  const onKeyUp = (e) => { if (KEYS[e.code] === 'jump') onAction('jumpUp'); };
  let sx = 0, sy = 0, id = null, fired = null, firedAt = 0, holdT = 0;
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; fired = null;
  };
  const move = (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    // кілька свайпів одним пальцем: після спрацювання точка відліку переїжджає — «ліво-ліво» без відпускання
    const a = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'jump' : 'slide');
    if (fired === a && a !== 'left' && a !== 'right') return;
    fired = a; firedAt = performance.now(); sx = e.clientX; sy = e.clientY;
    onAction(a);
    if (a === 'jump') { clearTimeout(holdT); holdT = setTimeout(() => { holdT = 0; }, HOLD); }
  };
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    // швидко відпустив після свайпу вгору — короткий стрибок; тримав — повний
    if (fired === 'jump' && holdT) { clearTimeout(holdT); holdT = 0; onAction('jumpUp'); }
  };
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKeyUp);
  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  return () => {
    removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp);
    target.removeEventListener('pointerdown', down); target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up);
  };
}
