// AI-симулятор балансу до 50 000 кг: перевіряє анти-безсмертя, аптайм Залізного режиму, ліміти сердець,
// порядок біомів/босів Експресу, дерево навичок 3.0 і криву «віртуальних смертей» (де помер би гравець).
import { buildTrack, speedAt, expressDifficulty, expressHeartCap, ironWillTuning, MAX_RUN_KG } from '../src/game/patterns.js';
import { getExpressBiome, expressBossForLap } from '../src/game/biomes.js';
import { PERKS, pickPerkPair, computeBuildSynergies } from '../src/game/perks.js';
import { FINISH_AT } from '../src/game/route.js';
import { rng } from '../src/game/rng.js';

const SEED = 20261219;
const r = rng(SEED + 99);

function simulateRun({ skillLevel = 0.86, targetKg = MAX_RUN_KG, seed = SEED } = {}) {
  const track = buildTrack(seed);
  let d = 0;
  let lostKg = 0;
  let t = 0;
  let lap = 0;
  let expressStartD = FINISH_AT;
  let nextBossAt = FINISH_AT + 450;
  let bossesDefeated = 0;
  let hearts = 1; // старт (новачок або 1 серце)
  let ironT = 0;
  let ironLockoutT = 0;
  let will = 0;
  let ironActiveSec = 0;
  let overdriveStacks = 0;
  let virtualDeaths = 0;
  const perks = new Map();
  const lapLog = [];
  const biomesSeen = [];
  const deathLaps = new Map();
  const bossOrder = [];

  let curLapStartT = 0;
  let curLapIronT = 0;
  let curLapDeaths = 0;
  let curLapHeartsMax = hearts;
  let curLapBosses = 0;
  let curLapBiome = 'Основний маршрут';

  const recordLap = (endD) => {
    const dtLap = Math.max(0.01, t - curLapStartT);
    const biomeObj = getExpressBiome(lap);
    const diff = expressDifficulty(lap, endD);
    lapLog.push({
      lap,
      biome: biomeObj ? biomeObj.name : 'Основний маршрут',
      lostKg: Math.round(lostKg),
      distKm: +(endD / 1000).toFixed(2),
      heartsEnd: hearts,
      heartsMaxSeen: curLapHeartsMax,
      heartCap: expressHeartCap(lap),
      bosses: curLapBosses,
      ironUptimePct: +((curLapIronT / dtLap) * 100).toFixed(1),
      virtualDeaths: curLapDeaths,
      speedDiffK: +diff.speedDiffK.toFixed(2),
      bossAggro: biomeObj ? biomeObj.bossAggro : 1,
      kgMult: +diff.kgMult.toFixed(2),
    });
    curLapStartT = t;
    curLapIronT = 0;
    curLapDeaths = 0;
    curLapHeartsMax = hearts;
    curLapBosses = 0;
  };

  // Проходимо основну трасу по метрах/часу
  const DT = 0.2;
  let hazardTimer = 0;
  let heartDropUsedThisLap = false;

  const totalMainTrackItems = track.items.length;
  const goodRateBase = Math.max(0.55, totalMainTrackItems / Math.max(1, FINISH_AT));

  while (lostKg < targetKg && t < 36000) {
    t += DT;
    const diff = expressDifficulty(lap, d);
    const biome = getExpressBiome(lap);
    const spdBase = speedAt(d) * diff.speedDiffK * (1 + overdriveStacks * 0.06);
    const v = Math.min(48, spdBase);
    d += v * DT;

    // Визначаємо завершення основного маршруту / кола Експресу
    if (lap === 0 && d >= FINISH_AT) {
      recordLap(d);
      lap = 1;
      expressStartD = d;
      heartDropUsedThisLap = false;
      curLapBiome = getExpressBiome(lap).name;
      biomesSeen.push(curLapBiome);
      nextBossAt = d + diff.bossInterval;
      hearts = Math.min(hearts, expressHeartCap(lap));
    } else if (lap >= 1 && d - expressStartD >= 1800) {
      recordLap(d);
      lap += 1;
      expressStartD = d;
      heartDropUsedThisLap = false;
      curLapBiome = getExpressBiome(lap).name;
      if (!biomesSeen.includes(curLapBiome)) biomesSeen.push(curLapBiome);
      const nextDiff = expressDifficulty(lap, d);
      nextBossAt = d + nextDiff.bossInterval;
      hearts = Math.min(hearts, expressHeartCap(lap));
    }

    // Таймер Залізного режиму та перезарядки (lockout)
    const ironTune = ironWillTuning(lap, perks.get('ironCore') || 0);
    if (ironT > 0) {
      ironT = Math.max(0, ironT - DT);
      ironActiveSec += DT;
      curLapIronT += DT;
      if (ironT === 0) {
        ironLockoutT = ironTune.lockoutSec;
        will = 0;
      }
    } else if (ironLockoutT > 0) {
      ironLockoutT = Math.max(0, ironLockoutT - DT);
    }

    // Синергії та фарм кг
    const syn = computeBuildSynergies(perks);
    const agilBonus = syn.active.includes('agility') ? 1.2 : 1.0;
    const comboCap = syn.active.includes('greed') ? 2.25 : 1.5;
    const magLv = perks.get('broccoliMagnet') || 0;
    const magFactor = 1 + magLv * 0.14;
    const odMult = Math.pow(1.25, Math.min(12, overdriveStacks));
    const biomeKg = biome ? biome.kgBonus : 1.0;
    const ironKg = ironT > 0 ? 1.35 : 1.0;

    // Скидання ваги на метр (з урахуванням білду, мутатора біому і складності)
    const baseKgPerSec = (goodRateBase * 2.15 + 1.8) * (v / 18);
    lostKg += baseKgPerSec * diff.kgMult * biomeKg * agilBonus * (comboCap / 1.5) * magFactor * odMult * ironKg * DT;

    // Набір шкали волі (тільки коли не в ульті й не в lockout)
    if (ironT <= 0 && ironLockoutT <= 0) {
      const dodgeLv = perks.get('dodgeFlow') || 0;
      const chargeRate = (4.2 + dodgeLv * 0.65) * ironTune.chargeScale;
      will = Math.min(100, will + chargeRate * DT);
      if (will >= 100) {
        ironT = ironTune.duration;
      }
    }

    // Випадкове серце (на колі 2+ не більше 1 на коло і не вище ліміту кола)
    const hCap = expressHeartCap(lap);
    if (!heartDropUsedThisLap && lap >= 1 && r() < 0.008 * DT) {
      if (hearts < hCap) {
        hearts += 1;
        curLapHeartsMax = Math.max(curLapHeartsMax, hearts);
      }
      heartDropUsedThisLap = true;
    }

    // Перевірка зіткнень / віртуальних смертей (симуляція загроз росте зі швидкістю й колом)
    hazardTimer += DT;
    const hazardGap = Math.max(0.55, 2.2 / diff.speedDiffK);
    if (hazardTimer >= hazardGap) {
      hazardTimer = 0;
      const mistakeProb = Math.min(0.45, (1 - skillLevel) * (0.85 + lap * 0.14) * (biome ? biome.bossAggro : 1));
      if (ironT <= 0 && r() < mistakeProb) {
        if (hearts > 0) {
          hearts -= 1;
        } else {
          virtualDeaths += 1;
          curLapDeaths += 1;
          deathLaps.set(lap, (deathLaps.get(lap) || 0) + 1);
          // У режимі AI-тестера (testGodMode) біжимо далі, але логуємо, де помер би гравець
        }
      }
    }

    // Бос-раунд на Експресі (або 3 боси на основному маршруті)
    const mainBossTrigger = lap === 0 && (
      (bossesDefeated === 0 && d >= 680) ||
      (bossesDefeated === 1 && d >= 1360) ||
      (bossesDefeated === 2 && d >= 1980)
    );
    const expressBossTrigger = lap >= 1 && d >= nextBossAt;
    if (mainBossTrigger || expressBossTrigger) {
      const bId = lap >= 1 ? expressBossForLap(seed, lap) : (bossesDefeated + 1);
      bossOrder.push(bId);
      bossesDefeated += 1;
      curLapBosses += 1;
      const bhLv = perks.get('bountyHunter') || 0;
      const reward = (45 + lap * 12) * (1 + bhLv * 0.3) * diff.kgMult;
      lostKg += reward;
      // Вибір навички/контракту після боса
      const pair = pickPerkPair(seed, bossesDefeated, perks);
      const pick = pair[r.int(pair.length)];
      if (pick.id === 'overdriveContract') {
        overdriveStacks += 1;
      } else if (pick.id === 'tacticalClear') {
        lostKg += 12;
      } else {
        const cur = perks.get(pick.id) || 0;
        perks.set(pick.id, Math.min(3, cur + 1));
        if (pick.id === 'heavyArmor' && cur === 0) {
          hearts = Math.min(expressHeartCap(lap), hearts + 1);
          curLapHeartsMax = Math.max(curLapHeartsMax, hearts);
        }
      }
      if (expressBossTrigger) {
        nextBossAt = d + diff.bossInterval;
      }
    }
  }
  recordLap(d);

  const ironUptimePct = +((ironActiveSec / Math.max(0.01, t)) * 100).toFixed(1);
  const synFinal = computeBuildSynergies(perks);
  return {
    skillLevel,
    totalSec: Math.round(t),
    totalMin: +(t / 60).toFixed(1),
    finalKg: Math.round(lostKg),
    finalDistKm: +(d / 1000).toFixed(2),
    lapsReached: lap,
    biomesSeen,
    bossesDefeated,
    uniqueBossesSeen: [...new Set(bossOrder)].sort(),
    ironUptimePct,
    virtualDeaths,
    maxHeartsViolation: lapLog.some((x) => x.heartsMaxSeen > x.heartCap),
    overdriveStacks,
    synergies: synFinal,
    perkCount: perks.size,
    maxedPerks: [...perks.values()].filter((v) => v >= 3).length,
    lapLog,
  };
}

