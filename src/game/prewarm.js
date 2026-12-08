// Прогрів шейдерів без блокування головного потоку там, де немає KHR_parallel_shader_compile
// (headless Chrome у Lighthouse, частина старих Android, SwiftShader).
// Без розширення compileAsync у three резолвиться одразу, і перший синхронний GL-виклик (getProgramInfoLog у
// onFirstUse) стоїть, доки GPU-процес не скомпілює й не злінкує ВСЮ чергу — задачі по 2–10 с (docs/review/s9).
// Тут кожен меш компілюється і малюється окремо, а між кроками чекаємо fenceSync неблокувальним опитуванням:
// потік вільний, поки GPU працює. Після цього runner.warm() лише перевикористовує готові програми.
const tick = () => new Promise((r) => setTimeout(r, 16));

async function gpuIdle(gl) {
  const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!s) return;
  gl.flush();
  // getSyncParameter не блокує: статус оновлюється між задачами. Стеля 20 с — щоб не зависнути на дивному драйвері.
  for (const end = performance.now() + 20000; gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < end;) await tick();
  gl.deleteSync(s);
}

export async function prewarm({ renderer, scene, camera }) {
  const gl = renderer.getContext();
  if (!gl.fenceSync || renderer.extensions.has('KHR_parallel_shader_compile')) return; // з розширенням не блокує й так
  const hidden = [];
  scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  const units = [];
  scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) units.push(o); });
  const cull = units.map((u) => u.frustumCulled);
  try {
    for (const u of units) {
      const n = renderer.info.programs.length;
      renderer.compile(u, camera, scene); // створює програму; компіляція й лінковка йдуть у GPU-процесі
      if (renderer.info.programs.length === n) continue; // програма вже є (спільний матеріал) — чекати нічого
      await gpuIdle(gl);
      units.forEach((x) => { x.visible = x === u; });
      u.frustumCulled = false; // перше використання й пайплайн — тут, а не в першому кадрі гри
      renderer.render(scene, camera);
      await gpuIdle(gl);
    }
  } finally {
    units.forEach((x, i) => { x.visible = true; x.frustumCulled = cull[i]; });
    hidden.forEach((o) => { o.visible = false; });
  }
}
