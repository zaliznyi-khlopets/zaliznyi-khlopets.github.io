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
  const passable = (r, o) => o.kind === 'ramp' || (o.kind === 'train' && o.runnable && (r.p.y >= o.top - 0.45 || hasRamp(r, o)));
  const hasRamp = (r, o) => r.obstacles.some((x) => x.kind === 'ramp' && x.lane === o.lane && Math.abs(x.dFar - o.dNear) < 1.5);
  function tick() {
    if (!on) return;
    requestAnimationFrame(tick);
    step();
  }
  function step() {
    const g = window.__zkGame; if (!g) return;
    const r = g.runner;
    if (r.state !== 'run' || r.paused) return;
    cooldown -= 1 / 60;
    const p = r.p, d = r.d;
    // на даху, а попереду тунель — злазимо вбік
    if (p.y > 3 && cooldown <= 0 && r.obstacles.some((o) => o.kind === 'tunnel' && o.dNear > d && o.dNear - d < r.speed * 1.6)) {
      const l = [p.lane - 1, p.lane + 1].find((x) => x >= 0 && x <= 2 && !r.blocked(x));
      if (l !== undefined) { r.action(l < p.lane ? 'left' : 'right'); cooldown = 0.25; return; }
    }
    const here = danger(r, p.lane, d, 1.6);
    if (here && !passable(r, here.o)) {
      const o = here.o, dist = o.dNear - d;
      if (o.kind === 'signal' || o.kind === 'barrier' || o.kind === 'cart') { if (here.t < 0.3 && p.ground) { r.action('jump'); r.action('jumpUp'); } return; }
      if (o.kind === 'beam' || o.kind === 'catenary') { if (here.t < 0.22 && p.slideT <= 0.1) r.action('slide'); return; }
      if (o.kind === 'train' && o.runnable && o.top < 2) { if (dist < r.speed * 0.3 + 1 && p.ground) r.action('jump'); return; } // платформы
      if (cooldown > 0) return;
      // куда уйти: соседняя колея, где опасность дальше всего и нет препятствия сбоку прямо сейчас
      const opts = [p.lane - 1, p.lane + 1].filter((l) => l >= 0 && l <= 2 && !r.blocked(l))
        .map((l) => ({ l, dd: danger(r, l, d, 2.2) }))
        .map(({ l, dd }) => ({ l, score: !dd || passable(r, dd.o) || ['signal', 'barrier', 'cart', 'beam'].includes(dd.o.kind) ? 99 : dd.t }));
      opts.sort((a, b) => b.score - a.score);
      if (opts[0] && opts[0].score > here.t) { r.action(opts[0].l < p.lane ? 'left' : 'right'); cooldown = 0.18; }
      else if (opts.length === 0 && p.lane !== 1) { /* зажат — ждём */ }
      else if (opts[0]) { r.action(opts[0].l < p.lane ? 'left' : 'right'); cooldown = 0.18; }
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