const proRun = simulateRun({ skillLevel: 0.90, targetKg: MAX_RUN_KG });
const midRun = simulateRun({ skillLevel: 0.78, targetKg: 15000 });

console.log('=== AI PLAYTEST TO 50 000 KG (PRO, skill 0.90) ===');
console.log(`Final: ${proRun.finalKg} kg | ${proRun.finalDistKm} km | ${proRun.totalMin} min | Laps: ${proRun.lapsReached}`);
console.log(`Bosses: ${proRun.bossesDefeated} (ids seen: ${proRun.uniqueBossesSeen.join(',')}) | Biomes: ${proRun.biomesSeen.join(' -> ')}`);
console.log(`Iron Will uptime: ${proRun.ironUptimePct}% | Virtual deaths: ${proRun.virtualDeaths} | Heart cap violated: ${proRun.maxHeartsViolation}`);
console.log(`Build: ${proRun.perkCount}/${PERKS.length} skills, ${proRun.maxedPerks} maxed Lv3, Overdrive stacks: ${proRun.overdriveStacks}`);
console.log(`Synergies: points=${JSON.stringify(proRun.synergies.points)} active=${proRun.synergies.active.join(',')}`);
console.table(proRun.lapLog.map((x) => ({
  lap: x.lap,
  biome: x.biome,
  kg: x.lostKg,
  km: x.distKm,
  hearts: `${x.heartsEnd}/${x.heartCap}`,
  ironPct: `${x.ironUptimePct}%`,
  deaths: x.virtualDeaths,
  spdK: x.speedDiffK,
  kgMult: x.kgMult,
})));

console.log('\n=== MID-SKILL CHECK TO 15 000 KG (skill 0.78) ===');
console.log(`Final: ${midRun.finalKg} kg | ${midRun.finalDistKm} km | Laps: ${midRun.lapsReached} | Iron uptime: ${midRun.ironUptimePct}% | Virtual deaths: ${midRun.virtualDeaths}`);

// Перевірка інваріантів балансу
const checks = [
  ['reached_50k', proRun.finalKg >= 50000],
  ['iron_uptime_under_22pct', proRun.ironUptimePct < 22],
  ['heart_cap_never_violated', !proRun.maxHeartsViolation],
  ['all_5_biomes_seen', proRun.biomesSeen.length === 5],
  ['all_3_bosses_seen', proRun.uniqueBossesSeen.length === 3],
  ['deaths_exist_no_immortality', proRun.virtualDeaths > 0 && midRun.virtualDeaths > 0],
];
const failed = checks.filter(([, ok]) => !ok);
console.log('\n=== BALANCE CHECKS ===');
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
if (failed.length) {
  console.error(`Balance checks failed: ${failed.map((f) => f[0]).join(', ')}`);
  process.exit(1);
}
