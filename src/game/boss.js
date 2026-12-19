// Боси на станціях (Харків, Полтава, Київ) та у Експресі: 3D-арена без алокацій у кадрі, парі, телеграфи, ворота вибору.
import {
  Group, Mesh, BoxGeometry, PlaneGeometry, RingGeometry,
  MeshBasicMaterial, MeshStandardMaterial, AdditiveBlending, DoubleSide,
  CanvasTexture, SRGBColorSpace, RepeatWrapping, MathUtils,
} from 'three';
import { LANES, GLOW } from './world.js';
import { sfx, vibrate } from './audio.js';
import { expressDifficulty } from './patterns.js';
import { WINTER } from '../season.js';

export const BOSS_DEFS = [
  { id: 1, at: 765, name: 'ТРЕНЕР: ВОГНЯНА РОЗМИНКА', short: 'Тренер', baseHp: 4, rewardKg: 8, hint: 'Лови гантелі або ↓ щоб ВІДБИТИ!', duration: 24 },
  {
    id: 2, at: 1515,
    name: WINTER ? 'СВЯТКОВИЙ СТІЛ-БУФЕТ' : 'ПОТЯГ-БУФЕТ',
    short: WINTER ? 'Святковий Буфет' : 'Потяг-Буфет',
    baseHp: 5, rewardKg: 10,
    hint: WINTER ? 'Не здайся олів’є! Збивай замки або ↓ ВІДБИВ!' : 'Збивай замки гантелями або ↓ ВІДБИВ!',
    duration: 26,
  },
  { id: 3, at: 2215, name: 'СУДДЯ АНТИБОНУСУ', short: 'Антибонус', baseHp: 4, rewardKg: 12, hint: 'Залітай у ЗЕЛЕНІ ворота · обходь ЧЕРВОНІ!', duration: 26 },
];

const DEF_BY_ID = Object.fromEntries(BOSS_DEFS.map((d) => [d.id, d]));
const fmtDelta = (kg) => `${kg < 0 ? '−' : '+'}${Math.abs(kg).toFixed(1).replace('.', ',')} кг`;

function chevronTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  const grad = g.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0, 'rgba(255,59,48,0.08)');
  grad.addColorStop(0.5, 'rgba(255,59,48,0.42)');
  grad.addColorStop(1, 'rgba(255,59,48,0.08)');
  g.fillStyle = grad; g.fillRect(10, 0, 108, 128);
  g.strokeStyle = '#ff9f43'; g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const y of [36, 98]) {
    g.beginPath(); g.moveTo(28, y - 22); g.lineTo(64, y + 10); g.lineTo(100, y - 22); g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1, 7);
  return t;
}

function gateBannerTex(text, sub, bg, fg, border) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 160);
  g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(6, 6, 500, 148);
  g.fillStyle = fg; g.textAlign = 'center';
  g.font = '800 44px "Fixel Display", Arial, sans-serif';
  g.fillText(text, 256, 74);
  g.font = '700 32px "Fixel Text", Arial, sans-serif';
  g.fillStyle = '#EEF1FA';
  g.fillText(sub, 256, 126);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  return t;
}

export class BossController {
  constructor(runner) {
    this.r = runner;
    this.scene = runner.scene;
    this.active = false;
    this.id = 0;
    this.lap = 0;
    this.hp = 0;
    this.maxHp = 0;
    this.t = 0;
    this.bossLane = 1;
    this.targetLane = 1;
    this.bossX = 0;
    this.telegraphT = 0;
    this.telegraphLanes = [];
    this.attackCd = 1.2;
    this.ammoCd = 2.0;
    this.gateCd = 0.8;
    this.projectiles = [];
    this.gateWave = null;
    this.lastParryActive = false;

    this.buildVisuals();
  }

