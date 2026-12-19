// Легка 3D-арка «Привид рекорду» прямо на коліях: показує найближчого суперника за ≤ 8 кг до обгону.
import {
  Group, Mesh, PlaneGeometry, BoxGeometry, CanvasTexture,
  MeshBasicMaterial, AdditiveBlending, DoubleSide, SRGBColorSpace,
} from 'three';
import { LANE } from './world.js';

const CW = 1024, CH = 192;
const ARCH_W = 8.4, ARCH_H = 1.56, BANNER_Y = 5.45;
const SIDE_X = LANE * 1.48;
const AHEAD_M = 34;

export function makeGhostGate(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;

  const bannerMat = new MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.92,
    side: DoubleSide, depthWrite: false, toneMapped: false,
  });
  const beamMat = new MeshBasicMaterial({
    color: 0x00f5d4, transparent: true, opacity: 0.52,
    blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  });

  const bannerGeo = new PlaneGeometry(ARCH_W, ARCH_H);
  const beamGeo = new BoxGeometry(0.18, BANNER_Y, 0.18);

  const banner = new Mesh(bannerGeo, bannerMat);
  banner.position.set(0, BANNER_Y, 0);
  const leftBeam = new Mesh(beamGeo, beamMat);
  leftBeam.position.set(-SIDE_X, BANNER_Y / 2, 0);
  const rightBeam = new Mesh(beamGeo, beamMat);
  rightBeam.position.set(SIDE_X, BANNER_Y / 2, 0);

  const group = new Group();
  group.add(banner, leftBeam, rightBeam);
  group.visible = false;
  scene.add(group);

  let activeId = '';
  let activeTargetKg = 0;
  let lastTextKey = '';
  let gateD = 0;
  let fadeT = -1; // >= 0 під час розчинення після обгону

  function paint(tag, label, remKg) {
    const key = `${tag}|${label}|${remKg.toFixed(1)}`;
    if (key === lastTextKey) return;
    lastTextKey = key;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = 'rgba(7, 15, 32, 0.88)';
    g.beginPath(); g.roundRect(4, 4, CW - 8, CH - 8, 28); g.fill();
    g.strokeStyle = '#00F5D4';
    g.lineWidth = 8;
    g.beginPath(); g.roundRect(8, 8, CW - 16, CH - 16, 24); g.stroke();
    g.strokeStyle = 'rgba(255, 210, 63, 0.72)';
    g.lineWidth = 3;
    g.beginPath(); g.roundRect(18, 18, CW - 36, CH - 36, 18); g.stroke();

    g.fillStyle = '#FFD23F';
    g.fillRect(28, 30, 210, CH - 60);
    g.fillStyle = '#050914';
    g.font = '800 44px "Fixel Display", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tag, 133, CH / 2 + 2);

    g.textAlign = 'left';
    g.fillStyle = '#EEF1FA';
    g.font = '800 58px "Fixel Display", sans-serif';
    let name = String(label || '');
    const maxW = CW - 540;
    while (name.length > 1 && g.measureText(name).width > maxW) name = `${name.slice(0, -1)}`;
    if (name !== String(label || '')) name = `${name.trimEnd()}…`;
    g.fillText(name, 266, CH / 2 + 2);

    g.textAlign = 'right';
    g.fillStyle = '#35E08B';
    g.font = '800 54px "Fixel Display", sans-serif';
    g.fillText(`ще ${remKg.toFixed(1).replace('.', ',')}`, CW - 42, CH / 2 + 2);
    tex.needsUpdate = true;
  }

  return {
    getActiveId() { return activeId; },
    isFading() { return fadeT >= 0; },
    show(runner, target, remainingKg) {
      if (!target) return;
      const id = target.id || target.label || 'ghost';
      activeTargetKg = Number(target.kg) || 0;
      if (activeId !== id || !group.visible || fadeT >= 0) {
        activeId = id;
        fadeT = -1;
        gateD = runner.d + AHEAD_M;
        group.position.set(0, 0, -gateD);
        group.visible = true;
        bannerMat.opacity = 0.92;
        beamMat.opacity = 0.52;
        beamMat.color.setHex(0x00f5d4);
      }
      paint(target.tag || '#?', target.label || 'Рекорд', Math.max(0.1, Number(remainingKg) || 0.1));
    },
    pass(runner) {
      if (!group.visible || fadeT >= 0) return;
      fadeT = 0;
      beamMat.color.setHex(0xffd23f);
      runner.burst?.(runner.p.x, runner.p.y + 1.8, -runner.d - 4, 0xffd23f, 22, 4.6, 5.2);
    },
    hide() {
      group.visible = false;
      activeId = '';
      activeTargetKg = 0;
      lastTextKey = '';
      fadeT = -1;
    },
    update(runner, dt) {
      if (!group.visible) return;
      if (fadeT < 0 && activeTargetKg > 0 && runner.lostKg >= activeTargetKg) {
        this.pass(runner);
      }
      if (fadeT >= 0) {
        fadeT += dt;
        const a = Math.max(0, 1 - fadeT / 0.55);
        bannerMat.opacity = a * 0.92;
        beamMat.opacity = a * 0.65;
        if (fadeT >= 0.55) {
          group.visible = false;
          activeId = '';
          fadeT = -1;
        }
        return;
      }
      // Тримаємо арку трохи попереду, поки гравець її не обігнав
      const minD = runner.d + 16;
      if (gateD < minD) {
        gateD = minD + 2;
        group.position.z = -gateD;
      }
      const pulse = 0.44 + Math.sin(performance.now() * 0.008) * 0.14;
      beamMat.opacity = pulse;
    },
    dispose() {
      scene.remove(group);
      bannerGeo.dispose();
      beamGeo.dispose();
      bannerMat.dispose();
      beamMat.dispose();
      tex.dispose();
    },
  };
}
