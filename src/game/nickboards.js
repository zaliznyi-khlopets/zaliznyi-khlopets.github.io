// «Вагон підтримки» (станція Харків маршруту до фіналу): ніки пасажирів від 200 ₴ на бортах пасажирських вагонів.
// Один CanvasTexture-атлас (до 16 ніків, шрифт сайту), пул із 12 табличок × 2 борти; табличка їде з вагоном, звільняється з ним.
// Раннер не змінюється: update() читає runner.obstacles щокадру (ті самі формули, що й placeObstacle).
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { LANES } from './world.js';

const ROWS = 16, RW = 512, RH = 64;
const PLATE_W = 7, PLATE_H = PLATE_W * (RH / RW), Y = 1.15, POOL = 12; // 7 × 0,875 м під вікнами: камера бачить борт під гострим кутом
const ELIGIBLE = /^(kupe|plats|tarpan_car|hrcs2_car|er9_car|ej675_car|coach)$/; // вагони з вікнами — «пасажирські»

/** nicks — до 16 використаємо (перемішані). Повертає { update(obstacles), dispose() } або null, якщо ніків нема. */
export async function makeNickBoards(scene, park, nicks) {
  const list = shuffle([...new Set(nicks.filter(Boolean))]).slice(0, ROWS);
  if (!list.length) return null;
  try { await document.fonts.load("800 40px 'Fixel Display'"); } catch { /* системний шрифт — теж читається */ }

  const c = document.createElement('canvas'); c.width = RW; c.height = RH * list.length;
  const g = c.getContext('2d');
  list.forEach((nick, i) => {
    const y = i * RH;
    // маршрутна табличка: світла емаль, темний текст — читається на будь-якому вагоні вночі
    g.fillStyle = '#10131C'; g.fillRect(0, y, RW, RH);
    g.fillStyle = '#F5EDD6'; g.fillRect(3, y + 3, RW - 6, RH - 6);
    g.fillStyle = '#FFD23F'; g.fillRect(3, y + 3, 14, RH - 6); // жовтий корінець, як футболка Кирила
    g.font = "800 42px 'Fixel Display', sans-serif"; g.fillStyle = '#10131C'; g.textBaseline = 'middle'; g.textAlign = 'center';
    let t = nick;
    while (t.length > 1 && g.measureText(t).width > RW - 56) t = t.slice(0, -1);
    g.fillText(t === nick ? nick : t + '…', RW / 2 + 7, y + RH / 2 + 1);
  });
  const tex = new CanvasTexture(c); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
  const mat = new MeshBasicMaterial({ map: tex, toneMapped: false });

  const boards = Array.from({ length: POOL }, () => {
    const sides = [-1, 1].map((sx) => {
      const m = new Mesh(new PlaneGeometry(PLATE_W, PLATE_H), mat);
      m.rotation.y = sx * Math.PI / 2; m.visible = false; m.frustumCulled = false; m.renderOrder = 1;
      scene.add(m);
      return m;
    });
    return { sides, owner: null };
  });
  let next = 0;
  const setRow = (b, row) => {
    const v0 = 1 - (row + 1) / list.length, v1 = 1 - row / list.length;
    for (const m of b.sides) {
      const uv = m.geometry.attributes.uv; // PlaneGeometry: 0 (0,1) 1 (1,1) 2 (0,0) 3 (1,0)
      uv.setXY(0, 0, v1); uv.setXY(1, 1, v1); uv.setXY(2, 0, v0); uv.setXY(3, 1, v0); uv.needsUpdate = true;
    }
  };
  const take = (slot) => {
    const b = boards.find((x) => !x.owner);
    if (!b) return -1;
    b.owner = slot; setRow(b, next++ % list.length);
    return boards.indexOf(b);
  };
  const halfW = (name) => (park.models[name]?.extras?.width ?? 2.9) / 2 + 0.03;
  const live = new Set();

  return {
    update(obstacles) {
      live.clear();
      for (const a of obstacles) {
        if (a.kind !== 'train') continue;
        const x = LANES[a.lane];
        for (const s of a.slots) {
          if (!ELIGIBLE.test(s.name)) continue;
          if (s.nb === undefined) s.nb = take(s);
          if (s.nb < 0 || boards[s.nb].owner !== s) continue;
          live.add(s.nb);
          const z = -(a.dNear + s.dz), w = halfW(s.name);
          const [l, r] = boards[s.nb].sides;
          l.position.set(x - w, Y, z); r.position.set(x + w, Y, z);
          l.visible = r.visible = true;
        }
      }
      boards.forEach((b, i) => { if (b.owner && !live.has(i)) { b.owner = null; b.sides.forEach((m) => { m.visible = false; }); } });
    },
    dispose() { boards.forEach((b) => b.sides.forEach((m) => { scene.remove(m); m.geometry.dispose(); })); mat.dispose(); tex.dispose(); },
  };
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