  buildVisuals() {
    // 1. Телеграф-смуги попередження на коліях з рухомими шевронами >>>
    const beamGeo = new PlaneGeometry(2.45, 42);
    beamGeo.rotateX(-Math.PI / 2);
    this.chevronTex = chevronTexture();
    this.telegraphs = LANES.map((x) => {
      const m = new Mesh(beamGeo, new MeshBasicMaterial({
        map: this.chevronTex, color: 0xffffff, transparent: true, opacity: 0,
        blending: AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      m.position.set(x, 0.045, 0);
      m.visible = false;
      this.scene.add(m);
      return m;
    });

    // 2. Кільце-підказка вікна парі (ВІДБИВ!)
    this.parryCue = new Mesh(
      new RingGeometry(0.75, 1.08, 24),
      new MeshBasicMaterial({
        color: 0x00f5d4, transparent: true, opacity: 0.9,
        side: DoubleSide, blending: AdditiveBlending, depthWrite: false,
      }),
    );
    this.parryCue.visible = false;
    this.scene.add(this.parryCue);

    this.parryHalo = new Mesh(
      new PlaneGeometry(2.8, 2.8),
      new MeshBasicMaterial({
        map: GLOW, color: 0xffd23f, transparent: true, opacity: 0.7,
        side: DoubleSide, blending: AdditiveBlending, depthWrite: false,
      }),
    );
    this.parryHalo.visible = false;
    this.scene.add(this.parryHalo);

    // 3. Бос 2: Броньований Потяг-Буфет (вагон + мигалка + неонові замки)
    this.buffetGroup = new Group();
    const models = this.r.park.models || {};
    const carName = models.kupe ? 'kupe' : models.boxcar ? 'boxcar' : Object.keys(models)[0];
    this.buffetLen = this.r.lens?.[carName] ?? 18;
    if (carName) {
      const car = this.r.park.mesh(carName);
      car.position.set(0, 0, -this.buffetLen / 2);
      this.buffetGroup.add(car);
    }
    const beaconGeo = new BoxGeometry(0.45, 0.35, 0.35);
    this.beaconMat = new MeshBasicMaterial({ color: 0xff3b30, toneMapped: false });
    const rearZ = 0.08;
    for (const sx of [-0.95, 0.95]) {
      const b = new Mesh(beaconGeo, this.beaconMat);
      b.position.set(sx, 3.65, rearZ);
      this.buffetGroup.add(b);
    }
    const bar = new Mesh(new BoxGeometry(1.85, 0.14, 0.2), new MeshBasicMaterial({ color: 0xff5544, toneMapped: false }));
    bar.position.set(0, 3.62, rearZ);
    this.buffetGroup.add(bar);
    const lockGeo = new BoxGeometry(0.44, 0.52, 0.24);
    const lockMat = new MeshStandardMaterial({ color: 0xffd23f, emissive: 0x996600, metalness: 0.78, roughness: 0.2 });
    this.locks = [-0.9, -0.3, 0.3, 0.9].map((lx, i) => {
      const lock = new Mesh(lockGeo, lockMat);
      lock.position.set(lx, 1.55 + (i % 2) * 0.45, rearZ + 0.14);
      this.buffetGroup.add(lock);
      return lock;
    });
    if (WINTER) {
      const bGeo = new BoxGeometry(0.22, 0.22, 0.22);
      const bCols = [0xffd23f, 0xff5544, 0x35e08b, 0x00f5d4];
      for (let i = 0; i < 8; i++) {
        const bx = MathUtils.lerp(-1.32, 1.32, i / 7);
        const by = 4.18 - Math.sin((i / 7) * Math.PI) * 0.28;
        const bulb = new Mesh(bGeo, new MeshBasicMaterial({ color: bCols[i % bCols.length], toneMapped: false }));
        bulb.position.set(bx, by, rearZ + 0.12);
        this.buffetGroup.add(bulb);
      }
    }
    this.buffetGroup.visible = false;
    this.scene.add(this.buffetGroup);

    // 4. Бос 3: Неонові ворота вибору «Антибонус vs Зелений коридор»
    this.gatesGroup = new Group();
    this.redTex = gateBannerTex('АНТИБОНУС', '+4,0 КГ', '#2b0908', '#ff5544', '#ff5544');
    this.greenTex = gateBannerTex('ЧИСТИЙ ПРОХІД', '−3 КГ + УДАР', '#082419', '#35e08b', '#35e08b');
    const pillarGeo = new BoxGeometry(0.24, 3.85, 0.24);
    const beamTopGeo = new BoxGeometry(2.64, 0.16, 0.22);
    const signGeo = new PlaneGeometry(2.6, 0.85);
    const fieldGeo = new PlaneGeometry(2.3, 2.8);
    this.gateLanes = LANES.map((x) => {
      const g = new Group();
      g.position.set(x, 0, 0);
      const pillarMat = new MeshStandardMaterial({ color: 0xff5544, emissive: 0x551200, metalness: 0.5, roughness: 0.35 });
      const tubeMat = new MeshBasicMaterial({ color: 0xff5544, toneMapped: false });
      const pL = new Mesh(pillarGeo, pillarMat); pL.position.set(-1.2, 1.92, 0); pL.castShadow = true;
      const pR = new Mesh(pillarGeo, pillarMat); pR.position.set(1.2, 1.92, 0); pR.castShadow = true;
      const topTube = new Mesh(beamTopGeo, tubeMat); topTube.position.set(0, 3.85, 0);
      const signMat = new MeshBasicMaterial({ map: this.redTex, side: DoubleSide, toneMapped: false });
      const sign = new Mesh(signGeo, signMat); sign.position.set(0, 3.35, 0);
      const fieldMat = new MeshBasicMaterial({
        color: 0xff4433, transparent: true, opacity: 0.28,
        side: DoubleSide, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const field = new Mesh(fieldGeo, fieldMat); field.position.set(0, 1.45, 0);
      g.add(pL, pR, topTube, sign, field);
      this.gatesGroup.add(g);
      return { g, pillarMat, tubeMat, signMat, fieldMat };
    });
    this.gatesGroup.visible = false;
    this.scene.add(this.gatesGroup);
  }

  controlsCoach() {
    return this.active && (this.id === 1 || this.id === 3);
  }

  reset() {
    this.clearProjectiles();
    this.active = false;
    this.id = 0;
    this.hp = 0;
    this.maxHp = 0;
    this.t = 0;
    this.telegraphT = 0;
    this.telegraphLanes.length = 0;
    this.gateWave = null;
    this.buffetGroup.visible = false;
    this.gatesGroup.visible = false;
    this.parryCue.visible = false;
    this.parryHalo.visible = false;
    if (this.lastParryActive) {
      this.lastParryActive = false;
      this.r.emit('parryWindow', { active: false });
    }
    for (let i = 0; i < this.telegraphs.length; i++) this.telegraphs[i].visible = false;
    this.r.coach.object.rotation.y = 0;
  }

  clearProjectiles() {
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.idx !== null) this.r.itemPools[p.kind]?.release(p.idx);
    }
    this.projectiles.length = 0;
    this.parryCue.visible = false;
    this.parryHalo.visible = false;
  }

  start(id, lap = 0) {
    const def = DEF_BY_ID[id];
    if (!def || this.active) return;
    const rk = this.r.rookieCfg || { bossHpDelta: 0, bossCdK: 1, bossAmmoCd: 2.45, bossProjSpeedK: 1 };
    const ed = expressDifficulty(lap);
    this.reset();
    this.active = true;
    this.id = id;
    this.lap = lap;
    this.maxHp = Math.max(3, def.baseHp + ed.bossHpBonus + (lap === 0 ? rk.bossHpDelta : 0));
    this.hp = this.maxHp;
    this.t = 0;
    this.bossLane = 1;
    this.targetLane = 1;
    this.bossX = LANES[1];
    this.telegraphT = 0;
    this.telegraphLanes.length = 0;
    this.attackCd = 1.15 * rk.bossCdK;
    this.ammoCd = Math.min(1.65, rk.bossAmmoCd * 0.72);
    this.gateCd = 0.22;

    this.r.clearAhead(160, false);
    this.r.coachGap = Math.max(this.r.coachGap, 15);

    if (id === 1 || id === 3) {
      const c = this.r.coach;
      c.object.visible = true;
      c.shadow.visible = true;
      c.object.rotation.set(0, Math.PI, 0);
      c.play(id === 3 ? 'Wave' : 'Run', { fade: 0.1 });
      if (id === 3) this.spawnGateWave();
    } else if (id === 2) {
      this.r.coach.object.visible = false;
      this.r.coach.shadow.visible = false;
      this.buffetGroup.visible = true;
      this.syncLocks();
    }

    sfx.horn();
    vibrate([25, 40, 25]);
    this.emitHud();
    this.r.emit('event', {
      id: 'boss',
      title: `БОС ${id}${lap ? ` · РІВЕНЬ ${lap + 1}` : ''}`,
      text: def.name,
    });
  }

  emitHud() {
    const def = DEF_BY_ID[this.id];
    this.r.emit('boss', {
      active: this.active,
      id: this.id,
      lap: this.lap,
      name: def ? def.name : '',
      short: def ? def.short : '',
      hp: Math.max(0, this.hp),
      maxHp: this.maxHp,
      hint: def ? def.hint : '',
    });
  }

  syncLocks() {
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 0;
    const shown = Math.ceil(ratio * this.locks.length);
    for (let i = 0; i < this.locks.length; i++) this.locks[i].visible = i < shown;
  }

  spawnProjectile(kind, lane, distAhead, speed, isAmmo = false) {
    if (this.projectiles.length >= 10) return;
    const pool = this.r.itemPools[kind];
    if (!pool) return;
    const idx = pool.take();
    if (idx === null) return;
    this.projectiles.push({
      kind,
      lane,
      d: this.r.d + distAhead,
      y: isAmmo ? 1.15 : 1.25,
      speed,
      isAmmo,
      reflected: false,
      spin: 0,
      idx,
    });
  }

  spawnGateWave() {
    const goodLane = Math.floor(Math.random() * 3);
    this.gateWave = { d: this.r.d + 44, goodLane, crossed: false };
    this.gatesGroup.visible = true;
    this.gatesGroup.position.set(0, 0, -this.gateWave.d);
    for (let i = 0; i < 3; i++) {
      const good = i === goodLane;
      const gl = this.gateLanes[i];
      gl.pillarMat.color.setHex(good ? 0x35e08b : 0xff5544);
      gl.pillarMat.emissive.setHex(good ? 0x0b5430 : 0x551200);
      gl.tubeMat.color.setHex(good ? 0x35e08b : 0xff5544);
      gl.signMat.map = good ? this.greenTex : this.redTex;
      gl.signMat.needsUpdate = true;
      gl.fieldMat.color.setHex(good ? 0x35e08b : 0xff3b30);
    }
    this.setTelegraph([0, 1, 2].filter((l) => l !== goodLane), 0.9);
    // Тренер стає в червону колію і махає руками — намагається збити з пантелику!
    const bait = [0, 1, 2].filter((l) => l !== goodLane);
    this.targetLane = bait[Math.floor(Math.random() * bait.length)];
  }

  setTelegraph(lanes, dur = 0.75) {
    this.telegraphLanes = lanes;
    this.telegraphT = dur;
  }

  hitBoss(dmg, label = 'УДАР ПО БОСУ!') {
    if (!this.active) return;
    this.hp = Math.max(0, this.hp - dmg);
    this.r.hitStop = 0.055;
    this.r.shake = 0.35;
    sfx.bossHit();
    vibrate([20, 30, 20]);
    const bx = this.id === 2 ? this.bossX : LANES[this.bossLane];
    this.r.burst(bx, 1.8, -(this.r.d + 17), 0xffd23f, 22, 4.8, 5.2);
    this.r.emit('popup', { text: `−${dmg} HP`, kind: 'power', label });
    if (this.id === 2) this.syncLocks();
    this.emitHud();
    if (this.hp <= 0) this.knockout();
  }

  tryParry() {
    if (!this.active) return false;
    const d = this.r.d, px = this.r.p.x;
    let best = null, bestDz = 99;
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      if (pr.isAmmo || pr.reflected) continue;
      const dz = pr.d - d;
      if (dz < 0.25 || dz > 8.8) continue;
      if (Math.abs(LANES[pr.lane] - px) > 2.2) continue;
      if (dz < bestDz) { bestDz = dz; best = pr; }
    }
    if (!best) return false;

    best.reflected = true;
    best.speed = 62;
    this.r.hitStop = 0.068;
    this.r.shake = 0.36;
    sfx.parry();
    this.r.slowMoT = Math.max(this.r.slowMoT || 0, 0.2);
    this.r.slowMoScale = 0.55;
    vibrate([18, 25, 40]);
    this.r.stats.parries++;
    const mult = this.r.perks.has('riskX2') ? (1 + (this.r.perkLv?.('riskX2') || 1) * 0.5) : 1;
    const kg = -3.0 * mult;
    this.r.addKg(kg, true);
    this.r.addWill(26);
    this.r.burst(LANES[best.lane], best.y, -best.d, 0x00f5d4, 24, 4.6, 5.2);
    this.r.triggerRing?.(LANES[best.lane], 0.12, -best.d, 0x00f5d4);
    this.r.emit('popup', { text: 'ВІДБИВ! ×2', kind: 'power', label: fmtDelta(kg) });
    return true;
  }

  knockout() {
    const def = DEF_BY_ID[this.id];
    const id = this.id, lap = this.lap;
    this.reset();
    this.r.clearAhead(this.r.hasSynergy?.('strength') ? 95 : 55, false);
    this.r.hitStop = 0.095;
    this.r.shake = 0.58;
    sfx.bossKo();
    vibrate([35, 45, 85]);
    this.r.stats.bosses++;
    this.r.coachGap = Math.min(28, this.r.coachGap + 12);
    this.r.addWill(28);
    const bhLv = this.r.perkLv?.('bountyHunter') || 0;
    const bhMult = bhLv >= 3 ? 2.0 : bhLv >= 2 ? 1.6 : bhLv >= 1 ? 1.3 : 1.0;
    const reward = -(def.rewardKg + lap * 2) * bhMult;
    this.r.addKg(reward, true);
    this.r.burst(this.r.p.x, this.r.p.y + 1.5, -(this.r.d + 10), 0xffd23f, 36, 6.2, 6.5);
    this.r.triggerRing?.(this.r.p.x, 0.12, -(this.r.d + 10), 0xffd23f);
    this.r.emit('popup', {
      text: id === 3 ? 'АНТИБОНУС ЗЛАМАНО!' : 'БОСА ПОДОЛАНО!',
      kind: 'power',
      label: fmtDelta(reward),
    });
    this.r.emit('boss', { active: false, ko: true, id, hp: 0, maxHp: this.maxHp });
    this.r.openPerkChoice(id);
  }

  retreat() {
    const id = this.id;
    this.reset();
    this.r.clearAhead(55, false);
    this.r.coachGap = 15;
    this.r.emit('boss', { active: false, ko: false, id });
    this.r.emit('popup', { text: 'Бос відступив', kind: 'good', label: 'біжи далі!' });
  }

  placeCoach(dt) {
    const c = this.r.coach;
    c.object.visible = true;
    c.shadow.visible = true;
    this.bossX = MathUtils.lerp(this.bossX, LANES[this.targetLane], Math.min(1, dt * 6.5));
    const cz = -this.r.d - 16.5;
    c.object.position.set(this.bossX, 0, cz);
    c.object.rotation.y = Math.PI;
    c.shadow.position.set(this.bossX, 0.02, cz);
  }

  update(dt) {
    if (!this.active) return;
    const def = DEF_BY_ID[this.id];
    const r = this.r, p = r.p;
    this.t += dt;

    // 1. Позиція боса
    if (this.id === 2) {
      this.bossX = MathUtils.lerp(this.bossX, LANES[this.targetLane], Math.min(1, dt * 4.5));
      this.buffetGroup.position.set(this.bossX, 0, -r.d - 19.5);
      const blink = Math.floor(this.t * 8) % 2 === 0;
      this.beaconMat.color.setHex(blink ? 0xff3b30 : 0xffd23f);
    }

    // 2. Телеграфи попереджень на коліях (з анімованими шевронами)
    if (this.telegraphT > 0) {
      this.telegraphT = Math.max(0, this.telegraphT - dt);
      if (this.chevronTex) this.chevronTex.offset.y -= dt * 3.8;
      const pulse = 0.55 + Math.abs(Math.sin(this.t * 16)) * 0.4;
      for (let i = 0; i < 3; i++) {
        const m = this.telegraphs[i];
        const on = this.telegraphLanes.includes(i) && this.telegraphT > 0;
        m.visible = on;
        if (on) { m.position.z = -r.d - 22; m.material.opacity = pulse; }
      }
    } else {
      for (let i = 0; i < 3; i++) this.telegraphs[i].visible = false;
    }

    // 3. Паттерни атак босів
    const rk = r.rookieCfg || { bossCdK: 1, bossAmmoCd: 2.45, bossProjSpeedK: 1, coachPenK: 1 };
    const ed = expressDifficulty(this.lap);
    this.attackCd -= dt;
    this.ammoCd -= dt;
    const aggro = r.currentBiome?.bossAggro || 1;
    const projSpeed = ed.bossProjSpeed * rk.bossProjSpeedK * aggro;

    if (this.id === 1 || this.id === 2) {
      if (this.attackCd <= 0) {
        this.attackCd = Math.max(ed.bossAttackMinCd, ((this.id === 2 ? 1.7 : 1.9) - this.lap * 0.15) / aggro) * rk.bossCdK;
        const safe = Math.floor(Math.random() * 3);
        const lanes = [0, 1, 2].filter((l) => l !== safe);
        this.targetLane = this.lap >= 2 && this.id === 2 ? safe : lanes[0];
        this.setTelegraph(lanes, Math.max(0.5, 0.72 / aggro));
        const kind = this.id === 2 ? 'shawarma' : (Math.random() < 0.5 ? 'burger' : 'hotdog');
        for (const l of lanes) this.spawnProjectile(kind, l, 24, projSpeed, false);
        if (this.lap >= 3 && this.id === 1) {
          this.spawnProjectile('hotdog', safe, 33, projSpeed * 0.92, false);
        }
      }
      if (this.ammoCd <= 0) {
        this.ammoCd = rk.bossAmmoCd;
        const ammoLane = Math.floor(Math.random() * 3);
        this.spawnProjectile('dumbbell', ammoLane, 28, 12, true);
      }
    } else if (this.id === 3) {
      if (this.gateWave && !this.gateWave.crossed) {
        const w = this.gateWave;
        if (r.d >= w.d) {
          w.crossed = true;
          this.gatesGroup.visible = false;
          const riskMult = r.perks.has('riskX2') ? 1.6 : 1;
          if (p.lane === w.goodLane) {
            sfx.gateGood();
            if (WINTER) sfx.jingle();
            r.addKg(-3.0 * riskMult, true);
            r.addWill(22);
            r.burst(p.x, p.y + 1.2, -r.d, 0x35e08b, 24, 4.4, 5);
            this.hitBoss(r.perks.has('turboDumbbell') ? 2 : 1, 'ЗЕЛЕНІ ВОРОТА!');
            if (!this.active) return;
          } else if (p.ironT > 0 || p.boostT > 0) {
            sfx.bossHit();
            r.addKg(-2.0, true);
            r.burst(p.x, p.y + 1.2, -r.d, 0xffd23f, 22, 4.6, 5);
            r.emit('popup', { text: '−2,0 кг', kind: 'power', label: 'ВОРОТА РОЗТРОЩЕНО!' });
            this.hitBoss(1, 'ПРОБИВ АНТИБОНУС!');
            if (!this.active) return;
          } else {
            sfx.gateBad();
            const pen = 4.0 * (r.perks.has('riskX2') ? 1.35 : 1);
            r.addKg(pen, true);
            p.speedK = 0.65;
            r.shake = 0.42;
            r.breakCombo();
            r.burst(p.x, p.y + 1.2, -r.d, 0xff5544, 22, 4.2, 4.5);
            r.emit('popup', { text: fmtDelta(pen), kind: 'bad', label: 'АНТИБОНУС!' });
          }
          this.gateWave = null;
          this.gateCd = Math.max(ed.bossGateMinCd, 1.3 - this.lap * 0.14) * rk.bossCdK;
        }
      } else {
        this.gateCd -= dt;
        if (this.gateCd <= 0) this.spawnGateWave();
      }
      if (this.attackCd <= 0) {
        this.attackCd = Math.max(1.5, 2.6 - Math.max(0, this.lap - 2) * 0.2) * rk.bossCdK;
        const l = Math.floor(Math.random() * 3);
        this.spawnProjectile('burger', l, 24, projSpeed, false);
      }
    }

    // 4. Оновлення снарядів боса + індикатор парі + колізії
    let parryTarget = null, parryBestDz = 99;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.spin += dt * (pr.reflected ? 10 : 4);
      if (pr.reflected) pr.d += pr.speed * dt;
      else pr.d += (r.speed - pr.speed) * dt;

      const dz = pr.d - r.d;
      if (pr.reflected) {
        if (dz >= 15.5) {
          r.itemPools[pr.kind]?.release(pr.idx);
          this.projectiles.splice(i, 1);
          const dmg = r.perks.has('turboDumbbell') ? 3 : 2;
          this.hitBoss(dmg, 'ВІДБИВ В БОСА!');
          if (!this.active) return;
          continue;
        }
      } else {
        if (dz < -4) {
          r.itemPools[pr.kind]?.release(pr.idx);
          this.projectiles.splice(i, 1);
          continue;
        }
        const dx = Math.abs(LANES[pr.lane] - p.x);
        if (pr.isAmmo) {
          if (dz >= -1.2 && dz <= 1.6 && dx < 1.4) {
            r.itemPools[pr.kind]?.release(pr.idx);
            this.projectiles.splice(i, 1);
            const tdLv = r.perkLv?.('turboDumbbell') || 0;
            const dmg = tdLv >= 1 ? 2 : 1;
            let bonusKg = tdLv >= 1 ? -4.0 : -1.5;
            if (tdLv >= 3) {
              r.dumbbellHits = (r.dumbbellHits || 0) + 1;
              if (r.dumbbellHits % 3 === 0) bonusKg = -6.0;
            }
            r.addKg(bonusKg, true);
            r.addWill(14);
            this.hitBoss(dmg, bonusKg <= -6 ? 'КРИТ ГАНТЕЛЛЮ!' : 'ГАНТЕЛЬ В БОСА!');
            if (!this.active) return;
            continue;
          }
        } else {
          if (dz >= 0.3 && dz <= 8.5 && dz < parryBestDz) {
            parryBestDz = dz;
            parryTarget = pr;
          }
          if (dz >= -0.8 && dz <= 1.15 && dx < 1.15 && p.y < 2.2) {
            if (p.ironT > 0 || p.boostT > 0) {
              pr.reflected = true; pr.speed = 62;
              r.hitStop = 0.045; sfx.parry();
              r.addKg(-2.0, true);
              r.emit('popup', { text: 'ВІДБИВ!', kind: 'power', label: 'ЗАЛІЗНА ВОЛЯ' });
            } else {
              r.itemPools[pr.kind]?.release(pr.idx);
              this.projectiles.splice(i, 1);
              if (p.shieldT > 0) {
                r.saveByShield({ hit: false });
              } else {
                const pen = 2.0 * (r.perks.has('riskX2') ? 1.35 : 1);
                r.addKg(pen, true);
                r.coachGap -= 3.2 * (rk.coachPenK ?? 1);
                r.breakCombo();
                r.shake = 0.38;
                sfx.bad(); vibrate(35);
                r.burst(p.x, p.y + 1.1, -r.d, 0xff5544, 14, 3.2, 3.5);
                r.emit('popup', { text: fmtDelta(pen), kind: 'bad', label: 'УДАР БОСА' });
                if (r.coachGap <= 1.2) { r.caught(); return; }
              }
              continue;
            }
          }
        }
      }
      const scale = pr.reflected ? 1.7 : pr.isAmmo ? 1.45 : 1.35;
      r.itemPools[pr.kind]?.set(pr.idx, LANES[pr.lane], pr.y, -pr.d, pr.spin, scale);
    }

    if (parryTarget) {
      this.parryCue.visible = true;
      this.parryHalo.visible = true;
      const x = LANES[parryTarget.lane], y = parryTarget.y, z = -parryTarget.d;
      const pulse = 1 + Math.sin(this.t * 22) * 0.16;
      this.parryCue.position.set(x, y, z + 0.2);
      this.parryCue.scale.setScalar(pulse);
      this.parryHalo.position.set(x, y, z + 0.1);
      this.parryHalo.scale.setScalar(pulse);
    } else {
      this.parryCue.visible = false;
      this.parryHalo.visible = false;
    }
    const parryNow = Boolean(parryTarget);
    if (parryNow !== this.lastParryActive) {
      this.lastParryActive = parryNow;
      this.r.emit('parryWindow', { active: parryNow });
    }

    if (this.t >= def.duration && this.hp > 0) this.retreat();
  }

  getLightSpec() {
    if (!this.active) return null;
    if (this.id === 2) return { x: this.bossX, y: 3.2, z: -this.r.d - 18.5, color: 0xff5544, intensity: 6.5 };
    if (this.id === 3 && this.gateWave) return { x: LANES[this.gateWave.goodLane], y: 3.2, z: -this.gateWave.d + 2, color: 0x35e08b, intensity: 7.0 };
    return { x: this.bossX, y: 2.5, z: -this.r.d - 15.5, color: 0xff6b35, intensity: 4.5 };
  }
}
