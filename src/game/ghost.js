// Легка 3D-арка «Привид рекорду» прямо на коліях: показує найближчого суперника за ≤ 8 кг до обгону.
import {
  Group, Mesh, PlaneGeometry, CanvasTexture,
  MeshBasicMaterial, DoubleSide, SRGBColorSpace,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LANE } from './world.js';

const CW = 1024, CH = 192;
const ARCH_W = 8.4, ARCH_H = 1.56, BANNER_Y = 5.45;
const SIDE_X = LANE * 1.48;
const AHEAD_M = 34;
const FADE_S = 0.90;
const CYAN_HEX = 0x00f5d4;
const GOLD_HEX = 0xffd23f;

function disposeObjectTree(root) {
  if (!root) return;
  const geos = new Set();
  const mats = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry) geos.add(o.geometry);
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) if (m) mats.add(m);
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

export function makeGhostGate(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;

  const bannerMat = new MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.96,
    side: DoubleSide, depthWrite: false, toneMapped: false,
  });

  const bannerGeo = new PlaneGeometry(ARCH_W, ARCH_H); // vfx-only: динамічний CanvasTexture банер рекорду
  const banner = new Mesh(bannerGeo, bannerMat);
  banner.position.set(0, BANNER_Y, 0);

  const modelSlot = new Group();
  const group = new Group();
  group.add(modelSlot, banner);
  group.visible = false;
  scene.add(group);

  let disposed = false;
  let modelRoot = null;
  let accentMats = [];
  let activeId = '';
  let activeTargetKg = 0;
  let activeTag = '#?';
  let activeLabel = 'Рекорд';
  let activeRemKg = 0.1;
  let lastTextKey = '';
  let gateD = 0;
  let fadeT = -1; // >= 0 під час золотого спалаху та розчинення після обгону

  function setAccentState(hex, intensity, opacity) {
    for (const mat of accentMats) {
      mat.color.setHex(hex);
      if (mat.emissive) {
        mat.emissive.setHex(hex);
        mat.emissiveIntensity = intensity;
      }
      mat.opacity = opacity;
    }
  }

  new GLTFLoader().load(
    new URL('/models/world/ghost_gate.glb', location.href).href,
    (gltf) => {
      if (disposed) {
        disposeObjectTree(gltf.scene);
        return;
      }
      const root = gltf.scene;
      const clonedAccents = [];
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        const origMats = Array.isArray(o.material) ? o.material : [o.material];
        const nextMats = origMats.map((m) => {
          if (!m) return m;
          const c = m.clone();
          if (c.name === 'M_GhostAccent') {
            c.transparent = true;
            c.opacity = 0.94;
            c.depthWrite = false;
            c.toneMapped = false;
            c.color.setHex(fadeT >= 0 ? GOLD_HEX : CYAN_HEX);
            if (c.emissive) {
              c.emissive.setHex(fadeT >= 0 ? GOLD_HEX : CYAN_HEX);
              c.emissiveIntensity = fadeT >= 0 ? 3.4 : 2.3;
            }
            clonedAccents.push(c);
          }
          return c;
        });
        o.material = Array.isArray(o.material) ? nextMats : nextMats[0];
      });
      accentMats = clonedAccents;
      modelRoot = root;
      modelSlot.add(root);
    },
    undefined,
    (e) => console.warn('ghost_gate.glb', e),
  );

  function paint(tag, label, remKg, passed = false) {
    const cleanTag = String(tag || '#?').trim() || '#?';
    const cleanLabel = String(label || 'Рекорд').trim() || 'Рекорд';
    const key = `${cleanTag}|${cleanLabel}|${remKg.toFixed(1)}|${passed ? 1 : 0}`;
    if (key === lastTextKey) return;
    lastTextKey = key;

    const g = canvas.getContext('2d');
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = passed ? 'rgba(28, 22, 6, 0.92)' : 'rgba(6, 14, 30, 0.90)';
    g.beginPath(); g.roundRect(6, 6, CW - 12, CH - 12, 26); g.fill();

    g.strokeStyle = passed ? '#FFD23F' : '#00F5D4';
    g.lineWidth = 8;
    g.beginPath(); g.roundRect(10, 10, CW - 20, CH - 20, 22); g.stroke();
    g.strokeStyle = passed ? 'rgba(255, 240, 175, 0.85)' : 'rgba(255, 210, 63, 0.72)';
    g.lineWidth = 3;
    g.beginPath(); g.roundRect(20, 20, CW - 40, CH - 40, 16); g.stroke();

    // Лівий бейдж позиції (#1, #2, ...)
    const pillX = 32, pillW = 166;
    g.fillStyle = '#FFD23F';
    g.beginPath(); g.roundRect(pillX, 34, pillW, CH - 68, 12); g.fill();
    g.fillStyle = '#050914';
    let tagPx = 44;
    g.font = `800 ${tagPx}px "Fixel Display", sans-serif`;
    while (tagPx > 28 && g.measureText(cleanTag).width > pillW - 22) {
      tagPx -= 2;
      g.font = `800 ${tagPx}px "Fixel Display", sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(cleanTag, pillX + pillW / 2, CH / 2 + 2);

    // Праве значення відставання або статус обгону (вимірюємо спочатку, щоб гарантувати відсутність наїзду)
    const remText = passed ? 'ОБІГНАВ!' : `ще ${remKg.toFixed(1).replace('.', ',')} кг`;
    let remPx = passed ? 50 : 48;
    g.font = `800 ${remPx}px "Fixel Display", sans-serif`;
    const maxRemW = 288;
    while (remPx > 34 && g.measureText(remText).width > maxRemW) {
      remPx -= 2;
      g.font = `800 ${remPx}px "Fixel Display", sans-serif`;
    }
    const remW = g.measureText(remText).width;
    const remX = CW - 40;
    g.textAlign = 'right';
    g.fillStyle = passed ? '#FFD23F' : '#35E08B';
    g.fillText(remText, remX, CH / 2 + 2);

    // Нік суперника з точним обрізанням під доступну ширину + «…»
    const nameX = pillX + pillW + 26;
    const rightEdge = remX - remW - 28;
    const maxNameW = Math.max(120, rightEdge - nameX);
    g.textAlign = 'left';
    g.fillStyle = '#EEF1FA';
    g.font = '800 50px "Fixel Display", sans-serif';
    let name = cleanLabel;
    if (g.measureText(name).width > maxNameW) {
      const ell = '…';
      while (name.length > 1 && g.measureText(`${name}${ell}`).width > maxNameW) {
        name = name.slice(0, -1);
      }
      name = `${name.trimEnd()}${ell}`;
    }
    g.fillText(name, nameX, CH / 2 + 2);

    tex.needsUpdate = true;
  }

  return {
    getActiveId() { return activeId; },
    isFading() { return fadeT >= 0; },
    isLoaded() { return Boolean(modelRoot); },
    placeAhead(runner, dist = 22) {
      gateD = runner.d + Math.max(12, Number(dist) || 22);
      group.position.set(0, 0, -gateD);
    },
    show(runner, target, remainingKg) {
      if (!target || disposed) return;
      const id = target.id || target.label || 'ghost';
      activeTargetKg = Number(target.kg) || 0;
      activeTag = target.tag || '#?';
      activeLabel = target.label || 'Рекорд';
      activeRemKg = Math.max(0.1, Number(remainingKg) || 0.1);
      if (activeId !== id || !group.visible || fadeT >= 0) {
        activeId = id;
        fadeT = -1;
        lastTextKey = '';
        gateD = runner.d + AHEAD_M;
        group.position.set(0, 0, -gateD);
        group.visible = true;
        bannerMat.opacity = 0.96;
        bannerMat.color.setHex(0xffffff);
        setAccentState(CYAN_HEX, 2.3, 0.94);
      }
      paint(activeTag, activeLabel, activeRemKg, false);
    },
    pass(runner) {
      if (!group.visible || fadeT >= 0 || disposed) return;
      fadeT = 0;
      bannerMat.color.setHex(0xffffff);
      bannerMat.opacity = 1.0;
      setAccentState(GOLD_HEX, 3.8, 1.0);
      paint(activeTag, activeLabel, 0, true);
      runner.burst?.(runner.p.x, runner.p.y + 1.8, -runner.d - 4, GOLD_HEX, 26, 4.8, 5.4);
      runner.burst?.(-SIDE_X, 3.2, -gateD, GOLD_HEX, 12, 3.8, 4.2);
      runner.burst?.(SIDE_X, 3.2, -gateD, GOLD_HEX, 12, 3.8, 4.2);
    },
    hide() {
      group.visible = false;
      activeId = '';
      activeTargetKg = 0;
      lastTextKey = '';
      fadeT = -1;
      bannerMat.color.setHex(0xffffff);
      setAccentState(CYAN_HEX, 2.3, 0.94);
    },
    update(runner, dt) {
      if (!group.visible || disposed) return;
      if (fadeT < 0 && activeTargetKg > 0 && runner.lostKg >= activeTargetKg) {
        this.pass(runner);
      }
      if (fadeT >= 0) {
        fadeT += dt;
        const a = Math.max(0, 1 - fadeT / FADE_S);
        const eased = a * a;
        bannerMat.opacity = eased * 0.98;
        setAccentState(GOLD_HEX, 2.0 + eased * 2.2, eased);
        if (fadeT >= FADE_S) {
          group.visible = false;
          activeId = '';
          lastTextKey = '';
          fadeT = -1;
          bannerMat.color.setHex(0xffffff);
          setAccentState(CYAN_HEX, 2.3, 0.94);
        }
        return;
      }
      // Тримаємо арку трохи попереду, поки гравець її не обігнав
      const minD = runner.d + 16;
      if (gateD < minD) {
        gateD = minD + 2;
        group.position.z = -gateD;
      }
      const wave = Math.sin(performance.now() * 0.0075);
      setAccentState(CYAN_HEX, 2.15 + wave * 0.45, 0.86 + wave * 0.10);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(group);
      disposeObjectTree(modelRoot);
      modelRoot = null;
      accentMats = [];
      bannerGeo.dispose();
      bannerMat.dispose();
      tex.dispose();
    },
  };
}
