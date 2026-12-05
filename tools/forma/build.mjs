// Сборка наборов моделей из скриптов Forma → GLB игры (вершинные цвета, два материала M_Paint/M_Glow, meshopt).
//   node tools/forma/build.mjs park            → public/models/trains/park.glb (поезда + реквизит)
//   node tools/forma/build.mjs world           → public/models/world/*.glb (окружение и символы городов)
//   node tools/forma/build.mjs park --only=chs4 --png=<папка>   — быстрый просмотр: PNG от Forma на модель
// Forma ставится как devDependency (forma-3d, WASM); в репозитории — только эти скрипты и итоговые GLB.
import { loadForma } from 'forma-3d';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, quantize, meshopt, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const set = args.find((a) => !a.startsWith('--')) || 'park';
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const pngDir = (args.find((a) => a.startsWith('--png=')) || '').slice(6);
const view = (args.find((a) => a.startsWith('--view=')) || '--view=iso').slice(7);

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const engine = await loadForma();

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLin = (h) => { const v = parseInt(h, 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => lin(c / 255)); };

/** Скрипт Forma → { paint: {pos, nor, col}, glow: {...}, tris } в осях игры (Y вверх, перед в +Z). */
async function evalModel(def) {
  const s = engine.createSession();
  const code = def.build().code();
  const obs = s.eval(code, { strict: false });
  // пустые пересечения (окно, целиком съеденное более приоритетным объёмом) — не ошибка: деталь просто пустая
  const empty = Object.entries(obs.parts).filter(([, p]) => p.volume === 0 && p.tris === 0).length;
  if (!obs.ok && empty) console.warn(`  ${def.name}: пустых деталей ${empty}`);
  else if (!obs.ok && Object.keys(obs.parts).length) console.warn(`  ${def.name}: ${obs.warnings.join(' | ').slice(0, 300)}`); // самопересечения рендеру не мешают
  else if (!obs.ok) { console.error(obs.text.split('\n').filter((l) => /ERR|WARN|error/i.test(l)).join('\n').slice(0, 1500)); throw new Error(`Forma: ${def.name}`); }
  const bad = Object.entries(obs.parts).filter(([, p]) => !p.watertight || p.non_manifold_edges);
  if (bad.length) console.warn(`  ${def.name}: не замкнуты ${bad.length} деталей (${bad.slice(0, 4).map(([k]) => k).join(', ')})`);
  if (pngDir) { mkdirSync(pngDir, { recursive: true }); writeFileSync(`${pngDir}/${def.name}.png`, s.exportScenePngBytes(640, view)); }
  const doc = await io.readBinary(s.exportSceneBytes('glb'));
  s.free();
  return collect(doc, () => true, true);
}

/** Собрать треугольники документа (опционально — только узлы filter) в два ведра по материалу. */
function collect(doc, filter, fromForma) {
  const out = { paint: { pos: [], nor: [], col: [] }, glow: { pos: [], nor: [], col: [] }, tris: 0 };
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh || !filter(node)) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial(); const mname = mat?.getName() || '';
      let isGlow, color;
      if (fromForma) { isGlow = mname.startsWith('g_'); color = hexLin(mname.slice(2)); }
      else isGlow = mname === 'M_Glow';
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), C = prim.getAttribute('COLOR_0');
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : P.getCount();
      const b = isGlow ? out.glow : out.paint;
      const p = [0, 0, 0], q = [0, 0, 0], c = [0, 0, 0, 1];
      for (let k = 0; k < count; k++) {
        const i = idx ? idx.getScalar(k) : k;
        P.getElement(i, p); N.getElement(i, q);
        const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
        let nx = M[0] * q[0] + M[4] * q[1] + M[8] * q[2], ny = M[1] * q[0] + M[5] * q[1] + M[9] * q[2], nz = M[2] * q[0] + M[6] * q[1] + M[10] * q[2];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        if (fromForma) { b.pos.push(-z, y, x); b.nor.push(-nz, ny, nx); } // Forma (Y-up) X вперёд → игра Z вперёд
        else { b.pos.push(x, y, z); b.nor.push(nx, ny, nz); }
        if (C) { C.getElement(i, c); b.col.push(c[0], c[1], c[2]); } else b.col.push(...color);
      }
      out.tris += count / 3;
    }
  }
  return out;
}

