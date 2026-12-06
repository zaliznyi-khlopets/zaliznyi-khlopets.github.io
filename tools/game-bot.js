// Автопилот для проверки раннера (проходимость трасс, замер fps в реальной игре, кадры и gif).
// Подключение: в консоли страницы /game/ или через Playwright: page.addScriptTag({ path: 'tools/game-bot.js' }) → window.zkBot.start()
// Бот видит препятствия так же, как игра (runner.obstacles), и делает то, что сделал бы аккуратный игрок.
(() => {
  const LANES = [-3.3, 0, 3.3];
  let on = false, cooldown = 0, log = [];
  function danger(r, lane, from, horizon) {
    let best = null;
    for (const o of r.obstacles) {
      if (o.lane !== lane || o.hit || o.flee || o.solid === false) continue;
      if (o.dFar < from - 0.5) continue;
      const closing = r.speed * (1 - (o.s || 0));
      const t = (o.dNear - from) / closing;
      if (t > horizon) continue;
      if (!best || o.dNear < best.o.dNear) best = { o, t };
    }
    return best;
  }
  const hasRamp = (r, o) => r.obstacles.some((x) => x.kind === 'ramp' && x.lane === o.lane && Math.abs(x.dFar - o.dNear) < 1.5);
  function tick() {
    if (!on) return;
    requestAnimationFrame(tick);
    step();
  }
  // скільки метрів уперед колія лишається «живою» за сіткою прохідності генератора (patterns.js)
  // з урахуванням рівня: із землі на дах — лише через рампу, з даху на землю — завжди
  function laneScore(r, l) {
    const g = r.track.grid, d0 = Math.floor(r.d), onRoof = r.p.y > 3;
    let last = d0, roof = onRoof && g.reach('R', l, d0);
    for (let i = d0; i < d0 + 150; i++) {
      if (roof ? g.reach('R', l, i) : g.reach('G', l, i)) last = i;
      else if (!roof && g.reach('R', l, i) && g.g(l, i - 1) === 5) { roof = true; last = i; }
      else if (roof && g.reach('G', l, i)) { roof = false; last = i; }
      else if (i - last > 16) break;
    }
    return last - d0;
  }
  function step() {
    const g = window.__zkGame; if (!g) return;
    const r = g.runner;
    if (r.state !== 'run' || r.paused) return;
    cooldown -= 1 / 60;
    const p = r.p, d = r.d;
    // низькі перешкоди у своїй колії: стрибок або підкат
    const here = danger(r, p.lane, d, 1.6);
    if (here) {
      const o = here.o;
      if (o.kind === 'signal' || o.kind === 'barrier' || o.kind === 'cart') { if (here.t < 0.3 && p.ground) { r.action('jump'); r.action('jumpUp'); } }
      else if (o.kind === 'beam') { if (here.t < 0.22 && p.slideT <= 0.1) r.action('slide'); }
      else if (o.kind === 'train' && o.runnable && o.top < 2 && !hasRamp(r, o)) { if ((o.dNear - d) < r.speed * 0.3 + 1 && p.ground && p.y < 1) r.action('jump'); }
    }
    if (cooldown > 0 || Math.abs(p.x - LANES[p.lane]) > 0.5) return;
    const sc = [0, 1, 2].map((l) => laneScore(r, l));
    let best = p.lane;
    for (const l of [0, 1, 2]) if (sc[l] > sc[best] + 4 || (sc[l] === sc[best] && Math.abs(l - p.lane) < Math.abs(best - p.lane))) best = l;
    if (best !== p.lane && sc[best] > sc[p.lane] + 4) {
      const to = p.lane + Math.sign(best - p.lane);
      if (!r.blocked(to)) { r.action(to < p.lane ? 'left' : 'right'); cooldown = 0.16; }
    }
  }
  window.zkBot = {
    start() { if (!on) { on = true; requestAnimationFrame(tick); } },
    stop() { on = false; },
    step,
    /** Быстрый прогон без отрисовки: n забегов по seed → [{ seed, reason, distance, kg }] */
    async sweep(seeds, maxSec = 300) {
      const r = window.__zkGame.runner, out = [];
      this.stop();
      for (const seed of seeds) {
        let end = null, crash = null; const off = (e) => { end = e; }; const offC = (e) => {
          crash = { ...e, lane: r.p.lane, y: +r.p.y.toFixed(2), d: +r.d.toFixed(1), slide: +r.p.slideT.toFixed(2),
            near: r.obstacles.filter((o) => o.dNear < r.d + 40 && o.dFar > r.d - 5).map((o) => `${o.kind}${o.runnable ? 'R' : ''} L${o.lane} ${o.dNear.toFixed(0)}-${o.dFar.toFixed(0)}${o.speed ? ' v' + o.speed.toFixed(0) : ''}`) };
        };
        r.listeners.end = [...(r.listeners.end || []), off];
        r.listeners.crash = [...(r.listeners.crash || []), offC];
        r.reset(seed); r.start();
        for (let i = 0; i < maxSec * 60 && !end; i++) { if (r.paused) r.pause(false); step(); r.frame(1 / 60, false); }
        r.listeners.end = r.listeners.end.filter((f) => f !== off);
        r.listeners.crash = r.listeners.crash.filter((f) => f !== offC);
        out.push({ seed, reason: end?.reason || `timeout:${r.state}`, crash, distance: Math.round(r.d), kg: +(190 - r.kg).toFixed(1), time: Math.round(r.time), stats: { ...r.stats } });
      }
      return out;
    },
    get log() { return log; },
  };
})();
