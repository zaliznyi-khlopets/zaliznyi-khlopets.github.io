// «Вагон підтримки»: ніки пасажирів від 200 ₴ на растяжках над коліями — портал (дві стійки + поперечина) і табло з ніком.
// Стоять посередині між опорами контактної мережі (d = 20 + 40k), лицем до камери: читаються з звичайної камери і на 390 px.
// Порядок — за місцем у черзі (seat): перша растяжка за 60 м від Лозової — пасажир №1, далі по порядку, потім по колу.
// Пул із 7 порталів (у кадрі до 5): у кожного свій canvas 1024×176, перемальовується лише коли портал бере новий нік.
import {
  BoxGeometry, CanvasTexture, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE } from './world.js';
import { ROUTE } from './route.js';

const CW = 1024, CH = 176;
const BW = 8.6, BH = BW * (CH / CW), BY = 8.4;       // табло 8,6 × 1,48 м, центр на 8,4 м — над дротами (6–6,95 м) і дахами
const POST_X = LANE * 1.5 + 2.4, TOP = BY + BH / 2 + 0.35; // стійки там же, де опори мережі
const POOL = 7, AHEAD = 200, BEHIND = 15;
const FIRST = 60, GAP_FEW = 80, GAP_MANY = 40;        // ≤ 42 ніків — раз на 80 м, більше — щільніше, раз на 40 м

/** passengers — [{ nick, seat }] рівня wagon. Повертає { update(runner), dispose() } або null, якщо ніків нема. */
export async function makeNickBoards(scene, passengers) {
  const seen = new Set();
  const list = [...passengers].filter((p) => p?.nick).sort((a, b) => a.seat - b.seat)
    .filter((p) => !seen.has(p.nick) && seen.add(p.nick));
  if (!list.length) return null;
  try { await document.fonts.load("800 80px 'Fixel Display'"); } catch { /* системний шрифт — теж читається */ }
  const gap = list.length * GAP_FEW <= ROUTE.at(-1).at ? GAP_FEW : GAP_MANY;

  const frameGeo = mergeGeometries([
    new BoxGeometry(0.24, TOP, 0.24).translate(-POST_X, TOP / 2, 0),
    new BoxGeometry(0.24, TOP, 0.24).translate(POST_X, TOP / 2, 0),
    new BoxGeometry(POST_X * 2 + 0.24, 0.26, 0.3).translate(0, TOP, 0),
    new BoxGeometry(0.06, TOP - BY - BH / 2, 0.06).translate(-BW * 0.35, (TOP + BY + BH / 2) / 2, 0), // підвіси табло
    new BoxGeometry(0.06, TOP - BY - BH / 2, 0.06).translate(BW * 0.35, (TOP + BY + BH / 2) / 2, 0),
  ]);
  const boardGeo = new PlaneGeometry(BW, BH);

  const gantries = Array.from({ length: POOL }, () => {
    const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH;
    const tex = new CanvasTexture(canvas); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
    const bMat = new MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true });
    const fMat = new MeshLambertMaterial({ color: 0x8c93a6, transparent: true });
    const board = new Mesh(boardGeo, bMat); board.position.set(0, BY, 0.1);
    const frame = new Mesh(frameGeo, fMat);
    frame.add(board); frame.visible = false; scene.add(frame);
    return { frame, canvas, tex, bMat, fMat, at: -1, alpha: 1 };
  });

  let track = null, slotD = FIRST, nickI = 0, blocked = [], hud = [], hudT = 0;
  const reset = (runner) => {
    track = runner.track; slotD = FIRST; nickI = 0;
    for (const g of gantries) { g.at = -1; g.frame.visible = false; }
    // тунелі й мости мають свою стелю/ферми, станції — пішохідні мости й табло: туди растяжку не ставимо
    blocked = track.obstacles.filter((o) => o.kind === 'tunnel' || o.kind === 'bridge').map((o) => [o.d - 15, o.d + o.len + 15]);
    ROUTE.forEach((s, i) => blocked.push(i ? [s.at - 35, s.at + 75] : [-40, 40]));
  };

  return {
    update(runner) {
      if (runner.track !== track) reset(runner);
      const d = runner.d, cam = runner.camera.position;
      for (const g of gantries) if (g.at >= 0 && g.at < d - BEHIND) { g.at = -1; g.frame.visible = false; }
      while (slotD < d + AHEAD) {
        if (blocked.some(([a, b]) => slotD > a && slotD < b)) { slotD += GAP_MANY; continue; }
        const g = gantries.find((x) => x.at < 0);
        if (!g) break; // пул зайнятий — слот почекає наступного кадру
        paint(g, list[nickI++ % list.length]);
        g.at = slotD; g.alpha = -1; g.frame.position.set(0, 0, -slotD); g.frame.visible = true;
        slotD += gap;
      }
      if (--hudT <= 0) { hud = hudRects(); hudT = 60; }
      const view = runner.renderer.domElement.getBoundingClientRect();
      // камера на дахах і в «Тарпані» піднімається до табло: розчиняємо портал на підході, щоб не пролітати крізь нього.
      // На підльоті поперечина лізе вгору екрана — гасимо портал, поки він не дійшов до HUD (вага, маршрут, тренер, кнопки).
      for (const g of gantries) {
        if (g.at < 0) continue;
        const dz = cam.z + g.at;
        const a = Math.min(cam.y > BY - BH ? Math.min(1, Math.max(0, (dz - 4) / 10)) : 1, hudAlpha(runner.camera, g.at, view, hud));
        if (Math.abs(a - g.alpha) < 0.01) continue;
        g.alpha = a; g.bMat.opacity = g.fMat.opacity = a; g.frame.visible = a > 0.01;
      }
    },
    /** де стоять растяжки зараз (метри траси) і хто на них — для автотестів */
    get live() { return gantries.filter((g) => g.at >= 0).map((g) => ({ at: g.at, seat: g.seat, nick: g.nick })).sort((a, b) => a.at - b.at); },
    dispose() {
      for (const g of gantries) { scene.remove(g.frame); g.bMat.dispose(); g.fMat.dispose(); g.tex.dispose(); }
      frameGeo.dispose(); boardGeo.dispose();
    },
  };
}