function addModel(doc, buf, scene, mats, name, data, extras) {
  const node = doc.createNode(name).setExtras(extras);
  const mesh = doc.createMesh(name);
  for (const k of ['paint', 'glow']) {
    const d = data[k]; if (!d.pos.length) continue;
    const prim = doc.createPrimitive().setMaterial(mats[k])
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(d.pos)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(d.nor)).setBuffer(buf))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(d.col)).setBuffer(buf));
    mesh.addPrimitive(prim);
  }
  node.setMesh(mesh); scene.addChild(node);
  return node;
}

function bbox(data) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const d of [data.paint, data.glow]) for (let i = 0; i < d.pos.length; i += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], d.pos[i + a]); mx[a] = Math.max(mx[a], d.pos[i + a]); }
  return { mn, mx };
}

const SETS = {
  park: { defs: () => import('./trains.mjs'), out: 'public/models/trains/park.glb', keepFrom: 'public/models/trains/park.glb' },
  world: { defs: () => import('./world.mjs'), out: null },
};

const conf = SETS[set];
const mod = await conf.defs();
const groups = mod.GROUPS || { [conf.out]: mod.MODELS };
let oldDoc = null;
if (conf.keepFrom && mod.KEEP?.length) oldDoc = await io.read(resolve(root, conf.keepFrom));

for (const [outRel, defs] of Object.entries(groups)) {
  const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
  const mats = { paint: doc.createMaterial('M_Paint').setRoughnessFactor(0.6).setMetallicFactor(0), glow: doc.createMaterial('M_Glow').setEmissiveFactor([1, 1, 1]) };
  const report = [];
  for (const def of defs) {
    if (only.length && !only.includes(def.name)) continue;
    const t0 = performance.now();
    const data = await evalModel(def);
    const { mn, mx } = bbox(data);
    const extras = { kind: def.kind || 'train', length: +(mx[2] - mn[2]).toFixed(3), width: +(mx[0] - mn[0]).toFixed(3), height: +mx[1].toFixed(3), ...def.extras };
    const node = addModel(doc, buf, scene, mats, def.name, data, extras);
    for (const alias of def.aliases || []) scene.addChild(doc.createNode(alias).setMesh(node.getMesh()).setExtras(extras));
    report.push(`${def.name.padEnd(16)} ${String(Math.round(data.tris)).padStart(6)} тр.  ${extras.length}×${extras.width}×${extras.height} м  ${Math.round(performance.now() - t0)} мс${def.aliases?.length ? '  = ' + def.aliases.join(', ') : ''}`);
  }
  // реквизит из прежнего park.glb (Blender, tools/blender/build_trains.py) — переносим как есть
  if (oldDoc && outRel === conf.out && !only.length) {
    for (const keep of mod.KEEP) {
      const src = oldDoc.getRoot().listNodes().find((nd) => nd.getName() === keep);
      if (!src) { console.warn('нет в старом парке:', keep); continue; }
      const inSub = (nd) => { for (let p = nd; p; p = p.getParentNode()) if (p === src) return true; return false; };
      const data = collect(oldDoc, inSub, false);
      addModel(doc, buf, scene, mats, keep, data, src.getExtras());
      report.push(`${keep.padEnd(16)} ${String(Math.round(data.tris)).padStart(6)} тр.  (перенесён)`);
    }
  }
  console.log(report.join('\n'));
  if (!outRel || only.length) continue;
  await doc.transform(dedup(), weld(), prune(), quantize({ quantizeColor: 8, quantizeNormal: 10, quantizePosition: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const outAbs = resolve(root, outRel); mkdirSync(dirname(outAbs), { recursive: true });
  await io.write(outAbs, doc);
  console.log('OK', outRel, Math.round(statSync(outAbs).size / 1024), 'КБ');
}