// Табло: плашка перекидного табло (--flap), жовтий корінець з місцем у черзі (--shirt), нік теплою емаллю (--flap-ink).
function paint(g, { nick, seat, tier }) {
  g.nick = nick; g.seat = seat;
  const c = g.canvas.getContext('2d');
  c.clearRect(0, 0, CW, CH);
  const isLegend = tier === 'legend';
  const isGold = tier === 'gold' || tier === 'vip';
  c.fillStyle = isLegend ? '#091324' : isGold ? '#211907' : '#10131C';
  round(c, 0, 0, CW, CH, 22); c.fill();
  c.strokeStyle = isLegend ? '#00F5D4' : isGold ? '#FFD23F' : 'rgba(245,237,214,0.35)';
  c.lineWidth = isLegend || isGold ? 6 : 4;
  round(c, 8, 8, CW - 16, CH - 16, 16); c.stroke();
  if (isLegend) {
    c.strokeStyle = '#FFD23F'; c.lineWidth = 3;
    round(c, 15, 15, CW - 30, CH - 30, 12); c.stroke();
  }
  const bw = isLegend || isGold ? 228 : 210;
  c.fillStyle = '#FFD23F'; round(c, 16, 16, bw, CH - 32, 12); c.fill();
  c.fillStyle = '#050914'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `800 ${isLegend ? 28 : isGold ? 32 : 34}px 'Fixel Text', 'Fixel Display', sans-serif`;
  c.fillText(isLegend ? '👑 СПОНСОР' : isGold ? '★ VIP' : 'МІСЦЕ', 16 + bw / 2, 52);
  const num = String(seat ?? '');
  c.font = `800 ${num.length > 3 ? 64 : 84}px 'Fixel Display', sans-serif`; c.fillText(num, 16 + bw / 2, 116);
  const x0 = 16 + bw + 28, w = CW - x0 - 32;
  c.fillStyle = isLegend ? '#00F5D4' : isGold ? '#FFD23F' : '#F5EDD6';
  c.textAlign = 'left';
  let size = 100;
  c.font = `800 ${size}px 'Fixel Display', sans-serif`;
  while (size > 64 && c.measureText(nick).width > w) { size -= 4; c.font = `800 ${size}px 'Fixel Display', sans-serif`; }
  let t = nick;
  while (t.length > 1 && c.measureText(t + (t === nick ? '' : '…')).width > w) t = t.slice(0, -1);
  c.fillText(t === nick ? nick : t + '…', x0, CH / 2 + 4);
  g.tex.needsUpdate = true;
}

function round(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

// Плашки HUD у px екрана. Читаємо раз на секунду, а не щокадру: getBoundingClientRect змушує браузер рахувати розкладку.
const HUD_SEL = '#hud .weight, #hud .hud__btns, #hud .route, #hud .coach';
function hudRects() { return [...document.querySelectorAll(HUD_SEL)].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0); }

// 1 — портал нижче HUD, 0 — верх поперечини дійшов до нижнього краю плашки, що над ним (з запасом 8 px). Гасне за 28 px руху вгору (~0,2–0,3 с на бігу): на 390 px нік до того цілий.
const L = new Vector3(), R = new Vector3();
function hudAlpha(camera, at, view, hud) {
  if (!hud.length) return 1;
  L.set(-POST_X, TOP + 0.13, -at).project(camera); R.set(POST_X, TOP + 0.13, -at).project(camera);
  if (L.z > 1 || R.z > 1) return 0; // за камерою
  const top = view.top + (1 - Math.max(L.y, R.y)) / 2 * view.height;
  const left = view.left + (Math.min(L.x, R.x) + 1) / 2 * view.width, right = view.left + (Math.max(L.x, R.x) + 1) / 2 * view.width;
  let limit = -Infinity;
  for (const r of hud) if (r.right > left && r.left < right) limit = Math.max(limit, r.bottom);
  return Math.min(1, Math.max(0, (top - limit - 8) / 28));
}
